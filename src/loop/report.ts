/**
 * The loop's report: the one place the `LoopReport` literal is built, the
 * refusal helper every stop path goes through, the preflight refusal prose, and
 * the report text with its five renderers (the chain outcome, the close-out,
 * the level-close reconcile, the end-of-effort pass, and the review loop).
 *
 * The command, the drive loop, and the hand-back all read the same report
 * object, so the shape and the wording live here rather than beside any one
 * caller.
 */

import type { LoopHold, LoopState, PreflightHold } from "../core/loop-state.js";
import type { ChainResult } from "./chain.js";
import type { CloseoutResult, LevelReconcileResult } from "./closeout.js";
import { deviationSummaryLines } from "./deviations.js";
import type { EffortPassResult } from "./effort-pass.js";
import type { DeviationRow, RepairRow } from "./journal.js";
import { repairSummaryLines } from "./repair.js";
import type { ReviewLoopResult } from "./review-loop.js";

/** The ticket and rung a resumed run took from the journal. */
export interface ResumeRecord {
  ticket: string;
  rung: number;
}

/** The whole answer the command produces, including the chain outcome when one ran. */
export interface LoopReport {
  ok: boolean;
  effort: string | null;
  state: LoopState | null;
  stateHolds: LoopHold[];
  preflightHolds: PreflightHold[];
  eligible: string | null;
  /** The ticket and rung the journal handed the run on resume; null on a fresh selection. */
  resume: ResumeRecord | null;
  ticketBudget: number;
  budgetDiagnostics: string[];
  refusal: string | null;
  /** The chain outcome when the command ran a ticket's chain; null otherwise. */
  chain: ChainResult | null;
  /** The tickets this run worked through, in the order it worked them. */
  worked: string[];
  /** One close-out result per landed ticket, in the order they ran. */
  closeouts: CloseoutResult[];
  /** One reconcile result per dependency level that closed, in the order they ran. */
  reconciles: LevelReconcileResult[];
  /** The end-of-effort pass outcome when the command ran it; null otherwise. */
  effortPass: EffortPassResult | null;
  /** One review-loop result per review round that ran, in the order they ran. */
  reviewLoops: ReviewLoopResult[];
  /** The recorded deviation ledger read at report time, in journal order. */
  deviations: DeviationRow[];
  /** The recorded repair ledger read at report time, in journal order. */
  repairs: RepairRow[];
  /** True when an operator stop ended the run. */
  stopped: boolean;
  /** The hand-back summary when the loop reached the accepted hand-back. */
  summary: string;
  text: string;
}

/** Turn one preflight reason code into the prose the report names. */
export function preflightLine(code: PreflightHold): string {
  switch (code) {
    case "tree-not-schema-5":
      return "the tree is not schema_version 5 (run the schema-5 migration first)";
    case "effort-not-live":
      return "the effort is not a live effort";
    case "no-architecture":
      return "the architecture document (architecture.md) is missing";
    case "architecture-unstable":
      return "the architecture document is not stable";
    case "ticket-missing":
      return "the named ticket does not exist in the effort";
    case "ticket-done":
      return "the named ticket is already done";
    case "ticket-blocked":
      return "the named ticket is blocked";
    case "ticket-not-ready":
      return "the named ticket is neither ready nor in-progress";
    case "ticket-human-owned":
      return "the named ticket is human-owned (mode: human)";
    case "subtype-mismatch":
      return "the named ticket's subtype is not feature or bug";
  }
}

/**
 * The report skeleton for the read-only derivation: the budget, the settings
 * diagnostics, and defaults for everything a run has not done. This is the one
 * place the report literal is built; every path fills the skeleton in and
 * refuses it through `refuseReport` rather than repeating the shape.
 */
export function emptyReport(base: {
  ticketBudget: number;
  budgetDiagnostics: string[];
}): LoopReport {
  return {
    ok: false,
    effort: null,
    state: null,
    stateHolds: [],
    preflightHolds: [],
    eligible: null,
    resume: null,
    ticketBudget: base.ticketBudget,
    budgetDiagnostics: base.budgetDiagnostics,
    refusal: null,
    chain: null,
    worked: [],
    closeouts: [],
    reconciles: [],
    effortPass: null,
    reviewLoops: [],
    deviations: [],
    repairs: [],
    stopped: false,
    summary: "",
    text: "",
  };
}

/** The refusal text an operator stop reports. */
export const OPERATOR_STOP_REASON = "operator stop: the run was cancelled";

/**
 * The one operator line naming the journal: the absent-safe record that governs
 * resume, and what clearing this ticket's rung rows does. The escalation
 * hand-back and the stop hand-off both carry it, so the operator is told where
 * the ladder's position lives and how to re-enable a fresh attempt without
 * discarding the ticket's spend record.
 */
export const JOURNAL_RESUME_NOTE =
  "the journal docs/tasks/<effort>/.work/journal.jsonl is the absent-safe record that governs resume " +
  "(no file means rung 1); clearing this ticket's rung rows there starts the ticket again at rung 1, " +
  "and its dispatch rows carry its spend record.";

/**
 * Refuse a report: mark it not ok with the reason, re-render its text, and
 * return the same object, so every stop path refuses the report the one way.
 */
export function refuseReport(report: LoopReport, reason: string): LoopReport {
  report.ok = false;
  report.refusal = reason;
  report.text = renderReport(report);
  return report;
}

/** Mark the report as an operator stop and re-render its text. */
export function markStopped(report: LoopReport): void {
  report.stopped = true;
  refuseReport(report, OPERATOR_STOP_REASON);
}

/** The report's text: state, reason codes, eligible ticket, budget, and refusal. */
export function renderReport(report: Omit<LoopReport, "text">): string {
  const lines: string[] = [];
  if (report.effort === null || report.state === null) {
    lines.push(
      `effort-loop: refused: ${report.refusal ?? "no effort resolved"}`,
    );
  } else {
    lines.push(`effort-loop: effort ${report.effort}`);
    const holds =
      report.stateHolds.length === 0 ? "none" : report.stateHolds.join(", ");
    lines.push(`  state: ${report.state} (holds: ${holds})`);
    lines.push(`  next: ${report.eligible ?? "none"}`);
    if (report.resume !== null) {
      lines.push(
        `  resume: ${report.resume.ticket} at rung ${report.resume.rung}`,
      );
    }
    lines.push(
      `  preflight: ${report.preflightHolds.length === 0 ? "ok" : report.preflightHolds.join(", ")}`,
    );
    if (report.refusal !== null) lines.push(`  refusal: ${report.refusal}`);
  }
  if (report.chain !== null) {
    lines.push(...chainLines(report.chain));
  }
  for (const closeout of report.closeouts) {
    lines.push(...closeoutLines(closeout));
  }
  for (const reconcile of report.reconciles) {
    lines.push(...reconcileLines(reconcile));
  }
  if (report.effortPass !== null) {
    lines.push(...effortPassLines(report.effortPass));
  }
  for (const loop of report.reviewLoops) {
    lines.push(...reviewLoopLines(loop));
  }
  if (report.worked.length > 0) {
    lines.push(`  worked: ${report.worked.join(", ")}`);
  }
  const deviationLines = deviationSummaryLines(report.deviations);
  if (deviationLines.length > 0) {
    lines.push("  deviations:");
    for (const line of deviationLines) {
      lines.push(`    - ${line}`);
    }
  }
  for (const line of repairSummaryLines(report.repairs)) {
    lines.push(`  ${line}`);
  }
  lines.push(`  budget: ${report.ticketBudget}`);
  for (const diagnostic of report.budgetDiagnostics) {
    lines.push(`  diagnostic: ${diagnostic}`);
  }
  if (report.summary !== "") {
    lines.push(report.summary);
  }
  return lines.join("\n");
}

/**
 * The report lines for a chain outcome: what happened and what the operator
 * needs. Every line has the one shape `chain: <label> <ticket>: <detail>`: the
 * label names the outcome and the reason names what failed, so no line carries
 * a separate step segment.
 */
function chainLines(chain: ChainResult): string[] {
  const lines: string[] = [];
  switch (chain.outcome) {
    case "landed":
      lines.push(
        chain.resolution_path !== undefined
          ? `  chain: landed ${chain.ticket} (resumed with resolution ${chain.resolution_path})`
          : `  chain: landed ${chain.ticket}`,
      );
      break;
    case "uncertainty":
      lines.push(`  chain: uncertainty stop ${chain.ticket}: ${chain.reason}`);
      if (
        chain.uncertainty_contents !== undefined &&
        chain.uncertainty_contents.trim() !== ""
      ) {
        lines.push(
          `  uncertainty contents (${chain.uncertainty_path ?? "the uncertainty file"}):`,
        );
        for (const line of chain.uncertainty_contents
          .replace(/\r\n/g, "\n")
          .split("\n")) {
          lines.push(line.trim() === "" ? "" : `    ${line}`);
        }
      }
      break;
    case "planning-work":
      lines.push(`  chain: planning work ${chain.ticket}: ${chain.reason}`);
      break;
    case "gate-refusal":
      lines.push(
        `  chain: gate refusal ${chain.ticket} after ${chain.attempts ?? 0} attempt(s): ${chain.reason}`,
      );
      break;
    case "command-config": {
      const recommended = chain.recommended_commands ?? [];
      lines.push(
        recommended.length > 0
          ? `  chain: command config ${chain.ticket}: recommended commands: ${recommended.join(", ")}`
          : `  chain: command config ${chain.ticket}: ${chain.reason}`,
      );
      break;
    }
    case "refused":
      lines.push(`  chain: refused ${chain.ticket}: ${chain.reason}`);
      if (chain.findings !== undefined && chain.findings.length > 0) {
        lines.push("  verifier findings:");
        for (const finding of chain.findings) {
          lines.push(`    - ${finding}`);
        }
      }
      break;
    case "split":
      lines.push(
        `  chain: split ${chain.ticket} into ${(chain.created ?? []).join(", ")}`,
      );
      break;
    case "escalated":
      lines.push(
        `  chain: escalated ${chain.ticket}: ${chain.question ?? chain.reason}`,
      );
      lines.push("  the ticket stays in progress; the loop stops here.");
      lines.push(...escalationLines(chain.escalation));
      break;
    default:
      lines.push(`  chain: ${chain.outcome} ${chain.ticket}: ${chain.reason}`);
      break;
  }
  for (const warning of chain.gate_warnings ?? []) {
    lines.push(`  gate warning: ${warning}`);
  }
  for (const diagnostic of chain.gate_diagnostics ?? []) {
    lines.push(`  gate diagnostic: ${diagnostic}`);
  }
  return lines;
}

/**
 * The report lines for an escalation hand-back: the attempt history, the last
 * failure's output, the diagnostic agent's proposal, and the three moves the
 * operator is offered. The ticket stays in progress and the loop stops.
 */
function escalationLines(escalation: ChainResult["escalation"]): string[] {
  if (escalation === undefined) return [];
  const lines: string[] = [];
  if (escalation.attempts.length > 0) {
    lines.push("  ladder attempts:");
    for (const attempt of escalation.attempts) {
      const budget =
        attempt.budgetMs === null ? "" : ` (budget ${attempt.budgetMs}ms)`;
      const step = attempt.step === undefined ? "" : ` at ${attempt.step}`;
      lines.push(
        `    rung ${attempt.rung}${budget}: ${attempt.outcome}${step}`,
      );
    }
  }
  if (escalation.last_failure !== "") {
    lines.push("  last failure:");
    for (const line of escalation.last_failure
      .replace(/\r\n/g, "\n")
      .split("\n")) {
      lines.push(line.trim() === "" ? "" : `    ${line}`);
    }
  }
  if (escalation.proposal !== "") {
    lines.push(`  diagnostic proposal: ${escalation.proposal}`);
  }
  if (escalation.menu.length > 0) {
    lines.push("  hand-back options:");
    for (const item of escalation.menu) {
      lines.push(`    - ${item.label}: ${item.description}`);
    }
  }
  lines.push(`  ${JOURNAL_RESUME_NOTE}`);
  return lines;
}

/** The report lines for one close-out: what closed, and what the operator needs. */
function closeoutLines(closeout: CloseoutResult): string[] {
  const lines: string[] = [];
  if (closeout.ok) {
    lines.push(
      `  closeout: closed ${closeout.ticket} (ci: ${closeout.ciCommand ?? "none"}, ` +
        `${closeout.ciAttempts} run(s), pushed: ${closeout.pushed ? "yes" : "no"}, tag: ${closeout.tag ?? "none"})`,
    );
    if (closeout.fixForward) {
      lines.push(
        `  closeout: fix-forward repaired the CI gate for ${closeout.ticket}`,
      );
    }
  } else {
    lines.push(
      `  closeout: ${closeout.outcome} ${closeout.ticket} (${closeout.step}): ${closeout.reason}`,
    );
  }
  for (const anomaly of closeout.anomalies) {
    lines.push(`  anomaly: ${anomaly}`);
  }
  return lines;
}

/** The report lines for one level-close reconcile. */
function reconcileLines(reconcile: LevelReconcileResult): string[] {
  if (reconcile.outcome === "reconciled") {
    const parts: string[] = [];
    if (reconcile.wholeBody) parts.push("whole body");
    else if (reconcile.sections.length > 0)
      parts.push(reconcile.sections.join(", "));
    if (reconcile.specSections.length > 0)
      parts.push(`spec: ${reconcile.specSections.join(", ")}`);
    const sections =
      parts.length === 0 ? "no section corrected" : parts.join("; ");
    return [
      `  reconcile: level ${reconcile.level} reconciled after ${reconcile.attempts} attempt(s) (${sections})`,
    ];
  }
  if (reconcile.outcome === "skipped") {
    return [
      `  reconcile: level ${reconcile.level} skipped: ${reconcile.reason}`,
    ];
  }
  return [
    `  reconcile: level ${reconcile.level} failed after ${reconcile.attempts} attempt(s): ${reconcile.reason}`,
  ];
}

/** The report lines for one end-of-effort pass. */
function effortPassLines(pass: EffortPassResult): string[] {
  const lines: string[] = [];
  if (pass.ok) {
    const parts: string[] = [];
    if (pass.reconcile.wholeBody) parts.push("whole body");
    else if (pass.reconcile.sections.length > 0)
      parts.push(pass.reconcile.sections.join(", "));
    if (pass.reconcile.specSections.length > 0)
      parts.push(`spec: ${pass.reconcile.specSections.join(", ")}`);
    const reconcile =
      parts.length === 0
        ? pass.reconcile.outcome
        : `${pass.reconcile.outcome} (${parts.join("; ")})`;
    lines.push(
      `  effort-pass: passed (review: ${pass.reviewOk ? "recorded" : "failed"}, ` +
        `reconcile: ${reconcile}, coherence: ${pass.coherence.outcome}, suite: ${pass.suite.outcome})`,
    );
  } else {
    lines.push(`  effort-pass: ${pass.outcome} (${pass.step}): ${pass.reason}`);
  }
  if (!pass.reviewOk && pass.reviewReason !== "") {
    lines.push(`  effort-pass: advisory review: ${pass.reviewReason}`);
  }
  return lines;
}

/** The report lines for one review-loop round. */
function reviewLoopLines(loop: ReviewLoopResult): string[] {
  if (loop.outcome === "loopback") {
    return [
      `  review-loop: loopback (created: ${loop.ticketsCreated.join(", ")}; ` +
        `budget: ${loop.budgetCount}/${loop.ticketBudget}; reconcile: ${loop.reconcile})`,
    ];
  }
  if (loop.outcome === "accepted") {
    return [
      `  review-loop: accepted for archival (budget: ${loop.budgetCount}/${loop.ticketBudget}; ` +
        `reconcile: ${loop.reconcile})`,
    ];
  }
  return [`  review-loop: stop: ${loop.reason}`];
}
