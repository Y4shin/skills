/**
 * `/effort-loop`: the operator's command that derives an effort's loop state
 * from the artifact tree.
 *
 * In this ticket the command reports only: it resolves the effort (the
 * argument, defaulting to the state file's map pointer), builds the loop
 * facts from one scan, derives the three-state loop state, runs the mechanical
 * preflight, reads the ticket budget, and returns the report. It dispatches no
 * sub-agent and writes nothing to disk.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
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

export const LOOP_COMMAND = "effort-loop";

/** Operator notification level, matching the session UI. */
type NotifyLevel = "info" | "warning" | "error";

export interface LoopCommandDeps {
  cwd: string;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  /** Where the report is sent; the session UI's notify in production. */
  notify?: (message: string, level?: NotifyLevel) => void;
}

/** The whole read-only answer the command produces. */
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
 * written and nothing is dispatched.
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
  lines.push(`  budget: ${report.ticketBudget}`);
  for (const diagnostic of report.budgetDiagnostics) {
    lines.push(`  diagnostic: ${diagnostic}`);
  }
  return lines.join("\n");
}

/**
 * The handler over one deps object: tests call it without a live Pi session,
 * and the registered command wraps it with the session's own UI and cwd.
 */
export function createLoopCommandHandler(
  deps: LoopCommandDeps,
): (args: string, ctx?: unknown) => Promise<LoopReport> {
  return async (args: string, ctx?: unknown) => {
    const report = runLoopCommand(deps, args);
    const notify =
      deps.notify ??
      (ctx as { ui?: { notify?: (message: string, level?: NotifyLevel) => void } } | undefined)?.ui?.notify;
    if (typeof notify === "function") {
      notify(report.text, report.ok ? "info" : "warning");
    }
    return report;
  };
}

/**
 * Register `/effort-loop` on the extension API. The command registers in every
 * gate state, like the operator's effort view: it reads the tree and writes
 * nothing, so a gated repository still registers it.
 */
export function registerLoopCommand(pi: Pick<ExtensionAPI, "registerCommand">): void {
  pi.registerCommand(LOOP_COMMAND, {
    description:
      "Report an effort's loop state, mechanical preflight, next eligible ticket, and ticket budget (read-only)",
    handler: async (args, ctx) => {
      const handler = createLoopCommandHandler({
        cwd: ctx.cwd,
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
