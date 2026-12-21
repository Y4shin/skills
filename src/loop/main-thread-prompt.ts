/**
 * The context-aware main-thread prompt builder.
 *
 * The extension injects prompts into the main thread (the /wayfinder command's
 * instructions) through this builder rather than the stateless sub-agent one.
 * It composes from the same block library as the sub-agent builder
 * (`src/loop/prompt-layers.ts`), but tracks in memory for the session which
 * layer blocks it has already sent: a block whose id the session already sent
 * is skipped, a fresh session sends every layer, and the task layer is always
 * sent. The two stable layers are never repeated inside a session, so a later
 * instruction turn costs fewer tokens.
 *
 * It also injects the concrete effort into the markdown instruction files it
 * loads, so the resource files stop being plain prose: the resource files'
 * `<effort>`, `<effort-slug>`, and `<task-slug>` placeholder tokens are
 * substituted with the concrete effort and task slugs.
 */

import { readFileSync } from "node:fs";
import { oneLine } from "../core/shape.js";
import {
  composePrompt,
  effortBlock,
  phaseInstruction,
  phaseRoleBlock,
  taskBlock,
  type PromptBlock,
  type TaskPointer,
} from "./prompt-layers.js";

// ─── Types ────────────────────────────────────────────────────────────────────

/** One rendered task-layer pointer value: a string, scalar, or list of lines. */
export type MainThreadPointerValue = string | number | boolean | readonly string[];

/** The task layer's pointer values. Every value stays raw so the builder renders it. */
export interface MainThreadPointers {
  /** Effort-stable pointers, named here so their place in the task layer is explicit. */
  architecture?: string;
  effort_branch?: string;
  map?: string;
  merge_flag?: string;
  spec?: string;
  testing_guide?: string;
  /** Every other key is volatile and sits behind `ticket:`. */
  [key: string]: MainThreadPointerValue | undefined;
}

/** The concrete values substituted into a loaded instruction file. */
export interface InstructionValues {
  /** The effort slug that replaces `<effort>` and `<effort-slug>`. */
  effort: string;
  /** The task slug that replaces `<task-slug>`; left alone when absent. */
  task?: string;
}

/** One main-thread injection's inputs. Nothing here is run-specific above the task layer. */
export interface MainThreadPromptInput {
  effort: string;
  phase: string;
  role: string;
  /** The instruction text for this phase and role's task type. */
  instruction?: string;
  /**
   * A markdown instruction file to load and effort-inject with the input's
   * effort and ticket; it wins over `instruction` when both are given.
   */
  instructionFile?: string;
  /** The task or ticket slug, rendered as the `ticket:` pointer after the stable keys. */
  ticket?: string;
  /** The task layer's pointer values, ordered by the builder. */
  pointers?: MainThreadPointers;
}

/** One session's builder: the block ids it already sent live beside its `compose`. */
export interface MainThreadPromptBuilder {
  /** Compose one injection: the layer blocks this session has not sent, then the task block. */
  compose(input: MainThreadPromptInput): string;
  /** The stable layer block ids this session has already sent, in send order. */
  sentBlocks(): readonly string[];
  /** Forget the session's sent blocks, as a fresh session would. */
  reset(): void;
}

// ─── Task-layer pointers ──────────────────────────────────────────────────────

/**
 * The pointers that are stable across an effort: the effort's own documents
 * and the profile-resolved names that do not change from task to task. Every
 * other key is volatile and sits behind `ticket:`.
 */
const EFFORT_STABLE_POINTERS: ReadonlySet<string> = new Set<string>([
  "architecture",
  "effort_branch",
  "map",
  "merge_flag",
  "spec",
  "testing_guide",
]);

/** Render one pointer value as the single line the task layer carries. */
function renderPointer(value: unknown): string {
  if (typeof value === "string") return oneLine(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? oneLine(item) : String(item)))
      .filter((item) => item !== "")
      .join(", ");
  }
  return "";
}

/**
 * The ordered task-layer pointers: `effort:` first, the effort-stable pointers
 * follow, then `ticket:`, and the volatile pointers come last. Each group
 * stays in key order. `effort` and `ticket` come from the identity fields, not
 * from the pointer bag.
 */
function orderTaskPointers(
  identity: { effort: string; ticket: string },
  pointers: MainThreadPointers,
): TaskPointer[] {
  const stable: TaskPointer[] = [];
  const volatile: TaskPointer[] = [];
  for (const key of Object.keys(pointers).sort()) {
    if (key === "effort" || key === "ticket") continue;
    const rendered = renderPointer(pointers[key]);
    if (rendered === "") continue;
    (EFFORT_STABLE_POINTERS.has(key) ? stable : volatile).push({ key, value: rendered });
  }
  const ticket = oneLine(identity.ticket);
  return [
    { key: "effort", value: oneLine(identity.effort) },
    ...stable,
    ...(ticket === "" ? [] : [{ key: "ticket", value: ticket }]),
    ...volatile,
  ];
}

// ─── The instruction-file effort injection ──────────────────────────────────

/**
 * Substitute the concrete effort and task values for a markdown instruction
 * file's placeholder tokens. A token whose value is absent stays as written so
 * the caller can see it was not filled.
 */
export function injectEffort(text: string, values: InstructionValues): string {
  const effort = oneLine(values.effort);
  const task = oneLine(values.task);
  let injected = text;
  if (effort !== "") {
    injected = injected.replaceAll("<effort>", () => effort);
    injected = injected.replaceAll("<effort-slug>", () => effort);
  }
  if (task !== "") injected = injected.replaceAll("<task-slug>", () => task);
  return injected;
}

/** Load one markdown instruction file and inject the concrete effort values. */
export function loadInstructionFile(path: string, values: InstructionValues): string {
  return injectEffort(readFileSync(path, "utf-8"), values);
}

// ─── The builder ──────────────────────────────────────────────────────────────

/** The instruction text for one injection: a loaded, effort-injected file when named. */
function resolveInstruction(input: MainThreadPromptInput): string | undefined {
  if (typeof input.instructionFile === "string" && input.instructionFile !== "") {
    return loadInstructionFile(input.instructionFile, {
      effort: input.effort,
      ...(input.ticket === undefined ? {} : { task: input.ticket }),
    });
  }
  return input.instruction;
}

/**
 * Create one session's main-thread prompt builder. A fresh builder is a fresh
 * session: its sent-block set is empty, so its first injection sends every
 * layer. The task block is always sent and is never recorded as sent.
 */
export function createMainThreadPromptBuilder(): MainThreadPromptBuilder {
  const sent: string[] = [];

  const remember = (block: PromptBlock): void => {
    if (!sent.includes(block.id)) sent.push(block.id);
  };

  return {
    compose(input: MainThreadPromptInput): string {
      const candidates: PromptBlock[] = [
        effortBlock(input.effort),
        phaseRoleBlock({
          phase: input.phase,
          role: input.role,
          instruction: resolveInstruction(input) ?? phaseInstruction(input.phase),
        }),
      ];
      const fresh = candidates.filter((block) => !sent.includes(block.id));
      const blocks: PromptBlock[] = [
        ...fresh,
        taskBlock(
          orderTaskPointers(
            { effort: input.effort, ticket: input.ticket ?? "" },
            input.pointers ?? {},
          ),
        ),
      ];
      for (const block of fresh) remember(block);
      return composePrompt(blocks);
    },

    sentBlocks(): readonly string[] {
      return [...sent];
    },

    reset(): void {
      sent.length = 0;
    },
  };
}
