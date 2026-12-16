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
import { readStatusSettings } from "../src/core/repo-gate.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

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

// ─── Criterion 3: the settings key ───────────────────────────────────────────

describe("the taskWorkflow.status.live settings key", () => {
  function settingsRepo(global: unknown, project: unknown) {
    const root = fixtureRoot("live-settings");
    const globalPath = join(root, "global", "settings.json");
    const projectPath = join(root, ".pi", "settings.json");
    if (global !== null) write(globalPath, JSON.stringify(global));
    if (project !== null) write(projectPath, JSON.stringify(project));
    return { root, globalPath, projectPath };
  }

  test("defaults to position when neither file names the key", () => {
    const { root, globalPath, projectPath } = settingsRepo(null, null);
    const read = readStatusSettings(root, { globalSettingsPath: globalPath, projectSettingsPath: projectPath });
    expect(read.live).toBe("position");
    expect(read.diagnostics).toEqual([]);
  });

  test("the project settings file wins over the user file", () => {
    const { root, globalPath, projectPath } = settingsRepo(
      { taskWorkflow: { status: { live: "off" } } },
      { taskWorkflow: { status: { live: "detail" } } },
    );
    const read = readStatusSettings(root, { globalSettingsPath: globalPath, projectSettingsPath: projectPath });
    expect(read.live).toBe("detail");
    expect(read.diagnostics).toEqual([]);
  });

  test("an unknown value falls back to the default and reports one diagnostic", () => {
    const { root, globalPath, projectPath } = settingsRepo(null, {
      taskWorkflow: { status: { live: "verbose" } },
    });
    const read = readStatusSettings(root, { globalSettingsPath: globalPath, projectSettingsPath: projectPath });
    expect(read.live).toBe("position");
    expect(read.diagnostics).toHaveLength(1);
    expect(read.diagnostics[0]).toContain("taskWorkflow.status.live");
  });

  test("a valid project value wins even when the user file carries an unknown one", () => {
    const { root, globalPath, projectPath } = settingsRepo(
      { taskWorkflow: { status: { live: "loud" } } },
      { taskWorkflow: { status: { live: "phase" } } },
    );
    const read = readStatusSettings(root, { globalSettingsPath: globalPath, projectSettingsPath: projectPath });
    expect(read.live).toBe("phase");
    expect(read.diagnostics).toEqual([]);
  });
});
