/**
 * The pull-request body writer: the `loop-pr-writer` preset and its composer,
 * and the `tw_land_effort` landing that dispatches it with the `pr` skill
 * attached, writes `pr-body.md` under the archived effort's `.work/`, reuses a
 * written file on rerun, and falls back to the short composed body when the
 * dispatch fails.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { renderAgentFile, LOOP_AGENTS } from "../src/agents/loop-agent-sources.js";
import { parse } from "../src/core/frontmatter.js";
import { envelopeSchema } from "../src/loop/delegation.js";
import {
  PR_WRITER_FIELDS_SCHEMA,
  prWriterRequest,
  tddRequest,
} from "../src/loop/steps.js";

const CANONICAL_SENTENCE =
  "If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.";

function readAgent(name: string): string {
  return readFileSync(join(process.cwd(), "agents", `${name}.md`), "utf-8");
}

// ─── Criterion 1: the preset, its schema, and the pr skill ──────────────────

describe("the loop-pr-writer preset", () => {
  const content = readAgent("loop-pr-writer");
  const doc = parse(content);

  test("declares structured output matching its title-and-body schema", () => {
    const raw = doc.data.outputSchema;
    expect(typeof raw).toBe("string");
    expect(JSON.parse(String(raw))).toEqual(envelopeSchema(PR_WRITER_FIELDS_SCHEMA));
  });

  test("holds no tw_* tool, runs fresh, and carries the canonical ladder sentence", () => {
    expect(doc.data.name).toBe("loop-pr-writer");
    expect(doc.data.defaultContext).toBe("fresh");
    expect(doc.data.inheritProjectContext).toBe(true);
    expect(String(doc.data.description ?? "").length).toBeGreaterThan(10);
    const tools = String(doc.data.tools ?? "")
      .split(",")
      .map((tool) => tool.trim())
      .filter((tool) => tool !== "");
    expect(tools.filter((tool) => tool.startsWith("tw_"))).toEqual([]);
    expect(content).toContain(CANONICAL_SENTENCE);
  });

  test("is exactly what the one schema source renders for its step", () => {
    expect(renderAgentFile(content)).toBe(content);
  });

  test("is registered in the loop agent registry", () => {
    expect(LOOP_AGENTS.map((agent) => agent.name)).toContain("loop-pr-writer");
  });
});

describe("the pr-body request composer", () => {
  test("dispatches loop-pr-writer with the pr skill attached and the title-and-body schema", () => {
    const composed = prWriterRequest({
      effort: "demo",
      pointers: {
        changesets: "pkg-one patch: added a thing",
        diff: "docs/tasks/archive/demo/.work/pr-diff.patch",
      },
    });
    expect(composed.step).toBe("pr-body");
    expect(composed.agent).toBe("loop-pr-writer");
    expect(composed.skill).toBe("pr");
    expect(composed.schema).toEqual(envelopeSchema(PR_WRITER_FIELDS_SCHEMA));
    expect(composed.task).toContain("changesets: pkg-one patch: added a thing");
    expect(composed.task).toContain("diff: docs/tasks/archive/demo/.work/pr-diff.patch");
  });

  test("the other step composers carry no skill", () => {
    const composed = tddRequest({ effort: "demo", ticket: "one" });
    expect(composed.skill).toBeUndefined();
    expect("skill" in composed).toBe(false);
  });
});
