/**
 * The loop's drive: carry an effort from the state the tree is in to the
 * hand-back. Every round re-derives the state from a fresh scan, works the
 * open tickets through their own chains and inlined close-outs (reconciling the
 * architecture at the close of every dependency level), runs the end-of-effort
 * pass once no ticket remains, runs the review loop, and continues until the
 * effort is accepted, the loop stops to the operator, or the operator stop
 * fires at a step boundary.
 *
 * The chain position lives in a module-level object here and is never written
 * to the tree: the tree is the durable record of what landed. The git profile
 * is mapped into a `ChainBrief` here too, so no branch name is written into
 * the loop.
 */

import type { Artifact } from "../core/art.js";
import {
  phaseBrief,
  ticketBrief as resolveTicketBrief,
  type GitRun,
} from "../core/git-profile.js";
import { itemDone } from "../core/graph.js";
import {
  closedLevelOf,
  loopFacts,
  loopRoot,
  loopStateHolds,
  loopStateOf,
  nextTicket,
  preflightHolds,
  ticketLevels,
  type LoopFacts,
} from "../core/loop-state.js";
import { allTickets } from "../core/phase-state.js";
import {
  readLoopSettings,
  type ReadGateConfigDeps,
} from "../core/repo-gate.js";
import {
  findRoot,
  loadState,
  resolveEffort,
  scanMemo,
} from "../tools/support.js";
import {
  runTicketChain,
  ticketBudgetMs,
  type ChainBrief,
  type ChainResult,
  type OperatorResolution,
} from "./chain.js";
import { gateBrief } from "./command-gate.js";
import { closeOutTicket, reconcileLevel, type CommandRun } from "./closeout.js";
import type { DelegationEventBus } from "./delegation.js";
import { deviationRows } from "./deviations.js";
import { repairRows } from "./repair.js";
import { runEndOfEffortPass } from "./effort-pass.js";
import { createLoopGit } from "./git.js";
import { startingRung, unfinishedTicket } from "./journal.js";
import type { LoopProgress } from "./progress.js";
import { runReviewLoop, type FollowUpProposal } from "./review-loop.js";
import {
  markStopped,
  preflightLine,
  refuseReport,
  renderReport,
  type LoopReport,
} from "./report.js";

/** The in-memory position inside one ticket's chain; never written to the tree. */
export interface ChainPosition {
  run: number;
  ticket: string;
  step: string;
  refs: Record<string, string>;
}

let chainPosition: ChainPosition | null = null;
let chainRunCount = 0;

/** Refresh the report's deviation and repair ledgers from the journal so the next render is current. */
function refreshDeviations(report: LoopReport, root: string): void {
  if (report.effort === null) return;
  report.deviations = deviationRows(report.effort, root);
  report.repairs = repairRows(report.effort, root);
}

/** The chain position this process holds in memory, or null before any chain ran. */
export function currentChainPosition(): ChainPosition | null {
  return chainPosition === null
    ? null
    : { ...chainPosition, refs: { ...chainPosition.refs } };
}

/** The seams the drive reads: the scan root, the settings, the delegation bus, git, the command runner, the operator's yes, and the stop signal. */
export interface DriveDeps {
  cwd: string;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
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
   * The command runner the ticket chain's gate reads through. It defaults to
   * `run` when absent, so production passes one runner seam for both; a test
   * that exercises one chain without its close-out can name the gate runner
   * alone.
   */
  runCommand?: CommandRun;
  /**
   * The operator's yes for a follow-up effort the triage proposes. Absent or
   * false stops the loop with the proposal and creates nothing.
   */
  operatorYes?: (proposal: FollowUpProposal) => boolean | Promise<boolean>;
  /**
   * The operator's answer to an uncertainty stop: the resolution text to record
   * through `tw_resolve_uncertainty`. Absent when the session is not live, in
   * which case the report channel carries the uncertainty file's contents.
   */
  operatorResolution?: OperatorResolution;
  /**
   * The operator stop signal. When it aborts, the in-flight delegation is
   * cancelled through the delegation cancel event and the loop halts at the
   * next step boundary, reports the stop, and leaves the tree re-derivable.
   */
  stop?: AbortSignal;
  /** The progress sink; absent emits nothing. */
  progress?: LoopProgress;
}

/** True when the operator stop signal has fired. */
export function stopRequested(deps: DriveDeps): boolean {
  return deps.stop?.aborted === true;
}

/** The effort branch and the trunk it is created off, as the profile resolves them. */
export interface EffortBranchTarget {
  branch: string | null;
  base: string | null;
}

/**
 * The effort branch the drive ensures and the chain creates ticket branches
 * off: the implement-ticket phase's branch, or, when the profile names none
 * there, the effort-level template the ticket brief resolves as its base. One
 * resolution for both call sites, so the branch ensured and the branch the
 * chain uses cannot drift for a custom profile.
 */
export function effortBranchFor(
  root: string,
  effort: string,
  settingsDeps: ReadGateConfigDeps,
  ticket?: string,
): EffortBranchTarget {
  const phase = phaseBrief(
    root,
    { name: "implement-ticket", effort },
    settingsDeps,
  );
  if (phase.branch !== null) return { branch: phase.branch, base: phase.trunk };
  if (ticket === undefined) return { branch: null, base: null };
  const brief = resolveTicketBrief(
    root,
    { name: "the chain", effort, ticket },
    settingsDeps,
  );
  const fallback =
    brief.base !== null && brief.base !== "the effort branch"
      ? brief.base
      : null;
  return fallback === null
    ? { branch: null, base: null }
    : { branch: fallback, base: phase.trunk };
}

/** The resolved git brief for one ticket chain, from the profile alone. */
export function chainBriefFor(
  root: string,
  effort: string,
  ticket: string,
  settingsDeps: ReadGateConfigDeps,
): ChainBrief {
  const brief = resolveTicketBrief(
    root,
    { name: "the chain", effort, ticket },
    settingsDeps,
  );
  const target = effortBranchFor(root, effort, settingsDeps, ticket);
  return {
    ticketBranch: brief.branch,
    effortBranch: brief.branch === null ? null : target.branch,
    mergeFlag: brief.merge,
    pushPolicy: brief.push,
  };
}

/** What ensuring the effort branch did: created it, found it, or could not create it. */
export interface EnsureEffortBranchResult {
  ok: boolean;
  created: boolean;
  branch: string | null;
  base: string | null;
  reason: string;
}

/**
 * Ensure the effort branch exists locally, off the profile's trunk.
 *
 * The effort branch and its base come from `effortBranchFor`, the same
 * resolution the chain uses, so the drive, the ticket chain, the end-of-effort
 * pass and the review loop cannot disagree about it. A profile that names no
 * branch (flat) does nothing; an existing effort branch is left untouched; a
 * missing one is created off the trunk without switching the checkout, because
 * the chain's branch step checks out the ticket branch right after.
 */
export async function ensureEffortBranch(
  root: string,
  effort: string,
  settingsDeps: ReadGateConfigDeps,
  git: GitRun,
  ticket?: string,
): Promise<EnsureEffortBranchResult> {
  const { branch, base } = effortBranchFor(root, effort, settingsDeps, ticket);
  if (branch === null || base === null) {
    return { ok: true, created: false, branch: null, base: null, reason: "" };
  }
  const loopGit = createLoopGit(git);
  if (await loopGit.branchExists(branch)) {
    return { ok: true, created: false, branch, base, reason: "" };
  }
  try {
    await loopGit.createBranch(branch, base);
  } catch {
    return {
      ok: false,
      created: false,
      branch,
      base,
      reason: `the effort branch '${branch}' could not be created off '${base}'`,
    };
  }
  return { ok: true, created: true, branch, base, reason: "" };
}

/**
 * The ticket a resumed run works before the tree's selection: the journal's
 * last unterminated rung row names it, and the tree only has to hold the
 * ticket and not mark it done. Without the journal, or for a ticket the tree
 * marks done or no longer holds, the tree's selection decides.
 */
function journalResumeFor(
  root: string,
  effort: string,
  facts: LoopFacts,
): { ticket: Artifact; rung: number } | null {
  const unfinished = unfinishedTicket(effort, root);
  if (unfinished === null) return null;
  const ticket = allTickets(facts).find((entry) => entry.slug === unfinished);
  if (ticket === undefined || itemDone(ticket)) return null;
  return { ticket, rung: startingRung(effort, unfinished, root) };
}

/** The last ticket chain's gate brief, rendered once through `gateBrief`. */
function effortGateBrief(chain: ChainResult | null): string | undefined {
  if (chain === null || chain.gate === undefined) return undefined;
  const warnings = [
    ...(chain.gate_warnings ?? []),
    ...(chain.gate_diagnostics ?? []),
  ];
  return gateBrief(chain.gate, warnings);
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
export async function driveEffort(
  deps: DriveDeps,
  report: LoopReport,
): Promise<void> {
  const effort = report.effort;
  const events = deps.events;
  const git = deps.git;
  if (effort === null || events === undefined || git === undefined) return;
  const root = findRoot(deps.cwd);
  const settingsDeps = deps.settingsDeps ?? {};
  const signal = deps.stop;
  let effortEnsured = false;
  deps.progress?.({ kind: "effort-start", effort });

  for (;;) {
    if (stopRequested(deps)) {
      markStopped(report);
      return;
    }
    const resolution = resolveEffort(root, effort);
    if (resolution.kind === "refused") return;
    const facts = loopFacts(
      scanMemo(root)(),
      resolution.dir,
      resolution.archived,
    );
    report.state = loopStateOf(facts);
    report.stateHolds = loopStateHolds(facts);
    refreshDeviations(report, root);
    report.text = renderReport(report);
    if (report.state === "accepted-for-archival") return;

    // The effort branch exists before the first ticket chain, the end-of-effort
    // pass, or the review loop runs, once per run and resolved the same way
    // the chain resolves it, so the branch ensured and the branch used cannot
    // drift.
    if (!effortEnsured) {
      const ready = report.state === "open-tickets" ? nextTicket(facts) : null;
      const ensured = await ensureEffortBranch(
        root,
        effort,
        settingsDeps,
        git,
        ready?.slug,
      );
      if (!ensured.ok) {
        refuseReport(report, ensured.reason);
        return;
      }
      effortEnsured = true;
    }

    if (report.state === "open-tickets") {
      await workTickets(deps, report);
      refreshDeviations(report, root);
      report.text = renderReport(report);
      if (!report.ok) return;
      if (deps.run === undefined) return;
      const after = loopFacts(
        scanMemo(root)(),
        resolution.dir,
        resolution.archived,
      );
      if (loopStateOf(after) === "open-tickets") return;
      continue;
    }

    const effortBrief = phaseBrief(
      root,
      { name: "implement-ticket", effort },
      settingsDeps,
    );
    const brief = {
      effortBranch: effortBrief.branch,
      startingBranch: effortBrief.trunk,
    };
    // The effort reviewers see the last ticket chain's gate record so they do
    // not re-run the commands the gate already ran.
    const gate = effortGateBrief(report.chain);
    const pass = await runEndOfEffortPass(
      {
        cwd: root,
        events,
        git,
        settingsDeps,
        ...(signal !== undefined ? { signal } : {}),
      },
      { effort, brief, ...(gate !== undefined ? { gate } : {}) },
    );
    report.effortPass = pass;
    deps.progress?.({
      kind: "effort-pass",
      effort,
      detail: pass.ok
        ? pass.outcome
        : `${pass.outcome} (${pass.step}): ${pass.reason}`,
    });
    refreshDeviations(report, root);
    report.text = renderReport(report);
    if (!pass.ok) {
      if (stopRequested(deps)) {
        markStopped(report);
        return;
      }
      refuseReport(report, pass.reason);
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
        ...(deps.operatorYes !== undefined
          ? { operatorYes: deps.operatorYes }
          : {}),
      },
      {
        effort,
        brief,
        advisoryReviewPath: pass.reviewPath,
        ...(gate !== undefined ? { gate } : {}),
      },
    );
    report.reviewLoops.push(loop);
    deps.progress?.({
      kind: "review",
      effort,
      detail:
        loop.outcome === "stop"
          ? `${loop.outcome}: ${loop.reason}`
          : loop.outcome,
    });
    refreshDeviations(report, root);
    report.text = renderReport(report);
    if (loop.outcome === "accepted") {
      const after = loopFacts(
        scanMemo(root)(),
        resolution.dir,
        resolution.archived,
      );
      report.state = loopStateOf(after);
      report.stateHolds = loopStateHolds(after);
      refreshDeviations(report, root);
      report.text = renderReport(report);
      return;
    }
    if (stopRequested(deps)) {
      markStopped(report);
      return;
    }
    if (loop.outcome === "loopback") {
      if (loop.ticketsCreated.length === 0) {
        refuseReport(
          report,
          "the review loop returned loopback with no ticket created",
        );
        return;
      }
      continue;
    }
    refuseReport(report, loop.reason);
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
async function workTickets(deps: DriveDeps, report: LoopReport): Promise<void> {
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
    const resumed = journalResumeFor(root, effort, facts);
    const ticket = resumed?.ticket ?? nextTicket(facts);
    if (ticket === null) break;

    const state = loadState(root);
    const schemaVersion =
      typeof state.rest.schema_version === "number"
        ? state.rest.schema_version
        : null;
    const holds = preflightHolds(
      loopRoot(index, schemaVersion),
      effort,
      ticket.slug,
    );
    if (holds.length > 0) {
      report.preflightHolds = holds;
      refuseReport(report, holds.map(preflightLine).join("; "));
      break;
    }
    report.eligible = ticket.slug;
    refreshDeviations(report, root);

    const levelIndex = ticketLevels(facts).findIndex((level) =>
      level.includes(ticket.slug),
    );
    const ticketLevel = levelIndex === -1 ? null : levelIndex;

    const subtype = ticket.subtype === "bug" ? "bug" : "feature";
    const size = ticket.size ?? null;
    const brief = chainBriefFor(root, effort, ticket.slug, settingsDeps);
    const rung = resumed?.rung ?? startingRung(effort, ticket.slug, root);
    if (resumed !== null || rung > 1)
      report.resume = { ticket: ticket.slug, rung };
    deps.progress?.({ kind: "ticket-start", effort, ticket: ticket.slug });
    const chain = await runChainForTicket(
      deps,
      events,
      git,
      effort,
      ticket.slug,
      subtype,
      size,
      brief,
      ticketLevel,
      rung,
    );
    report.chain = chain;
    refreshDeviations(report, root);
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!chain.ok) {
      refuseReport(report, chain.reason);
      break;
    }
    report.worked.push(ticket.slug);
    if (run === undefined) break;
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }

    const closeout = await closeOutTicket(
      {
        cwd: root,
        events,
        git,
        run,
        settingsDeps,
        ...(signal !== undefined ? { signal } : {}),
      },
      {
        effort,
        ticket: ticket.slug,
        title: ticket.title ?? ticket.slug,
        brief,
        level: ticketLevel,
      },
    );
    report.closeouts.push(closeout);
    refreshDeviations(report, root);
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!closeout.ok) {
      refuseReport(report, closeout.reason);
      break;
    }
    deps.progress?.({ kind: "ticket-closed", effort, ticket: ticket.slug });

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
      {
        cwd: root,
        events,
        git,
        settingsDeps,
        ...(signal !== undefined ? { signal } : {}),
      },
      { effort, level: level.index, tickets: members, brief },
    );
    report.reconciles.push(reconciled);
    refreshDeviations(report, root);
    if (stopRequested(deps)) {
      markStopped(report);
      break;
    }
    if (!reconciled.ok) {
      refuseReport(report, reconciled.reason);
      break;
    }
    deps.progress?.({
      kind: "level-reconciled",
      effort,
      ticket: ticket.slug,
      detail: `level ${level.index}`,
    });
  }
  refreshDeviations(report, root);
  report.text = renderReport(report);
}

/** Run one ticket's chain and keep the in-memory position current. */
async function runChainForTicket(
  deps: DriveDeps,
  events: DelegationEventBus,
  git: GitRun,
  effort: string,
  ticket: string,
  subtype: "feature" | "bug",
  size: string | null,
  brief: ChainBrief,
  level: number | null,
  rung: number,
): Promise<ChainResult> {
  const root = findRoot(deps.cwd);
  const ladderSettings = readLoopSettings(root, deps.settingsDeps ?? {}).ladder;
  const budgetMs = ticketBudgetMs(size, ladderSettings);
  chainRunCount += 1;
  const run = chainRunCount;
  chainPosition = { run, ticket, step: "start", refs: {} };
  return await runTicketChain(
    {
      cwd: root,
      events,
      git,
      ...(deps.runCommand !== undefined
        ? { runCommand: deps.runCommand }
        : deps.run !== undefined
          ? { runCommand: deps.run }
          : {}),
      ...(deps.settingsDeps !== undefined
        ? { settingsDeps: deps.settingsDeps }
        : {}),
      ...(deps.stop !== undefined ? { signal: deps.stop } : {}),
      ...(deps.operatorResolution !== undefined
        ? { operatorResolution: deps.operatorResolution }
        : {}),
      ...(deps.progress !== undefined ? { progress: deps.progress } : {}),
      onPosition: ({ step, refs }) => {
        chainPosition = {
          run,
          ticket,
          step,
          refs: { ...refs } as Record<string, string>,
        };
      },
    },
    { effort, ticket, subtype, size, brief, budgetMs, level, rung },
  );
}
