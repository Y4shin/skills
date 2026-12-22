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
 * resources/` are the instruction source. The phase stays open after the pass
 * for the main thread's continuation; a later invocation treats an already-open
 * phase as open. The invocation's state (the frontier it picked) lives in
 * memory only; wayfinder writes no journal and keeps no pass state between
 * invocations.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readMapSection, writeMapSection } from "../core/art.js";
import { messageOf } from "../core/err.js";
import { effortFrontier, itemDone } from "../core/graph.js";
import { effortFacts } from "../core/phase-state.js";
import type { ReadGateConfigDeps } from "../core/repo-gate.js";
import { oneLine } from "../core/shape.js";
import { referencesSlug } from "../core/slug.js";
import type { GitRun } from "../core/git-profile.js";
import { duplicateReason } from "../disclosure.js";
import { warn } from "../warning.js";
import { effortTools } from "../tools/effort.js";
import { gateTools } from "../tools/gates.js";
import {
  findRoot,
  parseArtifactFile,
  relPosix,
  resolveArt,
  resolveEffort,
  scanMemo,
  type ToolContext,
} from "../tools/support.js";
import { ticketTools } from "../tools/tickets.js";
import {
  dispatchStep,
  envelopeSchema,
  resetDelegationNodeIds,
  type DelegateDeps,
  type DelegationEventBus,
  type DispatchResult,
  type DispatchableRequest,
  type JsonSchema,
} from "./delegation.js";
import {
  createMainThreadPromptBuilder,
  type MainThreadPromptBuilder,
} from "./main-thread-prompt.js";
import { subagentPrompt } from "./prompt-layers.js";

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

/**
 * The owner run id the command's child dispatches carry: its own node-id
 * namespace and attempt counters, so an invocation overlapping an in-flight
 * `/effort-loop` run neither resets the loop's sequence nor reuses its ids.
 */
const WAYFINDER_OWNER_RUN_ID = "wayfinder";

/**
 * The longest a live invocation waits on the operator's turns for the one
 * foreground task to settle before it gives up and reconciles.
 */
const FOREGROUND_WAIT_TIMEOUT_MS = 30 * 60 * 1000;

/** The wayfinder instruction resources the command injects, by resource stem. */
export type WayfinderResourceName =
  "research" | "prototype" | "grilling" | "manual" | "reconcile";

const RESOURCES_DIR = fileURLToPath(
  new URL("../../skills/engineering/wayfinder/resources", import.meta.url),
);

/** The absolute path of one shipped wayfinder instruction resource. */
export function wayfinderResourcePath(name: WayfinderResourceName): string {
  return join(RESOURCES_DIR, `${name}.md`);
}

/** One deps object's instruction resource path, overridable for tests. */
function resourcePath(
  deps: WayfinderCommandDeps,
  name: WayfinderResourceName,
): string {
  return deps.resourcesDir === undefined
    ? wayfinderResourcePath(name)
    : join(deps.resourcesDir, `${name}.md`);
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
 * The pi-subagents agent every background planning child runs as. The workflow
 * ships no wayfinder child preset: this generic child carries the repository's
 * read, search, and write tools, the task type's own skill owns the method, and
 * the command performs every workflow write in process.
 */
export const WAYFINDER_CHILD_AGENT = "worker";

/** One child request's inputs. */
export interface WayfinderChildInput {
  effort: string;
  subtype: WayfinderChildSubtype;
  slug: string;
  map: string;
  ticketDoc: string;
}

/**
 * Compose one background child's structured dispatch request from the shared
 * layered prompt builder. The request carries no `effort` field, so the loop's
 * dispatch seam writes no journal row for a wayfinder child.
 */
export function wayfinderChildRequest(
  input: WayfinderChildInput,
): DispatchableRequest {
  return {
    step: input.subtype,
    ticketSlug: input.slug,
    agent: WAYFINDER_CHILD_AGENT,
    skill: input.subtype,
    task: subagentPrompt({
      effort: input.effort,
      phase: WAYFINDER_PHASE,
      role: input.subtype,
      pointers: [
        { key: "effort", value: input.effort },
        { key: "map", value: input.map },
        { key: "ticket", value: input.slug },
        { key: "ticket_doc", value: input.ticketDoc },
      ],
    }),
    schema: envelopeSchema(WAYFINDER_CHILD_FIELDS_SCHEMA),
  };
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
   * With a timeout, the wait settles at the limit and detaches its listener
   * rather than holding it until a later turn ends.
   */
  nextAgentEnd?: (timeoutMs?: number) => Promise<void>;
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
  /**
   * The longest the live foreground wait runs before the pass reconciles with
   * the foreground task still unsettled; `FOREGROUND_WAIT_TIMEOUT_MS` by
   * default.
   */
  foregroundTimeoutMs?: number;
  /**
   * True when the repository gate is active (a work repo). The command
   * registers in both gate states, but it respects the gate at the phase
   * open: a gated repo refuses the wayfinder phase like any other opener.
   */
  gated?: boolean;
}

/** One invocation's callable: the registered command wraps it with the session's seams. */
export type WayfinderHandler = (args: string) => Promise<WayfinderResult>;

/** The extension surface the command registration reads. */
export type WayfinderCommandApi = Pick<ExtensionAPI, "registerCommand"> &
  Partial<
    Pick<
      ExtensionAPI,
      | "events"
      | "exec"
      | "getActiveTools"
      | "setActiveTools"
      | "sendMessage"
      | "on"
    >
  >;

// ─── Argument parsing ─────────────────────────────────────────────────────────

/** Split `/wayfinder`'s argument text into the effort slug and the optional argument. */
export function parseWayfinderArgs(args: string): {
  effort: string;
  argument: string;
} {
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

/**
 * Refuse one invocation through the warning seam: the operator sees a warning
 * notification and, in a live session with a message seam, the main-thread
 * agent gets the refusal as a triggered-turn message.
 */
async function refuse(
  deps: WayfinderCommandDeps,
  effort: string | null,
  text: string,
): Promise<WayfinderResult> {
  const result = refusedResult(effort, text);
  await warn(deps, result.text);
  return result;
}

// ─── The child result write-back ──────────────────────────────────────────────

/**
 * Apply one child's structured result to the tree, in process: the notes body
 * into the task's `## Notes` section, the map write-back sentence appended to
 * the map's `## Decisions so far`, and the done-marking last. The command is
 * the single writer while the children run, so the calls run one at a time.
 *
 * The child's statement and the done-marking precondition are checked before
 * any write, with the same stand-alone-token predicate `tw_mark_done` uses, so
 * a bad or unreferenced statement leaves the tree untouched instead of stranding
 * notes and a map line on a task that stays open. If a later write still
 * refuses, the two touched files are restored to their prior contents whatever
 * landed, and the failure reason says the tree was left unchanged. A restore
 * that itself fails is named in that reason beside the original refusal, since
 * the tree then holds a partial write-back and the refusal still has to reach
 * the operator.
 */
async function applyChildResult(
  root: string,
  mapPath: string,
  slug: string,
  fields: WayfinderChildFields,
): Promise<void> {
  const statement = oneLine(fields.map_statement);
  if (statement === "") {
    throw new Error(
      "the child returned an empty map write-back sentence; the tree was left unchanged",
    );
  }
  const effort = effortTools();
  const tickets = ticketTools();
  const ctx = { directory: root };
  const mapDoc = parseArtifactFile(mapPath).doc;
  const existing =
    readMapSection(mapDoc.body, WAYFINDER_DECISIONS_SECTION) ?? [];
  const line = /^[-*]\s/.test(statement) ? statement : `- ${statement}`;
  const content = [...existing, line].join("\n");
  const writtenBody = writeMapSection(
    mapDoc.body,
    WAYFINDER_DECISIONS_SECTION,
    content,
  );
  if (!referencesSlug(writtenBody, slug)) {
    throw new Error(
      `'${slug}' cannot be marked done: the child's map write-back statement does not reference ` +
        `'${slug}' as a stand-alone token in the map body; the tree was left unchanged`,
    );
  }

  const taskPath = resolveArt(root, slug, "task").path;
  const priorTask = readFileSync(taskPath, "utf-8");
  const priorMap = readFileSync(mapPath, "utf-8");
  try {
    await tickets.tw_write_task_note.execute(
      { selector: slug, note: fields.notes },
      ctx,
    );
    await effort.tw_write_section.execute(
      { selector: mapPath, section: WAYFINDER_DECISIONS_SECTION, content },
      ctx,
    );
    await tickets.tw_mark_done.execute({ selector: slug }, ctx);
  } catch (error) {
    throw new Error(
      `${messageOf(error)}; ${restoreWriteBack(taskPath, priorTask, mapPath, priorMap)}`,
    );
  }
}

/**
 * Restore both files the write-back touches to their prior contents, and report
 * what the tree now holds: the unchanged phrase when both restores land, or each
 * restore that failed, so a failed restore never hides the refusal that caused
 * it. Restoring is unconditional because a writer can throw after writing its
 * file; rewriting unchanged bytes leaves the file as it was.
 */
function restoreWriteBack(
  taskPath: string,
  priorTask: string,
  mapPath: string,
  priorMap: string,
): string {
  const failed: string[] = [];
  for (const [label, path, prior] of [
    ["task.md", taskPath, priorTask],
    ["map.md", mapPath, priorMap],
  ] as const) {
    try {
      writeFileSync(path, prior, "utf-8");
    } catch (error) {
      failed.push(`${label}: ${messageOf(error)}`);
    }
  }
  return failed.length === 0
    ? "the tree was left unchanged"
    : `restoring the write-back failed (${failed.join("; ")}): the tree may hold a partial write-back`;
}

// ─── The main-thread turn ─────────────────────────────────────────────────────

/** Send one instruction to the main thread with a triggered turn, then wait for the turn. */
async function sendMainThread(
  deps: WayfinderCommandDeps,
  content: string,
): Promise<void> {
  await deps.sendMessage!(
    { customType: WAYFINDER_MESSAGE, content, display: true },
    { triggerTurn: true },
  );
  await deps.waitForIdle?.();
}

/** True when a foreground planning task is settled: done or marked blocked. */
function taskSettled(taskPath: string): boolean {
  try {
    const { art } = parseArtifactFile(taskPath);
    return itemDone(art) || art.workflow_state === "blocked";
  } catch {
    return true;
  }
}

/**
 * Await one promise at most `ms`: true when it settled first, false when the
 * limit passed. The timer is cleared on settlement, so no wait leaves a timer
 * behind.
 */
function waitAtMost(promise: Promise<void>, ms: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, ms);
    timer.unref?.();
    promise.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Wait on the main thread's turns until a foreground task settles or the
 * wait's time limit passes, so a foreground task nobody finishes cannot leave
 * the command unresolved.
 */
async function waitForForeground(
  deps: WayfinderCommandDeps,
  taskPath: string,
): Promise<void> {
  if (deps.live !== true || deps.nextAgentEnd === undefined) return;
  const limit = deps.foregroundTimeoutMs ?? FOREGROUND_WAIT_TIMEOUT_MS;
  const deadline = Date.now() + limit;
  while (!taskSettled(taskPath)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    const ended = await waitAtMost(deps.nextAgentEnd(remaining), remaining);
    if (!ended) return;
  }
}

// ─── The phase open ───────────────────────────────────────────────────────────

/**
 * Open the wayfinder phase through the opener (`tw_open`), so the model's
 * write-back has the phase's toolset. An already-open wayfinder phase is
 * accepted: the opener's duplicate refusal means the toolset is already there.
 */
async function openWayfinderPhase(
  deps: WayfinderCommandDeps,
  effort: string,
): Promise<{ ok: boolean; reason: string }> {
  if (deps.getActiveTools === undefined || deps.setActiveTools === undefined) {
    return {
      ok: false,
      reason: "the session has no active tool set to open the wayfinder phase",
    };
  }
  const ctx: ToolContext = {
    directory: deps.cwd,
    getActiveTools: deps.getActiveTools,
    setActiveTools: deps.setActiveTools,
    ...(deps.git !== undefined ? { git: deps.git } : {}),
  };
  try {
    const outcome = await gateTools(deps.gated === true).tw_open.execute(
      { skill: WAYFINDER_PHASE, effort },
      ctx,
    );
    if (typeof outcome === "string") return { ok: false, reason: outcome };
    const details = outcome.details as { opened?: unknown; reason?: unknown };
    if (details.opened === true) return { ok: true, reason: "" };
    if (details.reason === duplicateReason(WAYFINDER_PHASE))
      return { ok: true, reason: "" };
    return {
      ok: false,
      reason:
        typeof details.reason === "string" ? details.reason : outcome.text,
    };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

// ─── The command handler ──────────────────────────────────────────────────────

/**
 * The handler over one deps object: tests call it without a live Pi session,
 * and the registered command wraps it with the session's own seams. Every
 * invocation derives its state from the tree and nothing is carried over.
 */
export function createWayfinderCommandHandler(
  deps: WayfinderCommandDeps,
): WayfinderHandler {
  // One builder per handler, which is one builder per session: its sent-block
  // set is the session's, and a fresh handler is a fresh session.
  const builder = deps.builder ?? createMainThreadPromptBuilder();

  return async (args: string): Promise<WayfinderResult> => {
    resetDelegationNodeIds(WAYFINDER_OWNER_RUN_ID);
    const { effort: effortArg, argument } = parseWayfinderArgs(args);
    if (effortArg === "") {
      return refuse(
        deps,
        null,
        `wayfinder: name an effort: ${WAYFINDER_USAGE}`,
      );
    }
    const root = findRoot(deps.cwd);
    const resolution = resolveEffort(root, effortArg);
    if (resolution.kind === "refused") {
      return refuse(deps, effortArg, `wayfinder: ${resolution.reason}`);
    }
    if (resolution.archived) {
      return refuse(
        deps,
        resolution.effort,
        `wayfinder: effort '${resolution.effort}' is archived; the command works a live effort`,
      );
    }

    const effort = resolution.effort;
    const index = scanMemo(root)();
    const facts = effortFacts(index, resolution.dir, resolution.archived);
    const mapPath = facts.graph.map?.path ?? null;
    if (mapPath === null) {
      return refuse(
        deps,
        effort,
        `wayfinder: no map in effort '${effort}': the map is the effort's anchor, and intake creates it`,
      );
    }
    const mapRel = relPosix(root, mapPath);
    const ready = effortFrontier(facts.graph).filter((a) => a.type === "task");
    const delegated = ready.filter(
      (a): a is typeof a & { subtype: WayfinderChildSubtype } =>
        a.subtype === "research" || a.subtype === "prototype",
    );
    // At most one human-facing task runs on the main thread: a grilling when
    // one is ready, otherwise a manual task. The rest wait for the next pass.
    const foreground =
      ready.find((a) => a.subtype === "grilling") ??
      ready.find((a) => a.subtype === "manual") ??
      null;

    // A map already ready for the specification with nothing open is done: no
    // argument is a no-op naming the argument form; any argument becomes the
    // operator's input to the reconciliation path (an addition clears the flag
    // through the model's writers).
    const openTasks = facts.graph.tasks.filter((task) => !itemDone(task));
    const mapReady = facts.graph.map?.ready_for_spec === true;
    if (openTasks.length === 0 && mapReady && argument === "") {
      const result: WayfinderResult = {
        ...baseResult(effort),
        outcome: "no-op",
        text:
          `wayfinder: effort '${effort}' is fully planned and its map is ready for the specification; ` +
          `nothing is open. Pass planning input with ${WAYFINDER_USAGE}.`,
      };
      deps.notify?.(result.text, "info");
      return result;
    }

    if (deps.sendMessage === undefined) {
      return refuse(
        deps,
        effort,
        "wayfinder: the session has no message seam to inject the main-thread instruction",
      );
    }

    // The opener is the one path that activates a phase's toolset; a refusal
    // stops the pass before any child is dispatched or any instruction sent.
    const opened = await openWayfinderPhase(deps, effort);
    if (!opened.ok) {
      return refuse(
        deps,
        effort,
        `wayfinder: cannot open the wayfinder phase: ${opened.reason}`,
      );
    }

    const result = baseResult(effort);
    result.dispatched = delegated.map((task) => task.slug);

    // Every ready research and prototype task goes out as a parallel child.
    const delegateDeps: DelegateDeps | null =
      deps.events === undefined
        ? null
        : {
            events: deps.events,
            cwd: deps.cwd,
            ownerRunId: WAYFINDER_OWNER_RUN_ID,
            ...(deps.settingsDeps !== undefined
              ? { settingsDeps: deps.settingsDeps }
              : {}),
          };
    const childRuns = delegated.map(
      (task): Promise<DispatchResult<WayfinderChildFields>> => {
        const composed = wayfinderChildRequest({
          effort,
          subtype: task.subtype,
          slug: task.slug,
          map: mapRel,
          ticketDoc: task.path === undefined ? "" : relPosix(root, task.path),
        });
        if (delegateDeps === null) {
          return Promise.resolve({
            ok: false,
            nodeId: `${composed.step}.${task.slug}`,
            status: "failed" as const,
            reason: "no event bus",
            detail:
              "the session has no delegation event bus for background children",
          });
        }
        return dispatchStep<WayfinderChildFields>(
          delegateDeps,
          composed,
          WAYFINDER_CHILD_FIELDS_SCHEMA,
          deps.childTimeoutMs ?? WAYFINDER_CHILD_TIMEOUT_MS,
        );
      },
    );

    // The one human-facing task runs on the main thread alongside the children,
    // with its context and the matching resource instruction injected.
    if (foreground !== null) {
      result.foreground = foreground.slug;
      const subtype = foreground.subtype === "grilling" ? "grilling" : "manual";
      const prompt = builder.compose({
        effort,
        phase: WAYFINDER_PHASE,
        role: subtype,
        instructionFile: resourcePath(deps, subtype),
        ticket: foreground.slug,
        pointers: {
          map: mapRel,
          ...(foreground.path !== undefined
            ? { context: [relPosix(root, foreground.path)] }
            : {}),
          ...(argument !== "" ? { argument } : {}),
        },
      });
      await sendMainThread(deps, prompt);
      // A foreground task (grilling or manual) spans the operator's turns: keep
      // waiting until it is settled (done or blocked) or the foreground wait's
      // limit passes.
      if (deps.live === true && foreground.path !== undefined) {
        await waitForForeground(deps, foreground.path);
      }
    }

    const settled = await Promise.all(childRuns);
    for (let i = 0; i < delegated.length; i++) {
      const task = delegated[i]!;
      const answer = settled[i]!;
      if (!answer.ok) {
        result.failed.push({
          slug: task.slug,
          reason: `${answer.status}: ${answer.detail}`,
        });
        continue;
      }
      try {
        await applyChildResult(root, mapPath, task.slug, answer.fields);
        result.completed.push(task.slug);
      } catch (error) {
        result.failed.push({ slug: task.slug, reason: messageOf(error) });
      }
    }

    // The reconciliation pass always ends the invocation: it runs after the
    // foreground task and every child, whatever their outcomes.
    const settledForeground =
      foreground !== null &&
      foreground.path !== undefined &&
      taskSettled(foreground.path);
    const workedSlugs = [
      ...(settledForeground && foreground !== null ? [foreground.slug] : []),
      ...result.completed,
    ];
    const contextPaths: string[] = [];
    if (foreground?.path !== undefined) {
      contextPaths.push(relPosix(root, foreground.path));
    }
    for (const task of delegated) {
      if (result.completed.includes(task.slug) && task.path !== undefined) {
        contextPaths.push(relPosix(root, task.path));
      }
    }
    const reconcilePrompt = builder.compose({
      effort,
      phase: WAYFINDER_PHASE,
      role: "reconcile",
      instructionFile: resourcePath(deps, "reconcile"),
      pointers: {
        map: mapRel,
        ...(argument !== "" ? { argument } : {}),
        ...(contextPaths.length > 0 ? { context: contextPaths } : {}),
        ...(workedSlugs.length > 0 ? { worked: workedSlugs.join(", ") } : {}),
        ...(result.failed.length > 0
          ? { failed: result.failed.map((failure) => failure.slug).join(", ") }
          : {}),
      },
    });
    await sendMainThread(deps, reconcilePrompt);
    result.reconciled = true;

    const parts: string[] = [];
    if (result.dispatched.length > 0) {
      parts.push(
        `dispatched ${result.dispatched.length} background task(s): ${result.dispatched.join(", ")}`,
      );
    }
    if (result.foreground !== null)
      parts.push(`ran ${result.foreground} on the main thread`);
    if (result.completed.length > 0)
      parts.push(`wrote ${result.completed.length} task result(s)`);
    if (result.failed.length > 0)
      parts.push(`failed: ${result.failed.map((f) => f.slug).join(", ")}`);
    parts.push("reconciled the map");
    result.text = `wayfinder: ${effort} ${parts.join("; ")}`;
    // The pass summary is an info-level notification, like `/effort-loop`'s
    // accepted report: it stays a notification and sends no model message.
    deps.notify?.(result.text, "info");
    return result;
  };
}

// ─── Registration ─────────────────────────────────────────────────────────────

/** Register `/wayfinder` on the extension API, beside `/effort-loop`. */
export function registerWayfinderCommand(
  pi: WayfinderCommandApi,
  options: { gated?: boolean } = {},
): void {
  const builder = createMainThreadPromptBuilder();
  pi.registerCommand(WAYFINDER_COMMAND, {
    description:
      "Run one Wayfinder planning pass over an effort: delegate ready research and prototype tasks, run one human-facing task on the main thread, and reconcile the map",
    handler: async (args, ctx) => {
      const handler = createWayfinderCommandHandler({
        cwd: ctx.cwd,
        builder,
        live: ctx.hasUI === true,
        gated: options.gated === true,
        ...(typeof pi.getActiveTools === "function"
          ? { getActiveTools: () => pi.getActiveTools!() }
          : {}),
        ...(typeof pi.setActiveTools === "function"
          ? { setActiveTools: (names: string[]) => pi.setActiveTools!(names) }
          : {}),
        ...(pi.events !== undefined ? { events: pi.events } : {}),
        ...(typeof pi.exec === "function"
          ? {
              git: async (gitArgs: string[]) => {
                const ran = await pi.exec!("git", gitArgs, { cwd: ctx.cwd });
                if (ran.code !== 0) {
                  throw new Error(
                    ran.stderr.trim() ||
                      `git ${gitArgs.join(" ")} exited ${ran.code}`,
                  );
                }
                return ran.stdout;
              },
            }
          : {}),
        ...(typeof pi.sendMessage === "function"
          ? {
              sendMessage: (
                message: WayfinderMessage,
                options?: WayfinderMessageOptions,
              ) => pi.sendMessage!(message, options),
            }
          : {}),
        ...(typeof ctx.waitForIdle === "function"
          ? { waitForIdle: () => ctx.waitForIdle() }
          : {}),
        ...(typeof pi.on === "function"
          ? {
              nextAgentEnd: (timeoutMs?: number) =>
                new Promise<void>((resolve) => {
                  let settled = false;
                  let timer: ReturnType<typeof setTimeout> | undefined;
                  const off = pi.on!("agent_end", () => {
                    if (settled) return;
                    settled = true;
                    if (timer !== undefined) clearTimeout(timer);
                    if (typeof off === "function") off();
                    resolve();
                  });
                  if (
                    typeof timeoutMs === "number" &&
                    Number.isFinite(timeoutMs) &&
                    timeoutMs > 0
                  ) {
                    timer = setTimeout(() => {
                      if (settled) return;
                      settled = true;
                      if (typeof off === "function") off();
                      resolve();
                    }, timeoutMs);
                    timer.unref?.();
                  }
                }),
            }
          : {}),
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
