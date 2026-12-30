/**
 * The TypeScript syntax extractor: exact declarations, ranges, containing
 * scopes, visibility with its rule (or an explicit unknown for CommonJS
 * exports), raw imports and aliases, path-rule import resolution, dynamic
 * imports, and local-scope usage resolution. No cross-file symbol binding is
 * ever proven by name.
 */

import { posix } from "node:path";
import type { Node as SyntaxNode } from "web-tree-sitter";
import type {
  DeclarationFact,
  ImportFact,
  ImportResolution,
  PackageFact,
  UsageFact,
} from "../../fact.js";
import type { ExtractedFile, FileContext, Scope } from "./shared.js";
import {
  createScope,
  endLine,
  identityOf,
  joinChain,
  lookup,
  normalizePath,
  packageNameOf,
  startLine,
  UsageCollector,
} from "./shared.js";

const BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "http2",
  "https",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);

const EXTENSION_CANDIDATES = [
  "",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  "/index.ts",
  "/index.tsx",
];

interface State {
  ctx: FileContext;
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageCollector;
  packages: PackageFact[];
  skipIds: Set<number>;
  scopesByNode: Map<number, Scope>;
}

interface Resolution {
  resolution: ImportResolution;
  resolved?: string;
  reason?: string;
  derivedFrom?: "path";
  externalPackage?: string;
}

function resolveSpecifier(ctx: FileContext, specifier: string): Resolution {
  if (specifier.startsWith(".")) {
    const base = normalizePath(posix.join(posix.dirname(ctx.path), specifier));
    for (const suffix of EXTENSION_CANDIDATES) {
      const candidate = normalizePath(`${base}${suffix}`);
      if (ctx.files.has(candidate)) {
        return {
          resolution: "resolved",
          resolved: candidate,
          derivedFrom: "path",
        };
      }
    }
    return {
      resolution: "unresolved",
      reason: `no workspace file matches '${specifier}' from '${ctx.path}'`,
    };
  }
  const bare = specifier.startsWith("node:")
    ? specifier.slice("node:".length)
    : specifier;
  if (
    specifier.startsWith("node:") ||
    BUILTINS.has(bare) ||
    BUILTINS.has(bare.split("/")[0])
  ) {
    return { resolution: "builtin", derivedFrom: "path" };
  }
  return {
    resolution: "external",
    derivedFrom: "path",
    externalPackage: packageNameOf(specifier),
  };
}

function stringValue(node: SyntaxNode | null): string | null {
  if (node === null || node.type !== "string") return null;
  const fragment = node.namedChildren.find(
    (child) => child.type === "string_fragment",
  );
  return fragment === undefined ? node.text.slice(1, -1) : fragment.text;
}

function hasCommonjsExport(node: SyntaxNode): boolean {
  if (node.type === "assignment_expression") {
    const left = node.childForFieldName("left")?.text ?? "";
    if (
      left === "module.exports" ||
      left.startsWith("module.exports.") ||
      left === "exports" ||
      left.startsWith("exports.")
    ) {
      return true;
    }
  }
  return node.namedChildren.some((child) => hasCommonjsExport(child));
}

function patternIdentifiers(
  node: SyntaxNode,
  out: SyntaxNode[] = [],
): SyntaxNode[] {
  if (
    node.type === "identifier" ||
    node.type === "shorthand_property_identifier_pattern"
  ) {
    out.push(node);
    return out;
  }
  if (node.type === "assignment_pattern") {
    const left = node.childForFieldName("left") ?? node.namedChildren[0];
    if (left !== undefined) patternIdentifiers(left, out);
    return out;
  }
  if (node.type === "pair_pattern") {
    const value = node.childForFieldName("value") ?? node.namedChildren[1];
    if (value !== undefined) patternIdentifiers(value, out);
    return out;
  }
  for (const child of node.namedChildren) patternIdentifiers(child, out);
  return out;
}

function memberVisibility(
  node: SyntaxNode,
  nameNode: SyntaxNode | null,
): string {
  if (nameNode?.type === "private_property_identifier") {
    return "private (hash)";
  }
  const modifier = node.namedChildren.find(
    (child) => child.type === "accessibility_modifier",
  );
  if (modifier?.text === "private") return "private (keyword)";
  if (modifier?.text === "protected") return "protected (keyword)";
  if (modifier?.text === "public") return "public (keyword)";
  return "public (default)";
}

function topLevelVisibility(
  node: SyntaxNode,
  commonjs: boolean,
): { visibility: string; exported?: boolean } {
  const parent = node.parent;
  if (parent?.type === "export_statement") {
    const isDefault = parent.children.some((child) => child.type === "default");
    return isDefault
      ? { visibility: "exported (export default)", exported: true }
      : { visibility: "exported (export keyword)", exported: true };
  }
  if (commonjs) {
    return { visibility: "unknown (commonjs export)", exported: undefined };
  }
  return { visibility: "unexported (no export)", exported: false };
}

function declarationName(node: SyntaxNode): string {
  const raw = node.text;
  return raw.startsWith("#") ? raw.slice(1) : raw;
}

function addDeclaration(
  state: State,
  scope: Scope,
  node: SyntaxNode,
  nameNode: SyntaxNode,
  name: string,
  kind: string,
  visibility: string,
  exported: boolean | undefined,
): void {
  const containing = scope.chain === "" ? undefined : scope.chain;
  state.skipIds.add(nameNode.id);
  const fact: DeclarationFact = {
    language: "typescript",
    path: state.ctx.path,
    name,
    kind,
    ...(exported === undefined ? {} : { exported }),
    visibility,
    ...(containing === undefined ? {} : { containing }),
    line: startLine(node),
    endLine: endLine(node),
    provenance: state.ctx.provenance,
  };
  state.declarations.push(fact);
  scope.bindings.set(name, {
    kind: "declaration",
    identity: identityOf(state.ctx.path, containing, name),
    name,
  });
}

function addImportBinding(state: State, scope: Scope, node: SyntaxNode): void {
  state.skipIds.add(node.id);
  scope.bindings.set(node.text, {
    kind: "import",
    identity: `${state.ctx.path}#import:${node.text}`,
    name: node.text,
  });
}

function bindImportClause(node: SyntaxNode, scope: Scope, state: State): void {
  const clause = node.namedChildren.find(
    (child) => child.type === "import_clause",
  );
  if (clause === undefined) return;
  for (const child of clause.namedChildren) {
    if (child.type === "identifier") {
      addImportBinding(state, scope, child);
    } else if (child.type === "namespace_import") {
      const local = child.namedChildren.find(
        (item) => item.type === "identifier",
      );
      if (local !== undefined) addImportBinding(state, scope, local);
    } else if (child.type === "named_imports") {
      for (const spec of child.namedChildren) {
        if (spec.type !== "import_specifier") continue;
        const imported = spec.childForFieldName("name");
        const alias = spec.childForFieldName("alias");
        if (imported !== null) state.skipIds.add(imported.id);
        if (alias !== null) state.skipIds.add(alias.id);
        const local = alias ?? imported;
        if (local !== null) addImportBinding(state, scope, local);
      }
    }
  }
}

function collect(
  node: SyntaxNode,
  scope: Scope,
  state: State,
  commonjs: boolean,
): void {
  switch (node.type) {
    case "import_statement": {
      bindImportClause(node, scope, state);
      return;
    }
    case "export_statement": {
      const declaration = node.childForFieldName("declaration");
      if (declaration !== null) {
        collect(declaration, scope, state, commonjs);
      }
      return;
    }
    case "function_declaration":
    case "generator_function_declaration": {
      const nameNode = node.childForFieldName("name");
      const name = declarationName(nameNode ?? node);
      if (nameNode === null) {
        collectChildren(node, scope, state, commonjs, new Set());
        return;
      }
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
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
      collectChildren(
        node,
        childScope,
        state,
        commonjs,
        new Set([nameNode.id]),
      );
      return;
    }
    case "class_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) {
        collectChildren(node, scope, state, commonjs, new Set());
        return;
      }
      const name = nameNode.text;
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        name,
        "class",
        visibility,
        exported,
      );
      const childScope = createScope(
        scope,
        "class",
        joinChain(scope.chain, name),
      );
      state.scopesByNode.set(node.id, childScope);
      collectChildren(
        node,
        childScope,
        state,
        commonjs,
        new Set([nameNode.id]),
      );
      return;
    }
    case "class": {
      const nameNode = node.childForFieldName("name");
      const name = nameNode?.text ?? "";
      const childScope = createScope(
        scope,
        "class",
        name === "" ? scope.chain : joinChain(scope.chain, name),
      );
      state.scopesByNode.set(node.id, childScope);
      collectChildren(
        node,
        childScope,
        state,
        commonjs,
        new Set(nameNode === null ? [] : [nameNode.id]),
      );
      return;
    }
    case "interface_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) return;
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        nameNode.text,
        "interface",
        visibility,
        exported,
      );
      collectChildren(node, scope, state, commonjs, new Set([nameNode.id]));
      return;
    }
    case "type_alias_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) return;
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        nameNode.text,
        "type",
        visibility,
        exported,
      );
      collectChildren(node, scope, state, commonjs, new Set([nameNode.id]));
      return;
    }
    case "enum_declaration": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) return;
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        nameNode.text,
        "enum",
        visibility,
        exported,
      );
      collectChildren(node, scope, state, commonjs, new Set([nameNode.id]));
      return;
    }
    case "lexical_declaration":
    case "variable_declaration": {
      const isTop = scope.kind === "module";
      const { visibility, exported } = isTop
        ? topLevelVisibility(node, commonjs)
        : { visibility: "local (function scope)", exported: undefined };
      for (const declarator of node.namedChildren) {
        if (declarator.type !== "variable_declarator") continue;
        const nameNode = declarator.childForFieldName("name");
        const value = declarator.childForFieldName("value");
        const kind =
          value !== null &&
          [
            "arrow_function",
            "function_expression",
            "function",
            "generator_function",
          ].includes(value.type)
            ? "function"
            : "variable";
        const skipped = new Set<number>();
        if (nameNode !== null) {
          for (const id of patternIdentifiers(nameNode)) {
            addDeclaration(
              state,
              scope,
              declarator,
              id,
              id.text,
              kind,
              visibility,
              exported,
            );
            skipped.add(id.id);
          }
        }
        for (const child of declarator.namedChildren) {
          if (skipped.has(child.id)) continue;
          if (child.id === nameNode?.id) continue;
          collect(child, scope, state, commonjs);
        }
      }
      return;
    }
    case "required_parameter":
    case "optional_parameter": {
      const pattern =
        node.childForFieldName("pattern") ??
        node.namedChildren.find((child) =>
          [
            "identifier",
            "object_pattern",
            "array_pattern",
            "rest_pattern",
            "assignment_pattern",
          ].includes(child.type),
        ) ??
        null;
      if (pattern !== null) {
        for (const id of patternIdentifiers(pattern)) {
          addDeclaration(
            state,
            scope,
            node,
            id,
            id.text,
            "parameter",
            "local (function scope)",
            undefined,
          );
        }
      }
      for (const child of node.namedChildren) {
        if (child.id === pattern?.id) continue;
        collect(child, scope, state, commonjs);
      }
      return;
    }
    case "method_definition": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) {
        collectChildren(node, scope, state, commonjs, new Set());
        return;
      }
      const name = declarationName(nameNode);
      const visibility = memberVisibility(node, nameNode);
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        name,
        "method",
        visibility,
        undefined,
      );
      const childScope = createScope(
        scope,
        "function",
        joinChain(scope.chain, name),
      );
      state.scopesByNode.set(node.id, childScope);
      collectChildren(
        node,
        childScope,
        state,
        commonjs,
        new Set([nameNode.id]),
      );
      return;
    }
    case "public_field_definition":
    case "field_definition": {
      const nameNode = node.childForFieldName("name");
      if (nameNode === null) {
        collectChildren(node, scope, state, commonjs, new Set());
        return;
      }
      const name = declarationName(nameNode);
      const visibility = memberVisibility(node, nameNode);
      addDeclaration(
        state,
        scope,
        node,
        nameNode,
        name,
        "field",
        visibility,
        undefined,
      );
      collectChildren(node, scope, state, commonjs, new Set([nameNode.id]));
      return;
    }
    case "arrow_function":
    case "function_expression":
    case "function":
    case "generator_function": {
      const nameNode = node.childForFieldName("name");
      const childScope = createScope(scope, "function", scope.chain);
      state.scopesByNode.set(node.id, childScope);
      collectChildren(
        node,
        childScope,
        state,
        commonjs,
        new Set(nameNode === null ? [] : [nameNode.id]),
      );
      return;
    }
    default: {
      collectChildren(node, scope, state, commonjs, new Set());
      return;
    }
  }
}

function collectChildren(
  node: SyntaxNode,
  scope: Scope,
  state: State,
  commonjs: boolean,
  skip: Set<number>,
): void {
  for (const child of node.namedChildren) {
    if (skip.has(child.id)) continue;
    collect(child, scope, state, commonjs);
  }
}

function importNamesFromClause(node: SyntaxNode): {
  names: string[];
  aliases: Record<string, string>;
} {
  const names: string[] = [];
  const aliases: Record<string, string> = {};
  const clause = node.namedChildren.find(
    (child) => child.type === "import_clause",
  );
  for (const child of clause?.namedChildren ?? []) {
    if (child.type === "identifier") {
      names.push("default");
      aliases[child.text] = "default";
    } else if (child.type === "namespace_import") {
      const local = child.namedChildren.find(
        (item) => item.type === "identifier",
      );
      if (local !== undefined) {
        names.push("*");
        aliases[local.text] = "*";
      }
    } else if (child.type === "named_imports") {
      for (const spec of child.namedChildren) {
        if (spec.type !== "import_specifier") continue;
        const imported = spec.childForFieldName("name")?.text;
        const alias = spec.childForFieldName("alias")?.text;
        if (imported === undefined) continue;
        names.push(imported);
        if (alias !== undefined && alias !== imported)
          aliases[alias] = imported;
      }
    }
  }
  return { names, aliases };
}

function pushImport(
  state: State,
  fact: Omit<
    ImportFact,
    "language" | "path" | "provenance" | "derivedFrom" | "resolution"
  >,
  resolved: Resolution,
): void {
  const record: ImportFact = {
    language: "typescript",
    path: state.ctx.path,
    ...fact,
    resolution: resolved.resolution,
    ...(resolved.resolved === undefined ? {} : { resolved: resolved.resolved }),
    ...(resolved.reason === undefined ? {} : { reason: resolved.reason }),
    ...(resolved.derivedFrom === undefined
      ? {}
      : { derivedFrom: resolved.derivedFrom }),
    provenance: state.ctx.provenance,
  };
  state.imports.push(record);
  if (resolved.externalPackage !== undefined) {
    state.packages.push({
      language: "typescript",
      name: resolved.externalPackage,
      kind: "package",
      external: true,
      derivedFrom: "path",
      provenance: state.ctx.provenanceFor("E3"),
    });
  }
}

function collectImports(node: SyntaxNode, state: State): void {
  switch (node.type) {
    case "import_statement": {
      const source = node.childForFieldName("source");
      const specifier = stringValue(source) ?? "";
      const { names, aliases } = importNamesFromClause(node);
      pushImport(
        state,
        {
          specifier,
          names: names.length > 0 ? names : undefined,
          ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
          kind: "static",
          line: startLine(node),
        },
        resolveSpecifier(state.ctx, specifier),
      );
      return;
    }
    case "export_statement": {
      const source = node.childForFieldName("source");
      const exportClause = node.namedChildren.find(
        (child) => child.type === "export_clause",
      );
      if (source === null) {
        if (exportClause !== undefined) {
          for (const spec of exportClause.namedChildren) {
            if (spec.type !== "export_specifier") continue;
            const alias = spec.childForFieldName("alias");
            if (alias !== null) state.skipIds.add(alias.id);
          }
        }
        for (const child of node.namedChildren) collectImports(child, state);
        return;
      }
      const specifier = stringValue(source) ?? "";
      const names: string[] = [];
      const aliases: Record<string, string> = {};
      if (exportClause !== undefined) {
        for (const spec of exportClause.namedChildren) {
          if (spec.type !== "export_specifier") continue;
          const imported = spec.childForFieldName("name");
          const alias = spec.childForFieldName("alias");
          if (imported !== null) {
            state.skipIds.add(imported.id);
            names.push(imported.text);
          }
          if (alias !== null) {
            state.skipIds.add(alias.id);
            if (imported !== null && alias.text !== imported.text) {
              aliases[alias.text] = imported.text;
            }
          }
        }
      } else {
        const namespaceExport = node.namedChildren.find(
          (child) => child.type === "namespace_export",
        );
        const namespaceId = namespaceExport?.namedChildren.find(
          (child) => child.type === "identifier",
        );
        names.push("*");
        if (namespaceId !== undefined) {
          state.skipIds.add(namespaceId.id);
          aliases[namespaceId.text] = "*";
        }
      }
      pushImport(
        state,
        {
          specifier,
          names,
          ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
          kind: "reexport",
          line: startLine(node),
        },
        resolveSpecifier(state.ctx, specifier),
      );
      for (const child of node.namedChildren) collectImports(child, state);
      return;
    }
    case "call_expression": {
      handleCall(node, state);
      for (const child of node.namedChildren) collectImports(child, state);
      return;
    }
    default: {
      for (const child of node.namedChildren) collectImports(child, state);
      return;
    }
  }
}

function handleCall(node: SyntaxNode, state: State): void {
  const fn = node.childForFieldName("function");
  if (fn === null) return;
  const args = node.childForFieldName("arguments");
  const first = args?.namedChildren[0];
  if (fn.type === "import") {
    if (first === undefined) {
      pushImport(
        state,
        {
          specifier: "",
          names: ["*"],
          kind: "dynamic",
          reason: "non-literal dynamic import",
          line: startLine(node),
        },
        { resolution: "unresolved" },
      );
      return;
    }
    if (first.type === "string") {
      const specifier = stringValue(first) ?? "";
      pushImport(
        state,
        { specifier, names: ["*"], kind: "dynamic", line: startLine(node) },
        resolveSpecifier(state.ctx, specifier),
      );
      return;
    }
    pushImport(
      state,
      {
        specifier: first.text,
        names: ["*"],
        kind: "dynamic",
        reason: "non-literal dynamic import",
        line: startLine(node),
      },
      { resolution: "unresolved" },
    );
    return;
  }
  if (fn.type === "identifier" && fn.text === "require") {
    state.skipIds.add(fn.id);
    if (first === undefined) return;
    if (first.type === "string") {
      const specifier = stringValue(first) ?? "";
      pushImport(
        state,
        { specifier, kind: "static", line: startLine(node) },
        resolveSpecifier(state.ctx, specifier),
      );
      return;
    }
    pushImport(
      state,
      {
        specifier: first.text,
        kind: "static",
        reason: "non-literal require",
        line: startLine(node),
      },
      { resolution: "unresolved" },
    );
  }
}

function recordUsage(
  state: State,
  node: SyntaxNode,
  scope: Scope,
  reason: string,
): void {
  const name = node.text;
  const containing = scope.chain === "" ? undefined : scope.chain;
  const binding = lookup(scope, name);
  let fact: UsageFact;
  if (binding?.kind === "declaration") {
    fact = {
      language: "typescript",
      path: state.ctx.path,
      symbol: name,
      resolution: "resolved",
      resolved: binding.identity,
      ...(containing === undefined ? {} : { containing }),
      line: startLine(node),
      provenance: state.ctx.provenance,
    };
  } else if (binding?.kind === "import") {
    fact = {
      language: "typescript",
      path: state.ctx.path,
      symbol: name,
      resolution: "unresolved",
      reason: "cross-file binding not proven",
      ...(containing === undefined ? {} : { containing }),
      line: startLine(node),
      provenance: state.ctx.provenance,
    };
  } else {
    fact = {
      language: "typescript",
      path: state.ctx.path,
      symbol: name,
      resolution: "unresolved",
      reason,
      ...(containing === undefined ? {} : { containing }),
      line: startLine(node),
      provenance: state.ctx.provenance,
    };
  }
  state.usages.add(fact);
}

function collectUsages(node: SyntaxNode, scope: Scope, state: State): void {
  const scoped = state.scopesByNode.get(node.id);
  const current = scoped ?? scope;
  switch (node.type) {
    case "identifier":
    case "type_identifier":
    case "shorthand_property_identifier": {
      if (state.skipIds.has(node.id)) return;
      recordUsage(state, node, current, "no local declaration");
      return;
    }
    case "property_identifier": {
      if (state.skipIds.has(node.id)) return;
      const parent = node.parent;
      if (
        parent !== null &&
        parent.type === "member_expression" &&
        parent.childForFieldName("property")?.id === node.id
      ) {
        state.usages.add({
          language: "typescript",
          path: state.ctx.path,
          symbol: node.text,
          resolution: "unresolved",
          reason: "member access not resolved by name",
          ...(current.chain === "" ? {} : { containing: current.chain }),
          line: startLine(node),
          provenance: state.ctx.provenance,
        });
      }
      return;
    }
    case "import_statement":
    case "export_statement": {
      // Import and export specifiers are bound or skipped already; nested
      // declarations still need their usages walked.
      for (const child of node.namedChildren) {
        collectUsages(child, current, state);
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

/** Extract the exact-syntax facts for one parsed TypeScript file. */
export function extractTypescript(
  root: SyntaxNode,
  ctx: FileContext,
): ExtractedFile {
  const state: State = {
    ctx,
    declarations: [],
    imports: [],
    usages: new UsageCollector(),
    packages: [],
    skipIds: new Set(),
    scopesByNode: new Map(),
  };
  const commonjs = hasCommonjsExport(root);
  const moduleScope = createScope(null, "module", "");
  state.scopesByNode.set(root.id, moduleScope);
  collect(root, moduleScope, state, commonjs);
  collectImports(root, state);
  collectUsages(root, moduleScope, state);
  return {
    declarations: state.declarations,
    imports: state.imports,
    usages: state.usages,
    packages: state.packages,
    gaps: [],
  };
}
