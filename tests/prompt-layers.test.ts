/**
 * The three-layer prompt layout and the shared block library.
 *
 * The layers, in order: the effort layer (what relates to the effort and
 * nothing about the phase), the phase-and-role layer (the phase, the role, and
 * the instruction for that role's task type), and the task layer (the ordered
 * pointer lines). Everything above the task layer is stable across the
 * dispatches of one effort for one role, and holds no run-specific value.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  PHASE_INSTRUCTIONS,
  composePrompt,
  effortBlock,
  phaseRoleBlock,
  subagentPrompt,
  taskBlock,
  type PromptBlock,
  type TaskPointer,
} from "../src/loop/prompt-layers.js";
import {
  advisoryReviewRequest,
  ciFixRequest,
  coherenceRequest,
  deviationRequest,
  effortReviewRequest,
  harvestRequest,
  landRequest,
  reconcileRequest,
  suiteGateRequest,
  tddRequest,
  triageRequest,
  verifyRequest,
  type StepPointers,
  type StepRequest,
} from "../src/loop/steps.js";

// ─── The fixtures ────────────────────────────────────────────────────────────

const ALL_POINTERS: StepPointers = {
  architecture: "docs/tasks/effort-one/architecture.md",
  base: "effort/effort-one",
  branch: "ticket/one",
  budget: 1800000,
  context: ["docs/context/a.md", "docs/context/b.md"],
  deviation_reports: ["docs/tasks/effort-one/tickets/one/deviation-reports/one.md"],
  effort_branch: "effort/effort-one",
  failing_tests: ["tests/a.test.ts", "tests/b.test.ts"],
  inconsistencies: "docs/tasks/effort-one/.work/inconsistencies.md",
  map: "docs/tasks/effort-one/map.md",
  merge_flag: "--no-ff",
  review: "docs/tasks/effort-one/review.md",
  spec: "docs/tasks/effort-one/spec.md",
  testing_guide: "docs/testing.md",
  ticket_doc: "docs/tasks/effort-one/tickets/one/ticket.md",
};

interface ComposerCase {
  composer: (input: { effort: string; ticket?: string; pointers?: StepPointers }) => StepRequest;
  step: string;
  ticketScoped: boolean;
  phase: string;
}

const COMPOSERS: ComposerCase[] = [
  { composer: tddRequest, step: "tdd", ticketScoped: true, phase: "implement-ticket" },
  { composer: verifyRequest, step: "verify", ticketScoped: true, phase: "implement-ticket" },
  { composer: deviationRequest, step: "deviation", ticketScoped: true, phase: "implement-ticket" },
  { composer: landRequest, step: "land", ticketScoped: true, phase: "implement-ticket" },
  { composer: ciFixRequest, step: "ci-fix", ticketScoped: false, phase: "implement-ticket" },
  { composer: harvestRequest, step: "harvest", ticketScoped: true, phase: "implement-ticket" },
  { composer: advisoryReviewRequest, step: "advisory-review", ticketScoped: false, phase: "finalize-effort" },
  { composer: reconcileRequest, step: "reconcile", ticketScoped: false, phase: "finalize-effort" },
  { composer: coherenceRequest, step: "coherence", ticketScoped: false, phase: "finalize-effort" },
  { composer: suiteGateRequest, step: "suite-gate", ticketScoped: false, phase: "finalize-effort" },
  { composer: effortReviewRequest, step: "effort-review", ticketScoped: false, phase: "finalize-effort" },
  { composer: triageRequest, step: "triage", ticketScoped: false, phase: "finalize-effort" },
];

function composeOf(entry: ComposerCase, ticket = "one"): StepRequest {
  return entry.composer({
    effort: "effort-one",
    ...(entry.ticketScoped ? { ticket } : {}),
    pointers: ALL_POINTERS,
  });
}

/** The last block of a composed prompt: the task layer, and only its lines. */
function taskLayerOf(prompt: string): string {
  return prompt.slice(prompt.lastIndexOf("\n\n") + 2);
}

/** Everything above the task layer: the effort and phase-and-role layers. */
function stableLayersOf(prompt: string, task: string): string {
  return prompt.slice(0, prompt.length - task.length - 2);
}

// ─── AC1: the three layers, in order ─────────────────────────────────────────

describe("the three-layer prompt layout", () => {
  test("the block library composes the effort, phase-and-role and task blocks in that order", () => {
    const pointers: TaskPointer[] = [
      { key: "effort", value: "effort-one" },
      { key: "architecture", value: "docs/tasks/effort-one/architecture.md" },
      { key: "ticket", value: "one" },
      { key: "branch", value: "ticket/one" },
    ];
    const blocks: PromptBlock[] = [
      effortBlock("effort-one"),
      phaseRoleBlock({ phase: "implement-ticket", role: "implementer", instruction: "the instruction" }),
      taskBlock(pointers),
    ];
    expect(composePrompt(blocks)).toBe(blocks.map((block) => block.text).join("\n\n"));

    // The sub-agent builder is stateless and always emits all three layers.
    const input = {
      effort: "effort-one",
      phase: "implement-ticket",
      role: "implementer",
      instruction: "the instruction",
      pointers,
    };
    expect(subagentPrompt(input)).toBe(composePrompt(blocks));
    expect(subagentPrompt(input)).toBe(subagentPrompt(input));
  });

  test("a composed prompt shows the effort layer, then the phase-and-role layer, then the task layer", () => {
    const composed = tddRequest({ effort: "effort-one", ticket: "one", pointers: ALL_POINTERS });
    const prompt = composed.task;
    const effort = effortBlock("effort-one").text;

    expect(prompt.startsWith(effort)).toBe(true);
    const phaseStart = prompt.indexOf("## Phase and role");
    const taskStart = prompt.indexOf("\neffort: ");
    expect(phaseStart).toBeGreaterThan(effort.length);
    expect(taskStart).toBeGreaterThan(phaseStart);

    const phaseRole = prompt.slice(phaseStart, taskStart);
    expect(phaseRole).toContain("phase: implement-ticket");
    expect(phaseRole).toContain("role: ");
    expect(phaseRole).toContain(PHASE_INSTRUCTIONS["implement-ticket"]!);
    expect(taskLayerOf(prompt).split("\n")[0]).toBe("effort: effort-one");
  });

  test("every step composer renders the effort layer, the phase-and-role layer and the task layer in order", () => {
    for (const entry of COMPOSERS) {
      const composed = composeOf(entry);
      const prompt = composed.task;
      const effort = effortBlock("effort-one").text;
      expect(prompt.startsWith(effort), entry.step).toBe(true);
      const phaseStart = prompt.indexOf("## Phase and role");
      const taskStart = prompt.indexOf("\neffort: effort-one");
      expect(phaseStart, entry.step).toBeGreaterThan(effort.length);
      expect(taskStart, entry.step).toBeGreaterThan(phaseStart);
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain(`phase: ${entry.phase}`);
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain("role: ");
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain(
        PHASE_INSTRUCTIONS[entry.phase]!,
      );
      expect(taskLayerOf(prompt).startsWith("effort: effort-one"), entry.step).toBe(true);
    }
  });
});

// Keep the imported source walker and readFileSync used once AC5 lands.
void readFileSync;
void readdirSync;
void statSync;
void join;
void stableLayersOf;
