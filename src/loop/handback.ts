/**
 * The loop's hand-back: once the loop accepts an effort for archival it returns
 * control to the main-thread agent. In a live session it adds the close tools
 * to the active set, appends a timeline entry with the run's history, and sends
 * the compact summary with a triggered turn. In print mode nothing is activated
 * and no message is sent: the summary text is the command's output, and
 * archival, changesets, and landing then run on the main thread against the
 * operator's yes.
 */

import { HAND_BACK_CLOSE_TOOLS } from "../disclosure.js";
import type { LoopState } from "../core/loop-state.js";
import type { LoopReport } from "./report.js";

/** The custom entry type the hand-back appends for the run's timeline. */
export const EFFORT_LOOP_ENTRY = "task-workflow.effort-loop";

/** The custom message type the hand-back sends to the main-thread agent. */
export const EFFORT_LOOP_SUMMARY_MESSAGE = "task-workflow.effort-loop-summary";

/** What the hand-back's timeline entry records: state, what ran, what was created, and what needs a decision. */
export interface EffortLoopEntryData {
  effort: string;
  state: LoopState | null;
  ran: string[];
  worked: string[];
  created: string[];
  needsOperator: string;
  accepted: boolean;
}

export interface HandBackMessage {
  customType: string;
  content: string;
  display: boolean;
  details?: unknown;
}

export interface HandBackMessageOptions {
  triggerTurn?: boolean;
}

/** The session seams the hand-back reads and calls. */
export interface HandBackDeps {
  /** The session's active tool set: the hand-back adds the close tools to it. */
  getActiveTools?: () => string[];
  setActiveTools?: (names: string[]) => void;
  /** The session's timeline entry seam: appends the hand-back entry. */
  appendEntry?: (customType: string, data?: unknown) => void;
  /** The session's message seam: sends the hand-back summary to the main thread. */
  sendMessage?: (
    message: HandBackMessage,
    options?: HandBackMessageOptions,
  ) => void | Promise<void>;
}

/** Add the close tools to the session's active set without dropping what is already active. */
export function activateCloseTools(deps: HandBackDeps): string[] {
  const before = deps.getActiveTools?.() ?? [];
  const after = [...new Set([...before, ...HAND_BACK_CLOSE_TOOLS])];
  deps.setActiveTools?.(after);
  return after;
}

/** What the run reached, what ran, what it created, and what needs the operator's decision. */
function handBackData(report: LoopReport): { entry: EffortLoopEntryData; text: string } {
  const created = [...new Set(report.reviewLoops.flatMap((loop) => loop.ticketsCreated))];
  const ran: string[] = [];
  if (report.worked.length > 0) {
    ran.push(`worked ${report.worked.length} ticket(s): ${report.worked.join(", ")}`);
  } else {
    ran.push("worked no ticket");
  }
  if (report.closeouts.length > 0) ran.push(`closed out ${report.closeouts.length} ticket(s)`);
  if (report.reconciles.length > 0) {
    ran.push(`reconciled ${report.reconciles.length} dependency level(s)`);
  }
  if (report.effortPass !== null) {
    ran.push(`end-of-effort pass ${report.effortPass.ok ? "passed" : report.effortPass.outcome}`);
  }
  if (report.reviewLoops.length > 0) {
    ran.push(`${report.reviewLoops.length} effort review round(s)`);
  }
  const needsOperator = report.ok
    ? "your yes: write the changesets, archive the effort with tw_archive_effort, and land the effort branch (archival, changesets, and landing stay with your yes)"
    : report.refusal ?? "review the report and decide the next step";
  const state = report.state;
  const entry: EffortLoopEntryData = {
    effort: report.effort ?? "",
    state,
    ran,
    worked: [...report.worked],
    created,
    needsOperator,
    accepted: state === "accepted-for-archival" && report.ok,
  };
  const text = [
    `effort-loop: ${entry.effort} reached ${state ?? "no state"}.`,
    `ran: ${ran.join("; ")}.`,
    `worked: ${report.worked.length > 0 ? report.worked.join(", ") : "none"}.`,
    `created: ${created.length > 0 ? created.join(", ") : "nothing"}.`,
    `needs the operator: ${needsOperator}`,
  ].join("\n");
  return { entry, text };
}

/**
 * Return control to the main-thread agent after the loop accepts the effort:
 * in a live session, add the close tools, append the timeline entry, and send
 * the compact summary with a triggered turn. The summary text is returned to
 * the caller for print mode, where no turn can be triggered.
 */
export async function handBack(
  deps: HandBackDeps,
  report: LoopReport,
  live: boolean,
): Promise<string> {
  const { entry, text } = handBackData(report);
  if (!live) return text;
  activateCloseTools(deps);
  deps.appendEntry?.(EFFORT_LOOP_ENTRY, entry);
  await deps.sendMessage?.(
    { customType: EFFORT_LOOP_SUMMARY_MESSAGE, content: text, display: true },
    { triggerTurn: true },
  );
  return text;
}
