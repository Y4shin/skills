import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { dump } from "../src/core/frontmatter.js";
import { readArchitecture, writeArchitecture } from "../src/arch/model.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-model-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function rootDoc(): string {
  return dump({
    data: {
      type: "architecture",
      version: 1,
      described_commit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971",
      providers: [
        {
          language: "typescript",
          provider: "native-ts",
          tier: "native-semantic",
          provider_version: "5.9.2",
        },
      ],
      replacement_history: [],
    },
    body: `# Architecture

## Overview

The system has a core unit with two children and a cli unit.

<!-- arch-diagram-legend:start -->
legend text
<!-- arch-diagram-legend:end -->

## Diagram

\`\`\`mermaid
graph TD
  core["core"]
  cli["cli"]
\`\`\`

## Units

- cli
- core
  - core/model
  - core/store
`,
  });
}

function coreIndexDoc(): string {
  return dump({
    data: {
      type: "unit",
      id: "core",
      parent: "",
      selectors: [{ form: "path-prefix", value: "src/core" }],
      declared_relationships: [],
      intended_api: [],
      external_rules: { allow: [], forbid: [] },
      exceptions: [],
      undeclared_edges: [],
      prose_basis: "core0001",
    },
    body: `# core

## Responsibility

Shared domain model.

## Boundary

No CLI and no persistence.

## Rationale

One shared vocabulary.

## Owns

- the shared record model

## Does not own

- persistence (core/store)

## Provides

- the shared record helpers

## Observed

- no outgoing dependency on another unit
- no direct ownership: subdivided into core/model, core/store
- scope files: 3, owned by sub-units: 3, gaps: none

## Diagram

\`\`\`mermaid
graph TD
  core-model["core/model"]
  core-store["core/store"]
\`\`\`
`,
  });
}

function coreModelDoc(): string {
  return dump({
    data: {
      type: "unit",
      id: "model",
      parent: "core",
      selectors: [{ form: "path-prefix", value: "src/core/model" }],
      declared_relationships: [
        { target: "core/store", kind: "depends-on", label: "reads records" },
      ],
      intended_api: ["buildModel"],
      external_rules: { allow: ["yaml"], forbid: ["no-fs"] },
      exceptions: [
        { target: "node:fs", rule: "no-fs", reason: "fixture exception" },
      ],
      undeclared_edges: [
        { target: "cli", status: "rejected", reason: "not a dependency" },
      ],
      prose_basis: "model001",
      prose_recheck: {
        status: "cleared",
        how: "prose edited at this update",
        source_basis: "model001",
      },
    },
    body: `# core/model

## Responsibility

Reads and shapes records.

## Boundary

No file input and no process spawning.

## Rationale

The record shape is shared by more than one caller.

## Owns

- the record model

## Does not own

- record persistence (core/store)

## Provides

- the record model (buildModel)

## Relationship: core/store (depends-on)

Reads records back from the store.

## Observed

- depends on core/store: 2 reference sites (src/core/model/model.ts:1 imports ../store.js)
`,
  });
}

function coreStoreDoc(): string {
  return dump({
    data: {
      type: "unit",
      id: "store",
      parent: "core",
      selectors: [{ form: "path-prefix", value: "src/core/store" }],
      declared_relationships: [],
      intended_api: ["readRecord"],
      external_rules: { allow: ["node:fs"], forbid: [] },
      exceptions: [],
      undeclared_edges: [],
      prose_basis: "store001",
    },
    body: `# core/store

## Responsibility

Owns record persistence.

## Boundary

No record shaping.

## Rationale

One write path.

## Owns

- record persistence

## Does not own

- the record model (core/model)

## Provides

- record reads (readRecord)

## Observed

- no outgoing dependency on another unit
`,
  });
}

function cliDoc(): string {
  return dump({
    data: {
      type: "unit",
      id: "cli",
      parent: "",
      selectors: [{ form: "path-prefix", value: "src/cli.ts" }],
      declared_relationships: [
        { target: "core/model", kind: "depends-on", label: "shapes records" },
      ],
      intended_api: ["main"],
      external_rules: { allow: [], forbid: [] },
      exceptions: [],
      undeclared_edges: [],
      prose_basis: "cli0001",
    },
    body: `# cli

## Responsibility

Parses arguments and prints results.

## Boundary

No persistence.

## Rationale

One entry point.

## Owns

- the command line entry

## Does not own

- record shaping (core/model)

## Provides

- the command line entry (main)

## Relationship: core/model (depends-on)

The CLI asks core/model for records.

## Observed

- depends on core/model: 1 reference site (src/cli.ts:1 imports ./core/model.js)
`,
  });
}

function writeFixture(dir: string): void {
  mkdirSync(join(dir, "core"), { recursive: true });
  writeFileSync(join(dir, "index.md"), rootDoc(), "utf-8");
  writeFileSync(join(dir, "core", "index.md"), coreIndexDoc(), "utf-8");
  writeFileSync(join(dir, "core", "model.md"), coreModelDoc(), "utf-8");
  writeFileSync(join(dir, "core", "store.md"), coreStoreDoc(), "utf-8");
  writeFileSync(join(dir, "cli.md"), cliDoc(), "utf-8");
}

function markdownFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".md")) out.push(relative(dir, path));
    }
  };
  walk(dir);
  return out.sort();
}

describe("architecture model: read and write", () => {
  test("a description with a root index, leaf units and a subdivided unit reads and writes back byte-identically", () => {
    const dir = tempDir();
    writeFixture(dir);
    const before = Object.fromEntries(
      markdownFiles(dir).map((rel) => [
        rel,
        readFileSync(join(dir, rel), "utf-8"),
      ]),
    );

    const arch = readArchitecture(dir);
    writeArchitecture(dir, arch);

    const after = Object.fromEntries(
      markdownFiles(dir).map((rel) => [
        rel,
        readFileSync(join(dir, rel), "utf-8"),
      ]),
    );
    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const rel of Object.keys(before)) {
      expect(after[rel], rel).toBe(before[rel]);
    }
  });

  test("reads the root provenance, the unit tree by fully qualified name, and the authored fields", () => {
    const dir = tempDir();
    writeFixture(dir);
    const arch = readArchitecture(dir);

    expect(arch.rootDir).toBe(dir);
    expect(arch.describedCommit).toBe(
      "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971",
    );
    expect(Object.keys(arch.units).sort()).toEqual([
      "cli",
      "core",
      "core/model",
      "core/store",
    ]);
    expect(arch.units["core/model"].parent).toBe("core");
    expect(arch.units["core/model"].selectors).toEqual([
      { form: "path-prefix", value: "src/core/model" },
    ]);
    expect(arch.units["core/model"].declaredRelationships).toEqual([
      { target: "core/store", kind: "depends-on", label: "reads records" },
    ]);
    expect(arch.units["core/model"].proseBasis).toBe("model001");
    expect(arch.units["core/model"].proseRecheck).toEqual({
      status: "cleared",
      how: "prose edited at this update",
      source_basis: "model001",
    });
    expect(arch.units["core/model"].externalRules).toEqual({
      allow: ["yaml"],
      forbid: ["no-fs"],
    });
    expect(arch.units["core/model"].sections.responsibility).toBe(
      "Reads and shapes records.",
    );
    expect(arch.units["core/model"].sections.doesNotOwn).toEqual([
      { what: "record persistence", unit: "core/store" },
    ]);
    expect(arch.units["core/model"].sections.provides).toEqual([
      "the record model (buildModel)",
    ]);
    expect(arch.units["core/model"].sections.relationships).toEqual([
      {
        target: "core/store",
        kind: "depends-on",
        heading: "Relationship: core/store (depends-on)",
        body: "Reads records back from the store.",
      },
    ]);
    expect(arch.units.core.sections.diagram).toContain("graph TD");
    expect(arch.legend).toContain("arch-diagram-legend:start");
    expect(arch.overview).toBe(
      "The system has a core unit with two children and a cli unit.",
    );
  });

  test("writes fixed prose headers in fixed order and chooses the unit form by children", () => {
    const dir = tempDir();
    writeFixture(dir);
    const arch = readArchitecture(dir);
    writeArchitecture(dir, arch);

    const model = readFileSync(join(dir, "core", "model.md"), "utf-8");
    const headings = [...model.matchAll(/^## .+$/gm)].map((m) => m[0]);
    expect(headings).toEqual([
      "## Responsibility",
      "## Boundary",
      "## Rationale",
      "## Owns",
      "## Does not own",
      "## Provides",
      "## Relationship: core/store (depends-on)",
      "## Observed",
    ]);
    expect(model).not.toContain("## Diagram");
    // The subdivided unit stays a directory whose index file describes it.
    expect(readFileSync(join(dir, "core", "index.md"), "utf-8")).toContain(
      "## Diagram",
    );
    expect(markdownFiles(dir)).toEqual([
      "cli.md",
      "core/index.md",
      "core/model.md",
      "core/store.md",
      "index.md",
    ]);
  });

  test("read ignores review-aid marks, so a candidate reads as the model it is", () => {
    const dir = tempDir();
    writeFixture(dir);
    const marked = dump({
      data: {
        type: "unit",
        id: "cli",
        parent: "",
        selectors: [{ form: "path-prefix", value: "src/cli.ts" }],
        declared_relationships: [
          { target: "core/model", kind: "depends-on", label: "shapes records" },
        ],
        intended_api: ["main"],
        external_rules: { allow: [], forbid: [] },
        exceptions: [],
        undeclared_edges: [],
        prose_basis: "cli0001",
      },
      body: `# cli <span><b>structural</b></span>

## Responsibility

<mark>Parses arguments and prints results.</mark>

## Boundary

No persistence.

## Rationale

One entry point.

## Owns

- the command line entry

## Does not own

- record shaping (core/model)

## Provides

- the command line entry (main)

## Relationship: core/model (depends-on) <span>+ NEW EDGE</span>

The CLI asks core/model for records.

## Observed

<div data-arch-note="true"><b>Edge added</b></div>
- ± <mark>depends on core/model: 1 reference site</mark>
`,
    });
    writeFileSync(join(dir, "cli.md"), marked, "utf-8");

    const arch = readArchitecture(dir);
    const cli = arch.units.cli;
    expect(cli.sections.responsibility).toBe(
      "Parses arguments and prints results.",
    );
    expect(cli.sections.relationships).toHaveLength(1);
    expect(cli.sections.relationships[0].body).toBe(
      "The CLI asks core/model for records.",
    );
    expect(cli.sections.observed).toEqual([
      "depends on core/model: 1 reference site",
    ]);

    writeArchitecture(dir, arch);
    const plain = readFileSync(join(dir, "cli.md"), "utf-8");
    expect(plain).not.toContain("<mark>");
    expect(plain).not.toContain("<span>");
    expect(plain).not.toContain("±");
    expect(plain).not.toContain("data-arch-note");
  });
});
