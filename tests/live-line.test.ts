/**
 * The live footer line: the pure composition, the settings key, and the
 * event-triggered refresh.
 *
 * Three seams, in the order the ticket builds them:
 *
 * - the composition, a pure function of the phase, the position, the child and
 *   note slots, and the detail level (no tree, no terminal);
 * - the settings read, through the package's one settings seam (`pickSetting`
 *   over the project and global files);
 * - the refresh, which reads the effort named by the state pointer on a `tw_*`
 *   completion, a phase open, a phase close, and a session start, coalescing a
 *   burst into one read.
 *
 * The phase-state module is never recomputed here: fixtures choose the
 * position the composition is handed, and the refresh tests write an artifact
 * tree the module already knows how to read.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

import { composeLiveLine } from "../src/core/status-line.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function fixtureRoot(prefix: string): string {
  const root = join(tmpdir(), `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "docs", "tasks"), { recursive: true });
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

const POSITION = { done: 1, total: 4, inFlight: { slug: "beta", type: "ticket" } };

// ─── Criterion 1: the position sentence ──────────────────────────────────────

describe("the live line at position detail", () => {
  test("names the phase, the artifact in flight and the position in the total of that kind", () => {
    const { line } = composeLiveLine({
      phase: "implement-ticket",
      effort: "workflow-visibility",
      position: POSITION,
      detail: "position",
    });
    expect(line).toContain("implement-ticket");
    expect(line).toContain("beta");
    expect(line).toContain("ticket 2 of 4");
  });

  test("counts the artifact in flight as done plus the running one", () => {
    const { line } = composeLiveLine({
      phase: "implement-ticket",
      effort: "workflow-visibility",
      position: { done: 2, total: 5, inFlight: { slug: "gamma", type: "ticket" } },
      detail: "position",
    });
    expect(line).toContain("ticket 3 of 5");
  });
});

// ─── Criterion 2: the cumulative detail levels ───────────────────────────────

describe("the live line detail levels", () => {
  const input = {
    phase: "implement-ticket" as const,
    effort: "workflow-visibility",
    position: POSITION,
  };

  test("off clears the line", () => {
    expect(composeLiveLine({ ...input, detail: "off" }).line).toBe("");
  });

  test("phase draws the phase and drops the position", () => {
    const { line } = composeLiveLine({ ...input, detail: "phase" });
    expect(line).toContain("implement-ticket");
    expect(line).not.toContain("beta");
    expect(line).not.toContain("2 of 4");
  });

  test("detail adds the effort slug and the remaining count", () => {
    const { line } = composeLiveLine({ ...input, detail: "detail" });
    expect(line).toContain("workflow-visibility");
    expect(line).toContain("3 remaining");
  });
});
