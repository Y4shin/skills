/**
 * `/wayfinder`: the operator's command that drives one Wayfinder planning pass
 * over an effort's map.
 *
 * On invocation the command derives the open planning tasks from the artifact
 * tree and takes the ready frontier. Every ready research and prototype task
 * goes to a background child in parallel; each child returns a structured
 * result carrying its notes body and its map write-back sentence and calls no
 * workflow tool, while the command writes the notes, writes the map statement
 * and marks the task done. At most one human-facing task (a grilling or a
 * manual task, a grilling preferred) runs on the main thread with its resource
 * instruction injected through the main-thread prompt builder. After the
 * foreground task and every child settle, the command injects the reconcile
 * resource for the reconciliation pass, and the invocation ends there.
 *
 * The wayfinder phase is opened through the opener (`tw_open`) so the model's
 * write-back has the phase's toolset, and the read-only wayfinder skill text
 * is never injected: the resources under `skills/engineering/wayfinder/
 * resources/` are the instruction source. The invocation's state (the frontier
 * it picked) lives in memory only; wayfinder writes no journal and keeps no
 * pass state between invocations.
 */

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../core/err.js";
import type { ReadGateConfigDeps } from "../core/repo-gate.js";
import type { GitRun } from "../core/git-profile.js";
import { duplicateReason } from "../disclosure.js";
import { gateTools } from "../tools/gates.js";
import { findRoot, resolveEffort, type ToolContext } from "../tools/support.js";
import {
  envelopeSchema,
  type DelegationEventBus,
  type DispatchableRequest,
  type JsonSchema,
} from "./delegation.js";
import {
  createMainThreadPromptBuilder,
  type MainThreadPromptBuilder,
} from "./main-thread-prompt.js";

// ─── Constants ────────────────────────────────────────────────────────────────

/** The command's registered name. */
export const WAYFINDER_COMMAND = "wayfinder";

/** The custom message type the command injects into the main thread. */
export const WAYFINDER_MESSAGE = "task-workflow.wayfinder";

/** The phase the command opens and the prompt layers name. */
export const WAYFINDER_PHASE = "wayfinder";

/** The map section a child's write-back sentence lands in. */
export const WAYFINDER_DECISIONS_SECTION = "Decisions so far";

/** The argument form the no-op message names. */
export const WAYFINDER_USAGE = "/wayfinder <effort> [argument]";

/** The timeout one background child gets when the caller names none. */
export const WAYFINDER_CHILD_TIMEOUT_MS = 30 * 60 * 1000;

/** The wayfinder instruction resources the command injects, by resource stem. */
export type WayfinderResourceName = "research" | "prototype" | "grilling" | "manual" | "reconcile";

const RESOURCES_DIR = fileURLToPath(
  new URL("../../skills/engineering/wayfinder/resources", import.meta.url),
);

/** The absolute path of one shipped wayfinder instruction resource. */
export function wayfinderResourcePath(name: WayfinderResourceName): string {
  return join(RESOURCES_DIR, `${name}.md`);
}

// ─── Child results and requests ───────────────────────────────────────────────

/** The planning subtypes the command dispatches as background children. */
export type WayfinderChildSubtype = "research" | "prototype";

/** The child's structured fields: its notes body and its map write-back sentence. */
export interface WayfinderChildFields {
  notes: string;
  map_statement: string;
}

/** The fields schema every background child's structured result carries. */
export const WAYFINDER_CHILD_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["notes", "map_statement"],
  properties: {
    notes: { type: "string", minLength: 1 },
    map_statement: { type: "string", minLength: 1 },
  },
};

/**
 * The agent and skill one delegated planning subtype runs on. The workflow
 * ships no wayfinder child preset: `worker` carries the repository's read,
 * search, and write tools and the task type's own skill owns the method, while
 * the command performs every workflow write in process.
 */
export const WAYFINDER_CHILD_AGENTS: Readonly<
  Record<WayfinderChildSubtype, { readonly agent: string; readonly skill: string }>
> = {
  research: { agent: "worker", skill: "research" },
  prototype: { agent: "worker", skill: "prototype" },
};

/** One child request's inputs. */
export interface WayfinderChildInput {
  effort: string;
  subtype: WayfinderChildSubtype;
  slug: string;
  map: string;
  ticketDoc: string;
}

// ─── Types ────────────────────────────────────────────────────────────────────

/** The outcome of one invocation. */
export type WayfinderOutcome = "pass" | "no-op" | "refused";

/** One background child that failed, with the reason it failed. */
export interface WayfinderFailure {
  slug: string;
  reason: string;
}

/** What one invocation did, for the registered command and for tests. */
export interface WayfinderResult {
  outcome: WayfinderOutcome;
  ok: boolean;
  effort: string | null;
  /** The operator-facing summary: the no-op message, the refusal, or the pass report. */
  text: string;
  /** Research and prototype task slugs dispatched as background children. */
  dispatched: string[];
  /** The one human-facing task slug run on the main thread, or null. */
  foreground: string | null;
  /** Child slugs whose notes, map statement and done-marking landed. */
  completed: string[];
  /** Children that failed, with the reason. */
  failed: WayfinderFailure[];
  /** True when the reconciliation instruction was injected. */
  reconciled: boolean;
}

/** The custom message the command sends to the main thread. */
export interface WayfinderMessage {
  customType: string;
  content: string;
  display: boolean;
}

/** The send options the command uses: a triggered main-thread turn. */
export interface WayfinderMessageOptions {
  triggerTurn?: boolean;
}

/** Operator notification level, matching the session UI. */
export type WayfinderNotifyLevel = "info" | "warning" | "error";

/** The session seams the wayfinder command reads and calls. */
export interface WayfinderCommandDeps {
  cwd: string;
  /** The session's active-tool seams; the opener sets them. */
  getActiveTools?: () => string[];
  setActiveTools?: (names: string[]) => void;
  /** The checkout seam the opener's branch gate reads. */
  git?: GitRun;
  /** The session's structured delegation event bus for background children. */
  events?: DelegationEventBus;
  /** The session's message seam: injects a main-thread instruction with a triggered turn. */
  sendMessage?: (
    message: WayfinderMessage,
    options?: WayfinderMessageOptions,
  ) => void | Promise<void>;
  /** Wait for one triggered main-thread turn to finish. */
  waitForIdle?: () => Promise<void>;
  /**
   * Wait for the next main-thread turn end after an operator reply, so the
   * foreground task's settlement can be re-read across a grilling's rounds.
   */
  nextAgentEnd?: () => Promise<void>;
  /** True in a live session (dialog-capable UI); absent or false is print mode. */
  live?: boolean;
  /** Operator notification seam. */
  notify?: (message: string, level?: WayfinderNotifyLevel) => void;
  /** The instruction resources directory; the shipped wayfinder resources by default. */
  resourcesDir?: string;
  /** One builder per session; absent creates one for this handler's session. */
  builder?: MainThreadPromptBuilder;
  /** The settings seam for the per-role model map on child dispatches. */
  settingsDeps?: ReadGateConfigDeps;
  /** The background child timeout; `WAYFINDER_CHILD_TIMEOUT_MS` by default. */
  childTimeoutMs?: number;
}

/** One invocation's callable: the registered command wraps it with the session's seams. */
export type WayfinderHandler = (args: string) => Promise<WayfinderResult>;

/** The extension surface the command registration reads. */
export type WayfinderCommandApi = Pick<ExtensionAPI, "registerCommand"> &
  Partial<
    Pick<
      ExtensionAPI,
      "events" | "exec" | "getActiveTools" | "setActiveTools" | "sendMessage" | "on"
    >
  >;

// ─── Argument parsing ─────────────────────────────────────────────────────────

/** Split `/wayfinder`'s argument text into the effort slug and the optional argument. */
export function parseWayfinderArgs(args: string): { effort: string; argument: string } {
  const trimmed = typeof args === "string" ? args.trim() : "";
  if (trimmed === "") return { effort: "", argument: "" };
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  return {
    effort: match?.[1] ?? "",
    argument: (match?.[2] ?? "").trim(),
  };
}

// ─── Result builders ──────────────────────────────────────────────────────────

function baseResult(effort: string | null): WayfinderResult {
  return {
    outcome: "pass",
    ok: true,
    effort,
    text: "",
    dispatched: [],
    foreground: null,
    completed: [],
    failed: [],
    reconciled: false,
  };
}

function refusedResult(effort: string | null, text: string): WayfinderResult {
  return { ...baseResult(effort), outcome: "refused", ok: false, text };
}

// ─── The command handler ──────────────────────────────────────────────────────

/**
 * The handler over one deps object: tests call it without a live Pi session,
 * and the registered command wraps it with the session's own seams. Every
 * invocation derives its state from the tree and nothing is carried over.
 */
export function createWayfinderCommandHandler(deps: WayfinderCommandDeps): WayfinderHandler {
  return async (args: string): Promise<WayfinderResult> => {
    const { effort: effortArg } = parseWayfinderArgs(args);
    if (effortArg === "") {
      const result = refusedResult(null, `wayfinder: name an effort: ${WAYFINDER_USAGE}`);
      deps.notify?.(result.text, "warning");
      return result;
    }
    const root = findRoot(deps.cwd);
    const resolution = resolveEffort(root, effortArg);
    if (resolution.kind === "refused") {
      const result = refusedResult(effortArg, `wayfinder: ${resolution.reason}`);
      deps.notify?.(result.text, "warning");
      return result;
    }
    if (resolution.archived) {
      const result = refusedResult(
        resolution.effort,
        `wayfinder: effort '${resolution.effort}' is archived; the command works a live effort`,
      );
      deps.notify?.(result.text, "warning");
      return result;
    }

    // The state machine is built criterion by criterion; the pieces below are
    // wired by the later steps of the command.
    const result = baseResult(resolution.effort);
    result.text = `wayfinder: ${resolution.effort}`;
    return result;
  };
}

// ─── Registration ─────────────────────────────────────────────────────────────

/** Register `/wayfinder` on the extension API, beside `/effort-loop`. */
export function registerWayfinderCommand(pi: WayfinderCommandApi): void {
  const builder = createMainThreadPromptBuilder();
  pi.registerCommand(WAYFINDER_COMMAND, {
    description:
      "Run one Wayfinder planning pass over an effort: delegate ready research and prototype tasks, run one human-facing task on the main thread, and reconcile the map",
    handler: async (args, ctx) => {
      const handler = createWayfinderCommandHandler({
        cwd: ctx.cwd,
        builder,
        live: ctx.hasUI === true,
        ...(typeof pi.getActiveTools === "function"
          ? { getActiveTools: () => pi.getActiveTools!() }
          : {}),
        ...(typeof pi.setActiveTools === "function"
          ? { setActiveTools: (names: string[]) => pi.setActiveTools!(names) }
          : {}),
        ...(pi.events !== undefined ? { events: pi.events } : {}),
        ...(typeof pi.sendMessage === "function"
          ? {
              sendMessage: (message: WayfinderMessage, options?: WayfinderMessageOptions) =>
                pi.sendMessage!(message, options),
            }
          : {}),
        ...(typeof ctx.waitForIdle === "function" ? { waitForIdle: () => ctx.waitForIdle() } : {}),
        ...(typeof ctx.ui?.notify === "function"
          ? {
              notify: (message: string, level?: WayfinderNotifyLevel) =>
                ctx.ui.notify(message, level ?? "info"),
            }
          : {}),
      });
      await handler(args);
    },
  });
}
