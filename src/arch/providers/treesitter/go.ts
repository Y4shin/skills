/**
 * The Go syntax extractor: exact declarations, ranges, containing scopes,
 * capitalization visibility, raw imports and aliases, path-derived package
 * paths and `internal/` reachability at the lowest tier, and local-scope usage
 * resolution. No cross-file symbol binding, selector target or
 * interface-to-implementation relation is ever invented by name.
 */

import { posix } from "node:path";
import type { Node as SyntaxNode } from "web-tree-sitter";
import type {
  DeclarationFact,
  GapFact,
  ImportFact,
  ImportResolution,
  PackageFact,
} from "../../fact.js";
import type { ExtractedFile, FileContext, Scope } from "./shared.js";
import {
  createScope,
  endLine,
  identityOf,
  joinChain,
  lookup,
  startLine,
  UsageCollector,
} from "./shared.js";

interface GoModule {
  path: string;
  dir: string;
}

interface State {
  ctx: FileContext;
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageCollector;
  packages: PackageFact[];
  gaps: GapFact[];
  skipIds: Set<number>;
  scopesByNode: Map<number, Scope>;
}

function dirOf(path: string): string {
  const dir = posix.dirname(path);
  return dir === "" ? "." : dir;
}

function relativeTo(dir: string, base: string): string {
  if (base === ".") return dir;
  if (dir === base) return ".";
  if (dir.startsWith(`${base}/`)) return dir.slice(base.length + 1);
  return dir;
}

function findGoModule(ctx: FileContext, fromDir: string): GoModule | null {
  let dir = fromDir;
  for (;;) {
    const goMod = dir === "." ? "go.mod" : `${dir}/go.mod`;
    if (ctx.files.has(goMod)) {
      const text = ctx.readFile(goMod) ?? "";
      const match = /^\s*module\s+("[^"]+"|\S+)/m.exec(text);
      if (match !== null) {
        const modulePath = match[1].replace(/^"|"$/g, "");
        return { path: modulePath, dir };
      }
    }
    if (dir === ".") return null;
    dir = dirOf(dir);
  }
}

function dirHasGoFiles(files: Set<string>, dir: string): boolean {
  for (const file of files) {
    if (!file.endsWith(".go")) continue;
    if (dirOf(file) === dir) return true;
  }
  return false;
}

function firstGoFile(files: Set<string>, dir: string): string | null {
  for (const file of files) {
    if (file.endsWith(".go") && dirOf(file) === dir) return file;
  }
  return null;
}

function packageNameInDir(ctx: FileContext, dir: string): string | null {
  const file = firstGoFile(ctx.files, dir);
  if (file === null) return null;
  const text = file === ctx.path ? ctx.text : ctx.readFile(file);
  if (text === null) return null;
  const match = /^\s*package\s+([A-Za-z_]\w*)/m.exec(text);
  return match === null ? null : match[1];
}

function stringValue(node: SyntaxNode | null): string | null {
  if (node === null) return null;
  const content = node.namedChildren.find(
    (child) => child.type === "interpreted_string_literal_content",
  );
  return content === undefined ? node.text.replace(/^"|"$/g, "") : content.text;
}

function capitalized(name: string): boolean {
  if (name === "") return false;
  const first = name[0];
  return first === first.toUpperCase() && first !== first.toLowerCase();
}

function visibilityOf(
  name: string,
  topLevel: boolean,
): {
  visibility: string;
  exported?: boolean;
} {
  if (!topLevel) {
    return { visibility: "local (function scope)", exported: undefined };
  }
  return capitalized(name)
    ? { visibility: "exported (capitalized)", exported: true }
    : { visibility: "unexported (capitalized)", exported: false };
}

function addDeclaration(
  state: State,
  scope: Scope,
  rangeNode: SyntaxNode,
  nameNode: SyntaxNode,
  name: string,
  kind: string,
  visibility: string,
  exported: boolean | undefined,
  containingOverride?: string,
): void {
  state.skipIds.add(nameNode.id);
  const containing =
    containingOverride ?? (scope.chain === "" ? undefined : scope.chain);
  const fact: DeclarationFact = {
    language: "go",
    path: state.ctx.path,
    name,
    kind,
    ...(exported === undefined ? {} : { exported }),
    visibility,
    ...(containing === undefined ? {} : { containing }),
    line: startLine(rangeNode),
    endLine: endLine(rangeNode),
    provenance: state.ctx.provenance,
  };
  state.declarations.push(fact);
  scope.bindings.set(name, {
    kind: "declaration",
    identity: identityOf(state.ctx.path, containing, name),
    name,
  });
}

function receiverTypeName(receiver: SyntaxNode | null): string | null {
  if (receiver === null) return null;
  const typeNode = receiver.namedChildren
    .find((child) => child.type === "parameter_declaration")
    ?.childForFieldName("type");
  if (typeNode === null || typeNode === undefined) return null;
  return typeNameOf(typeNode);
}

function typeNameOf(node: SyntaxNode): string | null {
  if (node.type === "type_identifier") return node.text;
  if (node.type === "pointer_type" || node.type === "generic_type") {
    const child = node.namedChildren.find(
      (item) =>
        item.type === "type_identifier" ||
        item.type === "pointer_type" ||
        item.type === "generic_type",
    );
    return child === undefined ? null : typeNameOf(child);
  }
  return null;
}

function collect(node: SyntaxNode, scope: Scope, state: State): void {
  switch (node.type) {
    case "source_file": {
      for (const child of node.namedChildren) collect(child, scope, state);
      return;
    }
    case "package_clause":
    case "import_declaration": {
      return;
    }
    case "function_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) return;
      const name = nameNode.text;
      const top = scope.kind === "module";
      const { visibility, exported } = visibilityOf(name, top);
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        name,
        "function",
        visibility,
        exported,
      );
      const childScope = createScope(
        scope,
        "function",
        joinChain(scope.chain, name),
      );
      state.scopesByNode.set(node.id, childScope);
      for (const child of node.namedChildren) {
        if (child.id === nameNode.id) continue;
        collect(child, childScope, state);
      }
      return;
    }
    case "method_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) return;
      const name = nameNode.text;
      const receiver = node.childForFieldName("receiver");
      const receiverName = receiverTypeName(receiver);
      const top = scope.kind === "module";
      const { visibility, exported } = visibilityOf(name, top);
      const containing =
        receiverName === null
          ? scope.chain === ""
            ? undefined
            : scope.chain
          : joinChain(scope.chain, receiverName);
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        name,
        "method",
        visibility,
        exported,
        containing,
      );
      // The method body has its own lexical scope, named after its receiver.
      const childScope = createScope(
        scope,
        "function",
        joinChain(containing ?? "", name),
      );
      state.scopesByNode.set(node.id, childScope);
      for (const child of node.namedChildren) {
        if (child.id === nameNode.id) continue;
        collect(child, childScope, state);
      }
      return;
    }
    case "type_declaration": {
      for (const spec of node.namedChildren) {
        if (spec.type !== "type_spec" && spec.type !== "type_alias") {
          collect(spec, scope, state);
          continue;
        }
        const nameNode = spec.childForFieldName("name");
        if (nameNode === null) continue;
        const name = nameNode.text;
        const top = scope.kind === "module";
        const { visibility, exported } = visibilityOf(name, top);
        addDeclaration(
          state,
          scope,
          spec,
          nameNode,
          name,
          "type",
          visibility,
          exported,
        );
        const containing = joinChain(scope.chain, name);
        const typeNode = spec.childForFieldName("type");
        if (typeNode?.type === "struct_type") {
          collectStructFields(typeNode, containing, state);
        } else if (typeNode?.type === "interface_type") {
          collectInterfaceMethods(typeNode, containing, state);
        } else {
          for (const child of spec.namedChildren) {
            if (child.id === nameNode.id) continue;
            collect(child, scope, state);
          }
        }
      }
      return;
    }
    case "const_declaration":
    case "var_declaration": {
      for (const spec of node.namedChildren) {
        if (spec.type !== "const_spec" && spec.type !== "var_spec") {
          collect(spec, scope, state);
          continue;
        }
        const kind = spec.type === "const_spec" ? "constant" : "variable";
        const names = spec.childrenForFieldName("name");
        const top = scope.kind === "module";
        for (const nameNode of names) {
          const name = nameNode.text;
          const { visibility, exported } = visibilityOf(name, top);
          addDeclaration(
            state,
            scope,
            spec,
            nameNode,
            name,
            kind,
            visibility,
            exported,
          );
        }
        const skip = new Set(names.map((item) => item.id));
        for (const child of spec.namedChildren) {
          if (skip.has(child.id)) continue;
          collect(child, scope, state);
        }
      }
      return;
    }
    case "short_var_declaration": {
      const left = node.childForFieldName("left");
      if (left !== null) {
        for (const id of expressionIdentifiers(left)) {
          if (id.text === "_") {
            state.skipIds.add(id.id);
            continue;
          }
          addDeclaration(
            state,
            scope,
            id,
            id,
            id.text,
            "variable",
            "local (function scope)",
            undefined,
          );
        }
      }
      const right = node.childForFieldName("right");
      if (right !== null) collect(right, scope, state);
      return;
    }
    case "parameter_declaration":
    case "variadic_parameter_declaration": {
      const names = node.childrenForFieldName("name");
      for (const nameNode of names) {
        const name = nameNode.text;
        if (name === "_") {
          state.skipIds.add(nameNode.id);
          continue;
        }
        addDeclaration(
          state,
          scope,
          nameNode,
          nameNode,
          name,
          "parameter",
          "local (function scope)",
          undefined,
        );
      }
      const skip = new Set(names.map((item) => item.id));
      for (const child of node.namedChildren) {
        if (skip.has(child.id)) continue;
        collect(child, scope, state);
      }
      return;
    }
    case "func_literal": {
      const childScope = createScope(scope, "function", scope.chain);
      state.scopesByNode.set(node.id, childScope);
      for (const child of node.namedChildren) {
        collect(child, childScope, state);
      }
      return;
    }
    default: {
      for (const child of node.namedChildren) collect(child, scope, state);
      return;
    }
  }
}

function expressionIdentifiers(
  node: SyntaxNode,
  out: SyntaxNode[] = [],
): SyntaxNode[] {
  if (node.type === "identifier") {
    out.push(node);
    return out;
  }
  for (const child of node.namedChildren) expressionIdentifiers(child, out);
  return out;
}

function collectStructFields(
  structType: SyntaxNode,
  containing: string,
  state: State,
): void {
  const list = structType.namedChildren.find(
    (child) => child.type === "field_declaration_list",
  );
  for (const field of list?.namedChildren ?? []) {
    if (field.type !== "field_declaration") continue;
    const names = field.childrenForFieldName("name");
    for (const nameNode of names) {
      const name = nameNode.text;
      state.skipIds.add(nameNode.id);
      state.declarations.push({
        language: "go",
        path: state.ctx.path,
        name,
        kind: "field",
        exported: capitalized(name),
        visibility: capitalized(name)
          ? "exported (capitalized)"
          : "unexported (capitalized)",
        containing,
        line: startLine(field),
        endLine: endLine(field),
        provenance: state.ctx.provenance,
      });
    }
  }
}

function collectInterfaceMethods(
  interfaceType: SyntaxNode,
  containing: string,
  state: State,
): void {
  for (const member of interfaceType.namedChildren) {
    if (member.type !== "method_elem" && member.type !== "method_spec")
      continue;
    const nameNode = member.childForFieldName("name");
    if (nameNode === null) continue;
    const name = nameNode.text;
    state.skipIds.add(nameNode.id);
    state.declarations.push({
      language: "go",
      path: state.ctx.path,
      name,
      kind: "method",
      exported: capitalized(name),
      visibility: capitalized(name)
        ? "exported (capitalized)"
        : "unexported (capitalized)",
      containing,
      line: startLine(member),
      endLine: endLine(member),
      provenance: state.ctx.provenance,
    });
  }
}

interface Resolution {
  resolution: ImportResolution;
  resolved?: string;
  reason?: string;
  derivedFrom?: "path";
  externalPackage?: string;
  packageName?: string;
  /** True when the resolution rests on the path-derived internal rule. */
  internal?: boolean;
}

function resolveImport(
  ctx: FileContext,
  specifier: string,
  module: GoModule | null,
): Resolution {
  if (
    module !== null &&
    (specifier === module.path || specifier.startsWith(`${module.path}/`))
  ) {
    const relative =
      specifier === module.path ? "" : specifier.slice(module.path.length + 1);
    const targetDir =
      relative === ""
        ? module.dir
        : module.dir === "."
          ? relative
          : `${module.dir}/${relative}`;
    if (!dirHasGoFiles(ctx.files, targetDir)) {
      return {
        resolution: "unresolved",
        reason: `no workspace package matches '${specifier}'`,
      };
    }
    const segments = relative.split("/").filter((part) => part !== "");
    const internalIndex = segments.indexOf("internal");
    if (internalIndex >= 0) {
      const parentPrefix = segments.slice(0, internalIndex).join("/");
      const allowedPrefix =
        parentPrefix === "" ? module.path : `${module.path}/${parentPrefix}`;
      const importerDir = dirOf(ctx.path);
      const insideModule =
        module.dir === "." ||
        importerDir === module.dir ||
        importerDir.startsWith(`${module.dir}/`);
      const importerRelative = insideModule
        ? relativeTo(importerDir, module.dir)
        : null;
      const allowed =
        insideModule &&
        (parentPrefix === "" ||
          importerRelative === parentPrefix ||
          importerRelative?.startsWith(`${parentPrefix}/`) === true);
      if (!allowed) {
        return {
          resolution: "unresolved",
          reason: `go internal rule: '${specifier}' is reachable only from packages under '${allowedPrefix}'`,
          derivedFrom: "path",
          internal: true,
        };
      }
    }
    return {
      resolution: "resolved",
      resolved: targetDir,
      derivedFrom: "path",
      packageName: packageNameInDir(ctx, targetDir) ?? undefined,
      ...(internalIndex >= 0 ? { internal: true } : {}),
    };
  }
  const first = specifier.split("/")[0];
  if (first.includes(".")) {
    return {
      resolution: "external",
      derivedFrom: "path",
      externalPackage: specifier,
    };
  }
  return { resolution: "builtin", derivedFrom: "path" };
}

function collectImports(
  root: SyntaxNode,
  scope: Scope,
  state: State,
  module: GoModule | null,
): void {
  const walk = (node: SyntaxNode): void => {
    if (node.type === "import_spec") {
      const pathNode = node.childForFieldName("path");
      const specifier = stringValue(pathNode) ?? "";
      const aliasNode = node.childForFieldName("name");
      const aliasKind = aliasNode?.type;
      const alias = aliasNode?.text ?? null;
      const resolved = resolveImport(state.ctx, specifier, module);
      let names: string[];
      let bindName: string | null;
      if (aliasKind === "blank_identifier") {
        names = ["_"];
        bindName = null;
      } else if (aliasKind === "dot") {
        names = ["."];
        bindName = null;
      } else if (alias !== null) {
        names = [alias];
        bindName = alias;
      } else {
        const plain =
          resolved.packageName ??
          (() => {
            const parts = specifier.split("/");
            return parts[parts.length - 1];
          })();
        names = [plain];
        bindName = plain;
      }
      const aliases =
        bindName !== null && aliasKind === "package_identifier"
          ? { [bindName]: specifier }
          : undefined;
      state.imports.push({
        language: "go",
        path: state.ctx.path,
        specifier,
        resolution: resolved.resolution,
        ...(resolved.resolved === undefined
          ? {}
          : { resolved: resolved.resolved }),
        ...(resolved.reason === undefined ? {} : { reason: resolved.reason }),
        ...(resolved.derivedFrom === undefined
          ? {}
          : { derivedFrom: resolved.derivedFrom }),
        names,
        ...(aliases === undefined ? {} : { aliases }),
        kind: "static",
        line: startLine(node),
        provenance: resolved.internal
          ? state.ctx.provenanceFor("E3")
          : state.ctx.provenance,
      });
      if (resolved.externalPackage !== undefined) {
        state.packages.push({
          language: "go",
          name: resolved.externalPackage,
          kind: "package",
          external: true,
          derivedFrom: "path",
          provenance: state.ctx.provenanceFor("E3"),
        });
      }
      if (bindName !== null) {
        scope.bindings.set(bindName, {
          kind: "import",
          identity: `${state.ctx.path}#import:${bindName}`,
          name: bindName,
        });
      }
      return;
    }
    for (const child of node.namedChildren) walk(child);
  };
  walk(root);
}

function recordUsage(state: State, node: SyntaxNode, scope: Scope): void {
  if (state.skipIds.has(node.id)) return;
  const parent = node.parent;
  if (
    parent !== null &&
    parent.type === "literal_element" &&
    parent.parent?.type === "keyed_element" &&
    parent.parent.childForFieldName("key")?.id === parent.id
  ) {
    return;
  }
  const name = node.text;
  const containing = scope.chain === "" ? undefined : scope.chain;
  const binding = lookup(scope, name);
  if (binding?.kind === "declaration") {
    state.usages.add({
      language: "go",
      path: state.ctx.path,
      symbol: name,
      resolution: "resolved",
      resolved: binding.identity,
      ...(containing === undefined ? {} : { containing }),
      line: startLine(node),
      provenance: state.ctx.provenance,
    });
    return;
  }
  state.usages.add({
    language: "go",
    path: state.ctx.path,
    symbol: name,
    resolution: "unresolved",
    reason:
      binding?.kind === "import"
        ? "cross-file binding not proven"
        : "no local declaration",
    ...(containing === undefined ? {} : { containing }),
    line: startLine(node),
    provenance: state.ctx.provenance,
  });
}

function collectUsages(node: SyntaxNode, scope: Scope, state: State): void {
  const current = state.scopesByNode.get(node.id) ?? scope;
  switch (node.type) {
    case "package_clause":
    case "import_declaration": {
      return;
    }
    case "identifier":
    case "type_identifier": {
      recordUsage(state, node, current);
      return;
    }
    case "field_identifier": {
      if (state.skipIds.has(node.id)) return;
      const parent = node.parent;
      if (
        parent !== null &&
        parent.type === "selector_expression" &&
        parent.childForFieldName("field")?.id === node.id
      ) {
        state.usages.add({
          language: "go",
          path: state.ctx.path,
          symbol: node.text,
          resolution: "unresolved",
          reason: "selector binding not proven",
          ...(current.chain === "" ? {} : { containing: current.chain }),
          line: startLine(node),
          provenance: state.ctx.provenance,
        });
      }
      return;
    }
    default: {
      for (const child of node.namedChildren) {
        collectUsages(child, current, state);
      }
      return;
    }
  }
}

function filePackageName(root: SyntaxNode): string {
  const clause = root.namedChildren.find(
    (child) => child.type === "package_clause",
  );
  const identifier = clause?.namedChildren.find(
    (child) => child.type === "package_identifier",
  );
  return identifier?.text ?? "";
}

/** Extract the exact-syntax and path-derived facts for one Go file. */
export function extractGo(root: SyntaxNode, ctx: FileContext): ExtractedFile {
  const state: State = {
    ctx,
    declarations: [],
    imports: [],
    usages: new UsageCollector(),
    packages: [],
    gaps: [],
    skipIds: new Set(),
    scopesByNode: new Map(),
  };
  const packageName = filePackageName(root);
  const sourceDir = dirOf(ctx.path);
  const module = findGoModule(ctx, sourceDir);
  const moduleScope = createScope(null, "module", "");
  state.scopesByNode.set(root.id, moduleScope);
  collect(root, moduleScope, state);
  collectImports(root, moduleScope, state, module);
  collectUsages(root, moduleScope, state);

  const relativeDir =
    module === null ? sourceDir : relativeTo(sourceDir, module.dir);
  const segments = relativeDir.split("/").filter((part) => part !== "");
  const packagePath =
    module === null
      ? packageName
      : relativeDir === "." || relativeDir === ""
        ? module.path
        : `${module.path}/${relativeDir}`;
  state.packages.push({
    language: "go",
    name: packagePath,
    path: sourceDir,
    kind: segments.includes("internal") ? "internal-package" : "package",
    derivedFrom: "path",
    provenance: ctx.provenanceFor("E3"),
  });

  return {
    declarations: state.declarations,
    imports: state.imports,
    usages: state.usages,
    packages: state.packages,
    gaps: state.gaps,
    packageName,
  };
}
