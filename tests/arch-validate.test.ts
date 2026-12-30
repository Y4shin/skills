import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
} from "../src/arch/model.js";
import { validateArchitecture } from "../src/arch/validate.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-validate-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function unit(
  name: string,
  parent: string,
  overrides: Partial<ArchitectureUnit> = {},
): ArchitectureUnit {
  const id = name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name;
  return {
    id,
    name,
    parent,
    path: "",
    selectors: [{ form: "path-prefix", value: `src/${name}` }],
    declaredRelationships: [],
    intendedApi: [],
    externalRules: { allow: [], forbid: [] },
    exceptions: [],
    undeclaredEdges: [],
    proseBasis: `${id}-basis`,
    extra: {},
    sections: {
      responsibility: `${name} responsibility.`,
      boundary: `${name} boundary.`,
      rationale: `${name} rationale.`,
      owns: [`${name} code`],
      doesNotOwn: [],
      provides: [],
      relationships: [],
      observed: ["no outgoing dependency on another unit"],
    },
    ...overrides,
  };
}

function baseArchitecture(rootDir: string): Architecture {
  const cli = unit("cli", "", {
    selectors: [{ form: "path-prefix", value: "src/cli.ts" }],
    declaredRelationships: [
      { target: "core/model", kind: "depends-on", label: "shapes records" },
    ],
    intendedApi: ["main"],
    sections: {
      responsibility: "The CLI entry.",
      boundary: "No storage.",
      rationale: "One entry point.",
      owns: ["the command line entry"],
      doesNotOwn: [{ what: "record shaping", unit: "core/model" }],
      provides: ["the command line entry (main)"],
      relationships: [
        {
          target: "core/model",
          kind: "depends-on",
          heading: "Relationship: core/model (depends-on)",
          body: "The CLI asks core/model for records.",
        },
      ],
      observed: ["depends on core/model: 1 reference site"],
    },
  });

  const core = unit("core", "", {
    intendedApi: [],
    declaredRelationships: [
      { target: "cli", kind: "depends-on", label: "uses the cli" },
    ],
    sections: {
      responsibility: "Shared domain model.",
      boundary: "No persistence.",
      rationale: "One shared vocabulary.",
      owns: ["the shared record model"],
      doesNotOwn: [{ what: "record persistence", unit: "core/store" }],
      provides: ["the shared record helpers"],
      relationships: [
        {
          target: "cli",
          kind: "depends-on",
          heading: "Relationship: cli (depends-on)",
          body: "The core models the cli shape.",
        },
      ],
      observed: [
        "no outgoing dependency on another unit",
        "no direct ownership: subdivided into core/model, core/store",
        "scope files: 3, owned by sub-units: 3, gaps: none",
      ],
      diagram: '```mermaid\ngraph TD\n  core["core"]\n```',
    },
  });

  const model = unit("core/model", "core", {
    selectors: [{ form: "path-prefix", value: "src/core/model" }],
    declaredRelationships: [
      { target: "core/store", kind: "depends-on", label: "reads records" },
    ],
    intendedApi: ["buildModel"],
    externalRules: { allow: ["yaml"], forbid: ["no-fs"] },
    sections: {
      responsibility: "Reads and shapes records.",
      boundary: "No file input.",
      rationale: "The shape is shared.",
      owns: ["the record model"],
      doesNotOwn: [{ what: "record persistence", unit: "core/store" }],
      provides: ["the record model (buildModel)"],
      relationships: [
        {
          target: "core/store",
          kind: "depends-on",
          heading: "Relationship: core/store (depends-on)",
          body: "Reads records back from the store.",
        },
      ],
      observed: ["depends on core/store: 2 reference sites"],
    },
  });

  const store = unit("core/store", "core", {
    selectors: [{ form: "path-prefix", value: "src/core/store" }],
    intendedApi: ["readRecord"],
    externalRules: { allow: ["node:fs"], forbid: [] },
    sections: {
      responsibility: "Owns record persistence.",
      boundary: "No record shaping.",
      rationale: "One write path.",
      owns: ["record persistence"],
      doesNotOwn: [{ what: "the record model", unit: "core/model" }],
      provides: ["record reads (readRecord)"],
      relationships: [],
      observed: ["no outgoing dependency on another unit"],
    },
  });

  return {
    rootDir,
    describedCommit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971",
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971",
      providers: [],
      replacement_history: [],
    },
    overview: "A small valid architecture.",
    units: { cli, core, "core/model": model, "core/store": store },
  };
}

function writeValid(dir: string): Architecture {
  const arch = baseArchitecture(dir);
  writeArchitecture(dir, arch);
  return arch;
}

describe("architecture validation: clean and refusals", () => {
  test("a valid description validates clean", () => {
    const dir = tempDir();
    writeValid(dir);
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });
  });

  test("unmapped files in a subdivided unit are refused, named, with the sub-unit instruction", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units.core.sections.observed = [
      "no direct ownership: subdivided into core/model, core/store",
      "scope files: 4, owned by sub-units: 3, gaps: src/core/orphan.ts, src/core/other.ts",
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find((r) => r.rule === "unmapped-files");
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core");
    expect(refusal!.detail).toContain("src/core/orphan.ts");
    expect(refusal!.detail).toContain("src/core/other.ts");
    expect(refusal!.detail.toLowerCase()).toContain("create a sub-unit");
  });

  test("more than one owner for the same source element is refused, naming the units", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].selectors = [
      { form: "path-prefix", value: "src/cli.ts" },
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusals = result.refusals.filter(
      (r) => r.rule === "multiple-owners",
    );
    expect(refusals.length).toBeGreaterThan(0);
    expect(
      refusals.some(
        (r) => r.detail.includes("cli") && r.detail.includes("core/model"),
      ),
    ).toBe(true);
    expect(
      refusals.some((r) => r.unit === "cli" || r.unit === "core/model"),
    ).toBe(true);
  });

  test("an exception naming no forbid rule is refused, and a supported one validates clean", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].exceptions = [
      {
        target: "node:fs",
        rule: "needs-approval",
        reason: "needed for a fixture",
      },
    ];
    writeArchitecture(dir, arch);
    const refused = validateArchitecture(dir);
    expect(refused.ok).toBe(false);
    const refusal = refused.refusals.find(
      (r) => r.rule === "exception-without-rule",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("needs-approval");

    arch.units["core/model"].externalRules.forbid = ["no-fs", "needs-approval"];
    writeArchitecture(dir, arch);
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });
  });

  test("a forbidden external package imported with no exception is refused, naming the package and rule", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].externalRules = {
      allow: [],
      forbid: ["node:fs"],
    };
    arch.units["core/model"].sections.observed = [
      "depends on core/store: 2 reference sites",
      "external packages: node:fs (1)",
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "external-rule-violation",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("node:fs");
    expect(refusal!.detail).toContain("forbid");
  });

  test("a forbidden external package with a matching exception validates clean", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].externalRules = {
      allow: [],
      forbid: ["node:fs"],
    };
    arch.units["core/model"].exceptions = [
      {
        target: "node:fs",
        rule: "node:fs",
        reason: "needed to read the fixture",
      },
    ];
    arch.units["core/model"].sections.observed = [
      "depends on core/store: 2 reference sites",
      "external packages: node:fs (1)",
    ];
    writeArchitecture(dir, arch);
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });
  });

  test("an exception for another package does not permit the violation", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].externalRules = {
      allow: [],
      forbid: ["node:fs"],
    };
    arch.units["core/model"].exceptions = [
      { target: "node:os", rule: "node:fs", reason: "different package" },
    ];
    arch.units["core/model"].sections.observed = [
      "external packages: node:fs (1)",
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    expect(
      result.refusals.some((r) => r.rule === "external-rule-violation"),
    ).toBe(true);
  });

  test("an observed package outside a non-empty allow list is refused, and one on it validates clean", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].externalRules = {
      allow: ["yaml"],
      forbid: [],
    };
    arch.units["core/model"].sections.observed = [
      "external packages: yaml (2), node:fs (1)",
    ];
    writeArchitecture(dir, arch);
    const refused = validateArchitecture(dir);
    expect(refused.ok).toBe(false);
    const refusal = refused.refusals.find(
      (r) => r.rule === "external-rule-violation",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("node:fs");
    expect(refusal!.detail).toContain("allow");
    expect(
      refused.refusals.filter((r) => r.rule === "external-rule-violation"),
    ).toHaveLength(1);

    arch.units["core/model"].externalRules = {
      allow: ["yaml", "node:fs"],
      forbid: [],
    };
    writeArchitecture(dir, arch);
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });
  });

  test("a unit with no authored external rules validates clean whatever it imports", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].externalRules = { allow: [], forbid: [] };
    arch.units["core/model"].sections.observed = [
      "external packages: node:fs (1), yaml (2)",
    ];
    writeArchitecture(dir, arch);
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });
  });

  test("a does not own entry naming a unit that does not exist is refused", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].sections.doesNotOwn = [
      { what: "mystery work", unit: "ghost" },
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "unknown-unit-reference",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("ghost");
  });

  test("a provides symbol naming something that does not exist is refused", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].sections.provides = [
      "the record helpers (buildModel, missingHelper)",
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "unknown-symbol-reference",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("missingHelper");
  });

  test("a duplicate section heading is refused with the file", () => {
    const dir = tempDir();
    writeValid(dir);
    const path = join(dir, "core", "model.md");
    writeFileSync(
      path,
      `${readFileSync(path, "utf-8")}\n## Responsibility\n\nAgain.\n`,
      "utf-8",
    );
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find((r) => r.rule === "duplicate-heading");
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.path).toContain("core/model.md");
    expect(refusal!.detail).toContain("Responsibility");
  });

  test("a declared relationship without its prose section is refused", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units["core/model"].sections.relationships = [];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "declared-relationship-without-prose",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("core/store");
    expect(refusal!.detail).toContain("depends-on");
  });

  test("a candidate whose prose basis differs from the source architecture is refused", () => {
    const source = tempDir();
    writeValid(source);
    const candidate = tempDir();
    const arch = baseArchitecture(candidate);
    arch.units["core/model"].proseBasis = "moved-basis";
    writeArchitecture(candidate, arch);

    const refused = validateArchitecture(candidate, { sourceDir: source });
    expect(refused.ok).toBe(false);
    const refusal = refused.refusals.find(
      (r) => r.rule === "prose-basis-moved",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.detail).toContain("moved-basis");
    expect(refusal!.detail).toContain("model-basis");

    arch.units["core/model"].proseBasis = "model-basis";
    writeArchitecture(candidate, arch);
    expect(validateArchitecture(candidate, { sourceDir: source })).toEqual({
      ok: true,
      refusals: [],
    });
  });

  test("a unit missing its prose basis is refused", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    delete arch.units["core/model"].proseBasis;
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "missing-prose-basis",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
  });

  test("a declared relationship naming an unknown unit is refused", () => {
    const dir = tempDir();
    const arch = baseArchitecture(dir);
    arch.units.cli.declaredRelationships = [
      { target: "ghost", kind: "depends-on", label: "reads" },
    ];
    arch.units.cli.sections.relationships = [
      {
        target: "ghost",
        kind: "depends-on",
        heading: "Relationship: ghost (depends-on)",
        body: "Reads from ghost.",
      },
    ];
    writeArchitecture(dir, arch);
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (r) => r.rule === "unknown-unit-reference",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("cli");
    expect(refusal!.detail).toContain("ghost");
  });
});
