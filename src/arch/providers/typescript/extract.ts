/**
 * Per-file semantic extraction: declarations with export status, visibility
 * and containing scopes; imports, re-exports and dynamic imports; and usages
 * resolved through the TypeScript checker with the containing function or
 * method. Symbol resolution is cached in a single batch per file rather than
 * issuing per-symbol reference queries.
 */

import type {
  DeclarationFact,
  ImportFact,
  ImportResolution,
  Provenance,
  UsageFact,
} from "../../fact.js";
import { ts } from "./runtime.js";

/** How one import specifier resolved, plus the external package it names. */
export interface ImportClassification {
  resolution: ImportResolution;
  resolved?: string;
  reason?: string;
  packageName?: string;
}

/** One local binding introduced by an import statement. */
export interface ImportBinding {
  resolution: ImportResolution;
  specifier: string;
}

/** Everything one file's extraction reads from the adapter. */
export interface ExtractionContext {
  root: string;
  path: string;
  sourceFile: ts.SourceFile;
  program: ts.Program;
  checker: ts.TypeChecker;
  compilerOptions: ts.CompilerOptions;
  targetPaths: Set<string>;
  provenance: Provenance;
  /** Resolve one specifier relative to a source file. */
  classify(specifier: string, sourceFile: ts.SourceFile): ImportClassification;
  /** The workspace-relative POSIX path of an absolute file name. */
  relPath(fileName: string): string;
}

/** The facts one analyzed file contributes. */
export interface ExtractedFileFacts {
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageFact[];
  /** Present when aggregated usage evidence exceeded the per-file cap. */
  sampled?: { total: number; kept: number };
  /** Every local import binding, used to read external and builtin usages. */
  importBindings: Map<string, ImportBinding>;
}

/**
 * Aggregates identical usages and caps the evidence emitted per file, so raw
 * usage evidence never becomes one unbounded in-memory document.
 */
class UsageAggregator {
  private readonly records = new Map<string, UsageFact>();

  add(usage: UsageFact): void {
    const key = [
      usage.symbol,
      usage.containing ?? "",
      usage.resolution,
      usage.resolved ?? "",
      usage.reason ?? "",
    ].join("\u0000");
    const existing = this.records.get(key);
    if (existing === undefined) {
      this.records.set(key, { ...usage });
      return;
    }
    existing.count = (existing.count ?? 1) + 1;
    if (
      usage.line !== undefined &&
      (existing.line === undefined || usage.line < existing.line)
    ) {
      existing.line = usage.line;
    }
  }

  take(max: number): {
    usages: UsageFact[];
    sampled?: { total: number; kept: number };
  } {
    const all = [...this.records.values()].sort(
      (a, b) =>
        (a.line ?? 0) - (b.line ?? 0) ||
        a.symbol.localeCompare(b.symbol, "en") ||
        (a.containing ?? "").localeCompare(b.containing ?? "", "en"),
    );
    if (all.length <= max) return { usages: all };
    return {
      usages: all.slice(0, max),
      sampled: { total: all.length, kept: max },
    };
  }
}

function startLine(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function finishLine(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
}

function stripHash(name: string): string {
  return name.startsWith("#") ? name.slice(1) : name;
}

function isFunctionLikeExpression(node: ts.Node): boolean {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function isRuntimeFunction(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  );
}

/** The name a scope contributes to a qualified chain, when it has one. */
function scopeNameOf(node: ts.Node): string | undefined {
  if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
    return node.name === undefined ? undefined : stripHash(node.name.text);
  }
  if (ts.isFunctionDeclaration(node)) {
    return node.name === undefined ? undefined : node.name.text;
  }
  if (
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    const name = memberName(node.name);
    return name === undefined ? undefined : stripHash(name);
  }
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer !== undefined &&
    isFunctionLikeExpression(node.initializer)
  ) {
    return node.name.text;
  }
  if (
    ts.isPropertyDeclaration(node) &&
    node.initializer !== undefined &&
    isFunctionLikeExpression(node.initializer) &&
    (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))
  ) {
    return stripHash(node.name.text);
  }
  return undefined;
}

/** The chain of named scopes enclosing a node, outermost first. */
function enclosingScopeNames(node: ts.Node): string[] {
  const names: string[] = [];
  let current: ts.Node | undefined = node.parent;
  while (current !== undefined) {
    const name = scopeNameOf(current);
    if (name !== undefined) names.push(name);
    if (ts.isSourceFile(current)) break;
    current = current.parent;
  }
  return names.reverse();
}

function memberName(
  name: ts.PropertyName | ts.BindingName | undefined,
): string | undefined {
  if (name === undefined) return undefined;
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  return undefined;
}

function modifiersOf(node: ts.Node): readonly ts.ModifierLike[] {
  return ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : [];
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return modifiersOf(node).some((modifier) => modifier.kind === kind);
}

function hasExportModifier(node: ts.Node): boolean {
  if (hasModifier(node, ts.SyntaxKind.ExportKeyword)) return true;
  if (ts.isVariableDeclaration(node)) {
    const list = node.parent;
    const statement = list.parent;
    if (
      ts.isVariableDeclarationList(list) &&
      ts.isVariableStatement(statement)
    ) {
      return hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    }
  }
  return false;
}

function hasDefaultModifier(node: ts.Node): boolean {
  if (hasModifier(node, ts.SyntaxKind.DefaultKeyword)) return true;
  if (ts.isVariableDeclaration(node)) {
    const list = node.parent;
    const statement = list.parent;
    if (
      ts.isVariableDeclarationList(list) &&
      ts.isVariableStatement(statement)
    ) {
      return hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
    }
  }
  return false;
}

function memberVisibility(
  node: ts.Node,
  nameNode: ts.PropertyName | ts.BindingName | undefined,
): string {
  if (nameNode !== undefined && ts.isPrivateIdentifier(nameNode)) {
    return "private (hash)";
  }
  if (hasModifier(node, ts.SyntaxKind.PrivateKeyword)) {
    return "private (keyword)";
  }
  if (hasModifier(node, ts.SyntaxKind.ProtectedKeyword)) {
    return "protected (keyword)";
  }
  if (hasModifier(node, ts.SyntaxKind.PublicKeyword)) {
    return "public (keyword)";
  }
  return "public (default)";
}

function isTopLevel(node: ts.Node, sf: ts.SourceFile): boolean {
  if (node.parent === sf) return true;
  if (ts.isVariableDeclaration(node)) {
    const list = node.parent;
    const statement = list.parent;
    return (
      ts.isVariableDeclarationList(list) &&
      ts.isVariableStatement(statement) &&
      statement.parent === sf
    );
  }
  return false;
}

interface ExportInfo {
  name: string;
  isDefault: boolean;
}

function followSymbol(
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  cache: Map<ts.Symbol, ts.Symbol>,
): ts.Symbol {
  const cached = cache.get(symbol);
  if (cached !== undefined) return cached;
  let current = symbol;
  const seen = new Set<ts.Symbol>();
  for (let depth = 0; depth < 10; depth += 1) {
    if ((current.flags & ts.SymbolFlags.Alias) === 0) break;
    if (seen.has(current)) break;
    seen.add(current);
    let next: ts.Symbol;
    try {
      next = checker.getAliasedSymbol(current);
    } catch {
      break;
    }
    if (next === undefined || next === current) break;
    current = next;
  }
  cache.set(symbol, current);
  return current;
}

function exportMaps(
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  symbolCache: Map<ts.Symbol, ts.Symbol>,
): {
  bySymbol: Map<ts.Symbol, ExportInfo>;
  byDeclaration: Map<ts.Declaration, ExportInfo>;
} {
  const bySymbol = new Map<ts.Symbol, ExportInfo>();
  const byDeclaration = new Map<ts.Declaration, ExportInfo>();
  const moduleSymbol = checker.getSymbolAtLocation(sf);
  if (moduleSymbol === undefined) return { bySymbol, byDeclaration };
  let exports: ts.Symbol[] = [];
  try {
    exports = checker.getExportsOfModule(moduleSymbol);
  } catch {
    return { bySymbol, byDeclaration };
  }
  for (const exported of exports) {
    const target = followSymbol(checker, exported, symbolCache);
    const info: ExportInfo = {
      name: exported.getName(),
      isDefault: exported.getName() === "default",
    };
    bySymbol.set(target, info);
    for (const declaration of target.declarations ?? []) {
      if (declaration.getSourceFile() === sf)
        byDeclaration.set(declaration, info);
    }
    if (
      target.valueDeclaration !== undefined &&
      target.valueDeclaration.getSourceFile() === sf
    ) {
      byDeclaration.set(target.valueDeclaration, info);
    }
  }
  return { bySymbol, byDeclaration };
}

function bindingIdentifiers(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  const out: ts.Identifier[] = [];
  for (const element of name.elements) {
    if (ts.isOmittedExpression(element)) continue;
    if (ts.isBindingElement(element)) {
      out.push(...bindingIdentifiers(element.name));
    } else if (ts.isIdentifier(element)) {
      out.push(element);
    }
  }
  return out;
}

function ownNameOfDeclaration(declaration: ts.Declaration): string | undefined {
  if (
    ts.isFunctionDeclaration(declaration) ||
    ts.isClassDeclaration(declaration) ||
    ts.isInterfaceDeclaration(declaration) ||
    ts.isTypeAliasDeclaration(declaration) ||
    ts.isEnumDeclaration(declaration) ||
    ts.isModuleDeclaration(declaration)
  ) {
    return declaration.name === undefined
      ? undefined
      : stripHash(declaration.name.text);
  }
  if (ts.isConstructorDeclaration(declaration)) return "constructor";
  if (ts.isVariableDeclaration(declaration)) {
    if (ts.isIdentifier(declaration.name)) return declaration.name.text;
    return undefined;
  }
  if (ts.isBindingElement(declaration)) {
    const name = declaration.name;
    return ts.isIdentifier(name) ? name.text : undefined;
  }
  if (ts.isParameter(declaration)) {
    if (ts.isIdentifier(declaration.name)) return declaration.name.text;
    return undefined;
  }
  if (
    ts.isMethodDeclaration(declaration) ||
    ts.isPropertyDeclaration(declaration) ||
    ts.isPropertySignature(declaration) ||
    ts.isMethodSignature(declaration) ||
    ts.isGetAccessorDeclaration(declaration) ||
    ts.isSetAccessorDeclaration(declaration)
  ) {
    const name = memberName(declaration.name);
    return name === undefined ? undefined : stripHash(name);
  }
  if (ts.isEnumMember(declaration)) {
    return memberName(declaration.name);
  }
  return undefined;
}

function declarationIdentity(
  declaration: ts.Declaration,
  declarationFile: ts.SourceFile,
  ctx: ExtractionContext,
): string | undefined {
  const path = ctx.relPath(declarationFile.fileName);
  if (!ctx.targetPaths.has(path)) return undefined;
  const own = ownNameOfDeclaration(declaration);
  if (own === undefined) return undefined;
  const chain = enclosingScopeNames(declaration);
  chain.push(own);
  return `${path}#${chain.join(".")}`;
}

interface Visibility {
  visibility: string;
  exported?: boolean;
}

function declarationVisibility(
  node: ts.Node,
  nameNode: ts.Node | undefined,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  symbolCache: Map<ts.Symbol, ts.Symbol>,
  maps: ReturnType<typeof exportMaps>,
  member: boolean,
): Visibility {
  if (member) {
    return { visibility: memberVisibility(node, nameNode as ts.PropertyName) };
  }
  if (!isTopLevel(node, sf)) {
    return { visibility: "local (function scope)" };
  }
  let info: ExportInfo | undefined = maps.byDeclaration.get(
    node as ts.Declaration,
  );
  if (info === undefined && nameNode !== undefined) {
    const symbol = checker.getSymbolAtLocation(nameNode);
    if (symbol !== undefined) {
      info = maps.bySymbol.get(followSymbol(checker, symbol, symbolCache));
    }
  }
  if (info === undefined) {
    return { visibility: "unexported (no export)", exported: false };
  }
  const visibility =
    info.isDefault || hasDefaultModifier(node)
      ? "exported (export default)"
      : hasExportModifier(node)
        ? "exported (export keyword)"
        : "exported (export list)";
  return { visibility, exported: true };
}

function collectDeclarations(
  sf: ts.SourceFile,
  ctx: ExtractionContext,
  symbolCache: Map<ts.Symbol, ts.Symbol>,
): DeclarationFact[] {
  const checker = ctx.checker;
  const maps = exportMaps(sf, checker, symbolCache);
  const declarations: DeclarationFact[] = [];

  const record = (
    node: ts.Node,
    name: string,
    kind: string,
    nameNode: ts.Node | undefined,
    member: boolean,
  ): void => {
    const { visibility, exported } = declarationVisibility(
      node,
      nameNode,
      sf,
      checker,
      symbolCache,
      maps,
      member,
    );
    const chain = enclosingScopeNames(node);
    const fact: DeclarationFact = {
      language: "typescript",
      path: ctx.path,
      name,
      kind,
      ...(exported === undefined ? {} : { exported }),
      visibility,
      ...(chain.length === 0 ? {} : { containing: chain.join(".") }),
      line: startLine(sf, node),
      endLine: finishLine(sf, node),
      provenance: ctx.provenance,
    };
    declarations.push(fact);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      record(node, node.name.text, "function", node.name, false);
    } else if (ts.isClassDeclaration(node) && node.name !== undefined) {
      record(node, node.name.text, "class", node.name, false);
    } else if (ts.isInterfaceDeclaration(node)) {
      record(node, node.name.text, "interface", node.name, false);
    } else if (ts.isTypeAliasDeclaration(node)) {
      record(node, node.name.text, "type", node.name, false);
    } else if (ts.isEnumDeclaration(node)) {
      record(node, node.name.text, "enum", node.name, false);
    } else if (ts.isConstructorDeclaration(node)) {
      record(node, "constructor", "method", undefined, true);
    } else if (
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      const name = memberName(node.name);
      if (name !== undefined) {
        record(node, stripHash(name), "method", node.name, true);
      }
    } else if (ts.isPropertyDeclaration(node)) {
      const name = memberName(node.name);
      if (name !== undefined) {
        record(node, stripHash(name), "field", node.name, true);
      }
    } else if (ts.isVariableDeclaration(node)) {
      const value = node.initializer;
      const kind =
        value !== undefined && isFunctionLikeExpression(value)
          ? "function"
          : "variable";
      for (const identifier of bindingIdentifiers(node.name)) {
        record(node, identifier.text, kind, identifier, false);
      }
    } else if (
      ts.isParameter(node) &&
      node.parent !== undefined &&
      isRuntimeFunction(node.parent)
    ) {
      for (const identifier of bindingIdentifiers(node.name)) {
        record(node, identifier.text, "parameter", identifier, false);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return declarations;
}

function importClauseBindings(node: ts.ImportDeclaration): {
  names: string[];
  aliases: Record<string, string>;
  locals: string[];
} {
  const names: string[] = [];
  const aliases: Record<string, string> = {};
  const locals: string[] = [];
  const clause = node.importClause;
  if (clause === undefined) return { names, aliases, locals };
  if (clause.name !== undefined) {
    names.push("default");
    aliases[clause.name.text] = "default";
    locals.push(clause.name.text);
  }
  const bindings = clause.namedBindings;
  if (bindings !== undefined) {
    if (ts.isNamespaceImport(bindings)) {
      names.push("*");
      aliases[bindings.name.text] = "*";
      locals.push(bindings.name.text);
    } else {
      for (const spec of bindings.elements) {
        const imported = (spec.propertyName ?? spec.name).text;
        names.push(imported);
        if (spec.name.text !== imported) {
          aliases[spec.name.text] = imported;
        }
        locals.push(spec.name.text);
      }
    }
  }
  return { names, aliases, locals };
}

function exportClauseBindings(node: ts.ExportDeclaration): {
  names: string[];
  aliases: Record<string, string>;
} {
  const names: string[] = [];
  const aliases: Record<string, string> = {};
  const clause = node.exportClause;
  if (clause === undefined) {
    names.push("*");
    return { names, aliases };
  }
  if (ts.isNamespaceExport(clause)) {
    names.push("*");
    aliases[clause.name.text] = "*";
    return { names, aliases };
  }
  for (const spec of clause.elements) {
    const imported = (spec.propertyName ?? spec.name).text;
    const exported = spec.name.text;
    names.push(imported);
    if (exported !== imported) aliases[exported] = imported;
  }
  return { names, aliases };
}

function isDeclarationOrKeyName(
  node: ts.Identifier | ts.PrivateIdentifier,
): boolean {
  const parent = node.parent;
  if (parent === undefined) return false;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
    return true;
  if (ts.isImportEqualsDeclaration(parent)) return true;
  if (ts.isMetaProperty(parent)) return true;
  if (ts.isLabeledStatement(parent) && parent.label === node) return true;
  if (
    (ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) &&
    parent.label === node
  ) {
    return true;
  }
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent)) {
    return parent.name === node || parent.propertyName === node;
  }
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isTypeParameterDeclaration(parent) && parent.name === node)
    return true;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isFunctionExpression(parent) && parent.name === node) return true;
  if (ts.isClassExpression(parent) && parent.name === node) return true;
  if (
    (ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isEnumMember(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isModuleDeclaration(parent) ||
      ts.isNamedTupleMember(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  return false;
}

function extractImports(
  sf: ts.SourceFile,
  ctx: ExtractionContext,
  importBindings: Map<string, ImportBinding>,
): ImportFact[] {
  const out: ImportFact[] = [];

  const push = (
    specifier: string,
    options: {
      kind: string;
      names?: string[];
      aliases?: Record<string, string>;
      line: number;
      classification?: ImportClassification;
      reason?: string;
    },
  ): void => {
    const classification =
      options.classification ?? ctx.classify(specifier, sf);
    const resolution: ImportResolution =
      options.reason !== undefined ? "unresolved" : classification.resolution;
    const reason = options.reason ?? classification.reason;
    const fact: ImportFact = {
      language: "typescript",
      path: ctx.path,
      specifier,
      resolution,
      ...(classification.resolved === undefined || reason !== undefined
        ? {}
        : { resolved: classification.resolved }),
      ...(options.names === undefined ? {} : { names: options.names }),
      ...(options.aliases === undefined ||
      Object.keys(options.aliases).length === 0
        ? {}
        : { aliases: options.aliases }),
      kind: options.kind,
      ...(reason === undefined ? {} : { reason }),
      line: options.line,
      provenance: ctx.provenance,
    };
    out.push(fact);
  };

  const literalText = (node: ts.Node | undefined): string | undefined => {
    if (node === undefined) return undefined;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return node.text;
    }
    return undefined;
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const specifier = literalText(node.moduleSpecifier);
      if (specifier !== undefined) {
        const { names, aliases, locals } = importClauseBindings(node);
        const classification = ctx.classify(specifier, sf);
        push(specifier, {
          kind: "static",
          names: names.length > 0 ? names : undefined,
          aliases,
          line: startLine(sf, node),
          classification,
        });
        for (const local of locals) {
          importBindings.set(local, {
            resolution: classification.resolution,
            specifier,
          });
        }
      }
      return;
    }
    if (ts.isExportDeclaration(node)) {
      const specifier = literalText(node.moduleSpecifier);
      if (specifier !== undefined) {
        const { names, aliases } = exportClauseBindings(node);
        push(specifier, {
          kind: "reexport",
          names,
          aliases,
          line: startLine(sf, node),
        });
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0];
        const specifier = literalText(argument);
        if (specifier === undefined) {
          push(argument?.getText(sf) ?? "", {
            kind: "dynamic",
            names: ["*"],
            line: startLine(sf, node),
            classification: { resolution: "unresolved" },
            reason: "non-literal dynamic import",
          });
        } else {
          push(specifier, {
            kind: "dynamic",
            names: ["*"],
            line: startLine(sf, node),
          });
        }
        return;
      }
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require"
      ) {
        const argument = node.arguments[0];
        const specifier = literalText(argument);
        if (specifier === undefined) {
          if (argument !== undefined) {
            push(argument.getText(sf), {
              kind: "static",
              line: startLine(sf, node),
              classification: { resolution: "unresolved" },
              reason: "non-literal require",
            });
          }
        } else {
          push(specifier, {
            kind: "static",
            line: startLine(sf, node),
          });
        }
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function collectUsages(
  sf: ts.SourceFile,
  ctx: ExtractionContext,
  importBindings: Map<string, ImportBinding>,
  symbolCache: Map<ts.Symbol, ts.Symbol>,
  maxUsages: number,
): {
  usages: UsageFact[];
  sampled?: { total: number; kept: number };
} {
  const checker = ctx.checker;
  const usages = new UsageAggregator();

  const record = (
    node: ts.Identifier | ts.PrivateIdentifier,
    symbol: ts.Symbol | undefined,
  ): void => {
    const containingNames = enclosingScopeNames(node);
    const containing =
      containingNames.length === 0 ? undefined : containingNames.join(".");
    const symbolText = stripHash(node.text);
    const emit = (
      resolution: UsageFact["resolution"],
      fields: { resolved?: string; reason?: string },
    ): void => {
      usages.add({
        language: "typescript",
        path: ctx.path,
        symbol: symbolText,
        resolution,
        ...(fields.resolved === undefined ? {} : { resolved: fields.resolved }),
        ...(fields.reason === undefined ? {} : { reason: fields.reason }),
        ...(containing === undefined ? {} : { containing }),
        line: startLine(sf, node),
        provenance: ctx.provenance,
      });
    };

    const imported = symbol?.declarations?.find(
      (declaration) =>
        declaration.getSourceFile() === sf &&
        (ts.isImportSpecifier(declaration) ||
          ts.isImportClause(declaration) ||
          ts.isNamespaceImport(declaration)),
    );
    const binding =
      imported !== undefined
        ? importBindings.get(symbolText)
        : symbol === undefined
          ? importBindings.get(node.text)
          : undefined;

    if (
      imported !== undefined ||
      (symbol === undefined && binding !== undefined)
    ) {
      if (binding === undefined) return;
      if (binding.resolution === "unresolved") {
        emit("unresolved", {
          reason: `import from '${binding.specifier}' is unresolved`,
        });
        return;
      }
      if (
        binding.resolution === "builtin" ||
        binding.resolution === "external"
      ) {
        return;
      }
    } else if (symbol === undefined) {
      emit("unresolved", { reason: "no semantic symbol resolved" });
      return;
    }

    const resolvedSymbol =
      symbol === undefined
        ? undefined
        : followSymbol(checker, symbol, symbolCache);
    if (resolvedSymbol === undefined) {
      emit("unresolved", { reason: "no semantic symbol resolved" });
      return;
    }
    const declaration =
      resolvedSymbol.valueDeclaration ?? resolvedSymbol.declarations?.[0];
    if (declaration === undefined) {
      emit("unresolved", { reason: "no declaration resolved" });
      return;
    }
    const declarationFile = declaration.getSourceFile();
    if (ts.isSourceFile(declaration)) {
      // A namespace or module object; its members resolve individually.
      return;
    }
    const declarationPath = ctx.relPath(declarationFile.fileName);
    if (!ctx.targetPaths.has(declarationPath)) {
      // External package, default library, or out-of-workspace declaration.
      return;
    }
    const identity = declarationIdentity(declaration, declarationFile, ctx);
    if (identity === undefined) {
      emit("unresolved", {
        reason: `declaration in '${declarationPath}' has no named identity`,
      });
      return;
    }
    emit("resolved", { resolved: identity });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      if (isDeclarationOrKeyName(node)) return;
      if (
        ts.isIdentifier(node) &&
        node.text === "require" &&
        ts.isCallExpression(node.parent) &&
        node.parent.expression === node
      ) {
        return;
      }
      let symbol: ts.Symbol | undefined;
      try {
        symbol = checker.getSymbolAtLocation(node);
      } catch {
        symbol = undefined;
      }
      record(node, symbol);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return usages.take(maxUsages);
}

/** Extract the semantic facts for one source file in the target scope. */
export function extractFileFacts(
  ctx: ExtractionContext,
  maxUsages = 1000,
): ExtractedFileFacts {
  const symbolCache = new Map<ts.Symbol, ts.Symbol>();
  const declarations = collectDeclarations(ctx.sourceFile, ctx, symbolCache);
  const importBindings = new Map<string, ImportBinding>();
  const imports = extractImports(ctx.sourceFile, ctx, importBindings);
  const collected = collectUsages(
    ctx.sourceFile,
    ctx,
    importBindings,
    symbolCache,
    maxUsages,
  );
  return {
    declarations,
    imports,
    usages: collected.usages,
    ...(collected.sampled === undefined ? {} : { sampled: collected.sampled }),
    importBindings,
  };
}
