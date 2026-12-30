/**
 * The Python syntax extractor: exact declarations, ranges, containing scopes,
 * `__all__` and underscore visibility rules (or an explicit unknown for a
 * dynamic `__all__`), raw imports and aliases, relative and workspace module
 * resolution, path-derived E3 module and package paths, star-import unknown
 * extent, and local-scope usage resolution. No cross-file symbol binding or
 * attribute target is ever invented by name.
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

type ExportState =
  | { mode: "none" }
  | { mode: "literal"; names: Set<string> }
  | { mode: "dynamic" };

interface State {
  ctx: FileContext;
  exportState: ExportState;
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageCollector;
  packages: PackageFact[];
  gaps: GapFact[];
  skipIds: Set<number>;
  scopesByNode: Map<number, Scope>;
  starImport: boolean;
}

function dirOf(path: string): string {
  const dir = posix.dirname(path);
  return dir === "" ? "." : dir;
}

function isDunder(name: string): boolean {
  return name.length > 4 && name.startsWith("__") && name.endsWith("__");
}

function moduleVisibility(
  name: string,
  exportState: ExportState,
): { visibility: string; exported?: boolean } {
  if (exportState.mode === "dynamic") {
    return { visibility: "unknown (dynamic __all__)", exported: undefined };
  }
  if (exportState.mode === "literal") {
    return exportState.names.has(name)
      ? { visibility: "exported (__all__)", exported: true }
      : { visibility: "unexported (__all__)", exported: false };
  }
  if (isDunder(name)) {
    return { visibility: "dunder (dunder convention)", exported: false };
  }
  if (name.startsWith("_")) {
    return { visibility: "private (underscore convention)", exported: false };
  }
  return { visibility: "public (underscore convention)", exported: true };
}

function classMemberVisibility(name: string): {
  visibility: string;
  exported?: boolean;
} {
  if (isDunder(name)) {
    return { visibility: "dunder (dunder convention)", exported: undefined };
  }
  if (name.startsWith("__")) {
    return { visibility: "private (name-mangled)", exported: undefined };
  }
  if (name.startsWith("_")) {
    return {
      visibility: "private (underscore convention)",
      exported: undefined,
    };
  }
  return { visibility: "public (underscore convention)", exported: undefined };
}

function visibilityFor(
  name: string,
  scope: Scope,
  exportState: ExportState,
): { visibility: string; exported?: boolean } {
  if (scope.kind === "module") return moduleVisibility(name, exportState);
  if (scope.kind === "class") return classMemberVisibility(name);
  return { visibility: "local (function scope)", exported: undefined };
}

function stringContent(node: SyntaxNode): string | null {
  if (node.type !== "string") return null;
  const content = node.namedChildren.find(
    (child) => child.type === "string_content",
  );
  if (content !== undefined) return content.text;
  return node.text.replace(/^[rubfRUBF]*['"]{1,3}|['"]{1,3}$/g, "");
}

function literalStrings(node: SyntaxNode | null): string[] | null {
  if (node === null) return null;
  if (!["list", "tuple", "set"].includes(node.type)) return null;
  const out: string[] = [];
  for (const child of node.namedChildren) {
    if (child.type === "comment") continue;
    const text = stringContent(child);
    if (text === null) return null;
    out.push(text);
  }
  return out;
}

function analyzeExportState(root: SyntaxNode): ExportState {
  let literalNames: string[] | null = null;
  let dynamic = false;
  const walk = (node: SyntaxNode): void => {
    if (node.type === "assignment") {
      const left = node.childForFieldName("left");
      if (left?.type === "identifier" && left.text === "__all__") {
        const right = node.childForFieldName("right");
        const names = literalStrings(right);
        if (names === null) dynamic = true;
        else literalNames = names;
        return;
      }
    }
    if (node.type === "identifier" && node.text === "__all__") {
      const parent = node.parent;
      const isAssignmentLeft =
        (parent?.type === "assignment" ||
          parent?.type === "augmented_assignment") &&
        parent.childForFieldName("left")?.id === node.id;
      if (!isAssignmentLeft) dynamic = true;
      else if (parent?.type === "augmented_assignment") dynamic = true;
      return;
    }
    for (const child of node.namedChildren) walk(child);
  };
  walk(root);
  if (dynamic) return { mode: "dynamic" };
  if (literalNames !== null) {
    return { mode: "literal", names: new Set(literalNames) };
  }
  return { mode: "none" };
}

function addDeclaration(
  state: State,
  scope: Scope,
  rangeNode: SyntaxNode,
  nameNode: SyntaxNode,
  name: string,
  kind: string,
  containing: string | undefined,
): void {
  const { visibility, exported } = visibilityFor(
    name,
    scope,
    state.exportState,
  );
  state.skipIds.add(nameNode.id);
  state.declarations.push({
    language: "python",
    path: state.ctx.path,
    name,
    kind,
    ...(exported === undefined ? {} : { exported }),
    visibility,
    ...(containing === undefined ? {} : { containing }),
    line: startLine(rangeNode),
    endLine: endLine(rangeNode),
    provenance: state.ctx.provenance,
  });
}

function bindDeclaration(
  state: State,
  scope: Scope,
  name: string,
  containing: string | undefined,
): void {
  scope.bindings.set(name, {
    kind: "declaration",
    identity: identityOf(state.ctx.path, containing, name),
    name,
  });
}

function addNamedDeclaration(
  state: State,
  scope: Scope,
  rangeNode: SyntaxNode,
  nameNode: SyntaxNode,
  kind: string,
): void {
  const name = nameNode.text;
  const containing = scope.chain === "" ? undefined : scope.chain;
  addDeclaration(state, scope, rangeNode, nameNode, name, kind, containing);
  bindDeclaration(state, scope, name, containing);
}

function assignmentTargets(
  node: SyntaxNode | null,
  out: SyntaxNode[] = [],
): SyntaxNode[] {
  if (node === null) return out;
  switch (node.type) {
    case "identifier": {
      if (node.text !== "_") out.push(node);
      return out;
    }
    case "pattern_list":
    case "tuple_pattern":
    case "list_pattern":
    case "list":
    case "tuple": {
      for (const child of node.namedChildren) assignmentTargets(child, out);
      return out;
    }
    case "assignment": {
      assignmentTargets(node.childForFieldName("left"), out);
      return out;
    }
    default:
      return out;
  }
}

function parameterNameNode(node: SyntaxNode): SyntaxNode | null {
  if (node.type === "identifier") return node;
  const named = node.childForFieldName("name");
  if (named?.type === "identifier") return named;
  if (
    node.type === "list_splat_pattern" ||
    node.type === "dictionary_splat_pattern"
  ) {
    return (
      node.namedChildren.find((child) => child.type === "identifier") ?? null
    );
  }
  if (node.type === "typed_parameter") {
    const first = node.namedChildren[0];
    if (first?.type === "identifier") return first;
  }
  return null;
}

function collectParameters(node: SyntaxNode, scope: Scope, state: State): void {
  for (const child of node.namedChildren) {
    const nameNode = parameterNameNode(child);
    if (nameNode === null) {
      collectParameters(child, scope, state);
      continue;
    }
    addNamedDeclaration(state, scope, nameNode, nameNode, "parameter");
  }
}

function collectAssignment(node: SyntaxNode, scope: Scope, state: State): void {
  for (const target of assignmentTargets(node.childForFieldName("left"))) {
    addNamedDeclaration(state, scope, target, target, "variable");
  }
  const right = node.childForFieldName("right");
  if (right?.type === "assignment") collectAssignment(right, scope, state);
  else if (right !== null) collect(right, scope, state);
}

function collect(node: SyntaxNode, scope: Scope, state: State): void {
  switch (node.type) {
    case "module": {
      for (const child of node.namedChildren) collect(child, scope, state);
      return;
    }
    case "import_statement":
    case "import_from_statement": {
      return;
    }
    case "function_definition": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) {
        for (const child of node.namedChildren) collect(child, scope, state);
        return;
      }
      const kind = scope.kind === "class" ? "method" : "function";
      addNamedDeclaration(state, scope, node, nameNode, kind);
      const childScope = createScope(
        scope,
        "function",
        joinChain(scope.chain, nameNode.text),
      );
      state.scopesByNode.set(node.id, childScope);
      for (const child of node.namedChildren) {
        if (child.id === nameNode.id) continue;
        if (child.type === "parameters")
          collectParameters(child, childScope, state);
        else collect(child, childScope, state);
      }
      return;
    }
    case "class_definition": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) {
        for (const child of node.namedChildren) collect(child, scope, state);
        return;
      }
      addNamedDeclaration(state, scope, node, nameNode, "class");
      const childScope = createScope(
        scope,
        "class",
        joinChain(scope.chain, nameNode.text),
      );
      state.scopesByNode.set(node.id, childScope);
      for (const child of node.namedChildren) {
        if (child.id === nameNode.id) continue;
        collect(child, childScope, state);
      }
      return;
    }
    case "expression_statement": {
      for (const child of node.namedChildren) {
        if (child.type === "assignment") {
          collectAssignment(child, scope, state);
        } else {
          collect(child, scope, state);
        }
      }
      return;
    }
    case "assignment": {
      collectAssignment(node, scope, state);
      return;
    }
    case "for_statement": {
      const left = node.childForFieldName("left");
      for (const target of assignmentTargets(left)) {
        addNamedDeclaration(state, scope, target, target, "variable");
      }
      for (const child of node.namedChildren) {
        if (child.id === left?.id) continue;
        collect(child, scope, state);
      }
      return;
    }
    default: {
      for (const child of node.namedChildren) collect(child, scope, state);
      return;
    }
  }
}

interface Resolution {
  resolution: ImportResolution;
  resolved?: string;
  reason?: string;
  derivedFrom?: "path";
  externalPackage?: string;
}

function moduleFileAt(base: string, files: Set<string>): string | null {
  for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
    if (files.has(candidate)) return candidate;
  }
  return null;
}

function resolveModule(
  fromPath: string,
  specifier: string,
  files: Set<string>,
): Resolution {
  if (specifier.startsWith(".")) {
    const dots = /^\.+/.exec(specifier)?.[0] ?? ".";
    const level = dots.length;
    const rest = specifier.slice(level);
    let dir = dirOf(fromPath);
    for (let i = 1; i < level; i += 1) {
      dir = dir === "." ? "." : dirOf(dir);
    }
    const restPath = rest === "" ? "" : rest.split(".").join("/");
    const base =
      restPath === ""
        ? dir === "."
          ? ""
          : dir
        : dir === "."
          ? restPath
          : `${dir}/${restPath}`;
    const file = base === "" ? null : moduleFileAt(base, files);
    if (file === null) {
      return {
        resolution: "unresolved",
        reason: `relative module '${specifier}' not found in workspace`,
      };
    }
    return { resolution: "resolved", resolved: file, derivedFrom: "path" };
  }
  const file = moduleFileAt(specifier.split(".").join("/"), files);
  if (file !== null) {
    return { resolution: "resolved", resolved: file, derivedFrom: "path" };
  }
  return {
    resolution: "external",
    derivedFrom: "path",
    externalPackage: specifier.split(".")[0],
  };
}

function skipSubtree(node: SyntaxNode | null, state: State): void {
  if (node === null) return;
  state.skipIds.add(node.id);
  for (const child of node.namedChildren) skipSubtree(child, state);
}

function bindImport(state: State, scope: Scope, name: string): void {
  if (name === "" || name === "*") return;
  scope.bindings.set(name, {
    kind: "import",
    identity: `${state.ctx.path}#import:${name}`,
    name,
  });
}

function pushImport(
  state: State,
  fact: Omit<
    ImportFact,
    "language" | "path" | "provenance" | "derivedFrom" | "resolution"
  >,
  resolved: Resolution,
): void {
  state.imports.push({
    language: "python",
    path: state.ctx.path,
    ...fact,
    resolution: resolved.resolution,
    ...(resolved.resolved === undefined ? {} : { resolved: resolved.resolved }),
    ...(resolved.reason === undefined ? {} : { reason: resolved.reason }),
    ...(resolved.derivedFrom === undefined
      ? {}
      : { derivedFrom: resolved.derivedFrom }),
    provenance: state.ctx.provenance,
  });
  if (resolved.externalPackage !== undefined) {
    state.packages.push({
      language: "python",
      name: resolved.externalPackage,
      kind: "package",
      external: true,
      derivedFrom: "path",
      provenance: state.ctx.provenanceFor("E3"),
    });
  }
}

function collectImports(root: SyntaxNode, scope: Scope, state: State): void {
  const walk = (node: SyntaxNode): void => {
    if (node.type === "import_statement") {
      for (const nameChild of node.childrenForFieldName("name")) {
        const specifierNode =
          nameChild.type === "aliased_import"
            ? nameChild.childForFieldName("name")
            : nameChild;
        const specifier = specifierNode?.text ?? "";
        const aliasNode =
          nameChild.type === "aliased_import"
            ? nameChild.childForFieldName("alias")
            : null;
        const local = aliasNode?.text ?? specifier.split(".")[0] ?? specifier;
        const names = [local];
        const aliases =
          aliasNode === null ? undefined : { [aliasNode.text]: specifier };
        skipSubtree(nameChild, state);
        const resolved = resolveModule(
          state.ctx.path,
          specifier,
          state.ctx.files,
        );
        pushImport(
          state,
          {
            specifier,
            names,
            ...(aliases === undefined ? {} : { aliases }),
            kind: "static",
            line: startLine(node),
          },
          resolved,
        );
        bindImport(state, scope, local);
      }
      return;
    }
    if (node.type === "import_from_statement") {
      const moduleNode = node.childForFieldName("module_name");
      const specifier = moduleNode?.text ?? "";
      const names: string[] = [];
      const aliases: Record<string, string> = {};
      let star = false;
      if (
        node.namedChildren.some((child) => child.type === "wildcard_import")
      ) {
        star = true;
        names.push("*");
        state.starImport = true;
      }
      for (const nameChild of node.childrenForFieldName("name")) {
        const importedNode =
          nameChild.type === "aliased_import"
            ? nameChild.childForFieldName("name")
            : nameChild;
        const imported = importedNode?.text ?? "";
        const aliasNode =
          nameChild.type === "aliased_import"
            ? nameChild.childForFieldName("alias")
            : null;
        names.push(imported);
        if (aliasNode !== null) {
          aliases[aliasNode.text] = imported;
        }
      }
      skipSubtree(moduleNode, state);
      for (const nameChild of node.childrenForFieldName("name")) {
        skipSubtree(nameChild, state);
      }
      const resolved = resolveModule(
        state.ctx.path,
        specifier,
        state.ctx.files,
      );
      const bindingNames = node.childrenForFieldName("name").map((child) => {
        if (child.type === "aliased_import") {
          return child.childForFieldName("alias")?.text ?? "";
        }
        return child.text;
      });
      pushImport(
        state,
        {
          specifier,
          names,
          ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
          kind: "static",
          line: startLine(node),
        },
        resolved,
      );
      for (const bindingName of bindingNames) {
        bindImport(state, scope, bindingName);
      }
      if (star) {
        state.gaps.push({
          language: "python",
          kind: "star-import",
          path: state.ctx.path,
          detail: `${state.ctx.path} star import 'from ${specifier} import *' binds names of unknown extent`,
          provenance: state.ctx.provenance,
        });
      }
      return;
    }
    for (const child of node.namedChildren) walk(child);
  };
  walk(root);
}

function recordUsage(
  state: State,
  node: SyntaxNode,
  scope: Scope,
  reason: string,
): void {
  const containing = scope.chain === "" ? undefined : scope.chain;
  state.usages.add({
    language: "python",
    path: state.ctx.path,
    symbol: node.text,
    resolution: "unresolved",
    reason,
    ...(containing === undefined ? {} : { containing }),
    line: startLine(node),
    provenance: state.ctx.provenance,
  });
}

function collectUsages(node: SyntaxNode, scope: Scope, state: State): void {
  const current = state.scopesByNode.get(node.id) ?? scope;
  switch (node.type) {
    case "import_statement":
    case "import_from_statement": {
      return;
    }
    case "identifier": {
      if (state.skipIds.has(node.id)) return;
      const parent = node.parent;
      if (
        parent !== null &&
        parent.type === "attribute" &&
        parent.childForFieldName("attribute")?.id === node.id
      ) {
        recordUsage(state, node, current, "attribute binding not proven");
        return;
      }
      if (
        parent !== null &&
        parent.type === "keyword_argument" &&
        parent.childForFieldName("name")?.id === node.id
      ) {
        return;
      }
      const containing = current.chain === "" ? undefined : current.chain;
      const binding = lookup(current, node.text);
      if (binding?.kind === "declaration") {
        state.usages.add({
          language: "python",
          path: state.ctx.path,
          symbol: node.text,
          resolution: "resolved",
          resolved: binding.identity,
          ...(containing === undefined ? {} : { containing }),
          line: startLine(node),
          provenance: state.ctx.provenance,
        });
        return;
      }
      const reason =
        binding?.kind === "import"
          ? "cross-file binding not proven"
          : state.starImport
            ? "star import binds names of unknown extent"
            : "no local declaration";
      recordUsage(state, node, current, reason);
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

function dottedModulePath(path: string): string {
  const withoutExt = path.endsWith(".py") ? path.slice(0, -3) : path;
  const parts = withoutExt.split("/");
  if (parts[parts.length - 1] === "__init__") parts.pop();
  return parts.join(".");
}

/** Extract the exact-syntax and path-derived facts for one Python file. */
export function extractPython(
  root: SyntaxNode,
  ctx: FileContext,
): ExtractedFile {
  const exportState = analyzeExportState(root);
  const state: State = {
    ctx,
    exportState,
    declarations: [],
    imports: [],
    usages: new UsageCollector(),
    packages: [],
    gaps: [],
    skipIds: new Set(),
    scopesByNode: new Map(),
    starImport: false,
  };
  const moduleScope = createScope(null, "module", "");
  state.scopesByNode.set(root.id, moduleScope);
  collect(root, moduleScope, state);
  collectImports(root, moduleScope, state);
  collectUsages(root, moduleScope, state);

  const isPackage =
    ctx.path === "__init__.py" || ctx.path.endsWith("/__init__.py");
  state.packages.push({
    language: "python",
    name: dottedModulePath(ctx.path),
    path: ctx.path,
    kind: isPackage ? "package" : "module",
    derivedFrom: "path",
    provenance: ctx.provenanceFor("E3"),
  });

  return {
    declarations: state.declarations,
    imports: state.imports,
    usages: state.usages,
    packages: state.packages,
    gaps: state.gaps,
  };
}
