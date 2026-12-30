/**
 * Provider selection and provenance: a native adapter is chosen where one
 * supports the language and the fallback otherwise, both selection and
 * provenance are visible, and the synthetic Go test double is labelled
 * synthetic in every result it contributes.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { GitRun } from "../src/core/git-profile.js";
import {
  extractFacts,
  selectProviders,
  type FactAdapter,
} from "../src/arch/providers/index.js";
import {
  GO_DOUBLE_PRODUCER,
  GO_DOUBLE_VERSION,
  fakeFallbackAdapter,
  goAdapterDouble,
  sloppySyntheticAdapter,
} from "./lib/fact-fakes.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-providers-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function cleanGit(commit = "abc123"): GitRun {
  return async (args) => {
    if (args.includes("rev-parse")) return `${commit}\n`;
    if (args.includes("status")) return "";
    throw new Error(`unexpected git call: ${args.join(" ")}`);
  };
}

describe("provider selection", () => {
  test("picks a native adapter where one supports the language and the fallback otherwise", () => {
    const go = goAdapterDouble();
    const fallback = fakeFallbackAdapter();

    const chosen = selectProviders(["go", "python"], {
      natives: [go],
      fallback,
    });

    expect(chosen).toHaveLength(2);
    const goChoice = chosen.find((choice) => choice.language === "go")!;
    const pyChoice = chosen.find((choice) => choice.language === "python")!;
    expect(goChoice.adapter).toBe(go);
    expect(goChoice.role).toBe("native");
    expect(goChoice.provenance).toEqual({
      producer: GO_DOUBLE_PRODUCER,
      tier: "E1",
      version: GO_DOUBLE_VERSION,
      synthetic: true,
    });
    expect(pyChoice.adapter).toBe(fallback);
    expect(pyChoice.role).toBe("fallback");
    expect(pyChoice.provenance).toEqual({
      producer: "fallback-test-double",
      tier: "E2",
      version: "1.0.0",
    });
  });

  test("a native adapter wins over the fallback for a language both can serve", () => {
    const go = goAdapterDouble();
    const fallback = fakeFallbackAdapter();
    const chosen = selectProviders(["go"], { natives: [go], fallback });
    expect(chosen).toHaveLength(1);
    expect(chosen[0].adapter).toBe(go);
    expect(chosen[0].role).toBe("native");
  });

  test("refuses a language no adapter supports", () => {
    expect(() => selectProviders(["go"], { natives: [] })).toThrow(
      /no fact provider supports language 'go'/,
    );
  });

  test("returns one choice per distinct language", () => {
    const chosen = selectProviders(["go", "go"], {
      natives: [goAdapterDouble()],
      fallback: fakeFallbackAdapter(),
    });
    expect(chosen).toHaveLength(1);
  });
});

describe("extraction provenance", () => {
  test("records the chosen providers and their provenance in the fact set", async () => {
    const repo = tempDir();
    writeFileSync(join(repo, "main.go"), "package main\n", "utf-8");

    const facts = await extractFacts(repo, {
      git: cleanGit("abc123"),
      languages: ["go", "python"],
      natives: [goAdapterDouble()],
      fallback: fakeFallbackAdapter(),
    });

    expect(facts.commit).toBe("abc123");
    expect(facts.providers).toEqual([
      {
        language: "go",
        role: "native",
        producer: GO_DOUBLE_PRODUCER,
        tier: "E1",
        version: GO_DOUBLE_VERSION,
        synthetic: true,
      },
      {
        language: "python",
        role: "fallback",
        producer: "fallback-test-double",
        tier: "E2",
        version: "1.0.0",
      },
    ]);
    expect(facts.languages.map((coverage) => coverage.language)).toEqual([
      "go",
      "python",
    ]);
    expect(facts.declarations).toHaveLength(1);
    expect(facts.declarations[0].provenance).toEqual({
      producer: GO_DOUBLE_PRODUCER,
      tier: "E1",
      version: GO_DOUBLE_VERSION,
      synthetic: true,
    });
  });

  test("labels every result the synthetic Go double contributes as synthetic", async () => {
    const repo = tempDir();
    writeFileSync(join(repo, "main.go"), "package main\n", "utf-8");

    const facts = await extractFacts(repo, {
      git: cleanGit("abc123"),
      languages: ["go"],
      natives: [goAdapterDouble()],
    });

    const records = [
      ...facts.languages,
      ...facts.files,
      ...facts.declarations,
      ...facts.imports,
      ...facts.usages,
      ...facts.packages,
      ...facts.gaps,
    ];
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(record.provenance.synthetic, `${JSON.stringify(record)}`).toBe(
        true,
      );
      expect(record.provenance.producer).toBe(GO_DOUBLE_PRODUCER);
    }
    expect(
      facts.providers.every((provider) => provider.synthetic === true),
    ).toBe(true);
  });

  test("labels synthetic facts even when the test double forgot to", async () => {
    const repo = tempDir();
    writeFileSync(join(repo, "main.rs"), "fn main() {}\n", "utf-8");

    const facts = await extractFacts(repo, {
      git: cleanGit("abc123"),
      languages: ["rust"],
      natives: [sloppySyntheticAdapter()],
    });

    const records = [
      ...facts.languages,
      ...facts.files,
      ...facts.declarations,
      ...facts.imports,
      ...facts.usages,
      ...facts.packages,
      ...facts.gaps,
    ];
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(record.provenance.synthetic, JSON.stringify(record)).toBe(true);
    }
  });

  test("defaults the languages to the ones the native adapters declare", async () => {
    const repo = tempDir();
    const natives: FactAdapter[] = [goAdapterDouble()];
    const facts = await extractFacts(repo, {
      git: cleanGit("abc123"),
      natives,
      fallback: fakeFallbackAdapter(),
    });
    expect(facts.providers.map((provider) => provider.language)).toEqual([
      "go",
    ]);
  });
});

describe("language variation stays in the adapters", () => {
  function languageAdapter(language: string): FactAdapter {
    const provenance = {
      producer: `${language}-adapter`,
      tier: "E1" as const,
      version: "1.0.0",
    };
    return {
      language,
      tier: "E1",
      producer: provenance.producer,
      version: provenance.version,
      extract() {
        return {
          languages: [
            {
              language,
              complete: true,
              filesSeen: 1,
              filesAnalyzed: 1,
              gaps: [],
              provenance,
            },
          ],
        };
      },
    };
  }

  test("selection and extraction work for any language an adapter declares", async () => {
    const natives = [languageAdapter("klingon"), languageAdapter("elvish")];
    const fallback = fakeFallbackAdapter();
    const chosen = selectProviders(["klingon", "elvish", "oracle"], {
      natives,
      fallback,
    });
    expect(chosen.find((c) => c.language === "klingon")?.role).toBe("native");
    expect(chosen.find((c) => c.language === "elvish")?.role).toBe("native");
    expect(chosen.find((c) => c.language === "oracle")?.role).toBe("fallback");

    const facts = await extractFacts(tempDir(), {
      git: cleanGit("abc123"),
      languages: ["klingon", "elvish", "oracle"],
      natives,
      fallback,
    });
    expect(facts.providers.map((provider) => provider.language)).toEqual([
      "elvish",
      "klingon",
      "oracle",
    ]);
  });

  test("the shared fact, workspace and selection modules hold no language-specific logic", () => {
    const modules = [
      "src/arch/fact.ts",
      "src/arch/workspace.ts",
      "src/arch/providers/index.ts",
    ];
    const languageSpecific =
      /typescript|javascript|python|golang|\bruby\b|\bswift\b|\bkotlin\b|\.tsx?\b|\.js\b|\.go\b|\.py\b/i;
    for (const path of modules) {
      const source = readFileSync(join(process.cwd(), path), "utf-8");
      const executable = source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
        .replace(/^\s*import\b[\s\S]*?\bfrom\s+["'][^"']+["'];?/gm, "")
        .replace(/^\s*export\b[^;\n]*\bfrom\s+["'][^"']+["'];?/gm, "");
      expect(executable, path).not.toMatch(languageSpecific);
    }
  });
});
