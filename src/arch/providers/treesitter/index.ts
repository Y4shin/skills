/**
 * The Tree-sitter WASM fallback adapter: one owned query layer over the WASM
 * runtime, serving the languages its pinned grammars cover. Every fact carries
 * the adapter producer, grammar provenance and evidence tier; exact syntax is
 * E2 and path-derived package and `internal/` claims are E3.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type {
  Coverage,
  FactSetPart,
  FileFact,
  GapFact,
  PackageFact,
} from "../../fact.js";
import type { FactAdapter } from "../index.js";
import type { Workspace } from "../../workspace.js";
import type { Node as SyntaxNode } from "web-tree-sitter";
import {
  grammarProvenance,
  provenanceFor,
  TREE_SITTER_GRAMMARS,
  TREE_SITTER_RUNTIME,
} from "./grammars.js";
import { parseProblems, parseSource } from "./runtime.js";
import type { ExtractedFile, FileContext } from "./shared.js";
import { extractGo } from "./go.js";
import { extractPython } from "./python.js";
import { extractTypescript } from "./typescript.js";

export {
  TREE_SITTER_GRAMMARS,
  TREE_SITTER_LANGUAGES,
  TREE_SITTER_RUNTIME,
  grammarProvenance,
  provenanceFor,
} from "./grammars.js";
export type { GrammarSpec } from "./grammars.js";

/** Options the fallback adapter accepts. */
export interface TreesitterAdapterOptions {
  /** Maximum aggregated usage records per file before sampling. */
  maxUsagesPerFile?: number;
}

type Extractor = (root: SyntaxNode, ctx: FileContext) => ExtractedFile;

const EXTRACTORS: Record<string, Extractor> = {
  go: extractGo,
  python: extractPython,
  typescript: extractTypescript,
};

const DEFAULT_MAX_USAGES_PER_FILE = 1000;

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (name === ".git") continue;
      const full = join(dir, name);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      if (stat.isDirectory()) walk(full, rel);
      else if (stat.isFile()) out.push(rel);
    }
  };
  walk(root, "");
  return out;
}

function contextFor(
  workspace: Workspace,
  language: string,
  path: string,
  text: string,
  files: Set<string>,
): FileContext {
  return {
    language,
    path,
    text,
    files,
    readFile(relPath: string): string | null {
      try {
        return readFileSync(join(workspace.root, relPath), "utf-8");
      } catch {
        return null;
      }
    },
    provenance: provenanceFor(language, "E2"),
    provenanceFor(tier) {
      return provenanceFor(language, tier);
    },
  };
}

function dedupePackages(packages: PackageFact[]): PackageFact[] {
  const seen = new Set<string>();
  const out: PackageFact[] = [];
  for (const pkg of packages) {
    const key = [
      pkg.language,
      pkg.name,
      pkg.path ?? "",
      pkg.kind ?? "",
      pkg.external === true,
    ].join("\u0000");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pkg);
  }
  return out;
}

/**
 * Build the Tree-sitter WASM fallback adapter.
 *
 * It identifies itself as the language-agnostic fallback (`language: "*"`)
 * and names the languages its pinned grammars serve.
 */
export function treesitterAdapter(
  options: TreesitterAdapterOptions = {},
): FactAdapter {
  const supported = Object.keys(EXTRACTORS).sort();
  const maxUsages = options.maxUsagesPerFile ?? DEFAULT_MAX_USAGES_PER_FILE;
  return {
    language: "*",
    languages: supported,
    tier: "E2",
    producer: TREE_SITTER_RUNTIME.producer,
    version: TREE_SITTER_RUNTIME.version,
    async extract(workspace: Workspace): Promise<FactSetPart> {
      const requested =
        workspace.languages === undefined || workspace.languages.length === 0
          ? supported
          : workspace.languages;
      const languages = [...new Set(requested)].sort();
      const allFiles = walkFiles(workspace.root);
      const fileSet = new Set(allFiles);
      const languagesOut: Coverage[] = [];
      const filesOut: FileFact[] = [];
      const declarations: FactSetPart["declarations"] = [];
      const imports: FactSetPart["imports"] = [];
      const usages: FactSetPart["usages"] = [];
      const packages: PackageFact[] = [];
      const gaps: GapFact[] = [];

      for (const language of languages) {
        const extractor = EXTRACTORS[language];
        const spec = TREE_SITTER_GRAMMARS[language];
        if (extractor === undefined || spec === undefined) {
          throw new Error(
            `no pinned tree-sitter grammar for language '${language}'`,
          );
        }
        const provenance = provenanceFor(language, "E2");
        const matched = allFiles.filter((path) =>
          spec.extensions.some((extension) => path.endsWith(extension)),
        );
        let filesAnalyzed = 0;
        const coverageGaps: GapFact[] = [];

        for (const path of matched) {
          const text = readFileSync(join(workspace.root, path), "utf-8");
          const root = await parseSource(language, text);
          const problems = parseProblems(root);
          const fileGaps: GapFact[] = [];
          if (problems.length > 0) {
            const first = problems[0];
            const grammar = grammarProvenance(language);
            const gap: GapFact = {
              language,
              kind: "parse-error",
              path,
              detail: `${path} failed to parse with ${grammar} at ${first.line}:${first.column} (${problems.length} syntax problem${problems.length === 1 ? "" : "s"})`,
              provenance,
            };
            fileGaps.push(gap);
            coverageGaps.push(gap);
            gaps.push(gap);
          } else {
            filesAnalyzed += 1;
          }

          const ctx = contextFor(workspace, language, path, text, fileSet);
          const extracted = extractor(root, ctx);
          const taken = extracted.usages.take(maxUsages);
          if (taken.sampled !== undefined) {
            const gap: GapFact = {
              language,
              kind: "usage-sampled",
              path,
              detail: `${path} usage evidence sampled: kept ${taken.sampled.kept} of ${taken.sampled.total} aggregated records`,
              provenance,
            };
            fileGaps.push(gap);
            gaps.push(gap);
          }
          filesOut.push({
            path,
            language,
            complete: problems.length === 0,
            gaps: fileGaps,
            provenance,
          });
          declarations.push(...extracted.declarations);
          imports.push(...extracted.imports);
          usages.push(...taken.usages);
          packages.push(...extracted.packages);
          gaps.push(...extracted.gaps);
        }

        languagesOut.push({
          language,
          complete: filesAnalyzed === matched.length,
          filesSeen: matched.length,
          filesAnalyzed,
          gaps: coverageGaps,
          provenance,
        });
      }

      return {
        languages: languagesOut,
        files: filesOut,
        declarations,
        imports,
        usages,
        packages: dedupePackages(packages),
        gaps,
      };
    },
  };
}
