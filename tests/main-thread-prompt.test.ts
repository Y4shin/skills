/**
 * The context-aware main-thread prompt builder.
 *
 * The extension injects prompts into the main thread (the /wayfinder command's
 * instructions) through this builder rather than the stateless sub-agent one.
 * It composes from the shared block library, tracks in the builder for the
 * session which layer blocks it has already sent, skips those on later
 * injections, sends everything in a fresh session, always sends the task layer,
 * and injects the concrete effort into the markdown instruction files it loads.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  createMainThreadPromptBuilder,
  type MainThreadPromptInput,
} from "../src/loop/main-thread-prompt.js";
import {
  composePrompt,
  effortBlock,
  phaseRoleBlock,
  taskBlock,
} from "../src/loop/prompt-layers.js";

const PROJECT = process.cwd();

const INSTRUCTION = "The grilling instruction for this task.";

function inputOf(overrides: Partial<MainThreadPromptInput> = {}): MainThreadPromptInput {
  return {
    effort: "effort-one",
    phase: "wayfinder",
    role: "grilling",
    instruction: INSTRUCTION,
    ticket: "task-one",
    pointers: {
      map: "docs/tasks/effort-one/map.md",
      context: ["docs/tasks/effort-one/tasks/task-one/task.md"],
      argument: "add a grilling task",
    },
    ...overrides,
  };
}

/** The last block of a composed prompt: the task layer, and only its lines. */
function taskLayerOf(prompt: string): string {
  const at = prompt.lastIndexOf("\n\n");
  return at === -1 ? prompt : prompt.slice(at + 2);
}

// ─── AC1: the first injection sends all three layers ────────────────────────

describe("the first injection in a session", () => {
  test("sends the effort block, the phase-and-role block and the task block", () => {
    const builder = createMainThreadPromptBuilder();
    const text = builder.compose(inputOf());

    const expected = composePrompt([
      effortBlock("effort-one"),
      phaseRoleBlock({ phase: "wayfinder", role: "grilling", instruction: INSTRUCTION }),
      taskBlock([
        { key: "effort", value: "effort-one" },
        { key: "map", value: "docs/tasks/effort-one/map.md" },
        { key: "ticket", value: "task-one" },
        { key: "argument", value: "add a grilling task" },
        { key: "context", value: "docs/tasks/effort-one/tasks/task-one/task.md" },
      ]),
    ]);

    expect(text).toBe(expected);
    expect(text.startsWith(effortBlock("effort-one").text)).toBe(true);
    expect(text).toContain(phaseRoleBlock({ phase: "wayfinder", role: "grilling", instruction: INSTRUCTION }).text);
    expect(taskLayerOf(text).startsWith("effort: effort-one")).toBe(true);
  });

  test("records the two stable layer blocks as sent", () => {
    const builder = createMainThreadPromptBuilder();
    builder.compose(inputOf());
    expect(builder.sentBlocks()).toEqual(["effort:effort-one", "phase:wayfinder:grilling"]);
  });

  test("orders the task layer effort: first, then the effort-stable pointers, then ticket:, then the volatile ones", () => {
    const builder = createMainThreadPromptBuilder();
    const text = builder.compose(
      inputOf({
        pointers: {
          testing_guide: "docs/testing.md",
          architecture: "docs/tasks/effort-one/architecture.md",
          spec: "docs/tasks/effort-one/spec.md",
          map: "docs/tasks/effort-one/map.md",
          effort_branch: "effort/effort-one",
          merge_flag: "--no-ff",
          context: ["docs/tasks/effort-one/tasks/task-one/task.md"],
          argument: "add a grilling task",
        },
      }),
    );

    expect(taskLayerOf(text)).toBe(
      [
        "effort: effort-one",
        "architecture: docs/tasks/effort-one/architecture.md",
        "effort_branch: effort/effort-one",
        "map: docs/tasks/effort-one/map.md",
        "merge_flag: --no-ff",
        "spec: docs/tasks/effort-one/spec.md",
        "testing_guide: docs/testing.md",
        "ticket: task-one",
        "argument: add a grilling task",
        "context: docs/tasks/effort-one/tasks/task-one/task.md",
      ].join("\n"),
    );
  });
});

// ─── AC2: a later injection skips what the session already sent ──────────────

describe("a later injection in the same session", () => {
  test("skips the effort and phase-and-role blocks already sent and still sends the task layer", () => {
    const builder = createMainThreadPromptBuilder();
    builder.compose(inputOf());

    const later = builder.compose(
      inputOf({ pointers: { map: "docs/tasks/effort-one/map.md", argument: "a second input" } }),
    );

    expect(later).not.toContain(effortBlock("effort-one").text);
    expect(later).not.toContain("## Phase and role");
    expect(later).toBe(
      taskBlock([
        { key: "effort", value: "effort-one" },
        { key: "map", value: "docs/tasks/effort-one/map.md" },
        { key: "ticket", value: "task-one" },
        { key: "argument", value: "a second input" },
      ]).text,
    );
    expect(taskLayerOf(later).startsWith("effort: effort-one")).toBe(true);
  });

  test("sends a new phase-and-role block but skips the effort block already sent", () => {
    const builder = createMainThreadPromptBuilder();
    builder.compose(inputOf());

    const reconcileInstruction = "The reconcile instruction for this task.";
    const reconcile = builder.compose(
      inputOf({
        role: "reconcile",
        instruction: reconcileInstruction,
        ticket: undefined,
        pointers: { map: "docs/tasks/effort-one/map.md" },
      }),
    );

    expect(reconcile).not.toContain(effortBlock("effort-one").text);
    expect(reconcile).toContain(
      phaseRoleBlock({ phase: "wayfinder", role: "reconcile", instruction: reconcileInstruction }).text,
    );
    expect(taskLayerOf(reconcile)).toBe(
      [
        "effort: effort-one",
        "map: docs/tasks/effort-one/map.md",
      ].join("\n"),
    );
    expect(builder.sentBlocks()).toEqual([
      "effort:effort-one",
      "phase:wayfinder:grilling",
      "phase:wayfinder:reconcile",
    ]);
  });
});

// ─── AC3: a fresh session sends everything again ─────────────────────────────

describe("a fresh session", () => {
  test("sends the effort block, the phase-and-role block and the task block again", () => {
    const firstSession = createMainThreadPromptBuilder();
    const first = firstSession.compose(inputOf());
    const second = firstSession.compose(inputOf());
    expect(second).not.toBe(first);

    const freshSession = createMainThreadPromptBuilder();
    const fresh = freshSession.compose(inputOf());
    expect(fresh).toBe(first);
    expect(fresh).toContain(effortBlock("effort-one").text);
    expect(fresh).toContain("## Phase and role");
    expect(fresh).toContain("effort: effort-one");
    expect(freshSession.sentBlocks()).toEqual(["effort:effort-one", "phase:wayfinder:grilling"]);
  });

  test("a reset builder sends the stable layers again", () => {
    const builder = createMainThreadPromptBuilder();
    const first = builder.compose(inputOf());
    builder.compose(inputOf());

    builder.reset();
    expect(builder.sentBlocks()).toEqual([]);
    expect(builder.compose(inputOf())).toBe(first);
  });
});
