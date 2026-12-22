/**
 * The pi-subagents child client: what the live line's child segment is drawn
 * from.
 *
 * The peer is asked over the in-process event bus, never trusted from a
 * remembered count. One `ping` at session start learns whether the peer
 * advertises a fleet status and job events; a `status` request follows each
 * coalesced job event, and its fleet rows become the segment. A background
 * child's progress therefore disappears on the next refresh after it finishes,
 * because the next reply no longer lists it.
 *
 * Foreground children are different: their progress arrives as updates to the
 * `subagent` tool call, so they are read from those result rows and never cost
 * a status request.
 *
 * Every failure mode degrades to "unknown": an absent capability, a silent
 * peer, a reply without a fleet, or a malformed reply leaves the segment
 * empty. One malformed fleet entry is not a failure of the reply: an entry with
 * no `agent` names a child the segment cannot draw, so it is dropped and the
 * other children still draw. Nothing here is written to disk.
 *
 * The event and channel names are literal strings because the peer's public
 * subpath exports types only. The one exception is the job-event channel: the
 * peer names it in its ping reply, so it is read from there and never guessed.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { cutTo, ELLIPSIS, isObject, oneLine } from "./core/shape.js";

/** The peer's request channel. */
export const SUBAGENT_RPC_REQUEST_EVENT = "subagents:rpc:v1:request";
/** The prefix the peer replies on, suffixed with the request id. */
export const SUBAGENT_RPC_REPLY_PREFIX = "subagents:rpc:v1:reply:";
/** The RPC protocol version this client speaks. */
export const SUBAGENT_RPC_VERSION = 1;

/** The narrow event bus the client needs; `pi.events` satisfies it. */
export interface EventBusLike {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => void): () => void;
}

/** One running child, as the segment names it. */
export interface ChildRow {
  agent: string;
  goal: string;
}

/**
 * The longest goal the segment draws, in characters. A goal is what the child
 * was asked to do, which reads as a sentence, so it is bounded: the footer
 * already shares one terminal line with the derived segment, and a goal that
 * runs on would push the rest of the line off the screen.
 *
 * The bound counts the goal's own characters and the cut marker is drawn after
 * it, so a cut goal draws 61 characters while a goal at 60 is drawn whole. That
 * is not the status note's arithmetic: `STATUS_NOTE_BOUND` counts what the note
 * draws and carries no marker, so a cut note is never longer than its bound.
 * The two are bounded for the same reason and measured differently on purpose.
 */
export const CHILD_GOAL_BOUND = 60;

/**
 * The child rows' name for the shared cut marker, so `1 child:` and
 * `2 children:` read the same way. It is the one marker `src/core/shape.ts`
 * declares rather than a second spelling of it: the effort block and the status
 * note cut with the same character.
 */
export const CHILD_GOAL_ELLIPSIS = ELLIPSIS;

/**
 * Bound one goal: cut at `CHILD_GOAL_BOUND` and mark the cut with the shared
 * marker. The bound applies to the goal alone, so an entry whose agent name is
 * longer still draws that name whole.
 */
function boundGoal(goal: string): string {
  return cutTo(goal, CHILD_GOAL_BOUND, CHILD_GOAL_ELLIPSIS);
}

/** The child segment's source: `null` when there is nothing to say. */
export interface SubagentClient {
  /** Ask the peer what it can do. One call per session start. */
  ping(): void;
  /** The current child segment text, or null when unknown or empty. */
  segment(): string | null;
  /** Read foreground progress rows from a `subagent` tool call update. */
  observeForeground(result: unknown): void;
  /** A foreground run ended: its rows leave the segment. */
  clearForeground(): void;
  /** Stop listening: the peer is no longer asked, and a late reply is dropped. */
  dispose(): void;
}

export interface SubagentClientOptions {
  /** The peer's bus; absent when no extension provides one (a bare test stub). */
  bus?: EventBusLike;
  /** Called when the rows behind the segment change, so the footer redraws. */
  onChange?: () => void;
}

/**
 * Render the child segment from its rows. One line naming each child and what
 * it works; empty when there are no rows.
 *
 * The agent name is the child's identity and is drawn whole; the goal is prose
 * and is bounded. Both are collapsed to one line first, so the bound counts
 * what the footer actually draws.
 */
export function childSegmentText(rows: readonly ChildRow[]): string | null {
  const clean = rows
    .map((row) => ({
      agent: oneLine(row.agent),
      goal: boundGoal(oneLine(row.goal)),
    }))
    .filter((row) => row.agent !== "");
  if (clean.length === 0) return null;
  const noun = clean.length === 1 ? "child" : "children";
  const named = clean
    .map((row) => (row.goal === "" ? row.agent : `${row.agent} (${row.goal})`))
    .join(", ");
  return `${clean.length} ${noun}: ${named}`;
}

/** The fleet rows a status reply carries, or null when the reply is unusable. */
function fleetRowsFrom(reply: unknown): ChildRow[] | null {
  if (!isObject(reply) || reply.success !== true || !isObject(reply.data))
    return null;
  const fleet = reply.data.fleet;
  if (!isObject(fleet) || !Array.isArray(fleet.entries)) return null;
  const rows: ChildRow[] = [];
  for (const entry of fleet.entries) {
    // An entry with no agent names no child to draw, so it is dropped on its
    // own: one malformed row must not hide the children the reply does name.
    if (!isObject(entry) || typeof entry.agent !== "string") continue;
    const goal =
      typeof entry.goal === "string"
        ? entry.goal
        : typeof entry.role === "string"
          ? entry.role
          : "";
    rows.push({ agent: entry.agent, goal });
  }
  return rows;
}

/** The running foreground rows in a tool result, or null when it carries none. */
function foregroundRowsFrom(result: unknown): ChildRow[] | null {
  if (!isObject(result)) return null;
  const details = isObject(result.details) ? result.details : result;
  const progress = details.progress;
  if (!Array.isArray(progress)) return null;
  const rows: ChildRow[] = [];
  for (const entry of progress) {
    if (!isObject(entry)) continue;
    if (entry.status !== "running" && entry.status !== "pending") continue;
    if (typeof entry.agent !== "string") continue;
    const goal = typeof entry.task === "string" ? entry.task : "";
    rows.push({ agent: entry.agent, goal });
  }
  return rows;
}

function sameRows(
  left: readonly ChildRow[] | null,
  right: readonly ChildRow[],
): boolean {
  if (left === null || left.length !== right.length) return false;
  return left.every(
    (row, index) =>
      row.agent === right[index]!.agent && row.goal === right[index]!.goal,
  );
}

/**
 * Build the client over one event bus.
 *
 * The bus is injected so a fake can stand in for pi-subagents; the client
 * itself never imports the peer's internals.
 */
export function createSubagentClient(
  options: SubagentClientOptions,
): SubagentClient {
  const { bus } = options;
  const unsubscribers = new Set<() => void>();
  let capable = false;
  let jobsOff: (() => void) | null = null;
  let fleetRows: ChildRow[] | null = null;
  let foregroundRows: ChildRow[] = [];
  let sequence = 0;
  let statusQueued = false;
  let disposed = false;

  const changed = (): void => {
    options.onChange?.();
  };

  const listen = (
    channel: string,
    handler: (data: unknown) => void,
  ): (() => void) => {
    if (bus === undefined) return () => {};
    const off = bus.on(channel, handler);
    unsubscribers.add(off);
    return () => {
      unsubscribers.delete(off);
      off();
    };
  };

  const request = (
    method: "ping" | "status",
    handler: (reply: unknown) => void,
  ): void => {
    if (disposed || bus === undefined) return;
    const requestId = `task-workflow-${method}-${++sequence}`;
    const off = listen(`${SUBAGENT_RPC_REPLY_PREFIX}${requestId}`, (reply) => {
      off();
      // A reply that lands after disposal has no footer to feed, and acting on
      // it would re-subscribe the disposed client: it is dropped here.
      if (disposed) return;
      handler(reply);
    });
    bus.emit(SUBAGENT_RPC_REQUEST_EVENT, {
      version: SUBAGENT_RPC_VERSION,
      requestId,
      method,
      source: { extension: "task-workflow" },
    });
  };

  const applyStatusReply = (reply: unknown): void => {
    if (disposed) return;
    const rows = fleetRowsFrom(reply);
    if (rows === null) {
      if (fleetRows !== null) {
        fleetRows = null;
        changed();
      }
      return;
    }
    if (!sameRows(fleetRows, rows)) {
      fleetRows = rows;
      changed();
    }
  };

  const requestStatus = (): void => {
    request("status", applyStatusReply);
  };

  /** One read per burst: a queued status request swallows the rest. */
  const scheduleStatusRead = (): void => {
    if (!capable || statusQueued || disposed) return;
    statusQueued = true;
    setTimeout(() => {
      statusQueued = false;
      if (capable && !disposed) requestStatus();
    }, 0);
  };

  const ping = (): void => {
    if (disposed || capable) return;
    request("ping", (reply) => {
      if (disposed) return;
      if (!isObject(reply) || reply.success !== true || !isObject(reply.data))
        return;
      const capabilities = reply.data.capabilities;
      const events = reply.data.events;
      if (!isObject(capabilities)) return;
      // The capability is a value, not a key: a peer that answers `false`,
      // `0`, `""` or `null` has said it supports no fleet status, so asking it
      // for one would be a wasted exchange that can never yield a segment.
      // Truthy is the whole test, and the descriptor object shape the peer
      // documents is truthy, so both ways of saying yes pass. This repo imports
      // none of the peer's types, so the accepted shapes are pinned in tests.
      if (!capabilities.fleetStatus) return;
      if (!isObject(events) || typeof events.jobsChanged !== "string") return;
      capable = true;
      if (jobsOff === null) {
        jobsOff = listen(events.jobsChanged, scheduleStatusRead);
      }
    });
  };

  const segment = (): string | null => {
    const rows = foregroundRows.length > 0 ? foregroundRows : (fleetRows ?? []);
    return childSegmentText(rows);
  };

  const setForeground = (rows: ChildRow[]): void => {
    if (sameRows(foregroundRows, rows)) return;
    foregroundRows = rows;
    changed();
  };

  const observeForeground = (result: unknown): void => {
    const rows = foregroundRowsFrom(result);
    if (rows === null) return;
    setForeground(rows);
  };

  const clearForeground = (): void => {
    setForeground([]);
  };

  const dispose = (): void => {
    disposed = true;
    jobsOff = null;
    fleetRows = null;
    foregroundRows = [];
    for (const off of unsubscribers) off();
    unsubscribers.clear();
  };

  return { ping, segment, observeForeground, clearForeground, dispose };
}

/**
 * Feed the client the `subagent` tool call's own progress updates, and clear
 * the foreground rows when that call ends. No status request is involved.
 */
export function registerSubagentChildren(
  pi: ExtensionAPI,
  client: SubagentClient,
): void {
  pi.on("tool_execution_update", async (event) => {
    if (event.toolName !== "subagent") return;
    client.observeForeground(event.partialResult);
  });
  pi.on("tool_execution_end", async (event) => {
    if (event.toolName !== "subagent") return;
    client.clearForeground();
  });
}
