/**
 * The shared layered prompt block library.
 *
 * A prompt the loop composes is three layers by what varies:
 *
 * - the effort layer: everything that relates to the effort and nothing about
 *   the phase;
 * - the phase-and-role layer: the phase, the role, and the instruction for
 *   that role's task type (state-specific instruction text included);
 * - the task layer: the concrete task at hand, with the ordered pointer list
 *   (`effort:` first, then the effort-stable pointers, then `ticket:`, then the
 *   volatile pointers last).
 *
 * The block text lives here, once, so the sub-agent builder and the
 * main-thread builder read the same words. Nothing above the task layer may
 * carry a run-specific value: no timestamp, request or node id, step key,
 * budget number, retry count, failing output, gate output, or deviation
 * report.
 *
 * Pure: no file I/O and no process input.
 */

import { oneLine } from "../core/shape.js";

// ─── Types ────────────────────────────────────────────────────────────────────

/** One layer block: a stable identity and the exact text it renders. */
export interface PromptBlock {
  /**
   * The block's stable id. The main-thread builder keeps a per-session set of
   * the ids it already sent, so the id names the block, not one rendering of
   * it: the effort layer is `effort:<effort slug>`, a phase-and-role layer is
   * `phase:<phase>:<role>`, and the task layer is `task`.
   */
  id: string;
  /** The block's text, exactly as the prompt carries it. */
  text: string;
}

/** One `key: value` pointer line of the task layer. */
export interface TaskPointer {
  key: string;
  value: string;
}

/** The phase-and-role layer's parameters: which phase, which role, and its instruction. */
export interface PhaseRoleInput {
  phase: string;
  role: string;
  /** The instruction for this role's task type; state-specific text included. */
  instruction?: string;
}

/** One sub-agent dispatch's prompt, composed from the shared block library. */
export interface SubagentPromptInput {
  effort: string;
  phase: string;
  role: string;
  /** The instruction for this role's task type; the phase default when omitted. */
  instruction?: string;
  /** The task layer's ordered pointer lines. */
  pointers: readonly TaskPointer[];
}

// ─── The phase instructions ───────────────────────────────────────────────────

/**
 * The instruction the loop's sub-agent dispatches carry for each phase. The
 * role's own method stays in the agent preset (the static role block); this
 * names the phase's task type so the layer stays stable across every dispatch
 * of the phase. Nothing here names a step key or any run-specific value.
 */
export const PHASE_INSTRUCTIONS: Readonly<Record<string, string>> = {
  "implement-ticket":
    "Carry this dispatch's part of the ticket's chain and nothing beyond it. " +
    "Your agent preset holds this role's method; the task layer below names the " +
    "effort and the pointers this dispatch reads. Return the structured envelope " +
    "the request schema names.",
  "finalize-effort":
    "Carry this dispatch's part of the effort's close and nothing beyond it. " +
    "Your agent preset holds this role's method; the task layer below names the " +
    "effort and the pointers this dispatch reads. Return the structured envelope " +
    "the request schema names.",
  wayfinder:
    "Carry this dispatch's part of the effort's planning pass and nothing beyond it. " +
    "Your task is one planning task on the effort's map; the task type's skill holds its " +
    "method and the task layer below names the effort, the map, and the task doc to answer. " +
    "Return the structured envelope the request schema names: the notes body and the map " +
    "write-back sentence, and make no workflow writes, which the command performs.",
};

/** The phase-level instruction for a phase, or "" when the phase names none. */
export function phaseInstruction(phase: string): string {
  return PHASE_INSTRUCTIONS[oneLine(phase)] ?? "";
}

// ─── The blocks ───────────────────────────────────────────────────────────────

/**
 * The effort layer: the effort and nothing about the phase. Two dispatches of
 * one effort share it, whatever their phase or role.
 */
export function effortBlock(effort: string): PromptBlock {
  const slug = oneLine(effort);
  return {
    id: `effort:${slug}`,
    text: [
      "## Effort",
      "",
      `This prompt works the effort \`${slug}\` under docs/tasks/${slug}. Its map, ` +
        "specification, and architecture document are the authority for what is in " +
        "scope; the task layer below names the paths this dispatch reads. Stay inside " +
        "the effort and report what you find instead of widening it.",
    ].join("\n"),
  };
}

/**
 * The phase-and-role layer: the phase, the role, and the instruction for that
 * role's task type. Its id names the phase and role, so a session that already
 * carries this layer can skip it.
 */
export function phaseRoleBlock(input: PhaseRoleInput): PromptBlock {
  const phase = oneLine(input.phase);
  const role = oneLine(input.role);
  const instruction =
    typeof input.instruction === "string" ? input.instruction.trim() : "";
  const lines = ["## Phase and role", "", `phase: ${phase}`, `role: ${role}`];
  if (instruction !== "") lines.push("", instruction);
  return { id: `phase:${phase}:${role}`, text: lines.join("\n") };
}

/**
 * The task layer: the ordered pointer list as `key: value` lines, one per
 * pointer. The first line is `effort:`; the caller owns the order behind it,
 * using `EFFORT_STABLE_POINTERS` and `renderPointer` below.
 */
export function taskBlock(pointers: readonly TaskPointer[]): PromptBlock {
  return {
    id: "task",
    text: pointers
      .map((pointer) => `${oneLine(pointer.key)}: ${oneLine(pointer.value)}`)
      .join("\n"),
  };
}

// ─── Task-layer pointer ordering ──────────────────────────────────────────────

/**
 * The pointers that are stable across an effort: the effort's own documents
 * and the profile-resolved names that do not change from task to task. Every
 * other key is volatile and sits behind `ticket:`. Both prompt builders order
 * their task pointers through this one set and `renderPointer`, so the two
 * task layers cannot drift apart.
 */
export const EFFORT_STABLE_POINTERS: ReadonlySet<string> = new Set<string>([
  "architecture",
  "effort_branch",
  "map",
  "merge_flag",
  "spec",
  "testing_guide",
]);

/** Render one pointer value as the single line the task layer carries. */
export function renderPointer(value: unknown): string {
  if (typeof value === "string") return oneLine(value);
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? oneLine(item) : String(item)))
      .filter((item) => item !== "")
      .join(", ");
  }
  return "";
}

// ─── Composition ──────────────────────────────────────────────────────────────

/** Join the blocks in layer order, one blank line between them. */
export function composePrompt(blocks: readonly PromptBlock[]): string {
  return blocks
    .map((block) => block.text)
    .filter((text) => text !== "")
    .join("\n\n");
}

/**
 * The stateless sub-agent builder: every dispatch emits all three layers, in
 * order. The agent preset owns the static role block; this owns the task text
 * the loop sends with it.
 */
export function subagentPrompt(input: SubagentPromptInput): string {
  const instruction = input.instruction ?? phaseInstruction(input.phase);
  return composePrompt([
    effortBlock(input.effort),
    phaseRoleBlock({
      phase: input.phase,
      role: input.role,
      instruction,
    }),
    taskBlock(input.pointers),
  ]);
}
