/**
 * `/effort-loop`: the operator's command that derives an effort's loop state
 * from the artifact tree and works one ready implementation ticket through its
 * own chain.
 *
 * The command resolves the effort (the argument, defaulting to the state
 * file's map pointer), builds the loop facts from one scan, derives the
 * three-state loop state, runs the mechanical preflight, reads the ticket
 * budget, and, when the delegation seams are present and a ticket is eligible,
 * runs that ticket's chain step by step and reports the outcome. Without the
 * injected delegation seams (a read-only invocation in a test) it reports
 * only.
 *
 * The chain position lives in a module-level object here and is never written
 * to the tree: the tree is the durable record of what landed.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  phaseBrief,
  ticketBrief as resolveTicketBrief,
  type GitRun,
} from "../core/git-profile.js";
import { readLoopSettings, type ReadGateConfigDeps } from "../core/repo-gate.js";
import {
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
import { resetDelegationNodeIds, type DelegationEventBus } from "./delegation.js";

export const LOOP_COMMAND = "effort-loop";

/** Operator notification level, matching the session UI. */
type NotifyLevel = "info" | "warning" | "error";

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
}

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
  lines.push(`  budget: ${report.ticketBudget}`);
  for (const diagnostic of report.budgetDiagnostics) {
    lines.push(`  diagnostic: ${diagnostic}`);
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

/** The resolved git brief for one ticket chain, from the profile alone. */
function chainBriefFor(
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
    const report = runLoopCommand(deps, args);
    if (
      report.ok &&
      report.effort !== null &&
      report.state === "open-tickets" &&
      report.eligible !== null &&
      deps.events !== undefined &&
      deps.git !== undefined
    ) {
      await runChainForEligibleTicket(deps, report);
    }
    const notify =
      deps.notify ??
      (ctx as { ui?: { notify?: (message: string, level?: NotifyLevel) => void } } | undefined)?.ui?.notify;
    if (typeof notify === "function") {
      notify(report.text, report.ok ? "info" : "warning");
    }
    return report;
  };
}

/** Run the eligible ticket's chain and fold its outcome into the report. */
async function runChainForEligibleTicket(
  deps: LoopCommandDeps,
  report: LoopReport,
): Promise<void> {
  const effort = report.effort;
  const ticket = report.eligible;
  const events = deps.events;
  const git = deps.git;
  if (effort === null || ticket === null || events === undefined || git === undefined) return;

  const root = findRoot(deps.cwd);
  const resolution = resolveEffort(root, effort);
  if (resolution.kind === "refused") return;
  const index = scanMemo(root)();
  const facts = loopFacts(index, resolution.dir, resolution.archived);
  const artifact = facts.graph.tickets.find((t) => t.slug === ticket);
  const subtype = artifact?.subtype === "bug" ? "bug" : "feature";
  const size = artifact?.size ?? null;
  const brief = chainBriefFor(root, effort, ticket, deps.settingsDeps ?? {});
  const budgetMs = ticketBudgetMs(size);

  chainRunCount += 1;
  const run = chainRunCount;
  chainPosition = { run, ticket, step: "start", refs: {} };
  const result = await runTicketChain(
    {
      cwd: root,
      events,
      git,
      onPosition: ({ step, refs }) => {
        chainPosition = { run, ticket, step, refs: { ...refs } as Record<string, string> };
      },
    },
    { effort, ticket, subtype, size, brief, budgetMs },
  );
  report.chain = result;
  if (!result.ok) {
    report.ok = false;
    report.refusal = result.reason;
  }
  report.text = describe(report);
}

/** The extension surface the command registration reads: command registration plus the seams. */
export type LoopCommandApi = Pick<ExtensionAPI, "registerCommand"> &
  Partial<Pick<ExtensionAPI, "events" | "exec">>;

/**
 * Register `/effort-loop` on the extension API. The command registers in every
 * gate state, like the operator's effort view, so a gated repository still
 * registers it; the loop reads the artifact tree and acts only on a work repo.
 */
export function registerLoopCommand(pi: LoopCommandApi): void {
  pi.registerCommand(LOOP_COMMAND, {
    description:
      "Work an effort through the loop: report its loop state and preflight, or run the next eligible ticket's chain",
    handler: async (args, ctx) => {
      const exec = pi.exec;
      const handler = createLoopCommandHandler({
        cwd: ctx.cwd,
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
