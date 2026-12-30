/**
 * The native TypeScript semantic facts adapter: one in-process TypeScript 5.x
 * program per analyzed workspace, with the checker resolving imports, exports
 * and identifier references. Every fact carries the adapter's producer, tier
 * and version, and coverage and gaps are reported as facts.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import type {
  Coverage,
  FactSetPart,
  FileFact,
  GapFact,
  PackageFact,
  Provenance,
} from "../../fact.js";
import type { FactAdapter } from "../index.js";
import type { Workspace } from "../../workspace.js";
import {
  extractFileFacts,
  type ExtractionContext,
  type ImportClassification,
} from "./extract.js";
import {
  ts,
  TYPESCRIPT_LANGUAGE,
  TYPESCRIPT_RUNTIME,
  typescriptProvenance,
} from "./runtime.js";

export {
  TYPESCRIPT_LANGUAGE,
  TYPESCRIPT_RUNTIME,
  typescriptProvenance,
} from "./runtime.js";

/** Options the native adapter accepts. */
export interface TypeScriptAdapterOptions {
  /** Maximum usage records kept per file before sampling. */
  maxUsagesPerFile?: number;
}

const TS_FILE = /\.(?:[cm]?ts|tsx)$/i;
const WALK_SKIP_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);
const DEFAULT_MAX_USAGES_PER_FILE = 1000;
const MODULE_NOT_FOUND_CODES = new Set([2307, 2792, 7016]);

function relPathOf(root: string, fileName: string): string {
  return relative(root, fileName).split(sep).join("/");
}

function walkTsFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (WALK_SKIP_DIRS.has(name)) continue;
      const full = join(dir, name);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      if (stat.isDirectory()) walk(full, rel);
      else if (stat.isFile() && TS_FILE.test(name)) out.push(rel);
    }
  };
  walk(root, "");
  return out;
}

function defaultCompilerOptions(): ts.CompilerOptions {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: false,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    types: [],
  };
}

interface ProgramSetup {
  program: ts.Program;
  options: ts.CompilerOptions;
  roots: string[];
}

function createProgramFor(root: string): ProgramSetup {
  const configPath = join(root, "tsconfig.json");
  if (existsSync(configPath)) {
    try {
      const read = ts.readConfigFile(configPath, ts.sys.readFile);
      if (read.error === undefined && read.config !== undefined) {
        const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, root);
        const roots = parsed.fileNames.filter((fileName) => {
          const rel = relPathOf(root, fileName);
          return (
            !rel.startsWith("..") &&
            !rel.split("/").includes("node_modules") &&
            TS_FILE.test(fileName)
          );
        });
        const options: ts.CompilerOptions = {
          ...parsed.options,
          noEmit: true,
          declaration: false,
          declarationMap: false,
          sourceMap: false,
          composite: false,
          incremental: false,
          skipLibCheck: true,
        };
        return {
          program: ts.createProgram(roots, options),
          options,
          roots,
        };
      }
    } catch {
      // A config the pinned TypeScript cannot read falls back to a file walk.
    }
  }
  const roots = walkTsFiles(root).map((rel) => join(root, rel));
  const options = defaultCompilerOptions();
  return { program: ts.createProgram(roots, options), options, roots };
}

const BARE_BUILTINS = new Set<string>();
const PREFIXED_BUILTINS = new Set<string>();
for (const name of builtinModules) {
  if (name.startsWith("node:"))
    PREFIXED_BUILTINS.add(name.slice("node:".length));
  else BARE_BUILTINS.add(name);
}

/** The canonical `node:<name>` of a built-in specifier, or undefined. */
function builtinNameOf(specifier: string): string | undefined {
  if (specifier.startsWith("node:")) {
    const bare = specifier.slice("node:".length);
    return BARE_BUILTINS.has(bare) || PREFIXED_BUILTINS.has(bare)
      ? `node:${bare}`
      : undefined;
  }
  return BARE_BUILTINS.has(specifier) ? `node:${specifier}` : undefined;
}

function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@") && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

function classifySpecifier(
  specifier: string,
  sourceFile: ts.SourceFile,
  options: ts.CompilerOptions,
  root: string,
  targetPaths: Set<string>,
): ImportClassification {
  const builtin = builtinNameOf(specifier);
  if (builtin !== undefined) {
    return { resolution: "builtin", resolved: builtin };
  }
  let resolvedFile: string | undefined;
  try {
    resolvedFile = ts.resolveModuleName(
      specifier,
      sourceFile.fileName,
      options,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
  } catch {
    resolvedFile = undefined;
  }
  const relativeSpecifier =
    specifier.startsWith(".") || specifier.startsWith("/");
  if (resolvedFile !== undefined) {
    const rel = relPathOf(root, resolvedFile);
    const inside =
      !rel.startsWith("..") && !rel.split("/").includes("node_modules");
    if (inside && targetPaths.has(rel)) {
      return { resolution: "resolved", resolved: rel };
    }
    if (inside && TS_FILE.test(resolvedFile)) {
      return { resolution: "resolved", resolved: rel };
    }
    if (!relativeSpecifier) {
      return { resolution: "external", packageName: packageNameOf(specifier) };
    }
    return {
      resolution: "unresolved",
      reason: inside
        ? `resolved to '${rel}', which is not a target TypeScript file`
        : `resolved outside the analyzed workspace: '${specifier}'`,
    };
  }
  if (relativeSpecifier) {
    return {
      resolution: "unresolved",
      reason: `cannot resolve '${specifier}' from '${relPathOf(root, sourceFile.fileName)}'`,
    };
  }
  return { resolution: "external", packageName: packageNameOf(specifier) };
}

function looksGenerated(path: string, text: string): boolean {
  if (/\.generated\.[cm]?tsx?$/.test(path)) return true;
  return /@generated|Code generated|DO NOT EDIT/i.test(text.slice(0, 1000));
}

interface ExternalSource {
  files: number;
  sample?: string;
}

/** The package a file inside `node_modules` belongs to, when it is one. */
function nodeModulesPackage(fileName: string): string | undefined {
  const normalized = fileName.split(sep).join("/");
  const marker = "node_modules/";
  const index = normalized.lastIndexOf(marker);
  if (index < 0) return undefined;
  const rest = normalized.slice(index + marker.length);
  const parts = rest.split("/");
  if (parts.length < 2) return undefined;
  if (parts[0].startsWith("@")) {
    return parts.length >= 3 ? `${parts[0]}/${parts[1]}` : undefined;
  }
  return parts[0];
}

function externalSourceFiles(
  program: ts.Program,
  root: string,
  targetPaths: Set<string>,
): Map<string, ExternalSource> {
  const out = new Map<string, ExternalSource>();
  for (const sourceFile of program.getSourceFiles()) {
    if (program.isSourceFileDefaultLibrary(sourceFile)) continue;
    if (targetPaths.has(relPathOf(root, sourceFile.fileName))) continue;
    const name = nodeModulesPackage(sourceFile.fileName);
    if (name === undefined) continue;
    const entry = out.get(name) ?? { files: 0 };
    entry.files += 1;
    if (entry.sample === undefined) {
      const rel = relPathOf(root, sourceFile.fileName);
      entry.sample = rel.startsWith("..") ? sourceFile.fileName : rel;
    }
    out.set(name, entry);
  }
  return out;
}

function emptyPart(): FactSetPart {
  return {
    languages: [],
    files: [],
    declarations: [],
    imports: [],
    usages: [],
    packages: [],
    gaps: [],
  };
}

/**
 * Build the native TypeScript semantic adapter.
 *
 * It runs the pinned TypeScript 5.x runtime in-process at the `E1` tier,
 * independent of the target repository's own compiler version.
 */
export function typescriptAdapter(
  options: TypeScriptAdapterOptions = {},
): FactAdapter {
  const maxUsages = options.maxUsagesPerFile ?? DEFAULT_MAX_USAGES_PER_FILE;
  return {
    language: TYPESCRIPT_LANGUAGE,
    tier: "E1",
    producer: TYPESCRIPT_RUNTIME.producer,
    version: TYPESCRIPT_RUNTIME.version,
    extract(workspace: Workspace): FactSetPart {
      for (const language of workspace.languages ?? []) {
        if (language !== TYPESCRIPT_LANGUAGE) {
          throw new Error(
            `typescript adapter cannot extract language '${language}'`,
          );
        }
      }
      const root = resolve(workspace.root);
      const provenance: Provenance = typescriptProvenance();
      const {
        program,
        options: compilerOptions,
        roots,
      } = createProgramFor(root);
      const targetSources = new Map<string, ts.SourceFile>();
      for (const fileName of roots) {
        const rel = relPathOf(root, fileName);
        if (targetSources.has(rel)) continue;
        const sourceFile =
          program.getSourceFile(fileName) ??
          program
            .getSourceFiles()
            .find((candidate) => relPathOf(root, candidate.fileName) === rel);
        if (sourceFile !== undefined) targetSources.set(rel, sourceFile);
      }
      const targetPaths = new Set(targetSources.keys());
      const paths = [...targetPaths].sort();
      const part = emptyPart();
      const resolver = program.getTypeChecker();
      const coverageGaps: GapFact[] = [];
      const allGaps: GapFact[] = [];
      const filesOut: FileFact[] = [];
      const externalImports = new Set<string>();
      let filesAnalyzed = 0;

      for (const path of paths) {
        const sourceFile = targetSources.get(path);
        const fileGaps: GapFact[] = [];
        if (sourceFile === undefined) {
          const gap: GapFact = {
            language: TYPESCRIPT_LANGUAGE,
            kind: "unreadable-file",
            path,
            detail: `file ${path} was listed for analysis but not loaded by the program`,
            provenance,
          };
          fileGaps.push(gap);
          coverageGaps.push(gap);
          allGaps.push(gap);
          filesOut.push({
            path,
            language: TYPESCRIPT_LANGUAGE,
            complete: false,
            gaps: fileGaps,
            provenance,
          });
          continue;
        }

        const syntaxDiagnostics = program.getSyntacticDiagnostics(sourceFile);
        if (syntaxDiagnostics.length > 0) {
          const first = syntaxDiagnostics[0];
          const position = sourceFile.getLineAndCharacterOfPosition(
            first.start ?? 0,
          );
          const gap: GapFact = {
            language: TYPESCRIPT_LANGUAGE,
            kind: "parse-error",
            path,
            detail: `${path} failed to parse at ${position.line + 1}:${position.character + 1}: ${ts.flattenDiagnosticMessageText(first.messageText, " ")} (${syntaxDiagnostics.length} syntax problem${syntaxDiagnostics.length === 1 ? "" : "s"}, typescript@${TYPESCRIPT_RUNTIME.version})`,
            provenance,
          };
          fileGaps.push(gap);
          coverageGaps.push(gap);
          allGaps.push(gap);
        }

        const ctx: ExtractionContext = {
          root,
          path,
          sourceFile,
          program,
          checker: resolver,
          compilerOptions,
          targetPaths,
          provenance,
          classify(specifier, from): ImportClassification {
            return classifySpecifier(
              specifier,
              from,
              compilerOptions,
              root,
              targetPaths,
            );
          },
          relPath(fileName: string): string {
            return relPathOf(root, fileName);
          },
        };

        const extracted = extractFileFacts(ctx, maxUsages);
        part.declarations!.push(...extracted.declarations);
        part.imports!.push(...extracted.imports);
        part.usages!.push(...extracted.usages);
        if (extracted.sampled !== undefined) {
          const gap: GapFact = {
            language: TYPESCRIPT_LANGUAGE,
            kind: "usage-sampled",
            path,
            detail: `${path} usage evidence sampled: kept ${extracted.sampled.kept} of ${extracted.sampled.total} aggregated records`,
            provenance,
          };
          fileGaps.push(gap);
          allGaps.push(gap);
        }
        for (const imported of extracted.imports) {
          if (imported.resolution === "external") {
            externalImports.add(packageNameOf(imported.specifier));
          }
        }

        let unresolvedImports = 0;
        for (const imported of extracted.imports) {
          if (imported.resolution !== "unresolved") continue;
          unresolvedImports += 1;
          const gap: GapFact = {
            language: TYPESCRIPT_LANGUAGE,
            kind: "unresolved-import",
            path,
            detail: `${path}: import '${imported.specifier}' stayed unresolved (${imported.reason ?? "no reason recorded"})`,
            provenance,
          };
          fileGaps.push(gap);
          coverageGaps.push(gap);
          allGaps.push(gap);
        }

        const semanticDiagnostics = program.getSemanticDiagnostics(sourceFile);
        for (const diagnostic of semanticDiagnostics) {
          if (MODULE_NOT_FOUND_CODES.has(diagnostic.code)) continue;
          const position = sourceFile.getLineAndCharacterOfPosition(
            diagnostic.start ?? 0,
          );
          const gap: GapFact = {
            language: TYPESCRIPT_LANGUAGE,
            kind: "type-error",
            path,
            detail: `${path}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
            provenance,
          };
          fileGaps.push(gap);
          allGaps.push(gap);
        }

        const complete =
          syntaxDiagnostics.length === 0 && unresolvedImports === 0;
        if (complete) filesAnalyzed += 1;
        filesOut.push({
          path,
          language: TYPESCRIPT_LANGUAGE,
          complete,
          ...(looksGenerated(path, sourceFile.text) ? { generated: true } : {}),
          gaps: fileGaps,
          provenance,
        });
      }

      const externalSources = externalSourceFiles(program, root, targetPaths);
      const packagePaths = new Map<string, string>();
      for (const name of externalImports) {
        if (!packagePaths.has(name))
          packagePaths.set(name, `node_modules/${name}`);
      }
      for (const [name] of externalSources) {
        packagePaths.set(name, `node_modules/${name}`);
      }
      const packagesOut: PackageFact[] = [...packagePaths.entries()]
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([name, path]) => ({
          language: TYPESCRIPT_LANGUAGE,
          name,
          path,
          kind: "package",
          external: true,
          provenance,
        }));
      for (const name of [...externalSources.keys()].sort((a, b) =>
        a.localeCompare(b, "en"),
      )) {
        const source = externalSources.get(name)!;
        allGaps.push({
          language: TYPESCRIPT_LANGUAGE,
          kind: "external-source",
          detail: `skipped ${source.files} external source file${source.files === 1 ? "" : "s"} from package '${name}'${source.sample === undefined ? "" : ` (e.g. ${source.sample})`}; not extracted as target declarations`,
          provenance,
        });
      }

      const coverage: Coverage = {
        language: TYPESCRIPT_LANGUAGE,
        complete: filesAnalyzed === paths.length,
        filesSeen: paths.length,
        filesAnalyzed,
        gaps: coverageGaps,
        provenance,
      };

      return {
        languages: [coverage],
        files: filesOut,
        declarations: part.declarations,
        imports: part.imports,
        usages: part.usages,
        packages: packagesOut,
        gaps: allGaps,
      };
    },
  };
}
