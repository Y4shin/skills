/**
 * Fact-provider test doubles: the synthetic Go native-adapter double that
 * proves provider selection and provenance without claiming real analysis, a
 * language-agnostic fallback double, and small adapters used to drive the
 * clean-HEAD extraction path deterministically.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { FactSetPart, Provenance, Tier } from "../../src/arch/fact.js";
import type { FactAdapter } from "../../src/arch/providers/index.js";
import type { Workspace } from "../../src/arch/workspace.js";

export const GO_DOUBLE_PRODUCER = "go-native-test-double";
export const GO_DOUBLE_VERSION = "0.1.0-double";

/** Every file under a workspace root, as POSIX paths relative to the root. */
export function listWorkspaceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (name === ".git") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(root, path).split("\\").join("/"));
    }
  };
  walk(root);
  return out.sort();
}

export function goDoubleProvenance(): Provenance {
  return {
    producer: GO_DOUBLE_PRODUCER,
    tier: "E1",
    version: GO_DOUBLE_VERSION,
    synthetic: true,
  };
}

/**
 * A synthetic Go native adapter. It supplies a fixed known-answer Go fact
 * shape labelled synthetic everywhere, so provider selection and provenance
 * can be tested without a real native adapter and without any chance of the
 * facts reading as real analysis.
 */
export function goAdapterDouble(): FactAdapter {
  const provenance = goDoubleProvenance();
  return {
    language: "go",
    tier: "E1",
    producer: GO_DOUBLE_PRODUCER,
    version: GO_DOUBLE_VERSION,
    synthetic: true,
    extract(_workspace: Workspace): FactSetPart {
      return {
        languages: [
          {
            language: "go",
            complete: true,
            filesSeen: 1,
            filesAnalyzed: 1,
            gaps: [],
            provenance,
          },
        ],
        files: [
          {
            path: "main.go",
            language: "go",
            complete: true,
            gaps: [],
            provenance,
          },
        ],
        declarations: [
          {
            language: "go",
            path: "main.go",
            name: "main",
            kind: "function",
            exported: false,
            visibility: "unexported",
            line: 5,
            provenance,
          },
        ],
        imports: [
          {
            language: "go",
            path: "main.go",
            specifier: "fmt",
            resolution: "builtin",
            line: 3,
            provenance,
          },
        ],
        usages: [
          {
            language: "go",
            path: "main.go",
            symbol: "Println",
            resolution: "resolved",
            resolved: "fmt#Println",
            containing: "main",
            line: 6,
            provenance,
          },
        ],
        packages: [
          {
            language: "go",
            name: "main",
            path: ".",
            kind: "package",
            provenance,
          },
        ],
        gaps: [],
      };
    },
  };
}

/** A synthetic adapter that forgets to stamp its records, proving the pipeline labels them. */
export function sloppySyntheticAdapter(): FactAdapter {
  const provenance: Provenance = {
    producer: "sloppy-test-double",
    tier: "E1",
    version: "0.1.0",
    synthetic: true,
  };
  const unstamped: Provenance = {
    producer: "sloppy-test-double",
    tier: "E1",
    version: "0.1.0",
  };
  return {
    language: "rust",
    tier: "E1",
    producer: "sloppy-test-double",
    version: "0.1.0",
    synthetic: true,
    extract(): FactSetPart {
      return {
        languages: [
          {
            language: "rust",
            complete: true,
            filesSeen: 1,
            filesAnalyzed: 1,
            gaps: [],
            provenance: unstamped,
          },
        ],
        files: [
          {
            path: "src/main.rs",
            language: "rust",
            complete: true,
            gaps: [],
            provenance: unstamped,
          },
        ],
        declarations: [
          {
            language: "rust",
            path: "src/main.rs",
            name: "main",
            kind: "function",
            line: 1,
            provenance: unstamped,
          },
        ],
        imports: [],
        usages: [],
        packages: [],
        gaps: [],
      };
    },
  };
}

/** A language-agnostic fallback double that reports one coverage per requested language. */
export function fakeFallbackAdapter(
  producer = "fallback-test-double",
  tier: Tier = "E2",
): FactAdapter {
  const provenance: Provenance = { producer, tier, version: "1.0.0" };
  return {
    language: "*",
    tier,
    producer,
    version: "1.0.0",
    extract(workspace: Workspace): FactSetPart {
      const languages = workspace.languages ?? [];
      return {
        languages: languages.map((language) => ({
          language,
          complete: true,
          filesSeen: 1,
          filesAnalyzed: 1,
          gaps: [],
          provenance,
        })),
        files: languages.map((language) => ({
          path: `src/fixture.${language}`,
          language,
          complete: true,
          gaps: [],
          provenance,
        })),
        packages: languages.map((language) => ({
          language,
          name: `pkg-${language}`,
          path: `src/fixture.${language}`,
          kind: "module",
          provenance,
        })),
      };
    },
  };
}

/**
 * A deterministic adapter for one language that reads the workspace's text
 * files, so clean and dirty analyses can be compared byte for byte.
 */
export function workspaceReadingAdapter(
  language = "typescript",
  extensions: string[] = [".ts"],
): FactAdapter {
  const provenance: Provenance = {
    producer: "reading-test-adapter",
    tier: "E1",
    version: "1.0.0",
  };
  return {
    language,
    tier: "E1",
    producer: "reading-test-adapter",
    version: "1.0.0",
    extract(workspace: Workspace): FactSetPart {
      const paths = listWorkspaceFiles(workspace.root).filter((path) =>
        extensions.some((extension) => path.endsWith(extension)),
      );
      const files = paths.map((path) => ({
        path,
        language,
        complete: true,
        gaps: [],
        provenance,
      }));
      const declarations = paths.map((path) => ({
        language,
        path,
        name: readFileSync(join(workspace.root, path), "utf-8")
          .split("\n")[0]
          .trim(),
        kind: "module",
        line: 1,
        provenance,
      }));
      return {
        languages: [
          {
            language,
            complete: true,
            filesSeen: files.length,
            filesAnalyzed: files.length,
            gaps: [],
            provenance,
          },
        ],
        files,
        declarations,
        imports: [],
        usages: [],
        packages: [],
        gaps: [],
      };
    },
  };
}
