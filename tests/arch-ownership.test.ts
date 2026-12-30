import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  declaredRelationshipCovers,
  readArchitecture,
  resolveDeclaredRelationship,
  resolveOwner,
  selectorConflicts,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
} from "../src/arch/model.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-ownership-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function makeUnit(
  name: string,
  parent: string,
  selectors: Array<{ form: string; value: string }>,
  declared: ArchitectureUnit["declaredRelationships"] = [],
): ArchitectureUnit {
  const id = name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name;
  return {
    id,
    name,
    parent,
    path: "",
    selectors,
    declaredRelationships: declared,
    intendedApi: [],
    externalRules: { allow: [], forbid: [] },
    exceptions: [],
    undeclaredEdges: [],
    proseBasis: `${id}-basis`,
    extra: {},
    sections: {
      responsibility: "Responsibility.",
      boundary: "Boundary.",
      rationale: "Rationale.",
      owns: [],
      doesNotOwn: [],
      provides: [],
      relationships: declared.map((rel) => ({
        target: rel.target,
        kind: rel.kind,
        heading: `Relationship: ${rel.target} (${rel.kind})`,
        body: "Prose.",
      })),
      observed: ["no outgoing dependency on another unit"],
    },
  };
}

function architectureWith(dir: string): Architecture {
  return {
    rootDir: dir,
    describedCommit: "abc123",
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: "abc123",
    },
    overview: "An architecture.",
    units: {
      root: makeUnit("root", "", [{ form: "path-prefix", value: "src" }]),
      core: makeUnit(
        "core",
        "root",
        [{ form: "path-prefix", value: "src/core" }],
        [{ target: "database", kind: "depends-on", label: "reads records" }],
      ),
      "core/model": makeUnit("core/model", "core", [
        { form: "path-prefix", value: "src/core/model" },
      ]),
      database: makeUnit("database", "root", [
        { form: "path-prefix", value: "src/db" },
        { form: "go-import-prefix", value: "internal/db" },
      ]),
    },
  };
}

describe("architecture ownership resolution", () => {
  test("the single most-specific form-tagged selector owns a source element", () => {
    const dir = tempDir();
    const arch = architectureWith(dir);
    writeArchitecture(dir, arch);
    const read = readArchitecture(dir);

    expect(resolveOwner(read, "src/core/model/record.ts").owner).toBe(
      "core/model",
    );
    expect(resolveOwner(read, "src/core/other.ts").owner).toBe("core");
    expect(resolveOwner(read, "src/elsewhere.ts").owner).toBe("root");
    expect(resolveOwner(read, "src/db/store.ts").owner).toBe("database");
    // A Go import path selector only matches its own form namespace.
    expect(
      resolveOwner(read, {
        form: "go-import-prefix",
        value: "internal/db/schema",
      }).owner,
    ).toBe("database");
    expect(
      resolveOwner(read, { form: "path", value: "internal/db/schema/x.go" })
        .owner,
    ).toBeUndefined();
  });

  test("an exact selector beats a prefix selector and a longer prefix beats a shorter one", () => {
    const dir = tempDir();
    const arch = architectureWith(dir);
    arch.units.database.selectors.push({
      form: "path",
      value: "src/db/legacy.ts",
    });
    writeArchitecture(dir, arch);
    const read = readArchitecture(dir);
    expect(resolveOwner(read, "src/db/legacy.ts").owner).toBe("database");
    // The unit has the exact selector, so the same unit owns it.
    expect(resolveOwner(read, "src/db/legacy.ts").selector?.form).toBe("path");
  });

  test("two units claiming the same element at equal specificity report a tie and a conflict", () => {
    const dir = tempDir();
    const arch = architectureWith(dir);
    arch.units["core/model"].selectors = [
      { form: "path-prefix", value: "src/db" },
    ];
    writeArchitecture(dir, arch);
    const read = readArchitecture(dir);

    const resolved = resolveOwner(read, "src/db/store.ts");
    expect(resolved.owner).toBeUndefined();
    expect(resolved.tied.sort()).toEqual(["core/model", "database"]);
    expect(selectorConflicts(read).length).toBeGreaterThan(0);
  });
});

describe("a parent's declared relationship covers its subtree", () => {
  test("a child's observed edge to a target declared by its parent is covered", () => {
    const dir = tempDir();
    writeArchitecture(dir, architectureWith(dir));
    const arch = readArchitecture(dir);

    expect(declaredRelationshipCovers(arch, "core/model", "database")).toBe(
      true,
    );
    expect(resolveDeclaredRelationship(arch, "core/model", "database")).toEqual(
      {
        unit: "core",
        relationship: {
          target: "database",
          kind: "depends-on",
          label: "reads records",
        },
      },
    );
    expect(declaredRelationshipCovers(arch, "database", "core/model")).toBe(
      false,
    );
  });
});
