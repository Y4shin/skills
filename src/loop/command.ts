/**
 * `/effort-loop`: the operator's command that derives an effort's loop state
 * from the artifact tree and works the ready tickets through their own chains
 * and their inlined close-out, one ticket at a time, reconciling the
 * architecture at the close of every dependency level.
 *
 * The command resolves the effort (the argument, defaulting to the state
 * file's map pointer), builds the loop facts from one scan, derives the
 * three-state loop state, runs the mechanical preflight, reads the ticket
 * budget, and, when the delegation seams are present, works the next eligible
 * ticket and reports the outcome. With the delegation bus and the git runner
 * injected it works one chain; with the command runner injected as well it
 * carries the ticket through the close-out and on to the next ready ticket of
 * the effort.
 *
 * The chain position lives in a module-level object here and is never written
 * to the tree: the tree is the durable record of what landed.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { HAND_BACK_CLOSE_TOOLS } from "../disclosure.js";
import {
  phaseBrief,
  ticketBrief as resolveTicketBrief,
  type GitRun,
} from "../core/git-profile.js";
import { readLoopSettings, type ReadGateConfigDeps } from "../core/repo-gate.js";
import {
  closedLevelOf,
  loopFacts,
  loopRoot,
  loopStateHolds,
  loopStateOf,
  nextTicket,
  preflightHolds,
  type LoopHold,
  type LoopState,
  type PreflightHold,
} from "../core/loop-state.js";
import { findRoot, loadState, resolveEffort, scanMemo } from "../tools/support.js";
import {
  runTicketChain,
  ticketBudgetMs,
  type ChainBrief,
  type ChainResult,
} from "./chain.js";
import {
  closeOutTicket,
  reconcileLevel,
  type CloseoutResult,
  type CommandRun,
  type LevelReconcileResult,
} from "./closeout.js";
import { resetDelegationNodeIds, type DelegationEventBus } from "./delegation.js";
import { runEndOfEffortPass, type EffortPassResult } from "./effort-pass.js";
import {
  runReviewLoop,
  type FollowUpProposal,
  type ReviewLoopResult,
} from "./review-loop.js";

export const LOOP_COMMAND = "effort-loop";

/** The custom entry type the hand-back appends for the run's timeline. */
export const EFFORT_LOOP_ENTRY = "task-workflow.effort-loop";

/** The custom message type the hand-back sends to the main-thread agent. */
export const EFFORT_LOOP_SUMMARY_MESSAGE = "task-workflow.effort-loop-summary";

/** Operator notification level, matching the session UI. */
type NotifyLevel = "info" | "warning" | "error";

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

export interface LoopCommandDeps {
  cwd: string;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  /** Where the report is sent; the session UI's notify in production. */
  notify?: (message: string, level?: NotifyLevel) => void;
  /** The delegation event bus; absent in a read-only invocation, so nothing dispatches. */
  events?: DelegationEventBus;
  /** The git runner the branch step and its tags read through. */
  git?: GitRun;
  /**
   * The command runner the CI gate reads through. With it injected the loop
   * closes each landed ticket out, reconciles a closed level, and works the
   * next ready ticket; without it the command works one chain and reports.
   */
  run?: CommandRun;
  /**
   * The operator's yes for a follow-up effort the triage proposes. Absent or
   * false stops the loop with the proposal and creates nothing.
   */
  operatorYes?: (proposal: FollowUpProposal) => boolean | Promise<boolean>;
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
  /** Whether the session is live (dialog-capable UI); absent or false is print mode. */
  hasUI?: boolean;
  /**
   * The operator stop signal. When it aborts, the in-flight delegation is
   * cancelled through the delegation cancel event and the loop halts at the
   * next step boundary, reports the stop, and leaves the tree re-derivable.
   */
  stop?: AbortSignal;
}

/** The refusal text an operator stop reports. */
export const OPERATOR_STOP_REASON = "operator stop: the run was cancelled";

/** The in-memory position inside one ticket's chain; never written to the tree. */
export interface ChainPosition {
  run: number;
  ticket: string;
  step: string;
  refs: Record<string, string>;
}

let chainPosition: ChainPosition | null = null;
let chainRunCount = 0;

/** The chain position this process holds in memory, or null before any chain ran. */
export function currentChainPosition(): ChainPosition | null {
  return chainPosition === null
    ? null
    : { ...chainPosition, refs: { ...chainPosition.refs } };
}

/** The whole answer the command produces, including the chain outcome when one ran. */
export interface LoopReport {
  ok: boolean;
  effort: string | null;
  state: LoopState | null;
  stateHolds: LoopHold[];
  preflightHolds: PreflightHold[];
  eligible: string | null;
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
  /** True when an operator stop ended the run. */
  stopped: boolean;
  /** The hand-back summary when the loop reached the accepted hand-back. */
  summary: string;
  text: string;
}

/** Turn one preflight reason code into the prose the report names. */
function preflightLine(code: PreflightHold): string {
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
 * Run the command's read-only derivation and build the report. Nothing is
 * written and nothing is dispatched; the handler runs the chain afterwards
 * when an eligible ticket and the delegation seams are present.
 */
export function runLoopCommand(deps: LoopCommandDeps, args: string): LoopReport {
  const root = findRoot(deps.cwd);
  const state = loadState(root);
  const schemaVersion =
    typeof state.rest.schema_version === "number" ? state.rest.schema_version : null;
  const budget = readLoopSettings(root, deps.settingsDeps ?? {});

  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const selector = tokens[0] ?? state.map ?? "";
  const explicitTicket = tokens[1];

  const resolution = resolveEffort(root, selector);
  if (resolution.kind === "refused") {
    const text = describe({
      effort: null,
      state: null,
      stateHolds: [],
      preflightHolds: [],
      eligible: null,
      ticketBudget: budget.ticketBudget,
      budgetDiagnostics: budget.diagnostics,
      refusal: resolution.reason,
      chain: null,
      worked: [],
      closeouts: [],
      reconciles: [],
      effortPass: null,
      reviewLoops: [],
      stopped: false,
      summary: "",
    });
    return {
      ok: false,
      effort: null,
      state: null,
      stateHolds: [],
      preflightHolds: [],
      eligible: null,
      ticketBudget: budget.ticketBudget,
      budgetDiagnostics: budget.diagnostics,
      refusal: resolution.reason,
      chain: null,
      worked: [],
      closeouts: [],
      reconciles: [],
      effortPass: null,
      reviewLoops: [],
      stopped: false,
      summary: "",
      text,
    };
  }

  const index = scanMemo(root)();
  const facts = loopFacts(index, resolution.dir, resolution.archived);
  const loopState = loopStateOf(facts);
  const holds = loopStateHolds(facts);
  const next = nextTicket(facts);
  const eligible = next?.slug ?? null;
  const targetTicket = explicitTicket ?? eligible ?? undefined;
  const preflight = preflightHolds(loopRoot(index, schemaVersion), resolution.effort, targetTicket);
  const refusal =
    preflight.length === 0 ? null : preflight.map(preflightLine).join("; ");

  const report: LoopReport = {
    ok: refusal === null,
    effort: resolution.effort,
    state: loopState,
    stateHolds: holds,
    preflightHolds: preflight,
    eligible,
    ticketBudget: budget.ticketBudget,
    budgetDiagnostics: budget.diagnostics,
    refusal,
    chain: null,
    worked: [],
    closeouts: [],
    reconciles: [],
    effortPass: null,
    reviewLoops: [],
    stopped: false,
    summary: "",
    text: "",
  };
  report.text = describe(report);
  return report;
}

/** The report's text: state, reason codes, eligible ticket, budget, and refusal. */
function describe(report: {
  effort: string | null;
  state: LoopState | null;
  stateHolds: LoopHold[];
  preflightHolds: PreflightHold[];
  eligible: string | null;
  ticketBudget: number;
  budgetDiagnostics: string[];
  refusal: string | null;
  chain: ChainResult | null;
  worked: string[];
  closeouts: CloseoutResult[];
  reconciles: LevelReconcileResult[];
  effortPass: EffortPassResult | null;
  reviewLoops: ReviewLoopResult[];
  stopped: boolean;
  summary: string;
}): string {
  const lines: string[] = [];
  if (report.effort === null || report.state === null) {
    lines.push(`effort-loop: refused: ${report.refusal ?? "no effort resolved"}`);
  } else {
    lines.push(`effort-loop: effort ${report.effort}`);
    const holds = report.stateHolds.length === 0 ? "none" : report.stateHolds.join(", ");
    lines.push(`  state: ${report.state} (holds: ${holds})`);
    lines.push(`  next: ${report.eligible ?? "none"}`);
    lines.push(`  preflight: ${report.preflightHolds.length === 0 ? "ok" : report.preflightHolds.join(", ")}`);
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
  lines.push(`  budget: ${report.ticketBudget}`);
  for (const diagnostic of report.budgetDiagnostics) {
    lines.push(`  diagnostic: ${diagnostic}`);
  }
  if (report.summary !== "") {
    lines.push(report.summary);
  }
  return lines.join("\n");
}

/** The report lines for a chain outcome: what happened and what the operator needs. */
function chainLines(chain: ChainResult): string[] {
  const lines: string[] = [];
  switch (chain.outcome) {
    case "landed":
      lines.push(`  chain: landed ${chain.ticket}`);
      break;
    case "uncertainty":
      lines.push(`  chain: uncertainty ${chain.ticket}; uncertainty file: ${chain.uncertainty_path ?? ""}`);
      break;
    case "gate-refusal":
      lines.push(
        `  chain: gate refusal ${chain.ticket} after ${chain.attempts ?? 0} attempt(s): ${chain.reason}`,
      );
      break;
    case "split":
      lines.push(`  chain: split ${chain.ticket} into ${(chain.created ?? []).join(", ")}`);
      break;
    case "escalated":
      lines.push(`  chain: escalated ${chain.ticket}: ${chain.question ?? chain.reason}`);
      break;
    default:
      lines.push(`  chain: ${chain.outcome} ${chain.ticket} (${chain.step}): ${chain.reason}`);
      break;
  }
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
      lines.push(`  closeout: fix-forward repaired the CI gate for ${closeout.ticket}`);
    }
  } else {
    lines.push(`  closeout: ${closeout.outcome} ${closeout.ticket} (${closeout.step}): ${closeout.reason}`);
  }
  for (const anomaly of closeout.anomalies) {
    lines.push(`  anomaly: ${anomaly}`);
  }
  return lines;
}

/** The report lines for one level-close reconcile. */
function reconcileLines(reconcile: LevelReconcileResult): string[] {
  if (reconcile.outcome === "reconciled") {
    const sections = reconcile.wholeBody
      ? "whole body"
      : reconcile.sections.length === 0
        ? "no section corrected"
        : reconcile.sections.join(", ");
    return [
      `  reconcile: level ${reconcile.level} reconciled after ${reconcile.attempts} attempt(s) (${sections})`,
    ];
  }
  if (reconcile.outcome === "skipped") {
    return [`  reconcile: level ${reconcile.level} skipped: ${reconcile.reason}`];
  }
  return [`  reconcile: level ${reconcile.level} failed after ${reconcile.attempts} attempt(s): ${reconcile.reason}`];
}

/** The report lines for one end-of-effort pass. */
function effortPassLines(pass: EffortPassResult): string[] {
  const lines: string[] = [];
  if (pass.ok) {
    const reconcile = pass.reconcile.wholeBody
      ? "whole body"
      : pass.reconcile.sections.length === 0
        ? pass.reconcile.outcome
        : `${pass.reconcile.outcome} (${pass.reconcile.sections.join(", ")})`;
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

/** Add the close tools to the session's active set without dropping what is already active. */
function activateCloseTools(deps: LoopCommandDeps): string[] {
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
async function handBack(deps: LoopCommandDeps, report: LoopReport, live: boolean): Promise<string> {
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

/** The resolved git brief for one ticket chain, from the profile alone. */
export function chainBriefFor(
  root: string,
  effort: string,
  ticket: string,
  settingsDeps: ReadGateConfigDeps,
): ChainBrief {
  const brief = resolveTicketBrief(root, { name: "the chain", effort, ticket }, settingsDeps);
  const effortBrief = phaseBrief(root, { name: "implement-ticket", effort }, settingsDeps);
  const effortBranch =
    effortBrief.branch ??
    (brief.base !== null && brief.base !== "the effort branch" ? brief.base : null);
  return {
    ticketBranch: brief.branch,
    effortBranch: brief.branch === null ? null : effortBranch,
    mergeFlag: brief.merge,
    pushPolicy: brief.push,
  };
}

/**
 * The handler over one deps object: tests call it without a live Pi session,
 * and the registered command wraps it with the session's own UI and cwd.
 */
export function createLoopCommandHandler(
  deps: LoopCommandDeps,
): (args: string, ctx?: unknown) => Promise<LoopReport> {
  return async (args: string, ctx?: unknown) => {
    resetDelegationNodeIds();
    const context = ctx as
      | { hasUI?: unknown; signal?: AbortSignal; ui?: { notify?: (message: string, level?: NotifyLevel) => void } }
      | undefined;
    const stop = deps.stop ?? context?.signal;
    const effectiveDeps: LoopCommandDeps =
      stop !== undefined && stop !== deps.stop ? { ...deps, stop } : deps;
    const report = runLoopCommand(effectiveDeps, args);
    if (
      report.ok &&
      report.effort !== null &&
      effectiveDeps.events !== undefined &&
      effectiveDeps.git !== undefined
    ) {
      await driveEffort(effectiveDeps, report);
    }
    if (stopRequested(effectiveDeps) && !report.stopped) markStopped(report);
    if (report.ok && !report.stopped && report.state === "accepted-for-archival" && report.effort !== null) {
      const live = effectiveDeps.hasUI ?? context?.hasUI === true;
      report.summary = await handBack(effectiveDeps, report, live);
      report.text = describe(report);
    }
    const notify = effectiveDeps.notify ?? context?.ui?.notify;
    if (typeof notify === "function") {
      notify(report.text, report.ok ? "info" : "warning");
    }
    return report;
  };
}

/** True when the operator stop signal has fired. */
function stopRequested(deps: LoopCommandDeps): boolean {
  return deps.stop?.aborted === true;
}

/** Mark the report as an operator stop and re-render its text. */
function markStopped(report: LoopReport): void {
  report.stopped = true;
  report.ok = false;
  report.refusal = OPERATOR_STOP_REASON;
  report.text = describe(report);
}

/**
 * Drive the effort from the tree state it starts in: work open tickets, run
 * the end-of-effort pass once no ticket remains, run the review loop (which
 * either accepts the effort, loops back with new tickets, or stops to the
 * operator), and continue until the effort is accepted or a stop hands it
 * back. Every round re-derives the state from a fresh scan.
 *
 * The review loop runs only when the command runner seam is present: with it
 * the loop can carry the tickets the review creates through their close-outs.
 * Without it the end-of-effort pass is the last step of a partial-seam run.
 */
async function driveEffort(deps: LoopCommandDeps, report: LoopReport): Promise<void> {
  const effort = report.effort;
  const events = deps.events;
  const git = deps.git;
  if (effort === null || events === undefined || git === undefined) return;
  const root = findRoot(deps.cwd);
  const settingsDeps = deps.settingsDeps ?? {};
  const signal = deps.stop;

  for (;;) {
    if (stopRequested(deps)) {
      markStopped(report);
      return;
    }
    const resolution = resolveEffort(root, effort);
    if (resolution.kind === "refused") return;
    const facts = loopFacts(scanMemo(root)(), resolution.dir, resolution.archived);
    report.state = loopStateOf(facts);
    report.stateHolds = loopStateHolds(facts);
    report.text = describe(report);
    if (report.state === "accepted-for-archival") return;

    if (report.state === "open-tickets") {
      await workTickets(deps, report);
      report.text = describe(report);
      if (!report.ok) return;
      if (deps.run === undefined) return;
      const after = loopFacts(scanMemo(root)(), resolution.dir, resolution.archived);
      if (loopStateOf(after) === "open-tickets") return;
      continue;
    }

    const effortBrief = phaseBrief(root, { name: "implement-ticket", effort }, settingsDeps);
    const brief = { effortBranch: effortBrief.branch, startingBranch: effortBrief.trunk };
    const pass = await runEndOfEffortPass(
      { cwd: root, events, git, ...(signal !== undefined ? { signal } : {}) },
      { effort, brief },
    );
    report.effortPass = pass;
    report.text = describe(report);
    if (!pass.ok) {
      if (stopRequested(deps)) {
        markStopped(report);
        return;
      }
      report.ok = false;
      report.refusal = pass.reason;
      report.text = describe(report);
      return;
    }
    if (deps.run === undefined) return;

    const loop = await runReviewLoop(
      {
        cwd: root,
        events,
        git,
        settingsDeps,
        ...(signal !== undefined ? { signal } : {}),
        ...(deps.operatorYes !== undefined ? { operatorYes: deps.operatorYes } : {}),
      },
      { effort, brief, advisoryReviewPath: pass.reviewPath },
    );
    report.reviewLoops.push(loop);
    report.text = describe(report);
    if (loop.outcome === "accepted") {
      const after = loopFacts(scanMemo(root)(), resolution.dir, resolution.archived);
      report.state = loopStateOf(after);
      report.stateHolds = loopStateHolds(after);
      report.text = describe(report);
      return;
    }
    if (stopRequested(deps)) {
      markStopped(report);
      return;
    }
    if (loop.outcome === "loopback") {
      if (loop.ticketsCreated.length === 0) {
        report.ok = false;
        report.refusal = "the review loop returned loopback with no ticket created";
        report.text = describe(report);
        return;
      }
      continue;
    }
    report.ok = false;
    report.refusal = loop.reason;
    report.text = describe(report);
    return;
  }
}

/**
 * Work the effort's ready tickets, serially, from the tree: each ticket's
 * chain, its inlined close-out, and the level-close reconcile when the ticket
 * closed its dependency level. With the command runner seam absent the command
 * works one chain and stops there: the close-out cannot run its CI gate.
 *
 * Every decision point re-reads the tree with a fresh scan, so the next ticket
 * is chosen from what landed, never from what this run remembers.
 */
async function workTickets(deps: LoopCommandDeps, report: LoopReport): Promise<void> {
  const effort = report.effort;
  const events = deps.events;
  const git = deps.git;
  if (effort === null || events === undefined || git === undefined) return;
  const run = deps.run;
  const root = findRoot(deps.cwd);
  const settingsDeps = deps.settingsDeps ?? {};
  const signal = deps.stop;

  for (;;) {
    if (stopRequested(deps)) {
      markStopped(report);
      return;
    }
    const resolution = resolveEffort(root, effort);
    if (resolution.kind === "refused") return;
    const index = scanMemo(root)();
    const facts = loopFacts(index, resolution.dir, resolution.archived);
    const ticket = nextTicket(facts);
    if (ticket === null) break;

    const state = loadState(root);
    const schemaVersion =
      typeof state.rest.schema_version === "number" ? state.rest.schema_version : null;
    const holds = preflightHolds(loopRoot(index, schemaVersion), effort, ticket.slug);
    if (holds.length > 0) {
      report.ok = false;
      report.preflightHolds = holds;
      report.refusal = holds.map(preflightLine).join("; ");
      break;
    }
    report.eligible = ticket.slug;

    const subtype = ticket.subtype === "bug" ? "bug" : "feature";
    const size = ticket.size ?? null;
    const brief = chainBriefFor(root, effort, ticket.slug, settingsDeps);
    const chain = await runChainForTicket(
      deps,
      events,
      git,
      effort,
      ticket.slug,
      subtype,
      size,
      brief,
    );
    report.chain = chain;
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!chain.ok) {
      report.ok = false;
      report.refusal = chain.reason;
      break;
    }
    report.worked.push(ticket.slug);
    if (run === undefined) break;
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }

    const closeout = await closeOutTicket(
      { cwd: root, events, git, run, ...(signal !== undefined ? { signal } : {}) },
      { effort, ticket: ticket.slug, title: ticket.title ?? ticket.slug, brief },
    );
    report.closeouts.push(closeout);
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!closeout.ok) {
      report.ok = false;
      report.refusal = closeout.reason;
      break;
    }

    // The level-close reconcile: the level is re-read from a fresh scan so the
    // boundary reads what landed, not what this run intended.
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    const after = loopFacts(scanMemo(root)(), resolution.dir, false);
    const level = closedLevelOf(after, ticket.slug);
    if (level === null) continue;
    const members = level.tickets
      .map((slug) => after.graph.tickets.find((t) => t.slug === slug))
      .filter((t): t is NonNullable<typeof t> => t !== undefined)
      .map((t) => ({ slug: t.slug, subtype: t.subtype }));
    const reconciled = await reconcileLevel(
      { cwd: root, events, git, ...(signal !== undefined ? { signal } : {}) },
      { effort, level: level.index, tickets: members, brief },
    );
    report.reconciles.push(reconciled);
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!reconciled.ok) {
      report.ok = false;
      report.refusal = reconciled.reason;
      break;
    }
  }
  report.text = describe(report);
}

/** Run one ticket's chain and keep the in-memory position current. */
async function runChainForTicket(
  deps: LoopCommandDeps,
  events: DelegationEventBus,
  git: GitRun,
  effort: string,
  ticket: string,
  subtype: "feature" | "bug",
  size: string | null,
  brief: ChainBrief,
): Promise<ChainResult> {
  const root = findRoot(deps.cwd);
  const budgetMs = ticketBudgetMs(size);
  chainRunCount += 1;
  const run = chainRunCount;
  chainPosition = { run, ticket, step: "start", refs: {} };
  return await runTicketChain(
    {
      cwd: root,
      events,
      git,
      ...(deps.stop !== undefined ? { signal: deps.stop } : {}),
      onPosition: ({ step, refs }) => {
        chainPosition = { run, ticket, step, refs: { ...refs } as Record<string, string> };
      },
    },
    { effort, ticket, subtype, size, brief, budgetMs },
  );
}

/**
 * The CI gate's command runner over the session's exec seam: the project's CI
 * command goes to the platform's shell in the project directory.
 */
function shellRunner(exec: NonNullable<LoopCommandApi["exec"]>): CommandRun {
  return async (command, cwd) => {
    const [shell, args] =
      process.platform === "win32" ? ["cmd", ["/c", command]] : ["sh", ["-lc", command]];
    const ran = await exec(shell, args, { cwd });
    return { code: ran.code, stdout: ran.stdout, stderr: ran.stderr };
  };
}

/** The extension surface the command registration reads: command registration plus the seams. */
export type LoopCommandApi = Pick<ExtensionAPI, "registerCommand"> &
  Partial<
    Pick<
      ExtensionAPI,
      "events" | "exec" | "getActiveTools" | "setActiveTools" | "sendMessage" | "appendEntry"
    >
  >;

/**
 * Register `/effort-loop` on the extension API. The command registers in every
 * gate state, like the operator's effort view, so a gated repository still
 * registers it; the loop reads the artifact tree and acts only on a work repo.
 */
export function registerLoopCommand(pi: LoopCommandApi): void {
  pi.registerCommand(LOOP_COMMAND, {
    description:
      "Work an effort through the loop: report its loop state and preflight, or work the next ready ticket through its chain and close-out",
    handler: async (args, ctx) => {
      const exec = pi.exec;
      const getActive = pi.getActiveTools;
      const setActive = pi.setActiveTools;
      const appendEntry = pi.appendEntry;
      const sendMessage = pi.sendMessage;
      const activeSeams =
        typeof getActive === "function" && typeof setActive === "function"
          ? {
              getActiveTools: () => getActive(),
              setActiveTools: (names: string[]) => setActive(names),
            }
          : {};
      const entrySeam =
        typeof appendEntry === "function"
          ? {
              appendEntry: (customType: string, data?: unknown) => appendEntry(customType, data),
            }
          : {};
      const messageSeam =
        typeof sendMessage === "function"
          ? {
              sendMessage: (message: HandBackMessage, options?: HandBackMessageOptions) =>
                sendMessage(message, options),
            }
          : {};
      const handler = createLoopCommandHandler({
        cwd: ctx.cwd,
        hasUI: ctx.hasUI,
        ...(ctx.signal !== undefined ? { stop: ctx.signal } : {}),
        ...activeSeams,
        ...entrySeam,
        ...messageSeam,
        ...(pi.events !== undefined ? { events: pi.events } : {}),
        ...(typeof exec === "function"
          ? {
              git: async (gitArgs: string[]) => {
                const ran = await exec("git", gitArgs, { cwd: ctx.cwd });
                if (ran.code !== 0) {
                  throw new Error(
                    ran.stderr.trim() || `git ${gitArgs.join(" ")} exited ${ran.code}`,
                  );
                }
                return ran.stdout;
              },
              run: shellRunner(exec),
            }
          : {}),
        ...(ctx.hasUI === true && typeof ctx.ui?.confirm === "function"
          ? {
              operatorYes: (proposal: FollowUpProposal) =>
                ctx.ui.confirm(
                  "Create a follow-up effort?",
                  `The effort review proposes follow-up effort '${proposal.target}': ` +
                    (proposal.reason !== "" ? proposal.reason : proposal.findings.join("; ")),
                ),
            }
          : {}),
        ...(typeof ctx.ui?.notify === "function"
          ? {
              notify: (message: string, level?: NotifyLevel) =>
                ctx.ui.notify(message, level ?? "info"),
            }
          : {}),
      });
      await handler(args, ctx);
    },
  });
}
