/**
 * The mermaid parser gate: every produced diagram, plain and with the review
 * pills, is parsed through a real mermaid parser rather than inspected.
 */

import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, test } from "vitest";
import type { Architecture, ArchitectureUnit } from "../src/arch/model.js";
import { pill, renderDiagram } from "../src/arch/diagram.js";

const INIT =
  '%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%';

let parseMermaid: (text: string) => Promise<unknown>;

function installDom(): void {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    pretendToBeVisual: true,
  });
  const scope = globalThis as unknown as Record<string, unknown>;
  scope.window = dom.window;
  scope.document = dom.window.document;
  scope.Element = dom.window.Element;
  scope.Node = dom.window.Node;
  scope.SVGElement = dom.window.SVGElement;
  scope.HTMLElement = dom.window.HTMLElement;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
}

beforeAll(async () => {
  installDom();
  const mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false });
  parseMermaid = (text: string) => mermaid.parse(text);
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

function nestedArchitecture(): Architecture {
  const units: Record<string, ArchitectureUnit> = {
    alpha: unit("alpha", "", {
      sections: {
        responsibility: "alpha responsibility.",
        boundary: "alpha boundary.",
        rationale: "alpha rationale.",
        owns: ["alpha code"],
        doesNotOwn: [],
        provides: [],
        relationships: [],
        observed: ["children: alpha/one, alpha/two"],
      },
    }),
    "alpha/one": unit("alpha/one", "alpha", {
      sections: {
        responsibility: "alpha/one responsibility.",
        boundary: "alpha/one boundary.",
        rationale: "alpha/one rationale.",
        owns: ["alpha/one code"],
        doesNotOwn: [],
        provides: [],
        relationships: [],
        observed: ["children: alpha/one/deep"],
      },
    }),
    "alpha/one/deep": unit("alpha/one/deep", "alpha/one", {
      declaredRelationships: [
        {
          target: "alpha/two",
          kind: "depends-on",
          label: 'reads "records" from two',
        },
        {
          target: "gamma",
          kind: "depends-on",
          label: "prepares tool args",
        },
      ],
      undeclaredEdges: [
        { target: "beta", status: "open", reason: "observed at HEAD." },
      ],
      exceptions: [
        { target: "delta", rule: "no-delta", reason: "shared record types" },
      ],
      sections: {
        responsibility: "deep responsibility.",
        boundary: "deep boundary.",
        rationale: "deep rationale.",
        owns: ["deep code"],
        doesNotOwn: [],
        provides: [],
        relationships: [],
        observed: [
          "depends on alpha/two: 1 reference site",
          "depends on beta: 1 reference site",
        ],
      },
    }),
    "alpha/two": unit("alpha/two", "alpha"),
    beta: unit("beta", ""),
    gamma: unit("gamma", ""),
    delta: unit("delta", ""),
  };
  return { rootDir: "", describedCommit: "abc123", units };
}

function diagramsOf(arch: Architecture): string[] {
  return [
    renderDiagram(arch, "root"),
    renderDiagram(arch, "alpha"),
    renderDiagram(arch, "alpha/one"),
  ];
}

function sourceOf(block: string): string {
  const lines = block.split("\n");
  expect(lines[0]).toBe("```mermaid");
  expect(lines[lines.length - 1]).toBe("```");
  expect(lines[1]).toBe(INIT);
  return lines.slice(1, -1).join("\n");
}

/** Add the review pills the review-aid layer puts on changed nodes and edges. */
function withReviewPills(block: string): string {
  return block
    .split("\n")
    .map((line) => {
      const node = /^(\s+)([A-Za-z0-9_-]+)\["(.+)"\]$/.exec(line);
      if (node !== null) {
        return `${node[1]}${node[2]}["${pill("▲", "mermaid")} ${node[3]}"]`;
      }
      const edge =
        /^(\s+)([A-Za-z0-9_-]+) (-->|-\.->)\|"(.+)"\| ([A-Za-z0-9_-]+)$/.exec(
          line,
        );
      if (edge !== null) {
        return `${edge[1]}${edge[2]} ${edge[3]}|"${pill("+", "mermaid")} ${edge[4]}"| ${edge[5]}`;
      }
      return line;
    })
    .join("\n");
}

describe("real mermaid parser gate", () => {
  test("the parser rejects a broken diagram, so the gate is not a stub", async () => {
    await expect(parseMermaid('graph TD\n  broken["oops"\n')).rejects.toThrow();
  });

  test("every plain diagram of the model parses", async () => {
    const arch = nestedArchitecture();
    for (const block of diagramsOf(arch)) {
      await expect(parseMermaid(sourceOf(block))).resolves.toBeDefined();
    }
  });

  test("every diagram with the review pills parses", async () => {
    const arch = nestedArchitecture();
    for (const block of diagramsOf(arch)) {
      const marked = withReviewPills(block);
      expect(marked).not.toBe(block);
      expect(marked).toContain(pill("▲", "mermaid"));
      expect(marked).toContain(pill("+", "mermaid"));
      await expect(parseMermaid(sourceOf(marked))).resolves.toBeDefined();
    }
  });

  test.each(["?", "∅", "≠", "+", "▲", "◆", "~", "★", "✕", "!", "±"])(
    "the %s pill parses inside node and edge labels",
    async (glyph) => {
      const diagram = [
        '%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%',
        "graph TD",
        `  alpha["${pill(glyph, "mermaid")} alpha"]`,
        `  beta["beta"]`,
        `  alpha -->|"${pill(glyph, "mermaid")} a few words"| beta`,
      ].join("\n");
      await expect(parseMermaid(diagram)).resolves.toBeDefined();
    },
  );
});
