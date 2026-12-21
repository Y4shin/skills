/**
 * The loop's stop feedback: every `/effort-loop` ending that is not the
 * accepted hand-back records one workflow-feedback row on the command's
 * events bus before the stop hand-off.
 */

import type { DelegationEventBus } from "./delegation.js";
import type { LoopReport } from "./report.js";

const STOP_FEEDBACK_EVENT = "pi-telemetry:submit-feedback";

/** One workflow-feedback row for a stop: the signal kind and the settled data. */
export interface StopFeedbackRow {
  kind: "expected" | "bad";
  data: { event: "effort-loop-stop" };
}

/** Build the stop feedback row for a report. */
export function stopFeedbackRow(report: LoopReport): StopFeedbackRow {
  return {
    kind: report.stopped ? "expected" : "bad",
    data: { event: "effort-loop-stop" },
  };
}

/** Emit the stop feedback row on the events bus; true when it emitted. */
export function recordStopFeedback(bus: DelegationEventBus, report: LoopReport): boolean {
  const row = stopFeedbackRow(report);
  bus.emit(STOP_FEEDBACK_EVENT, { source: "workflow", kind: row.kind, data: row.data });
  return true;
}
