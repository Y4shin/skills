// THROWAWAY prototype extraction for the real-repo-fit planning task.
// Real TypeScript semantic extraction: a TypeScript 5.x program per analyzed
// commit, with the checker resolving imports and identifier references.

import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";

const require = createRequire(import.meta.url);
const TS_PATH =
  process.env.ARCH_PROTO_TS ??
  "/home/patric/.cache/skills-prototypes/deps/node_modules/typescript";
const ts = require(TS_PATH);

export const TS_VERSION = ts.version;

const rel = (root, file) => relative(root, file).split(sep).join("/");

/** Import specifier to an external package name: node:fs stays node:fs. */
function externalName(spec) {
  if (spec.startsWith("node:")) return spec;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

export function extract(repoDir) {
  const configPath = join(repoDir, "tsconfig.json");
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  if (configFile.error) throw new Error(`cannot read ${configPath}`);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, repoDir);
  const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true });
  const checker = program.getTypeChecker();
  const inScope = (file) => rel(repoDir, file).startsWith("src/");

  const files = new Map();
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    if (!inScope(sf.fileName)) continue;
    files.set(rel(repoDir, sf.fileName), { sf });
  }

  const facts = { typescript: ts.version, fileCount: files.size, files: {}, unresolved: [], parseErrors: [] };

  for (const [path, { sf }] of files) {
    const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const modSymbol = checker.getSymbolAtLocation(sf);
    const exports = modSymbol ? checker.getExportsOfModule(modSymbol).map((s) => s.getName()) : [];

    const imports = [];
    const external = new Set();
    for (const st of sf.statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st))) continue;
      const spec = st.moduleSpecifier;
      if (!spec || !ts.isStringLiteral(spec)) continue;
      const text = spec.text;
      const line = lineOf(spec);
      if (text.startsWith(".")) {
        const r = ts.resolveModuleName(text, sf.fileName, parsed.options, ts.sys);
        const resolved = r.resolvedModule?.resolvedFileName;
        if (resolved && inScope(resolved)) {
          imports.push({ spec: text, line, target: rel(repoDir, resolved) });
        } else {
          facts.unresolved.push({ file: path, spec: text, line });
        }
      } else {
        const name = externalName(text);
        external.add(name);
        imports.push({ spec: text, line, external: name });
      }
    }

    // Reference sites: identifiers whose dealiased symbol is declared in
    // another in-scope file.
    const usages = new Map();
    const visit = (node) => {
      if (ts.isIdentifier(node)) {
        const p = node.parent;
        const skip =
          p &&
          ((ts.isImportSpecifier(p) && p.name === node) ||
            (ts.isImportClause(p) && p.name === node) ||
            (ts.isExportSpecifier(p) && (p.name === node || p.propertyName === node)) ||
            (ts.isPropertyAccessExpression(p) && p.name === node) ||
            (ts.isQualifiedName(p) && p.right === node) ||
            (ts.isPropertyAssignment(p) && p.name === node) ||
            (ts.isMethodDeclaration(p) && p.name === node) ||
            (ts.isPropertyDeclaration(p) && p.name === node) ||
            (ts.isFunctionDeclaration(p) && p.name === node) ||
            (ts.isClassDeclaration(p) && p.name === node) ||
            (ts.isInterfaceDeclaration(p) && p.name === node) ||
            (ts.isTypeAliasDeclaration(p) && p.name === node) ||
            (ts.isEnumDeclaration(p) && p.name === node) ||
            (ts.isVariableDeclaration(p) && p.name === node) ||
            (ts.isParameter(p) && p.name === node) ||
            (ts.isTypeParameterDeclaration(p) && p.name === node) ||
            (ts.isModuleDeclaration(p) && p.name === node) ||
            (ts.isBindingElement(p) && (p.name === node || p.propertyName === node)));
        if (!skip) {
          let symbol = checker.getSymbolAtLocation(node);
          if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
            try {
              symbol = checker.getAliasedSymbol(symbol);
            } catch {
              /* keep the alias symbol */
            }
          }
          const decl = symbol?.declarations?.[0];
          const target = decl?.getSourceFile()?.fileName;
          if (target && inScope(target) && target !== sf.fileName) {
            const key = rel(repoDir, target);
            if (!usages.has(key)) usages.set(key, []);
            usages.get(key).push({ line: lineOf(node), symbol: node.text });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    facts.files[path] = {
      exports: exports.sort(),
      imports,
      external: [...external].sort(),
      usages: Object.fromEntries(usages),
    };
  }

  for (const d of program.getSemanticDiagnostics()) {
    if (!d.file || !inScope(d.file.fileName)) continue;
    const msg = ts.flattenDiagnosticMessageText(d.messageText, " ");
    if (/Cannot find module/.test(msg)) continue;
    facts.parseErrors.push({ file: rel(repoDir, d.file.fileName), message: msg });
  }
  return facts;
}

/**
 * File-level edges: imports plus reference sites, aggregated per pair with
 * sample evidence.
 */
export function fileEdges(facts) {
  const edges = new Map();
  const add = (from, to, kind, ref) => {
    const key = `${from}->${to}`;
    if (!edges.has(key)) edges.set(key, { from, to, count: 0, samples: [] });
    const e = edges.get(key);
    e.count += 1;
    if (e.samples.length < 3) e.samples.push({ kind, ...ref });
  };
  for (const [from, f] of Object.entries(facts.files)) {
    for (const i of f.imports) {
      if (i.target && i.target !== from) add(from, i.target, "imports", { line: i.line, symbol: i.spec });
    }
    for (const [to, uses] of Object.entries(f.usages)) {
      for (const u of uses) add(from, to, "uses", { line: u.line, symbol: u.symbol });
    }
  }
  return [...edges.values()];
}
