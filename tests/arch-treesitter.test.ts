/**
 * The Tree-sitter WASM fallback facts adapter: the 28 known-answer checks
 * across TypeScript, Go and Python, the name-matching refusals, parse-gap
 * reporting, provenance labelling, and the pinned grammar footprint.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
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
import { extractFacts } from "../src/arch/providers/index.js";
import type { Workspace } from "../src/arch/workspace.js";
import {
  TREE_SITTER_GRAMMARS,
  TREE_SITTER_RUNTIME,
  treesitterAdapter,
} from "../src/arch/providers/treesitter/index.js";

const fixtures = join(process.cwd(), "tests", "fixtures", "arch-treesitter");

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-ts-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function workspaceOf(
  name: "typescript" | "go" | "python",
  languages: string[],
): Workspace {
  return {
    root: join(fixtures, name),
    commit: "fixture001",
    detached: false,
    languages,
  };
}

async function factsFor(
  name: "typescript" | "go" | "python",
  languages: string[],
  options?: Parameters<typeof treesitterAdapter>[0],
): Promise<FactSet> {
  const adapter = treesitterAdapter(options);
  const part = await adapter.extract(workspaceOf(name, languages));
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

function packages(facts: FactSet, name: string): PackageFact | undefined {
  return facts.packages.find((item) => item.name === name);
}

function gapOf(
  facts: FactSet,
  path: string,
  kind: string,
): GapFact | undefined {
  return facts.gaps.find((item) => item.path === path && item.kind === kind);
}

const TS = join(fixtures, "typescript");

describe("treesitter fallback: TypeScript known-answer checks", () => {
  test("1. declarations carry exact names, kinds and line ranges", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const helper = declaration(facts, "helper.ts", "helper");
    expect(helper).toMatchObject({
      language: "typescript",
      kind: "function",
      ...braceSpan(TS, "helper.ts", "export function helper("),
      exported: true,
    });
    const secret = declaration(facts, "helper.ts", "secret");
    expect(secret).toMatchObject({
      kind: "function",
      ...braceSpan(TS, "helper.ts", "function secret("),
      exported: false,
    });
    expect(declaration(facts, "helper.ts", "Greeter")).toMatchObject({
      kind: "class",
      ...braceSpan(TS, "helper.ts", "export class Greeter"),
      exported: true,
    });
    expect(declaration(facts, "helper.ts", "defaultEntry")).toMatchObject({
      kind: "function",
      ...braceSpan(TS, "helper.ts", "export default function defaultEntry"),
      exported: true,
    });
    expect(declaration(facts, "helper.ts", "answer")).toMatchObject({
      kind: "variable",
      line: lineOf(TS, "helper.ts", "export const answer"),
      endLine: lineOf(TS, "helper.ts", "export const answer"),
      exported: true,
    });
  });

  test("2. TypeScript exports and locals carry their visibility rule", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(declaration(facts, "helper.ts", "helper")?.visibility).toBe(
      "exported (export keyword)",
    );
    expect(declaration(facts, "helper.ts", "secret")?.visibility).toBe(
      "unexported (no export)",
    );
    expect(declaration(facts, "helper.ts", "defaultEntry")?.visibility).toBe(
      "exported (export default)",
    );
    expect(declaration(facts, "scopes.ts", "local")?.visibility).toBe(
      "local (function scope)",
    );
  });

  test("3. named, default and namespace imports record their raw aliases", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const named = imports(facts, "mod.ts", "./helper")[0];
    expect(named).toMatchObject({
      kind: "static",
      resolution: "resolved",
      resolved: "helper.ts",
      derivedFrom: "path",
    });
    expect(named?.names).toEqual(expect.arrayContaining(["default", "helper"]));
    expect(named?.aliases).toMatchObject({
      defaultEntry: "default",
      renamed: "helper",
    });
    const namespace = imports(facts, "mod.ts", "./helper")[1];
    expect(namespace?.names).toEqual(["*"]);
    expect(namespace?.aliases).toEqual({ ns: "*" });
    const sideEffect = imports(facts, "mod.ts", "./side-effect")[0];
    expect(sideEffect).toMatchObject({
      resolution: "resolved",
      resolved: "side-effect.ts",
    });
  });

  test("4. relative imports resolve by path rule and unresolved ones say so", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(imports(facts, "mod.ts", "./helper")[0]?.resolved).toBe("helper.ts");
    const missing = imports(facts, "mod.ts", "./missing")[0];
    expect(missing).toMatchObject({ resolution: "unresolved" });
    expect(missing?.reason).toMatch(/no workspace file/);
    expect(missing?.resolved).toBeUndefined();
  });

  test("5. re-exports and renamed re-exports are recorded as reexport imports", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const [renamed, star] = imports(facts, "reexport.ts", "./helper");
    expect(renamed).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "helper.ts",
      names: ["helper"],
      aliases: { renamedHelper: "helper" },
    });
    expect(star).toMatchObject({
      kind: "reexport",
      resolution: "resolved",
      resolved: "helper.ts",
      names: ["*"],
    });
    expect(renamed?.line).toBe(1);
    expect(star?.line).toBe(2);
  });

  test("6. literal dynamic imports resolve and non-literal ones stay unresolved", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const dynamicImports = imports(facts, "dynamic.ts");
    const literal = dynamicImports.find(
      (item) => item.specifier === "./helper",
    );
    expect(literal).toMatchObject({
      kind: "dynamic",
      resolution: "resolved",
      resolved: "helper.ts",
    });
    const nonLiteral = dynamicImports.find(
      (item) => item.specifier === "variable",
    );
    expect(nonLiteral).toMatchObject({
      kind: "dynamic",
      resolution: "unresolved",
    });
    expect(nonLiteral?.reason).toMatch(/non-literal dynamic import/);
    const template = dynamicImports.find((item) =>
      item.specifier.includes("${variable}"),
    );
    expect(template).toMatchObject({
      kind: "dynamic",
      resolution: "unresolved",
    });
    expect(template?.reason).toMatch(/non-literal dynamic import/);
  });

  test("7. containing scopes chain through classes and nested functions", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(
      declaration(facts, "scopes.ts", "outer")?.containing,
    ).toBeUndefined();
    expect(declaration(facts, "scopes.ts", "inner")?.containing).toBe("outer");
    expect(declaration(facts, "scopes.ts", "local")?.containing).toBe(
      "outer.inner",
    );
    expect(declaration(facts, "scopes.ts", "value")?.containing).toBe("outer");
    expect(usage(facts, "scopes.ts", "local", "outer.inner")).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#outer.inner.local",
    });
    expect(usage(facts, "scopes.ts", "inner", "outer")).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#outer.inner",
    });
    expect(usage(facts, "scopes.ts", "value", "outer")).toMatchObject({
      resolution: "resolved",
      resolved: "scopes.ts#outer.value",
    });
  });

  test("8. class member visibility carries its modifier or hash rule", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(declaration(facts, "helper.ts", "hidden", "Greeter")).toMatchObject({
      kind: "field",
      visibility: "private (keyword)",
    });
    expect(declaration(facts, "helper.ts", "mangled", "Greeter")).toMatchObject(
      {
        kind: "field",
        visibility: "private (hash)",
      },
    );
    expect(declaration(facts, "helper.ts", "greet", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "public (default)",
    });
    expect(declaration(facts, "helper.ts", "reveal", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "public (keyword)",
    });
    expect(declaration(facts, "helper.ts", "peek", "Greeter")).toMatchObject({
      kind: "method",
      visibility: "protected (keyword)",
    });
  });

  test("9. CommonJS exports are an explicit unknown rather than a false unexported", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const fn = declaration(facts, "commonjs.ts", "exportedByAssignment");
    expect(fn?.visibility).toBe("unknown (commonjs export)");
    expect(fn?.exported).toBeUndefined();
    expect(declaration(facts, "commonjs.ts", "internal")?.visibility).toBe(
      "unknown (commonjs export)",
    );
  });

  test("10. builtin and external specifiers are classified and external packages recorded", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(imports(facts, "mod.ts", "node:fs")[0]).toMatchObject({
      resolution: "builtin",
    });
    expect(imports(facts, "mod.ts", "yaml")[0]).toMatchObject({
      resolution: "external",
    });
    const yaml = packages(facts, "yaml");
    expect(yaml).toMatchObject({
      language: "typescript",
      external: true,
      derivedFrom: "path",
    });
    expect(yaml?.provenance.tier).toBe("E3");
    expect(packages(facts, "node:fs")).toBeUndefined();
  });
});

const GO = join(fixtures, "go");

describe("treesitter fallback: Go known-answer checks", () => {
  test("11. Go declarations carry exact names, kinds and line ranges", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(declaration(facts, "pkg/cache/cache.go", "Limit")).toMatchObject({
      language: "go",
      kind: "constant",
      line: lineOf(GO, "pkg/cache/cache.go", "const Limit"),
      endLine: lineOf(GO, "pkg/cache/cache.go", "const Limit"),
      exported: true,
    });
    expect(declaration(facts, "pkg/cache/cache.go", "internal")).toMatchObject({
      kind: "variable",
      exported: false,
    });
    expect(declaration(facts, "pkg/cache/cache.go", "Cache")).toMatchObject({
      kind: "type",
      ...braceSpan(GO, "pkg/cache/cache.go", "type Cache struct"),
      exported: true,
    });
    expect(declaration(facts, "pkg/cache/cache.go", "Store")?.kind).toBe(
      "type",
    );
    expect(declaration(facts, "pkg/cache/cache.go", "New")).toMatchObject({
      kind: "function",
      ...braceSpan(GO, "pkg/cache/cache.go", "func New("),
      exported: true,
    });
    expect(
      declaration(facts, "pkg/cache/cache.go", "Get", "Cache"),
    ).toMatchObject({
      kind: "method",
      ...braceSpan(GO, "pkg/cache/cache.go", "func (c *Cache) Get("),
      exported: true,
    });
  });

  test("12. Go visibility follows capitalization with its rule", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(declaration(facts, "pkg/cache/cache.go", "Limit")?.visibility).toBe(
      "exported (capitalized)",
    );
    expect(
      declaration(facts, "pkg/cache/cache.go", "internal")?.visibility,
    ).toBe("unexported (capitalized)");
    expect(declaration(facts, "pkg/cache/cache.go", "Cache")?.visibility).toBe(
      "exported (capitalized)",
    );
    expect(
      declaration(facts, "pkg/cache/cache.go", "Size", "Cache"),
    ).toMatchObject({
      kind: "field",
      visibility: "exported (capitalized)",
      exported: true,
    });
    expect(
      declaration(facts, "pkg/cache/cache.go", "hidden", "Cache"),
    ).toMatchObject({
      kind: "field",
      visibility: "unexported (capitalized)",
      exported: false,
    });
    expect(
      declaration(facts, "pkg/cache/cache.go", "Get", "Store")?.visibility,
    ).toBe("exported (capitalized)");
    expect(declaration(facts, "pkg/cache/cache.go", "helper")?.visibility).toBe(
      "unexported (capitalized)",
    );
    expect(
      declaration(facts, "pkg/cache/cache.go", "local", "Cache.Get")
        ?.visibility,
    ).toBe("local (function scope)");
  });

  test("13. Go import aliases, blanks and dot imports are recorded raw", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(imports(facts, "pkg/cache/cache.go", "fmt")[0]).toMatchObject({
      resolution: "builtin",
      names: ["fmt"],
    });
    const aliased = imports(
      facts,
      "pkg/cache/cache.go",
      "example.com/fixture/util",
    )[0];
    expect(aliased).toMatchObject({
      resolution: "resolved",
      resolved: "util",
      names: ["u"],
      aliases: { u: "example.com/fixture/util" },
      derivedFrom: "path",
    });
    expect(
      imports(facts, "pkg/cache/cache.go", "example.com/fixture/side")[0],
    ).toMatchObject({ resolution: "resolved", resolved: "side", names: ["_"] });
    expect(
      imports(facts, "pkg/cache/cache.go", "example.com/fixture/dot")[0],
    ).toMatchObject({ resolution: "resolved", resolved: "dot", names: ["."] });
  });

  test("14. Go package paths derive from go.mod at the lowest tier", async () => {
    const facts = await factsFor("go", ["go"]);
    const cache = packages(facts, "example.com/fixture/pkg/cache");
    expect(cache).toMatchObject({
      language: "go",
      path: "pkg/cache",
      kind: "package",
      derivedFrom: "path",
    });
    expect(cache?.provenance.tier).toBe("E3");
    expect(cache?.provenance.grammar).toBe("tree-sitter-go@0.25.0");
    expect(packages(facts, "example.com/fixture/util")).toMatchObject({
      path: "util",
      derivedFrom: "path",
    });
  });

  test("15. Go imports resolve workspace package paths by the go.mod rule", async () => {
    const facts = await factsFor("go", ["go"]);
    const resolved = imports(
      facts,
      "cmd/tool/main.go",
      "example.com/fixture/pkg/cache",
    )[0];
    expect(resolved).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/cache",
      derivedFrom: "path",
    });
    expect(resolved?.provenance.tier).toBe("E2");
  });

  test("16. Go internal reachability within the parent subtree is an E3 path claim", async () => {
    const facts = await factsFor("go", ["go"]);
    const allowed = imports(
      facts,
      "pkg/cache/cache.go",
      "example.com/fixture/pkg/cache/internal/store",
    )[0];
    expect(allowed).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/cache/internal/store",
      derivedFrom: "path",
    });
    expect(allowed?.provenance.tier).toBe("E3");
    const rootInternal = imports(
      facts,
      "util/util.go",
      "example.com/fixture/internal/secret",
    )[0];
    expect(rootInternal).toMatchObject({
      resolution: "resolved",
      resolved: "internal/secret",
      derivedFrom: "path",
    });
    expect(rootInternal?.provenance.tier).toBe("E3");
    const store = packages(
      facts,
      "example.com/fixture/pkg/cache/internal/store",
    );
    expect(store).toMatchObject({
      kind: "internal-package",
      path: "pkg/cache/internal/store",
      derivedFrom: "path",
    });
    expect(store?.provenance.tier).toBe("E3");
    const secret = packages(facts, "example.com/fixture/internal/secret");
    expect(secret).toMatchObject({
      kind: "internal-package",
      derivedFrom: "path",
    });
    expect(secret?.provenance.tier).toBe("E3");
  });

  test("17. Go internal reachability outside the parent subtree is refused", async () => {
    const facts = await factsFor("go", ["go"]);
    const denied = imports(
      facts,
      "util/util.go",
      "example.com/fixture/pkg/cache/internal/store",
    )[0];
    expect(denied).toMatchObject({
      resolution: "unresolved",
      derivedFrom: "path",
    });
    expect(denied?.provenance.tier).toBe("E3");
    expect(denied?.resolved).toBeUndefined();
    expect(denied?.reason).toMatch(/internal/);
    expect(denied?.reason).toMatch(/example\.com\/fixture\/pkg\/cache/);
  });

  test("18. Go stdlib and external imports are classified and external packages recorded", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(
      imports(facts, "util/util.go", "github.com/example/externalpkg")[0],
    ).toMatchObject({ resolution: "external", derivedFrom: "path" });
    const external = packages(facts, "github.com/example/externalpkg");
    expect(external).toMatchObject({
      external: true,
      derivedFrom: "path",
    });
    expect(external?.provenance.tier).toBe("E3");
  });

  test("19. Go receivers, parameters and locals carry containing scopes", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(
      declaration(facts, "pkg/cache/cache.go", "c", "Cache.Get"),
    ).toMatchObject({
      kind: "parameter",
      visibility: "local (function scope)",
    });
    expect(
      declaration(facts, "pkg/cache/cache.go", "key", "Cache.Get"),
    ).toMatchObject({ kind: "parameter" });
    expect(
      declaration(facts, "pkg/cache/cache.go", "local", "Cache.Get"),
    ).toMatchObject({ kind: "variable" });
    expect(
      declaration(facts, "pkg/cache/cache.go", "value", "Cache.Get"),
    ).toMatchObject({ kind: "variable" });
    expect(
      usage(facts, "pkg/cache/cache.go", "helper", "Cache.Get"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/cache/cache.go#helper",
    });
    expect(
      usage(facts, "pkg/cache/cache.go", "value", "Cache.Get"),
    ).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/cache/cache.go#Cache.Get.value",
    });
    expect(declaration(facts, "cmd/tool/main.go", "c", "main")).toMatchObject({
      kind: "variable",
    });
    expect(usage(facts, "cmd/tool/main.go", "c", "main")).toMatchObject({
      resolution: "resolved",
      resolved: "cmd/tool/main.go#main.c",
    });
  });
});

const PY = join(fixtures, "python");

describe("treesitter fallback: Python known-answer checks", () => {
  test("20. __all__ drives exported visibility in a module that declares it", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(declaration(facts, "pkg/mod.py", "Exported")).toMatchObject({
      visibility: "exported (__all__)",
      exported: true,
    });
    expect(declaration(facts, "pkg/mod.py", "helper")).toMatchObject({
      visibility: "exported (__all__)",
      exported: true,
    });
    expect(declaration(facts, "pkg/mod.py", "_CONSTANT")).toMatchObject({
      visibility: "unexported (__all__)",
      exported: false,
    });
    expect(declaration(facts, "pkg/other.py", "shared")?.visibility).toBe(
      "exported (__all__)",
    );
    expect(declaration(facts, "pkg/other.py", "shadowed")?.visibility).toBe(
      "unexported (__all__)",
    );
  });

  test("21. underscore conventions and dunder names carry their own rule", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(declaration(facts, "pkg/helper.py", "shared")).toMatchObject({
      visibility: "public (underscore convention)",
      exported: true,
    });
    expect(declaration(facts, "pkg/helper.py", "_hidden")).toMatchObject({
      visibility: "private (underscore convention)",
      exported: false,
    });
    expect(
      declaration(facts, "pkg/mod.py", "__init__", "Exported")?.visibility,
    ).toBe("dunder (dunder convention)");
    expect(
      declaration(facts, "pkg/mod.py", "_private", "Exported")?.visibility,
    ).toBe("private (underscore convention)");
    expect(
      declaration(facts, "pkg/mod.py", "__mangled", "Exported")?.visibility,
    ).toBe("private (name-mangled)");
    expect(
      declaration(facts, "pkg/mod.py", "run", "Exported")?.visibility,
    ).toBe("public (underscore convention)");
  });

  test("22. a dynamic __all__ is an explicit unknown", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(declaration(facts, "pkg/dynamic_all.py", "kept")).toMatchObject({
      visibility: "unknown (dynamic __all__)",
    });
    expect(
      declaration(facts, "pkg/dynamic_all.py", "kept")?.exported,
    ).toBeUndefined();
    expect(declaration(facts, "pkg/dynamic_all.py", "extra")?.visibility).toBe(
      "unknown (dynamic __all__)",
    );
  });

  test("23. Python import aliases are recorded raw", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(imports(facts, "pkg/mod.py", "os")[0]).toMatchObject({
      resolution: "external",
      names: ["os"],
    });
    const aliased = imports(facts, "pkg/mod.py", "pkg.helper")[0];
    expect(aliased).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/helper.py",
      names: ["ph"],
      aliases: { ph: "pkg.helper" },
      derivedFrom: "path",
    });
    const fromAlias = imports(facts, "pkg/mod.py", ".helper")[0];
    expect(fromAlias).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/helper.py",
      names: ["shared"],
      aliases: { shared_alias: "shared" },
      derivedFrom: "path",
    });
  });

  test("24. Python relative imports resolve against the package directory", async () => {
    const facts = await factsFor("python", ["python"]);
    const packageImport = imports(facts, "pkg/relative.py", ".")[0];
    expect(packageImport).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/__init__.py",
      names: ["helper"],
      derivedFrom: "path",
    });
    expect(imports(facts, "pkg/relative.py", ".helper")[0]).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/helper.py",
    });
    const missing = imports(facts, "pkg/relative.py", ".missing")[0];
    expect(missing).toMatchObject({ resolution: "unresolved" });
    expect(missing?.reason).toMatch(/not found/);
    expect(missing?.resolved).toBeUndefined();
    const outside = imports(facts, "pkg/relative.py", "..outside")[0];
    expect(outside).toMatchObject({ resolution: "unresolved" });
  });

  test("25. Python absolute workspace modules resolve and external packages are recorded", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(imports(facts, "app/main.py", "pkg.mod")[0]).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/mod.py",
      names: ["helper"],
      derivedFrom: "path",
    });
    const os = packages(facts, "os");
    expect(os).toMatchObject({ external: true, derivedFrom: "path" });
    expect(os?.provenance.tier).toBe("E3");
  });

  test("26. Python module and package paths are path-derived E3 facts", async () => {
    const facts = await factsFor("python", ["python"]);
    const mod = packages(facts, "pkg.mod");
    expect(mod).toMatchObject({
      language: "python",
      path: "pkg/mod.py",
      kind: "module",
      derivedFrom: "path",
    });
    expect(mod?.provenance.tier).toBe("E3");
    expect(mod?.provenance.grammar).toBe("tree-sitter-python@0.25.0");
    expect(packages(facts, "pkg")).toMatchObject({
      path: "pkg/__init__.py",
      kind: "package",
      derivedFrom: "path",
    });
    expect(packages(facts, "app.main")).toMatchObject({
      path: "app/main.py",
      kind: "module",
    });
  });

  test("27. Python nested functions and methods carry containing scopes", async () => {
    const facts = await factsFor("python", ["python"]);
    expect(declaration(facts, "app/main.py", "compute")).toMatchObject({
      kind: "function",
      line: lineOf(PY, "app/main.py", "def compute("),
      endLine: lineOf(PY, "app/main.py", "    return total"),
    });
    expect(declaration(facts, "app/main.py", "add")).toMatchObject({
      kind: "function",
      containing: "compute",
    });
    expect(
      declaration(facts, "app/main.py", "value", "compute.add"),
    ).toMatchObject({ kind: "parameter" });
    expect(declaration(facts, "app/main.py", "total", "compute")).toMatchObject(
      {
        kind: "variable",
      },
    );
    expect(declaration(facts, "app/main.py", "item", "compute")).toMatchObject({
      kind: "variable",
    });
    expect(usage(facts, "app/main.py", "add", "compute")).toMatchObject({
      resolution: "resolved",
      resolved: "app/main.py#compute.add",
    });
    expect(usage(facts, "app/main.py", "total", "compute.add")).toMatchObject({
      resolution: "resolved",
      resolved: "app/main.py#compute.total",
    });
    expect(usage(facts, "app/main.py", "compute")).toMatchObject({
      resolution: "resolved",
      resolved: "app/main.py#compute",
    });
  });

  test("28. a star import is recorded with its unknown-extent gap", async () => {
    const facts = await factsFor("python", ["python"]);
    const star = imports(facts, "pkg/stars.py", ".other")[0];
    expect(star).toMatchObject({
      resolution: "resolved",
      resolved: "pkg/other.py",
      names: ["*"],
    });
    const gap = gapOf(facts, "pkg/stars.py", "star-import");
    expect(gap?.detail).toMatch(/unknown extent/);
    const shared = usage(facts, "pkg/stars.py", "shared", "use_star");
    expect(shared).toMatchObject({ resolution: "unresolved" });
    expect(shared?.reason).toMatch(/star import/);
  });
});

describe("treesitter fallback: name-matching refusals", () => {
  test("TypeScript same-name trap emits no cross-file claim", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const shared = usage(facts, "trap-caller.ts", "shared", "callShared");
    expect(shared).toMatchObject({ resolution: "unresolved" });
    expect(shared?.resolved).toBeUndefined();
    expect(shared?.reason).toMatch(/cross-file binding not proven/);
    expect(
      facts.usages.some((item) => item.resolved?.includes("trap-b.ts")),
    ).toBe(false);
    expect(
      facts.usages.some((item) => item.resolved?.includes("trap-a.ts")),
    ).toBe(false);
  });

  test("TypeScript property access is never resolved by same-file name", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const property = usage(facts, "trap-caller.ts", "shared", "propertyTrap");
    expect(property).toMatchObject({ resolution: "unresolved" });
    expect(property?.resolved).toBeUndefined();
    expect(property?.reason).toMatch(/member access not resolved by name/);
  });

  test("a local binding shadows an imported same-name symbol", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    expect(usage(facts, "local-trap.ts", "shared", "useLocal")).toMatchObject({
      resolution: "resolved",
      resolved: "local-trap.ts#useLocal.shared",
    });
  });

  test("Go same-name selectors and same-package cross-file names stay unresolved", async () => {
    const facts = await factsFor("go", ["go"]);
    const selector = usage(facts, "pkg/other/other.go", "Get", "Exercise");
    expect(selector).toMatchObject({ resolution: "unresolved" });
    expect(selector?.resolved).toBeUndefined();
    expect(selector?.reason).toMatch(/selector binding not proven/);
    const crossFile = usage(
      facts,
      "pkg/other/other.go",
      "helperNamed",
      "Exercise",
    );
    expect(crossFile).toMatchObject({ resolution: "unresolved" });
    expect(crossFile?.resolved).toBeUndefined();
    expect(
      facts.usages.some((item) => item.resolved?.includes("more.go")),
    ).toBe(false);
    expect(
      facts.usages
        .filter((item) => item.path === "pkg/other/other.go")
        .some((item) => item.resolved?.includes("cache.go#Cache.Get")),
    ).toBe(false);
  });

  test("Go interface methods and struct methods produce no relation claim", async () => {
    const facts = await factsFor("go", ["go"]);
    expect(
      declaration(facts, "pkg/cache/cache.go", "Get", "Store"),
    ).toBeDefined();
    expect(
      declaration(facts, "pkg/cache/cache.go", "Get", "Cache"),
    ).toBeDefined();
    for (const fact of [...facts.declarations, ...facts.usages]) {
      const resolved = "resolved" in fact ? fact.resolved : undefined;
      if (resolved === undefined) continue;
      expect(
        resolved.includes("Cache") && resolved.includes("Store"),
        resolved,
      ).toBe(false);
    }
  });

  test("Python same-name imports and attributes stay unresolved", async () => {
    const facts = await factsFor("python", ["python"]);
    const shared = usage(facts, "pkg/trap.py", "shared", "use_shared");
    expect(shared).toMatchObject({ resolution: "unresolved" });
    expect(shared?.resolved).toBeUndefined();
    expect(shared?.reason).toMatch(/cross-file binding not proven/);
    const attribute = usage(facts, "pkg/trap.py", "shared", "attribute_trap");
    expect(attribute).toMatchObject({ resolution: "unresolved" });
    expect(attribute?.reason).toMatch(/attribute binding not proven/);
    const dotted = usage(facts, "pkg/trap.py", "shadowed", "dotted_trap");
    expect(dotted).toMatchObject({ resolution: "unresolved" });
    expect(
      facts.usages.some((item) => item.resolved?.includes("pkg/other.py")),
    ).toBe(false);
  });

  test("every resolved usage points inside its own file in all three languages", async () => {
    for (const [workspace, language] of [
      ["typescript", "typescript"],
      ["go", "go"],
      ["python", "python"],
    ] as const) {
      const facts = await factsFor(workspace, [language]);
      expect(facts.usages.length).toBeGreaterThan(0);
      for (const item of facts.usages) {
        if (item.resolution !== "resolved") continue;
        expect(item.resolved, `${language} ${item.symbol}`).toMatch(
          new RegExp(`^${item.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}#`),
        );
      }
    }
  });
});

function writeWorkspace(files: Record<string, string>): string {
  const root = tempDir();
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(root, relPath);
    const dir = join(full, "..");
    mkdirSync(dir, { recursive: true });
    writeFileSync(full, content, "utf-8");
  }
  return root;
}

describe("treesitter fallback: parse failures are coverage gaps", () => {
  test("a TypeScript parse failure records its file and grammar version", async () => {
    const facts = await factsFor("typescript", ["typescript"]);
    const bad = facts.files.find((file) => file.path === "bad.ts");
    expect(bad).toBeDefined();
    expect(bad?.complete).toBe(false);
    const gap = gapOf(facts, "bad.ts", "parse-error");
    expect(gap).toBeDefined();
    expect(gap?.detail).toContain("bad.ts");
    expect(gap?.detail).toContain("0.23.2");
    expect(gap?.provenance.grammar).toBe("tree-sitter-typescript@0.23.2");
    const coverage = facts.languages.find(
      (item) => item.language === "typescript",
    );
    expect(coverage).toMatchObject({ complete: false });
    expect(coverage!.filesAnalyzed).toBeLessThan(coverage!.filesSeen);
    expect(
      coverage?.gaps.some(
        (item) => item.kind === "parse-error" && item.path === "bad.ts",
      ),
    ).toBe(true);
    // The parse failure never empties the rest of the analysis.
    expect(declaration(facts, "helper.ts", "helper")).toBeDefined();
  });

  test("a Go parse failure records its file and grammar version", async () => {
    const facts = await factsFor("go", ["go"]);
    const gap = gapOf(facts, "parsebad/bad.go", "parse-error");
    expect(gap?.detail).toContain("parsebad/bad.go");
    expect(gap?.detail).toContain("0.25.0");
    expect(gap?.provenance.grammar).toBe("tree-sitter-go@0.25.0");
    const coverage = facts.languages.find((item) => item.language === "go");
    expect(coverage?.complete).toBe(false);
    expect(coverage!.filesAnalyzed).toBeLessThan(coverage!.filesSeen);
    expect(declaration(facts, "pkg/cache/cache.go", "Cache")).toBeDefined();
  });

  test("a Python parse failure records its file and grammar version", async () => {
    const facts = await factsFor("python", ["python"]);
    const gap = gapOf(facts, "pkg/bad.py", "parse-error");
    expect(gap?.detail).toContain("pkg/bad.py");
    expect(gap?.detail).toContain("0.25.0");
    expect(gap?.provenance.grammar).toBe("tree-sitter-python@0.25.0");
    const coverage = facts.languages.find((item) => item.language === "python");
    expect(coverage?.complete).toBe(false);
    expect(coverage!.filesAnalyzed).toBeLessThan(coverage!.filesSeen);
    expect(declaration(facts, "pkg/mod.py", "helper")).toBeDefined();
  });

  test("a file that is only a parse failure is a gap, never an empty result", async () => {
    const root = writeWorkspace({
      "broken.ts": "export function broken( { return 1;",
    });
    const adapter = treesitterAdapter();
    const part = await adapter.extract({
      root,
      commit: "bad001",
      detached: false,
      languages: ["typescript"],
    });
    const facts = assembleFactSet("bad001", [{ providers: [], part }]);
    expect(facts.files).toHaveLength(1);
    expect(facts.files[0]).toMatchObject({
      path: "broken.ts",
      complete: false,
    });
    expect(facts.languages[0]).toMatchObject({
      language: "typescript",
      complete: false,
      filesSeen: 1,
      filesAnalyzed: 0,
    });
    expect(gapOf(facts, "broken.ts", "parse-error")).toBeDefined();
  });

  test("clean workspaces report complete coverage with no gaps", async () => {
    const cases: Array<[string, string, string]> = [
      [
        "typescript",
        "clean.ts",
        "export function clean(): number {\n  return 1;\n}\n",
      ],
      [
        "go",
        "clean.go",
        "package clean\n\nfunc Clean() int {\n\treturn 1\n}\n",
      ],
      ["python", "clean.py", "def clean():\n    return 1\n"],
    ];
    for (const [language, file, content] of cases) {
      const root = writeWorkspace({ [file]: content });
      const adapter = treesitterAdapter();
      const part = await adapter.extract({
        root,
        commit: "clean001",
        detached: false,
        languages: [language],
      });
      const facts = assembleFactSet("clean001", [{ providers: [], part }]);
      expect(facts.languages[0], language).toMatchObject({
        language,
        complete: true,
        filesSeen: 1,
        filesAnalyzed: 1,
        gaps: [],
      });
      expect(facts.files[0]).toMatchObject({ path: file, complete: true });
      expect(facts.gaps, language).toEqual([]);
    }
  });
});

const LANGUAGE_GRAMMARS: Record<string, string> = {
  typescript: "tree-sitter-typescript@0.23.2",
  go: "tree-sitter-go@0.25.0",
  python: "tree-sitter-python@0.25.0",
};

describe("treesitter fallback: provenance and path labels", () => {
  test("every fact carries producer, grammar provenance and tier", async () => {
    for (const [workspace, language] of [
      ["typescript", "typescript"],
      ["go", "go"],
      ["python", "python"],
    ] as const) {
      const facts = await factsFor(workspace, [language]);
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
        expect(record.provenance.producer, language).toBe("tree-sitter-wasm");
        expect(record.provenance.version, language).toBe("0.27.2");
        expect(record.provenance.grammar, language).toBe(
          LANGUAGE_GRAMMARS[language],
        );
        expect(["E2", "E3"], language).toContain(record.provenance.tier);
        expect(record.provenance.synthetic, language).toBeUndefined();
      }
    }
  });

  test("path-derived package claims are E3 and labelled as path-derived", async () => {
    for (const [workspace, language] of [
      ["typescript", "typescript"],
      ["go", "go"],
      ["python", "python"],
    ] as const) {
      const facts = await factsFor(workspace, [language]);
      expect(facts.packages.length, language).toBeGreaterThan(0);
      for (const pkg of facts.packages) {
        expect(pkg.provenance.tier, `${language} ${pkg.name}`).toBe("E3");
        expect(pkg.derivedFrom, `${language} ${pkg.name}`).toBe("path");
      }
      for (const record of [
        ...facts.languages,
        ...facts.files,
        ...facts.declarations,
        ...facts.imports,
        ...facts.usages,
        ...facts.gaps,
      ]) {
        if (record.provenance.tier === "E3") {
          expect(
            "derivedFrom" in record && record.derivedFrom,
            `${language} ${JSON.stringify(record)}`,
          ).toBe("path");
        }
      }
    }
  });

  test("resolved imports state that their resolution is path-derived", async () => {
    for (const [workspace, language] of [
      ["typescript", "typescript"],
      ["go", "go"],
      ["python", "python"],
    ] as const) {
      const facts = await factsFor(workspace, [language]);
      const resolved = facts.imports.filter(
        (item) => item.resolution === "resolved",
      );
      expect(resolved.length, language).toBeGreaterThan(0);
      for (const item of resolved) {
        expect(item.derivedFrom, `${language} ${item.specifier}`).toBe("path");
      }
    }
  });

  test("provider selection records the fallback role and its provenance", async () => {
    const root = writeWorkspace({
      "clean.ts": "export function clean(): number {\n  return 1;\n}\n",
    });
    const git: GitRun = async (args) => {
      if (args.includes("rev-parse")) return "fixture001\n";
      if (args.includes("status")) return "";
      throw new Error(`unexpected git call: ${args.join(" ")}`);
    };
    const facts = await extractFacts(root, {
      git,
      languages: ["typescript"],
      fallback: treesitterAdapter(),
    });
    expect(facts.providers).toEqual([
      {
        language: "typescript",
        role: "fallback",
        producer: "tree-sitter-wasm",
        tier: "E2",
        version: "0.27.2",
      },
    ]);
    expect(facts.declarations.map((item) => item.name)).toContain("clean");
  });

  test("a fallback that names its languages supplies the default language set", async () => {
    const adapter = treesitterAdapter();
    expect(adapter.language).toBe("*");
    expect(adapter.languages).toEqual(["go", "python", "typescript"]);
    expect(adapter.tier).toBe("E2");
    expect(adapter.producer).toBe("tree-sitter-wasm");
    expect(adapter.version).toBe("0.27.2");

    const root = writeWorkspace({
      "clean.ts": "export function clean(): number {\n  return 1;\n}\n",
    });
    const git: GitRun = async (args) => {
      if (args.includes("rev-parse")) return "fixture001\n";
      if (args.includes("status")) return "";
      throw new Error(`unexpected git call: ${args.join(" ")}`);
    };
    const facts = await extractFacts(root, { git, fallback: adapter });
    expect(facts.providers.map((item) => item.language)).toEqual([
      "go",
      "python",
      "typescript",
    ]);
  });
});

const GRAMMAR_DIR = join(
  process.cwd(),
  "src",
  "arch",
  "providers",
  "treesitter",
  "grammars",
);
const RUNTIME_DIR = join(process.cwd(), "node_modules", "web-tree-sitter");

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function totalBytes(paths: string[]): number {
  return paths.reduce((sum, path) => sum + statSync(path).size, 0);
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("treesitter fallback: pinned grammars and footprint", () => {
  test("each grammar ships with its version, licence, size and checksum", () => {
    const languages = Object.keys(TREE_SITTER_GRAMMARS).sort();
    expect(languages).toEqual(["go", "python", "typescript"]);
    for (const language of languages) {
      const spec = TREE_SITTER_GRAMMARS[language];
      expect(spec.language).toBe(language);
      expect(spec.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(spec.license).toBe("MIT");
      expect(spec.url).toMatch(
        /^https:\/\/github\.com\/tree-sitter\/tree-sitter-[a-z]+\/releases\/download\/v\d+\.\d+\.\d+\//,
      );
      const wasmPath = join(GRAMMAR_DIR, spec.file);
      expect(existsSync(wasmPath), wasmPath).toBe(true);
      expect(statSync(wasmPath).size).toBe(spec.bytes);
      expect(sha256(wasmPath)).toBe(spec.sha256);
      const licensePath = join(GRAMMAR_DIR, spec.licenseFile);
      expect(existsSync(licensePath), licensePath).toBe(true);
      expect(readFileSync(licensePath, "utf-8")).toContain("MIT License");
    }
    expect(TREE_SITTER_GRAMMARS.typescript.version).toBe("0.23.2");
    expect(TREE_SITTER_GRAMMARS.go.version).toBe("0.25.0");
    expect(TREE_SITTER_GRAMMARS.python.version).toBe("0.25.0");
  });

  test("the runtime is pinned exactly with its licence and no build toolchain", () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf-8"),
    ) as {
      dependencies: Record<string, string>;
      files: string[];
    };
    expect(pkg.dependencies["web-tree-sitter"]).toBe("0.27.2");
    expect(pkg.files).toContain("src");

    expect(TREE_SITTER_RUNTIME).toEqual({
      producer: "tree-sitter-wasm",
      package: "web-tree-sitter",
      version: "0.27.2",
      license: "MIT",
      licenseFile: "licenses/web-tree-sitter.LICENSE",
    });
    const runtimeLicense = join(GRAMMAR_DIR, TREE_SITTER_RUNTIME.licenseFile);
    expect(existsSync(runtimeLicense)).toBe(true);
    expect(readFileSync(runtimeLicense, "utf-8")).toContain("MIT License");

    const runtimePkg = JSON.parse(
      readFileSync(join(RUNTIME_DIR, "package.json"), "utf-8"),
    ) as {
      version: string;
      license: string;
      scripts?: Record<string, string>;
    };
    expect(runtimePkg.version).toBe("0.27.2");
    expect(runtimePkg.license).toBe("MIT");
    const installScripts = ["preinstall", "install", "postinstall", "prepare"];
    for (const name of installScripts) {
      expect(runtimePkg.scripts?.[name]).toBeUndefined();
    }
    const runtimeFiles = listFiles(RUNTIME_DIR);
    expect(runtimeFiles.some((file) => file.endsWith(".node"))).toBe(false);
    expect(runtimeFiles.some((file) => file.endsWith(".gyp"))).toBe(false);
  });

  test("runtime and grammar footprint stay within the measured range", () => {
    const grammarFiles = Object.values(TREE_SITTER_GRAMMARS).map((spec) =>
      join(GRAMMAR_DIR, spec.file),
    );
    const grammarBytes = totalBytes(grammarFiles);
    expect(grammarBytes).toBe(2_088_914);
    const runtimeBytes = totalBytes(listFiles(RUNTIME_DIR));
    expect(runtimeBytes).toBeLessThanOrEqual(4_700_000);
    expect(grammarBytes + runtimeBytes).toBeLessThanOrEqual(6_800_000);
  });
});

describe("treesitter fallback: usage evidence is aggregated and sampled", () => {
  test("repeated identical usages aggregate into one record with a count", async () => {
    const root = writeWorkspace({
      "repeat.ts": [
        "export function repeat(): number {",
        "  const local = 1;",
        "  return local + local + local;",
        "}",
        "",
      ].join("\n"),
    });
    const adapter = treesitterAdapter();
    const part = await adapter.extract({
      root,
      commit: "agg001",
      detached: false,
      languages: ["typescript"],
    });
    const facts = assembleFactSet("agg001", [{ providers: [], part }]);
    const aggregated = facts.usages.filter(
      (item) => item.symbol === "local" && item.containing === "repeat",
    );
    expect(aggregated).toHaveLength(1);
    expect(aggregated[0]).toMatchObject({
      resolution: "resolved",
      resolved: "repeat.ts#repeat.local",
      line: 3,
      count: 3,
    });
  });

  test("a file past the usage cap samples and records a gap", async () => {
    const root = writeWorkspace({
      "sample.ts": [
        "export function sample(): number {",
        "  const alpha = 1;",
        "  const beta = 2;",
        "  return alpha + beta;",
        "}",
        "",
      ].join("\n"),
    });
    const adapter = treesitterAdapter({ maxUsagesPerFile: 1 });
    const part = await adapter.extract({
      root,
      commit: "sample001",
      detached: false,
      languages: ["typescript"],
    });
    const facts = assembleFactSet("sample001", [{ providers: [], part }]);
    expect(facts.files[0]).toMatchObject({ path: "sample.ts", complete: true });
    const usages = facts.usages.filter((item) => item.path === "sample.ts");
    expect(usages.length).toBeLessThanOrEqual(1);
    const gap = gapOf(facts, "sample.ts", "usage-sampled");
    expect(gap).toBeDefined();
    expect(gap?.detail).toMatch(/sampled/);
    expect(gap?.detail).toMatch(/kept 1 of/);
  });
});
