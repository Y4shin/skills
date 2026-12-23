/**
 * The loop's stop feedback: every `/effort-loop` ending that is not the
 * accepted hand-back records one workflow-feedback row on the command's
 * events bus before the stop hand-off. The row carries the settled stop facts
 * so a telemetry store can correlate stop kinds with what the run reached.
 */

import type { ChainResult } from "./chain.js";
import type { CloseoutResult } from "./closeout.js";
import type { DelegationEventBus } from "./delegation.js";
import type { EffortPassResult } from "./effort-pass.js";
import type { LoopReport } from "./report.js";
import type { ReviewLoopResult } from "./review-loop.js";

const STOP_FEEDBACK_EVENT = "pi-telemetry:submit-feedback";

/** The settled stop facts the feedback row carries. */
export interface StopFeedbackData {
  event: "effort-loop-stop";
  effort: LoopReport["effort"];
  state: LoopReport["state"];
  eligible: LoopReport["eligible"];
  stopped: boolean;
  refusal: string | null;
  chain: Pick<ChainResult, "ticket" | "step" | "outcome" | "reason"> | null;
  closeout: Pick<
    CloseoutResult,
    "ticket" | "step" | "outcome" | "reason"
  > | null;
  effortPass: Pick<EffortPassResult, "step" | "outcome" | "reason"> | null;
  reviewLoop: { outcome: ReviewLoopResult["outcome"]; reason: string } | null;
  worked: string[];
}

/** One workflow-feedback row for a stop: the signal kind and the settled data. */
export interface StopFeedbackRow {
  kind: "expected" | "bad";
  data: StopFeedbackData;
}

/** Build the stop feedback row for a report. */
export function stopFeedbackRow(report: LoopReport): StopFeedbackRow {
  const closeout = report.closeouts.at(-1);
  const reviewLoop = report.reviewLoops.at(-1);
  return {
    kind: report.stopped ? "expected" : "bad",
    data: {
      event: "effort-loop-stop",
      effort: report.effort,
      state: report.state,
      eligible: report.eligible,
      stopped: report.stopped,
      refusal: report.refusal,
      chain:
        report.chain === null
          ? null
          : {
              ticket: report.chain.ticket,
              step: report.chain.step,
              outcome: report.chain.outcome,
              reason: report.chain.reason,
            },
      closeout:
        closeout === undefined
          ? null
          : {
              ticket: closeout.ticket,
              step: closeout.step,
              outcome: closeout.outcome,
              reason: closeout.reason,
            },
      effortPass:
        report.effortPass === null
          ? null
          : {
              step: report.effortPass.step,
              outcome: report.effortPass.outcome,
              reason: report.effortPass.reason,
            },
      reviewLoop:
        reviewLoop === undefined
          ? null
          : { outcome: reviewLoop.outcome, reason: reviewLoop.reason },
      worked: [...report.worked],
    },
  };
}

/**
 * Emit the stop feedback row on the events bus; true when it emitted. An
 * absent bus or a bus whose emit throws is skipped silently, so recording
 * feedback never changes the stop or its report.
 */
export function recordStopFeedback(
  bus: DelegationEventBus | null | undefined,
  report: LoopReport,
): boolean {
  if (report.ok) return false;
  if (bus === null || bus === undefined) return false;
  const row = stopFeedbackRow(report);
  try {
    bus.emit(STOP_FEEDBACK_EVENT, {
      source: "workflow",
      kind: row.kind,
      data: row.data,
    });
  } catch {
    return false;
  }
  return true;
}
