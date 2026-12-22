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
import { deviationSummaryLines } from "./deviations.js";
import {
  warn,
  type NotifyLevel,
  type WarningMessage,
  type WarningMessageOptions,
} from "../warning.js";
import { JOURNAL_RESUME_NOTE, type LoopReport } from "./report.js";

/** The custom entry type the hand-back appends for the run's timeline. */
export const EFFORT_LOOP_ENTRY = "task-workflow.effort-loop";

/** The custom message type the hand-back sends to the main-thread agent. */
export const EFFORT_LOOP_SUMMARY_MESSAGE = "task-workflow.effort-loop-summary";

/** The custom message type the stop hand-off sends to the main-thread agent. */
export const EFFORT_LOOP_STOP_MESSAGE = "task-workflow.effort-loop-stop";

/** The one instruction the stop hand-off carries: investigate and propose, change nothing. */
export const STOP_HAND_OFF_INSTRUCTION =
  "Investigate the cause and propose a fix to the operator. " +
  "Change nothing (no code, no branch, no loop rerun) until the operator gives explicit permission.";

/** What the hand-back's timeline entry records: state, what ran, what was created, the deviation lines, and what needs a decision. */
export interface EffortLoopEntryData {
  effort: string;
  state: LoopState | null;
  ran: string[];
  worked: string[];
  created: string[];
  /** The one-line-per-row deviation summary the report and summary also render. */
  deviations: string[];
  needsOperator: string;
  accepted: boolean;
}

/** The hand-back's message shape: the warning seam's message plus the entry's optional details. */
export interface HandBackMessage extends WarningMessage {
  details?: unknown;
}

/** The hand-back's send options: the warning seam's options. */
export type HandBackMessageOptions = WarningMessageOptions;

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
  /** The operator notification seam the stop hand-off warns through. */
  notify?: (message: string, level?: NotifyLevel) => void;
}

/** Add the close tools to the session's active set without dropping what is already active. */
export function activateCloseTools(deps: HandBackDeps): string[] {
  const before = deps.getActiveTools?.() ?? [];
  const after = [...new Set([...before, ...HAND_BACK_CLOSE_TOOLS])];
  deps.setActiveTools?.(after);
  return after;
}

/** What the run reached, what ran, what it created, and what needs the operator's decision. */
function handBackData(report: LoopReport): {
  entry: EffortLoopEntryData;
  text: string;
} {
  const created = [
    ...new Set(report.reviewLoops.flatMap((loop) => loop.ticketsCreated)),
  ];
  const ran: string[] = [];
  if (report.worked.length > 0) {
    ran.push(
      `worked ${report.worked.length} ticket(s): ${report.worked.join(", ")}`,
    );
  } else {
    ran.push("worked no ticket");
  }
  if (report.closeouts.length > 0)
    ran.push(`closed out ${report.closeouts.length} ticket(s)`);
  if (report.reconciles.length > 0) {
    ran.push(`reconciled ${report.reconciles.length} dependency level(s)`);
  }
  if (report.effortPass !== null) {
    ran.push(
      `end-of-effort pass ${report.effortPass.ok ? "passed" : report.effortPass.outcome}`,
    );
  }
  if (report.reviewLoops.length > 0) {
    ran.push(`${report.reviewLoops.length} effort review round(s)`);
  }
  const deviations = deviationSummaryLines(report.deviations);
  const needsOperator = report.ok
    ? deviations.length > 0
      ? "your yes: write the changesets, archive the effort with tw_archive_effort, land the effort branch, and reconcile the recorded deviations (archival, changesets, landing, and deviations stay with your yes)"
      : "your yes: write the changesets, archive the effort with tw_archive_effort, and land the effort branch (archival, changesets, and landing stay with your yes)"
    : (report.refusal ?? "review the report and decide the next step");
  const state = report.state;
  const entry: EffortLoopEntryData = {
    effort: report.effort ?? "",
    state,
    ran,
    worked: [...report.worked],
    created,
    deviations,
    needsOperator,
    accepted: state === "accepted-for-archival" && report.ok,
  };
  const deviationsText =
    deviations.length === 0
      ? "deviations: none"
      : ["deviations:", ...deviations.map((line) => `- ${line}`)].join("\n");
  const text = [
    `effort-loop: ${entry.effort} reached ${state ?? "no state"}.`,
    `ran: ${ran.join("; ")}.`,
    `worked: ${report.worked.length > 0 ? report.worked.join(", ") : "none"}.`,
    `created: ${created.length > 0 ? created.join(", ") : "nothing"}.`,
    deviationsText,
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

/**
 * The stop hand-off: whenever the loop ends without the accepted hand-back, the
 * warning seam notifies the operator and, in a live session, sends the
 * main-thread agent a triggered message carrying the rendered report and one
 * instruction to investigate the cause and propose a fix, changing nothing
 * until the operator allows it. A live session also appends the timeline entry;
 * print mode appends nothing and sends no message, keeping the notification
 * only. An operator stop is not a warning to hand to the model: the operator is
 * notified and the timeline records the stop, and no turn starts.
 */
export async function stopHandOff(
  deps: HandBackDeps,
  report: LoopReport,
  live: boolean,
): Promise<string> {
  const lines = [report.text];
  if (!report.text.includes(JOURNAL_RESUME_NOTE))
    lines.push("", JOURNAL_RESUME_NOTE);
  lines.push("", STOP_HAND_OFF_INSTRUCTION);
  const text = lines.join("\n");
  if (live) {
    const { entry } = handBackData(report);
    deps.appendEntry?.(EFFORT_LOOP_ENTRY, entry);
  }
  if (report.stopped) {
    deps.notify?.(report.text, "warning");
    return text;
  }
  await warn(
    {
      ...(deps.notify !== undefined ? { notify: deps.notify } : {}),
      ...(deps.sendMessage !== undefined
        ? { sendMessage: deps.sendMessage }
        : {}),
      live,
    },
    report.text,
    { customType: EFFORT_LOOP_STOP_MESSAGE, content: text },
  );
  return text;
}
