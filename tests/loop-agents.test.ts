/**
 * The loop's agent definitions: the chain's, the close-out's, the level
 * reconcile's, the end-of-effort pass's, and the review loop's. Each declares
 * a structured output matching its per-step schema in `src/loop/steps.ts`, and
 * none holds a `tw_*` tool in its allowlist (the loop's code performs every
 * write in process).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { parse } from "../src/core/frontmatter.js";
import {
  LOOP_AGENTS,
  readSharedProcedure,
  renderAgentFile,
} from "../src/agents/loop-agent-sources.js";
import { envelopeSchema } from "../src/loop/delegation.js";
import {
  ADVISORY_REVIEW_FIELDS_SCHEMA,
  CI_FIX_FIELDS_SCHEMA,
  COHERENCE_FIELDS_SCHEMA,
  DEVIATION_FIELDS_SCHEMA,
  DIAGNOSTIC_FIELDS_SCHEMA,
  EFFORT_REVIEW_FIELDS_SCHEMA,
  HARVEST_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  PR_WRITER_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  REPAIR_FIELDS_SCHEMA,
  SPLIT_FIELDS_SCHEMA,
  SUITE_GATE_FIELDS_SCHEMA,
  TDD_FIELDS_SCHEMA,
  TRIAGE_FIELDS_SCHEMA,
  VERIFY_FIELDS_SCHEMA,
} from "../src/loop/steps.js";

const CANONICAL_SENTENCE =
  "If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.";

const AGENTS: Array<[string, unknown]> = [
  ["loop-tdd-worker", TDD_FIELDS_SCHEMA],
  ["loop-slice-verifier", VERIFY_FIELDS_SCHEMA],
  ["loop-deviation-reporter", DEVIATION_FIELDS_SCHEMA],
  ["loop-land-worker", LAND_FIELDS_SCHEMA],
  ["loop-ci-fixer", CI_FIX_FIELDS_SCHEMA],
  ["loop-harvest-worker", HARVEST_FIELDS_SCHEMA],
  ["loop-architecture-reconciler", RECONCILE_FIELDS_SCHEMA],
  ["loop-advisory-reviewer", ADVISORY_REVIEW_FIELDS_SCHEMA],
  ["loop-coherence-refactorer", COHERENCE_FIELDS_SCHEMA],
  ["loop-test-runner", SUITE_GATE_FIELDS_SCHEMA],
  ["loop-effort-reviewer", EFFORT_REVIEW_FIELDS_SCHEMA],
  ["loop-triage", TRIAGE_FIELDS_SCHEMA],
  ["loop-pr-writer", PR_WRITER_FIELDS_SCHEMA],
  ["loop-diagnostic", DIAGNOSTIC_FIELDS_SCHEMA],
  ["loop-split", SPLIT_FIELDS_SCHEMA],
  ["loop-repairer", REPAIR_FIELDS_SCHEMA],
];

function readAgent(name: string): string {
  return readFileSync(join(process.cwd(), "agents", `${name}.md`), "utf-8");
}

describe.each(AGENTS)("agent %s", (name, fieldsSchema) => {
  const content = readAgent(name);
  const doc = parse(content);

  test("declares structured output matching its per-step schema", () => {
    const raw = doc.data.outputSchema;
    expect(typeof raw).toBe("string");
    const declared = JSON.parse(String(raw));
    expect(declared).toEqual(
      envelopeSchema(fieldsSchema as Record<string, unknown>),
    );
  });

  test("holds no tw_* tool in its allowlist", () => {
    const tools = String(doc.data.tools ?? "")
      .split(",")
      .map((tool) => tool.trim())
      .filter((tool) => tool !== "");
    expect(tools).not.toContain("tw_feedback");
    expect(tools.filter((tool) => tool.startsWith("tw_"))).toEqual([]);
  });

  test("runs fresh with the project context and carries the canonical ladder sentence", () => {
    expect(doc.data.name).toBe(name);
    expect(doc.data.defaultContext).toBe("fresh");
    expect(doc.data.inheritProjectContext).toBe(true);
    expect(String(doc.data.description ?? "").length).toBeGreaterThan(10);
    expect(content).toContain(CANONICAL_SENTENCE);
  });

  test("is exactly what the one schema source renders for its step", () => {
    expect(
      renderAgentFile(content),
      `${name}.md drifted from src/loop/steps.ts; run npm run agents:sync`,
    ).toBe(content);
  });
});

describe("the one schema source (agent-schema-source)", () => {
  test("maps every loop agent, and only the loop agents, to a step schema", () => {
    expect(LOOP_AGENTS.map((agent) => agent.name)).toEqual(
      AGENTS.map(([name]) => name),
    );
  });
});

/** The six loop agents that shadow an existing role, the role, and its procedure. */
const SHARED_PAIRS = [
  ["tdd-worker", "loop-tdd-worker", "tdd-procedure"],
  ["slice-verifier", "loop-slice-verifier", "verify-procedure"],
  ["deviation-reporter", "loop-deviation-reporter", "deviation-procedure"],
  ["land-worker", "loop-land-worker", "land-procedure"],
  ["coherence-refactorer", "loop-coherence-refactorer", "coherence-procedure"],
  ["test-runner", "loop-test-runner", "test-runner-procedure"],
] as const;

describe("the shared procedure source (agent-procedure-source)", () => {
  test.each(SHARED_PAIRS)(
    "%s and %s carry the one %s block",
    (existing, loop, procedure) => {
      const fragment = readSharedProcedure(procedure);
      const block = new RegExp(
        `<!-- shared:${procedure}:start -->\\n([\\s\\S]*?)\\n<!-- shared:${procedure}:end -->`,
      );
      for (const name of [existing, loop]) {
        const content = readAgent(name);
        const matched = block.exec(content);
        expect(
          matched,
          `${name}.md carries no ${procedure} block`,
        ).not.toBeNull();
        expect(
          matched![1],
          `${name}.md drifted from the shared ${procedure}`,
        ).toBe(fragment.trim());
        expect(
          renderAgentFile(content),
          `${name}.md is not rendered from its source`,
        ).toBe(content);
      }
    },
  );

  test.each(SHARED_PAIRS)(
    "%s states plainly how it differs from the shared procedure",
    (_existing, loop) => {
      expect(readAgent(loop)).toMatch(/^## Loop differences$/m);
    },
  );
});

describe("the loop tdd worker reports a change, not a divergence output", () => {
  test("loop-tdd-worker names its changed paths and test files without the wrong label", () => {
    const content = readAgent("loop-tdd-worker");
    expect(content).not.toMatch(/divergence output/i);
    expect(content).toMatch(/changed_paths/);
    expect(content).toMatch(/test_files/);
  });
});
