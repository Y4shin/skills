import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  readArchitecture,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
  type DeclaredRelationship,
  type ExceptionEntry,
  type ExternalRules,
  type RelationshipProse,
  type UndeclaredEdge,
} from "../src/arch/model.js";
import {
  LEGEND_MARKERS,
  pill,
  renderDiagram,
  renderLegend,
} from "../src/arch/diagram.js";
import { validateArchitecture } from "../src/arch/validate.js";

const INIT =
  '%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%';

interface UnitOptions {
  declaredRelationships?: DeclaredRelationship[];
  undeclaredEdges?: UndeclaredEdge[];
  exceptions?: ExceptionEntry[];
  externalRules?: ExternalRules;
  observed?: string[];
  relationships?: RelationshipProse[];
  proseBasis?: string;
}

function unit(
  name: string,
  parent: string,
  opts: UnitOptions = {},
): ArchitectureUnit {
  const id = name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name;
  return {
    id,
    name,
    parent,
    selectors: [{ form: "path-prefix", value: `src/${name}` }],
    declaredRelationships: opts.declaredRelationships ?? [],
    intendedApi: [],
    externalRules: opts.externalRules ?? { allow: [], forbid: [] },
    exceptions: opts.exceptions ?? [],
    undeclaredEdges: opts.undeclaredEdges ?? [],
    proseBasis: opts.proseBasis ?? `${id}-basis`,
    extra: {},
    sections: {
      responsibility: `${name} responsibility.`,
      boundary: `${name} boundary.`,
      rationale: `${name} rationale.`,
      owns: [`${name} code`],
      doesNotOwn: [],
      provides: [],
      relationships: opts.relationships ?? [],
      observed: opts.observed ?? ["no outgoing dependency on another unit"],
    },
  };
}

function sampleArchitecture(rootDir = ""): Architecture {
  const units: Record<string, ArchitectureUnit> = {
    plugin: unit("plugin", "", {
      declaredRelationships: [
        {
          target: "core",
          kind: "depends-on",
          label: "runs the workflow algorithms",
        },
      ],
      observed: ["depends on core: 3 reference sites"],
      relationships: [
        {
          target: "core",
          kind: "depends-on",
          heading: "Relationship: core (depends-on)",
          body: "Runs the workflow algorithms.",
        },
      ],
    }),
    core: unit("core", "", {
      observed: [
        "children: core/model, core/store",
        "scope files: 5",
        "gaps: none",
      ],
    }),
    "core/model": unit("core/model", "core", {
      declaredRelationships: [
        {
          target: "core/store",
          kind: "depends-on",
          label: "reads records",
        },
        {
          target: "tools",
          kind: "depends-on",
          label: "prepares tool args",
        },
      ],
      undeclaredEdges: [
        {
          target: "cli",
          status: "open",
          reason: "observed at HEAD: 1 reference site.",
        },
      ],
      exceptions: [
        {
          target: "legacy",
          rule: "no-legacy",
          reason: "shared record types",
        },
      ],
      externalRules: { allow: [], forbid: ["no-legacy"] },
      observed: [
        "depends on core/store: 2 reference sites",
        "depends on cli: 1 reference site",
      ],
      relationships: [
        {
          target: "core/store",
          kind: "depends-on",
          heading: "Relationship: core/store (depends-on)",
          body: "Reads records.",
        },
        {
          target: "tools",
          kind: "depends-on",
          heading: "Relationship: tools (depends-on)",
          body: "Prepares tool arguments.",
        },
      ],
    }),
    "core/store": unit("core/store", "core"),
    cli: unit("cli", ""),
    tools: unit("tools", ""),
    legacy: unit("legacy", ""),
  };
  return { rootDir, describedCommit: "abc123", units };
}

function mermaidPill(glyph: string): string {
  return pill(glyph, "mermaid");
}

function lineFor(diagram: string, needle: string): string {
  const line = diagram
    .split("\n")
    .find((candidate) => candidate.includes(needle));
  expect(line, `no line containing ${needle}`).toBeDefined();
  return line!;
}

describe("pill", () => {
  test("renders an inline SVG in markdown context", () => {
    const svg = pill("?", "markdown");
    expect(svg).toContain("<svg");
    expect(svg).toContain('fill="#c0392b"');
    expect(svg).toContain(">?</text>");
    expect(svg).not.toContain("style=");
  });

  test("renders a styled span in mermaid context with rgb colours and no hex", () => {
    const span = pill("?", "mermaid");
    expect(span).toContain("<span style='background:rgb(192,57,43)");
    expect(span).toContain(">?</span>");
    expect(span).not.toContain("#");
  });

  test.each([
    ["?", "rgb(192,57,43)", "#c0392b"],
    ["∅", "rgb(180,83,9)", "#b45309"],
    ["≠", "rgb(71,85,105)", "#475569"],
    ["+", "rgb(30,126,52)", "#1e7e34"],
    ["▲", "rgb(192,57,43)", "#c0392b"],
    ["◆", "rgb(180,83,9)", "#b45309"],
    ["~", "rgb(107,114,128)", "#6b7280"],
    ["★", "rgb(29,78,216)", "#1d4ed8"],
    ["✕", "rgb(17,24,39)", "#111827"],
    ["!", "rgb(161,98,7)", "#a16207"],
  ])("covers glyph %s in both contexts", (glyph, rgb, hex) => {
    expect(pill(glyph, "markdown")).toContain(`fill="${hex}"`);
    expect(pill(glyph, "mermaid")).toContain(`background:${rgb}`);
  });

  test("an unknown glyph is refused", () => {
    expect(() => pill("Z", "markdown")).toThrow(/Z/);
  });
});

describe("root diagram", () => {
  test("opens with the init directive and quotes every node and edge label", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "root");
    const lines = diagram.split("\n");
    expect(lines[0]).toBe("```mermaid");
    expect(lines[1]).toBe(INIT);
    expect(lines[2]).toBe("graph TD");
    expect(lines[lines.length - 1]).toBe("```");
    for (const name of ["cli", "core", "legacy", "plugin", "tools"]) {
      expect(diagram).toContain(`  ${name}["${name}"]`);
    }
    expect(lineFor(diagram, "plugin -->").trim()).toBe(
      'plugin -->|"runs the workflow algorithms"| core',
    );
  });

  test("draws the undeclared, unobserved and exception states with their pills", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "root");

    const undeclared = lineFor(diagram, `${mermaidPill("?")} cli`).trim();
    expect(undeclared).toBe(`core -.->|"${mermaidPill("?")} cli"| cli`);
    const unobserved = lineFor(
      diagram,
      `${mermaidPill("∅")} prepares tool args`,
    ).trim();
    expect(unobserved).toBe(
      `core -.->|"${mermaidPill("∅")} prepares tool args"| tools`,
    );
    const exception = lineFor(
      diagram,
      `${mermaidPill("≠")} shared record types`,
    ).trim();
    expect(exception).toBe(
      `core -->|"${mermaidPill("≠")} shared record types"| legacy`,
    );
  });

  test("colours only the model states, with the edge index of each coloured edge", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "root");
    expect(lineFor(diagram, "stroke:#c0392b").trim()).toBe(
      "linkStyle 0 stroke:#c0392b",
    );
    expect(lineFor(diagram, "stroke:#475569").trim()).toBe(
      "linkStyle 1 stroke:#475569",
    );
    expect(lineFor(diagram, "stroke:#b45309").trim()).toBe(
      "linkStyle 2 stroke:#b45309",
    );
    expect(diagram).not.toContain("linkStyle 3");
  });

  test("no literal text marker survives for a model state", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "root");
    for (const marker of ["[ND]", "[U]", "[EX]"]) {
      expect(diagram).not.toContain(marker);
    }
  });
});

describe("per-unit diagram", () => {
  test("renders the sub-units of a subdivided unit with quoted fully qualified labels", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "core");
    const lines = diagram.split("\n");
    expect(lines[0]).toBe("```mermaid");
    expect(lines[1]).toBe(INIT);
    expect(lines[2]).toBe("graph TD");
    expect(diagram).toContain('  core-model["core/model"]');
    expect(diagram).toContain('  core-store["core/store"]');
  });

  test("draws declared, undeclared, unobserved and exception edges of the children", () => {
    const arch = sampleArchitecture();
    const diagram = renderDiagram(arch, "core");
    expect(lineFor(diagram, "reads records").trim()).toBe(
      'core-model -->|"reads records"| core-store',
    );
    expect(lineFor(diagram, `${mermaidPill("?")} cli`).trim()).toBe(
      `core-model -.->|"${mermaidPill("?")} cli"| cli`,
    );
    expect(
      lineFor(diagram, `${mermaidPill("∅")} prepares tool args`).trim(),
    ).toBe(`core-model -.->|"${mermaidPill("∅")} prepares tool args"| tools`);
    expect(
      lineFor(diagram, `${mermaidPill("≠")} shared record types`).trim(),
    ).toBe(`core-model -->|"${mermaidPill("≠")} shared record types"| legacy`);
  });

  test("accepts the unit object as well as its name", () => {
    const arch = sampleArchitecture();
    const byName = renderDiagram(arch, "core");
    const byUnit = renderDiagram(arch, arch.units.core);
    expect(byUnit).toBe(byName);
  });

  test("refuses a leaf unit and an unknown unit", () => {
    const arch = sampleArchitecture();
    expect(() => renderDiagram(arch, "core/store")).toThrow(/core\/store/);
    expect(() => renderDiagram(arch, "ghost")).toThrow(/ghost/);
  });
});

describe("diagram legend", () => {
  test("the fixed comment markers are exported", () => {
    expect(LEGEND_MARKERS).toEqual({
      start: "<!-- arch-diagram-legend:start -->",
      end: "<!-- arch-diagram-legend:end -->",
    });
  });

  test("the regular legend sits between the markers and names only the model's own symbols", () => {
    const legend = renderLegend("regular");
    expect(legend.startsWith(LEGEND_MARKERS.start)).toBe(true);
    expect(legend.endsWith(LEGEND_MARKERS.end)).toBe(true);
    expect(legend.split(LEGEND_MARKERS.start)).toHaveLength(2);
    expect(legend.split(LEGEND_MARKERS.end)).toHaveLength(2);
    expect(legend).toContain(pill("?", "markdown"));
    expect(legend).toContain(pill("∅", "markdown"));
    expect(legend).toContain(pill("≠", "markdown"));
    expect(legend).toMatch(/solid arrow/i);
    expect(legend).toMatch(/dashed red arrow/i);
    expect(legend).toMatch(/dashed amber arrow/i);
    expect(legend).toMatch(/grey-blue arrow/i);
    for (const glyph of ["+", "▲", "◆", "~", "★", "✕"]) {
      expect(legend).not.toContain(pill(glyph, "markdown"));
    }
    expect(legend).not.toMatch(
      /diff badges|review aid|structural|fix or optimization|removed/i,
    );
  });

  test("the extended legend is the regular one plus one line naming the review badges", () => {
    const regular = renderLegend("regular");
    const extended = renderLegend("extended");
    expect(extended.startsWith(LEGEND_MARKERS.start)).toBe(true);
    expect(extended.endsWith(LEGEND_MARKERS.end)).toBe(true);
    expect(extended.split(LEGEND_MARKERS.start)).toHaveLength(2);
    expect(extended.split(LEGEND_MARKERS.end)).toHaveLength(2);

    const regularLines = regular.split("\n").slice(0, -1);
    const extendedLines = extended.split("\n").slice(0, -1);
    expect(extendedLines.slice(0, regularLines.length)).toEqual(regularLines);
    const added = extendedLines
      .slice(regularLines.length)
      .filter((line) => line.trim() !== ">" && line.trim() !== "");
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/diff badges in this diagram/i);

    expect(extended).toContain(pill("?", "markdown"));
    for (const glyph of ["+", "▲", "◆", "~", "★", "✕"]) {
      expect(extended).toContain(pill(glyph, "markdown"));
    }
    expect(added[0]).toMatch(/\bnew\b/);
    expect(added[0]).toMatch(/structural-import/);
    expect(added[0]).toMatch(/fix or optimization/);
    expect(added[0]).toMatch(/feature/);
    expect(added[0]).toMatch(/removed/);
  });
});

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-diagram-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeDescribed(rootDir: string): Architecture {
  const arch = sampleArchitecture(rootDir);
  arch.legend = renderLegend("regular");
  arch.diagram = renderDiagram(arch, "root");
  arch.units.core.sections.diagram = renderDiagram(arch, "core");
  writeArchitecture(rootDir, arch);
  return arch;
}

function headingCounts(path: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match === null) continue;
    counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  return counts;
}

describe("written description", () => {
  test("a legend and diagrams round-trip and leave no duplicated section heading", () => {
    const dir = tempDir();
    const written = writeDescribed(dir);
    const read = readArchitecture(dir);
    expect(read.legend).toBe(renderLegend("regular"));
    expect(read.diagram).toBe(renderDiagram(written, "root"));
    expect(read.units.core.sections.diagram).toBe(
      renderDiagram(written, "core"),
    );
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });

    for (const file of ["index.md", "core/index.md", "core/model.md"]) {
      const counts = headingCounts(join(dir, file));
      for (const [heading, count] of counts) {
        expect(count, `${file} repeats '## ${heading}'`).toBe(1);
      }
    }
  });

  test("a file with a duplicated section heading is refused", () => {
    const dir = tempDir();
    writeDescribed(dir);
    const unitPath = join(dir, "core", "model.md");
    writeFileSync(
      unitPath,
      `${readFileSync(unitPath, "utf-8")}\n## Responsibility\n\nduplicated.\n`,
      "utf-8",
    );
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (candidate) => candidate.rule === "duplicate-heading",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core/model");
    expect(refusal!.path).toBe("core/model.md");
    expect(refusal!.detail).toContain("Responsibility");
  });

  test("the root index with a duplicated heading is refused as well", () => {
    const dir = tempDir();
    writeDescribed(dir);
    const indexPath = join(dir, "index.md");
    writeFileSync(
      indexPath,
      `${readFileSync(indexPath, "utf-8")}\n## Overview\n\nduplicated.\n`,
      "utf-8",
    );
    const result = validateArchitecture(dir);
    expect(result.ok).toBe(false);
    const refusal = result.refusals.find(
      (candidate) => candidate.rule === "duplicate-heading",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.path).toBe("index.md");
    expect(refusal!.detail).toContain("Overview");
  });
});

describe("new prose", () => {
  const emoji = /\p{Extended_Pictographic}|\uFE0F/u;
  const glyphs = ["?", "∅", "≠", "+", "▲", "◆", "~", "★", "✕", "!"];

  test("the legends and diagrams carry no emoji and no em-dash", () => {
    const arch = sampleArchitecture();
    const rendered = [
      renderLegend("regular"),
      renderLegend("extended"),
      renderDiagram(arch, "root"),
      renderDiagram(arch, "core"),
    ];
    for (const text of rendered) {
      expect(text).not.toMatch(emoji);
      expect(text).not.toContain("\u2014");
    }
  });

  test("every pill carries no emoji and no em-dash", () => {
    for (const glyph of glyphs) {
      for (const context of ["markdown", "mermaid"] as const) {
        const rendered = pill(glyph, context);
        expect(rendered).not.toMatch(emoji);
        expect(rendered).not.toContain("\u2014");
      }
    }
  });

  test("the new module's prose carries no em-dash", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "arch", "diagram.ts"),
      "utf-8",
    );
    expect(source).not.toContain("\u2014");
  });
});
