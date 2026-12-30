/**
 * The native TypeScript semantic facts adapter: known-answer fixtures for
 * barrels and re-exports, visibility, containing scopes, unresolved and
 * dynamic imports, same-name isolation, built-ins and external packages,
 * real-repository coverage, and aggregated usage evidence.
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  assembleFactSet,
  type DeclarationFact,
  type FactSet,
  type GapFact,
  type ImportFact,
  type PackageFact,
  type UsageFact,
} from "../src/arch/fact.js";
import type { GitRun } from "../src/core/git-profile.js";
import {
  extractFacts,
  typescriptAdapter,
} from "../src/arch/providers/index.js";
import { TYPESCRIPT_RUNTIME } from "../src/arch/providers/typescript/index.js";

const fixtures = join(process.cwd(), "tests", "fixtures", "arch-typescript");
const TS = fixtures;

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-ts-semantic-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function writeWorkspace(files: Record<string, string>): string {
  const root = tempDir();
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(root, relPath);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content, "utf-8");
  }
  return root;
}

async function factsFor(
  root: string = fixtures,
  options?: Parameters<typeof typescriptAdapter>[0],
): Promise<FactSet> {
  const adapter = typescriptAdapter(options);
  const part = await adapter.extract({
    root,
    commit: "fixture001",
    detached: false,
    languages: ["typescript"],
  });
  return assembleFactSet("fixture001", [{ providers: [], part }]);
}

function lineOf(root: string, relPath: string, text: string): number {
  const lines = readFileSync(join(root, relPath), "utf-8").split("\n");
  const index = lines.findIndex((line) => line.includes(text));
  if (index < 0) throw new Error(`'${text}' not found in ${relPath}`);
  return index + 1;
}

function braceSpan(
  root: string,
  relPath: string,
  startText: string,
): { line: number; endLine: number } {
  const lines = readFileSync(join(root, relPath), "utf-8").split("\n");
  const start = lines.findIndex((line) => line.includes(startText));
  if (start < 0) throw new Error(`'${startText}' not found in ${relPath}`);
  let depth = 0;
  let seen = false;
  let end = start;
  for (let i = start; i < lines.length; i += 1) {
    for (const ch of lines[i]) {
      if (ch === "{") {
        depth += 1;
        seen = true;
      } else if (ch === "}") {
        depth -= 1;
      }
    }
    if (seen && depth === 0) {
      end = i;
      break;
    }
  }
  return { line: start + 1, endLine: end + 1 };
}

function declaration(
  facts: FactSet,
  path: string,
  name: string,
  containing?: string,
): DeclarationFact | undefined {
  return facts.declarations.find(
    (item) =>
      item.path === path &&
      item.name === name &&
      (containing === undefined || item.containing === containing),
  );
}

function imports(
  facts: FactSet,
  path: string,
  specifier?: string,
): ImportFact[] {
  return facts.imports.filter(
    (item) =>
      item.path === path &&
      (specifier === undefined || item.specifier === specifier),
  );
}

function usage(
  facts: FactSet,
  path: string,
  symbol: string,
  containing?: string,
): UsageFact | undefined {
  return facts.usages.find(
    (item) =>
      item.path === path &&
      item.symbol === symbol &&
      (containing === undefined || item.containing === containing),
  );
}

function gapOf(
  facts: FactSet,
  path: string | undefined,
  kind: string,
): GapFact | undefined {
  return facts.gaps.find(
    (item) => (path === undefined || item.path === path) && item.kind === kind,
  );
}

function packages(facts: FactSet, name: string): PackageFact | undefined {
  return facts.packages.find((item) => item.name === name);
}

describe("typescript semantic adapter: known-answer fixtures", () => {
  test("declarations carry exact names, kinds, line ranges and export visibility", async () => {
    const facts = await factsFor();
    const helper = declaration(facts, "inner.ts", "helper");
    expect(helper).toMatchObject({
      language: "typescript",
      kind: "function",
      exported: true,
      visibility: "exported (export keyword)",
      ...braceSpan(TS, "inner.ts", "export function helper("),
    });
    expect(declaration(facts, "inner.ts", "unexported")).toMatchObject({
      kind: "function",
      exported: false,
      visibility: "unexported (no export)",
      ...braceSpan(TS, "inner.ts", "function unexported("),
    });
    expect(declaration(facts, "inner.ts", "defaultEntry")).toMatchObject({
      kind: "function",
      exported: true,
      visibility: "exported (export default)",
    });
    expect(declaration(facts, "inner.ts", "Greeter")).toMatchObject({
      kind: "class",
      exported: true,
      visibility: "exported (export keyword)",
    });
    expect(declaration(facts, "inner.ts", "answer")).toMatchObject({
      kind: "variable",
      exported: true,
      visibility: "exported (export keyword)",
      line: lineOf(TS, "inner.ts", "export const answer"),
      endLine: lineOf(TS, "inner.ts", "export const answer"),
    });
    expect(declaration(facts, "list-export.ts", "listed")).toMatchObject({
      kind: "function",
      exported: true,
      visibility: "exported (export list)",
    });
  });

  test("class members and nested declarations carry their visibility rule and containing scope", async () => {
    const facts = await factsFor();
    expect(declaration(facts, "inner.ts", "hidden", "Greeter")).toMatchObject({
      kind: "field",
      visibility: "private (keyword)",
    });
    expect(declaration(facts, "inner.ts", "mangled", "Greeter")).toMatchObject({
      kind: "field",
      visibility: "private (hash)",
    });
    expect(declaration(facts, "inner.ts", "greet", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "public (keyword)",
    });
    expect(declaration(facts, "inner.ts", "peek", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "protected (keyword)",
    });
    expect(declaration(facts, "inner.ts", "reveal", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "public (default)",
    });
    expect(declaration(facts, "scopes.ts", "Service")).toMatchObject({
      kind: "class",
    });
    expect(declaration(facts, "scopes.ts", "run", "Service")).toMatchObject({
      kind: "method",
    });
    expect(
      declaration(facts, "scopes.ts", "format", "Service.run"),
    ).toMatchObject({
      kind: "function",
      visibility: "local (function scope)",
    });
    expect(
      declaration(facts, "scopes.ts", "decorate", "Service.run"),
    ).toMatchObject({ kind: "function" });
    expect(
      declaration(facts, "scopes.ts", "inner", "Service.nested"),
    ).toMatchObject({
      kind: "function",
    });
    expect(
      declaration(facts, "scopes.ts", "text", "Service.run.format"),
    ).toMatchObject({
      kind: "parameter",
      visibility: "local (function scope)",
    });
    expect(declaration(facts, "scopes.ts", "topLevelArrow")).toMatchObject({
      kind: "function",
      exported: true,
      visibility: "exported (export keyword)",
    });
  });

  test("barrels and two-level renamed re-exports resolve semantically", async () => {
    const facts = await factsFor();
    const mid = imports(facts, "mid.ts", "./inner");
    expect(mid).toHaveLength(2);
    expect(mid[0]).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "inner.ts",
      names: ["helper", "answer"],
      aliases: { midHelper: "helper" },
    });
    expect(mid[1]).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "inner.ts",
      names: ["Greeter"],
    });
    const barrel = imports(facts, "barrel.ts", "./mid");
    expect(barrel).toHaveLength(2);
    expect(barrel[0]).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "mid.ts",
      names: ["midHelper"],
      aliases: { renamedHelper: "midHelper" },
    });
    expect(barrel[1]).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "mid.ts",
      names: ["*"],
    });
    expect(imports(facts, "consumer.ts", "./barrel")[0]).toMatchObject({
      resolution: "resolved",
      resolved: "barrel.ts",
      names: ["renamedHelper", "Greeter"],
    });
    expect(
      usage(facts, "consumer.ts", "renamedHelper", "useBarrel"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
    });
    expect(usage(facts, "consumer.ts", "Greeter", "useGreeter")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#Greeter",
    });
    expect(usage(facts, "consumer.ts", "greet", "useGreeter")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#Greeter.greet",
    });
  });

  test("nested containing methods and arrow functions carry their containing scope", async () => {
    const facts = await factsFor();
    expect(
      usage(facts, "scopes.ts", "helper", "Service.run.format"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
    });
    expect(
      usage(facts, "scopes.ts", "format", "Service.run.decorate"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#Service.run.format",
    });
    expect(usage(facts, "scopes.ts", "decorate", "Service.run")).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#Service.run.decorate",
    });
    expect(
      usage(facts, "scopes.ts", "prefix", "Service.run.decorate"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#Service.prefix",
    });
    expect(usage(facts, "scopes.ts", "format", "topLevelArrow")).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#topLevelArrow.format",
    });
    expect(
      usage(facts, "scopes.ts", "helper", "topLevelArrow.format"),
    ).toMatchObject({ resolution: "resolved", resolved: "inner.ts#helper" });
  });

  test("unresolved relative imports are recorded with a reason and a coverage gap", async () => {
    const facts = await factsFor();
    const missing = imports(facts, "missing-import.ts", "./missing")[0];
    expect(missing).toMatchObject({ resolution: "unresolved" });
    expect(missing?.reason).toMatch(/cannot resolve/);
    expect(missing?.resolved).toBeUndefined();
    const file = facts.files.find((item) => item.path === "missing-import.ts");
    expect(file?.complete).toBe(false);
    expect(
      gapOf(facts, "missing-import.ts", "unresolved-import"),
    ).toBeDefined();
    const coverage = facts.languages.find(
      (item) => item.language === "typescript",
    );
    expect(coverage?.complete).toBe(false);
    expect(coverage!.filesAnalyzed).toBeLessThan(coverage!.filesSeen);
  });

  test("literal dynamic imports resolve and non-literal ones stay unresolved", async () => {
    const facts = await factsFor();
    const dynamic = imports(facts, "dynamic.ts");
    expect(dynamic.find((item) => item.specifier === "./inner")).toMatchObject({
      kind: "dynamic",
      names: ["*"],
      resolution: "resolved",
      resolved: "inner.ts",
    });
    const nonLiteral = dynamic.find((item) => item.specifier === "variable");
    expect(nonLiteral).toMatchObject({
      kind: "dynamic",
      resolution: "unresolved",
    });
    expect(nonLiteral?.reason).toMatch(/non-literal dynamic import/);
    expect(nonLiteral?.resolved).toBeUndefined();
    const template = dynamic.find((item) =>
      item.specifier.includes("${variable}"),
    );
    expect(template).toMatchObject({
      kind: "dynamic",
      resolution: "unresolved",
    });
    expect(template?.reason).toMatch(/non-literal dynamic import/);
  });

  test("same-name fixtures produce no cross-file claim they cannot support", async () => {
    const facts = await factsFor();
    expect(
      usage(facts, "same-caller.ts", "shared", "callShared"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "same-a.ts#shared",
    });
    const property = usage(facts, "same-caller.ts", "shared", "propertyTrap");
    expect(property?.resolution).toBe("resolved");
    expect(property?.resolved).not.toContain("same-a.ts");
    expect(property?.resolved).not.toContain("same-b.ts");
    expect(usage(facts, "same-local.ts", "shared", "useLocal")).toMatchObject({
      resolution: "resolved",
      resolved: "same-local.ts#useLocal.shared",
    });
    const orphan = usage(facts, "same-orphan.ts", "shared", "orphanCall");
    expect(orphan).toMatchObject({ resolution: "unresolved" });
    expect(orphan?.resolved).toBeUndefined();
    expect(orphan?.reason).toMatch(/no semantic symbol/);
    expect(
      facts.usages.some((item) => item.resolved?.includes("same-b.ts")),
    ).toBe(false);
    expect(
      facts.usages.some(
        (item) =>
          item.path === "same-orphan.ts" && item.resolution === "resolved",
      ),
    ).toBe(false);
  });
});

describe("typescript semantic adapter: real repository, runtime and selection", () => {
  test("a run against this repository completes with zero unresolved imports and records coverage and gaps", async () => {
    const facts = await factsFor(process.cwd());
    const coverage = facts.languages.find(
      (item) => item.language === "typescript",
    );
    expect(coverage).toBeDefined();
    expect(coverage!.filesSeen).toBeGreaterThan(50);
    expect(coverage!.filesAnalyzed).toBe(coverage!.filesSeen);
    expect(coverage!.complete).toBe(true);
    expect(facts.files.length).toBeGreaterThan(50);
    expect(facts.files.every((file) => file.path.startsWith("src/"))).toBe(
      true,
    );
    expect(facts.imports.length).toBeGreaterThan(0);
    expect(
      facts.imports.filter((item) => item.resolution === "unresolved"),
    ).toEqual([]);
    expect(facts.imports.some((item) => item.resolution === "builtin")).toBe(
      true,
    );
    expect(facts.imports.some((item) => item.resolution === "external")).toBe(
      true,
    );
    expect(gapOf(facts, undefined, "parse-error")).toBeUndefined();
    expect(gapOf(facts, undefined, "unresolved-import")).toBeUndefined();
    expect(gapOf(facts, undefined, "type-error")).toBeUndefined();
    const externalGaps = facts.gaps.filter(
      (item) => item.kind === "external-source",
    );
    expect(externalGaps.length).toBeGreaterThan(0);
    expect(facts.declarations.length).toBeGreaterThan(100);
    expect(facts.usages.length).toBeGreaterThan(100);
    expect(facts.usages.some((item) => item.containing !== undefined)).toBe(
      true,
    );
    for (const record of [
      ...facts.languages,
      ...facts.files,
      ...facts.declarations,
      ...facts.imports,
      ...facts.usages,
      ...facts.packages,
      ...facts.gaps,
    ]) {
      expect(record.provenance.producer, JSON.stringify(record)).toBe(
        "typescript",
      );
      expect(record.provenance.tier).toBe("E1");
      expect(record.provenance.version).toBe(TYPESCRIPT_RUNTIME.version);
      expect(record.provenance.synthetic).toBeUndefined();
    }
  });

  test("the adapter runs on its own pinned TypeScript 5.x runtime, separate from the build compiler", () => {
    const adapter = typescriptAdapter();
    expect(adapter.language).toBe("typescript");
    expect(adapter.tier).toBe("E1");
    expect(adapter.producer).toBe("typescript");
    expect(adapter.version).toMatch(/^5\./);
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf-8"),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.dependencies.typescript5).toMatch(
      /^npm:typescript@5\.\d+\.\d+$/,
    );
    expect(pkg.devDependencies.typescript).not.toMatch(/^[\^~]?5\./);
    const installed = JSON.parse(
      readFileSync(
        join(process.cwd(), "node_modules", "typescript5", "package.json"),
        "utf-8",
      ),
    ) as { version: string };
    expect(adapter.version).toBe(installed.version);
    expect(TYPESCRIPT_RUNTIME.alias).toBe("typescript5");
  });

  test("provider selection chooses the native adapter with E1 provenance", async () => {
    const root = writeWorkspace({
      "clean.ts": "export function clean(): number {\n  return 1;\n}\n",
    });
    const git: GitRun = async (args) => {
      if (args.includes("rev-parse")) return "abc123\n";
      if (args.includes("status")) return "";
      throw new Error(`unexpected git call: ${args.join(" ")}`);
    };
    const adapter = typescriptAdapter();
    const facts = await extractFacts(root, {
      git,
      natives: [adapter],
      languages: ["typescript"],
    });
    expect(facts.commit).toBe("abc123");
    expect(facts.providers).toEqual([
      {
        language: "typescript",
        role: "native",
        producer: "typescript",
        tier: "E1",
        version: adapter.version,
      },
    ]);
    expect(facts.declarations.map((item) => item.name)).toContain("clean");
    expect(facts.languages[0]).toMatchObject({
      language: "typescript",
      complete: true,
      filesSeen: 1,
      filesAnalyzed: 1,
      gaps: [],
    });
    expect(facts.gaps).toEqual([]);

    const defaulted = await extractFacts(root, {
      git,
      natives: [adapter],
    });
    expect(defaulted.providers.map((item) => item.language)).toEqual([
      "typescript",
    ]);
  });

  test("a parse failure is a coverage gap, not an empty result", async () => {
    const root = writeWorkspace({
      "broken.ts": "export function broken( { return 1;",
      "fine.ts": "export function fine(): number {\n  return 1;\n}\n",
    });
    const facts = await factsFor(root);
    const broken = facts.files.find((file) => file.path === "broken.ts");
    expect(broken).toBeDefined();
    expect(broken?.complete).toBe(false);
    const gap = gapOf(facts, "broken.ts", "parse-error");
    expect(gap).toBeDefined();
    expect(gap?.detail).toContain("broken.ts");
    expect(gap?.detail).toContain(TYPESCRIPT_RUNTIME.version);
    expect(gap?.provenance).toMatchObject({
      producer: "typescript",
      tier: "E1",
      version: TYPESCRIPT_RUNTIME.version,
    });
    const coverage = facts.languages.find(
      (item) => item.language === "typescript",
    );
    expect(coverage).toMatchObject({ complete: false });
    expect(coverage!.filesAnalyzed).toBeLessThan(coverage!.filesSeen);
    expect(declaration(facts, "fine.ts", "fine")).toBeDefined();
  });
});

describe("typescript semantic adapter: usages and same-name isolation", () => {
  test("usages inside functions and methods carry their containing function or method", async () => {
    const facts = await factsFor();
    expect(
      usage(facts, "consumer.ts", "renamedHelper", "useBarrel"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
      line: lineOf(TS, "consumer.ts", 'return renamedHelper(" x ")'),
    });
    expect(usage(facts, "inner.ts", "helper", "Greeter.greet")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
      containing: "Greeter.greet",
    });
    expect(usage(facts, "inner.ts", "hidden", "Greeter.greet")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#Greeter.hidden",
      containing: "Greeter.greet",
    });
    expect(usage(facts, "inner.ts", "mangled", "Greeter.greet")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#Greeter.mangled",
      containing: "Greeter.greet",
    });
    expect(facts.usages.some((item) => item.symbol === "trim")).toBe(false);
    expect(
      usage(facts, "scopes.ts", "run", "Service.nested.inner"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#Service.run",
      containing: "Service.nested.inner",
    });
  });

  test("same-name files never claim a binding they cannot support", async () => {
    const facts = await factsFor();
    for (const item of facts.usages) {
      if (item.path === "same-caller.ts" || item.path === "same-local.ts") {
        expect(item.resolved, `${item.path} ${item.symbol}`).not.toContain(
          "same-b.ts",
        );
      }
      if (item.path === "same-orphan.ts") {
        expect(item.resolution, item.symbol).toBe("unresolved");
        expect(item.resolved).toBeUndefined();
      }
    }
    expect(
      facts.usages.filter((item) => item.resolved?.includes("same-b.ts")),
    ).toEqual([]);
    const property = usage(facts, "same-caller.ts", "shared", "propertyTrap");
    expect(property?.resolved).toBe("same-caller.ts#propertyTrap.shared");
  });
});

describe("typescript semantic adapter: aggregated and sampled usage evidence", () => {
  test("identical usages inside one containing scope are aggregated with a count and earliest line", async () => {
    const facts = await factsFor();
    const manyOne = usage(facts, "repeated.ts", "helper", "manyOne");
    expect(manyOne).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
      count: 3,
      line: lineOf(TS, "repeated.ts", 'helper("a")'),
    });
    const manyTwo = usage(facts, "repeated.ts", "helper", "manyTwo");
    expect(manyTwo).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
      count: 2,
      line: lineOf(TS, "repeated.ts", 'helper("d")'),
    });
    expect(
      facts.usages.filter(
        (item) => item.path === "repeated.ts" && item.symbol === "helper",
      ),
    ).toHaveLength(2);
  });

  test("usage evidence is sampled per file with a recorded gap", async () => {
    const lines = Array.from(
      { length: 12 },
      (_, i) => `export function f${i}(): number {\n  return target;\n}`,
    );
    const root = writeWorkspace({
      "main.ts": ["function target(): number { return 1; }", ...lines].join(
        "\n",
      ),
    });
    const facts = await factsFor(root, { maxUsagesPerFile: 4 });
    const records = facts.usages.filter((item) => item.path === "main.ts");
    expect(records).toHaveLength(4);
    expect(records.every((item) => item.symbol === "target")).toBe(true);
    const gap = gapOf(facts, "main.ts", "usage-sampled");
    expect(gap).toBeDefined();
    expect(gap?.detail).toMatch(/kept 4 of 12/);
    expect(gap?.provenance).toMatchObject({
      producer: "typescript",
      tier: "E1",
      version: TYPESCRIPT_RUNTIME.version,
    });
    expect(facts.files.find((file) => file.path === "main.ts")?.gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "usage-sampled" }),
      ]),
    );
    expect(facts.languages[0]).toMatchObject({
      filesSeen: 1,
      filesAnalyzed: 1,
      complete: true,
    });
  });
});

describe("typescript semantic adapter: builtins and external packages", () => {
  test("built-in imports are normalized and never counted unresolved", async () => {
    const facts = await factsFor();
    const fs = imports(facts, "imports.ts", "node:fs")[0];
    expect(fs).toMatchObject({ resolution: "builtin", resolved: "node:fs" });
    const promises = imports(facts, "imports.ts", "fs/promises")[0];
    expect(promises).toMatchObject({
      resolution: "builtin",
      resolved: "node:fs/promises",
    });
    const path = imports(facts, "imports.ts", "path")[0];
    expect(path).toMatchObject({
      resolution: "builtin",
      resolved: "node:path",
    });
    expect(
      imports(facts, "imports.ts").filter(
        (item) => item.resolution === "unresolved",
      ),
    ).toEqual([]);
    expect(packages(facts, "node:fs")).toBeUndefined();
    expect(packages(facts, "path")).toBeUndefined();

    const root = writeWorkspace({
      "main.ts": [
        'import "node:fs";',
        'import "path";',
        "export const marker = 1;",
      ].join("\n"),
    });
    const clean = await factsFor(root);
    const bySpecifier = new Map(
      imports(clean, "main.ts").map((item) => [item.specifier, item]),
    );
    expect(bySpecifier.get("node:fs")).toMatchObject({
      resolution: "builtin",
      resolved: "node:fs",
    });
    expect(bySpecifier.get("path")).toMatchObject({
      resolution: "builtin",
      resolved: "node:path",
    });
    expect(clean.languages[0]).toMatchObject({
      language: "typescript",
      complete: true,
      filesSeen: 1,
      filesAnalyzed: 1,
    });
    expect(clean.gaps).toEqual([]);
  });

  test("external imports are recorded as external packages, never unresolved", async () => {
    const facts = await factsFor();
    const yaml = imports(facts, "imports.ts", "yaml")[0];
    expect(yaml).toMatchObject({ resolution: "external" });
    expect(yaml?.resolved).toBeUndefined();
    expect(packages(facts, "yaml")).toMatchObject({
      language: "typescript",
      external: true,
      provenance: { producer: "typescript", tier: "E1" },
    });
    expect(
      facts.usages.some(
        (item) => item.path === "imports.ts" && item.symbol === "yaml",
      ),
    ).toBe(false);
    expect(usage(facts, "imports.ts", "renamed", "useAll")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
    });
    expect(usage(facts, "imports.ts", "helper", "useAll")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#helper",
    });
    expect(usage(facts, "imports.ts", "defaultEntry", "useAll")).toMatchObject({
      resolution: "resolved",
      resolved: "inner.ts#defaultEntry",
    });
  });

  test("external package sources are coverage-reported, not target declarations", async () => {
    const root = writeWorkspace({
      "src/main.ts": [
        'import { externalThing } from "fakepkg";',
        "export function run(): string {",
        "  return externalThing();",
        "}",
      ].join("\n"),
      "node_modules/fakepkg/package.json": JSON.stringify({
        name: "fakepkg",
        version: "1.0.0",
        types: "index.d.ts",
        main: "index.js",
      }),
      "node_modules/fakepkg/index.d.ts":
        "export declare function externalThing(): string;\n",
      "node_modules/fakepkg/index.js":
        'export function externalThing() { return "x"; }\n',
    });
    const facts = await factsFor(root);
    expect(facts.files.map((file) => file.path)).toEqual(["src/main.ts"]);
    const coverage = facts.languages.find(
      (item) => item.language === "typescript",
    );
    expect(coverage).toMatchObject({
      filesSeen: 1,
      filesAnalyzed: 1,
      complete: true,
    });
    expect(imports(facts, "src/main.ts", "fakepkg")[0]).toMatchObject({
      resolution: "external",
    });
    expect(packages(facts, "fakepkg")).toMatchObject({
      external: true,
      language: "typescript",
    });
    expect(
      facts.declarations.some(
        (item) =>
          item.path.includes("node_modules") || item.name === "externalThing",
      ),
    ).toBe(false);
    expect(
      facts.usages.some((item) => item.path.includes("node_modules")),
    ).toBe(false);
    const externalGap = gapOf(facts, undefined, "external-source");
    expect(externalGap).toBeDefined();
    expect(externalGap?.detail).toContain("fakepkg");
    expect(externalGap?.detail).toMatch(/external source/);
    expect(externalGap?.detail).toMatch(/not extracted as target declarations/);
    expect(externalGap?.provenance).toMatchObject({
      producer: "typescript",
      tier: "E1",
    });
  });
});
