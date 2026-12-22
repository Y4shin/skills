/**
 * The escalation ladder for a stuck ticket: its rungs and budget arithmetic,
 * the journal `rung` rows each attempt writes, the diagnostic agent's clamped
 * redeploy budget, and the final hand-back menu.
 *
 * Rung 1 runs on the size-derived wall-clock budget; rung 2 runs that budget at
 * the configured 1.5 multiplier; rung 3 dispatches the diagnostic agent; a
 * diagnostic redeploy runs one more attempt (rung 4) at 100 to 150 percent of
 * the original budget, clamped in code, and escalates automatically when it
 * fails. A rung raises the wall-clock budget only; model and thinking level are
 * never ladder knobs.
 */

import {
  LADDER_SETTINGS_DEFAULTS,
  type LadderSettings,
} from "../core/repo-gate.js";
import { numberOrNull, oneLine } from "../core/shape.js";
import { appendJournalRow, readJournal, type RungRow } from "./journal.js";

// ─── Rung constants ───────────────────────────────────────────────────────────

/** The first run's rung. */
export const FIRST_RUNG = 1;

/** The second run's rung, at the configured multiplier over rung 1. */
export const SECOND_RUNG = 2;

/** The diagnostic agent's rung. */
export const DIAGNOSTIC_RUNG = 3;

/** The rung of the one extra run a diagnostic redeploy authorises. */
export const REDEPLOY_RUNG = 4;

// ─── The ladder state ─────────────────────────────────────────────────────────

/** The in-memory ladder position for one ticket attempt. */
export interface LadderState {
  ticket: string;
  rung: number;
  /** The wall-clock budget left in the current rung, in milliseconds. */
  remainingMs: number;
}

/** Build the ladder state for one ticket starting at `rung`. */
export function ladderState(
  ticket: string,
  rung: number,
  remainingMs: number,
): LadderState {
  return { ticket, rung, remainingMs };
}

/** The default ladder settings, re-exported for the chain and the tests. */
export const LADDER_DEFAULTS: LadderSettings = LADDER_SETTINGS_DEFAULTS;

// ─── Budget arithmetic ────────────────────────────────────────────────────────

/**
 * The wall-clock budget for one rung. Rung 1 is the size budget, rung 2 is the
 * configured multiplier over it, and any later rung carries the original
 * budget (the redeploy budget is computed separately from the diagnostic).
 */
export function rungBudgetMs(
  originalBudgetMs: number,
  rung: number,
  settings: LadderSettings = LADDER_SETTINGS_DEFAULTS,
): number {
  if (rung <= FIRST_RUNG) return originalBudgetMs;
  if (rung === SECOND_RUNG) {
    return Math.round(originalBudgetMs * settings.rungTwoMultiplier);
  }
  return originalBudgetMs;
}

/** Clamp a redeploy percentage into the configured [min, max] window. */
export function clampRedeployPercent(
  percent: number,
  settings: LadderSettings = LADDER_SETTINGS_DEFAULTS,
): number {
  const min = settings.redeployMinPercent;
  const max = settings.redeployMaxPercent;
  const value = Number.isFinite(percent) ? percent : max;
  return Math.min(max, Math.max(min, value));
}

/**
 * The one more run a diagnostic redeploy authorises: its percentage clamped in
 * code to the configured window, applied to the original size-derived budget.
 */
export function redeployBudgetMs(
  percent: number,
  originalBudgetMs: number,
  settings: LadderSettings = LADDER_SETTINGS_DEFAULTS,
): number {
  return Math.round((originalBudgetMs * clampRedeployPercent(percent, settings)) / 100);
}

// ─── Journal rung rows ───────────────────────────────────────────────────────

/** One ladder attempt as the hand-back and the diagnostic evidence read it. */
export interface LadderAttempt {
  rung: number;
  budgetMs: number | null;
  outcome: string;
  step?: string;
  detail?: string;
}

/** What an attempt start row carries beyond the shared row fields. */
export interface RungStartInput {
  budgetMs?: number;
}

/** What an attempt end row carries beyond the shared row fields. */
export interface RungEndInput {
  outcome: string;
  reason?: string;
  step?: string;
  detail?: string;
  created?: readonly string[];
  proposal?: string;
  nextBudgetMs?: number;
}

/** Write the start row of one ladder attempt. A journal write failure never breaks the attempt. */
export function writeRungStart(
  effort: string,
  ticket: string,
  rung: number,
  root: string,
  input: RungStartInput = {},
): void {
  try {
    appendJournalRow(
      effort,
      {
        kind: "rung",
        event: "start",
        ticket,
        rung,
        ...(input.budgetMs !== undefined ? { budgetMs: input.budgetMs } : {}),
      },
      root,
    );
  } catch {
    // The journal is a local record beside the effort; a write failure never breaks the ladder.
  }
}

/** Write the end row of one ladder attempt with its outcome and evidence. */
export function writeRungEnd(
  effort: string,
  ticket: string,
  rung: number,
  root: string,
  input: RungEndInput,
): void {
  try {
    appendJournalRow(
      effort,
      {
        kind: "rung",
        event: "end",
        ticket,
        rung,
        outcome: input.outcome,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.step !== undefined ? { step: input.step } : {}),
        ...(input.detail !== undefined ? { detail: input.detail } : {}),
        ...(input.created !== undefined ? { created: [...input.created] } : {}),
        ...(input.proposal !== undefined ? { proposal: input.proposal } : {}),
        ...(input.nextBudgetMs !== undefined ? { nextBudgetMs: input.nextBudgetMs } : {}),
      },
      root,
    );
  } catch {
    // See writeRungStart: a local record never breaks the ladder.
  }
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The journal's rung rows for one ticket, in append order. */
export function ticketRungRows(effort: string, ticket: string, root: string): RungRow[] {
  return readJournal(effort, root).filter(
    (row): row is RungRow => row.kind === "rung" && row.ticket === ticket,
  );
}

/**
 * Pair the journal's rung rows for one ticket into attempts, keeping a
 * start row with no end row as an unfinished attempt. Used for the diagnostic
 * agent's evidence and the final hand-back.
 */
export function ladderAttempts(
  effort: string,
  ticket: string,
  root: string,
): LadderAttempt[] {
  const attempts: LadderAttempt[] = [];
  const open = new Map<number, LadderAttempt>();
  for (const row of ticketRungRows(effort, ticket, root)) {
    const rung = typeof row.rung === "number" && Number.isFinite(row.rung) ? row.rung : 1;
    if (row.event === "start") {
      const attempt: LadderAttempt = {
        rung,
        budgetMs: numberOrNull((row as Record<string, unknown>).budgetMs),
        outcome: "running",
      };
      attempts.push(attempt);
      open.set(rung, attempt);
      continue;
    }
    let attempt = open.get(rung);
    if (attempt === undefined) {
      attempt = { rung, budgetMs: null, outcome: "ended" };
      attempts.push(attempt);
    }
    attempt.outcome = stringOrUndefined(row.outcome) ?? "ended";
    const step = stringOrUndefined((row as Record<string, unknown>).step);
    if (step !== undefined) attempt.step = step;
    const detail =
      stringOrUndefined((row as Record<string, unknown>).detail) ?? stringOrUndefined(row.reason);
    if (detail !== undefined) attempt.detail = detail;
    open.delete(rung);
  }
  return attempts;
}

/** The attempt history as one readable line for a prompt pointer. */
export function ladderHistoryText(attempts: readonly LadderAttempt[]): string {
  return attempts
    .map((attempt) => {
      const budget =
        attempt.budgetMs === null ? "" : ` (budget ${attempt.budgetMs}ms)`;
      const step = attempt.step === undefined ? "" : ` at ${attempt.step}`;
      const detail = attempt.detail === undefined ? "" : `: ${attempt.detail}`;
      return `rung ${attempt.rung}${budget} ${attempt.outcome}${step}${detail}`;
    })
    .map((line) => oneLine(line))
    .join("; ");
}

/** The last failure's detail from the journal's failed attempts, or "". */
export function lastFailureOf(attempts: readonly LadderAttempt[]): string {
  for (let index = attempts.length - 1; index >= 0; index -= 1) {
    const attempt = attempts[index]!;
    if (attempt.outcome !== "failed") continue;
    if (attempt.detail !== undefined) return attempt.detail;
  }
  return "";
}

// ─── The final hand-back ──────────────────────────────────────────────────────

/** One move the final hand-back offers the operator. */
export interface EscalationMenuItem {
  id: "redeploy" | "split" | "planning";
  label: string;
  description: string;
}

/** The three moves the final hand-back offers: redeploy, split, return to planning. */
export const ESCALATION_MENU_ITEMS: readonly EscalationMenuItem[] = [
  {
    id: "redeploy",
    label: "redeploy",
    description:
      "one more run at the clamped base budget when you re-run /effort-loop (clear this ticket's rung rows first once the ladder has ended; its dispatch rows carry its spend record)",
  },
  {
    id: "split",
    label: "split",
    description: "the split agent divides the ticket into sub-tickets",
  },
  {
    id: "planning",
    label: "return to planning",
    description: "send the effort back to Wayfinder as a new planning task",
  },
];

/** The fresh menu list the hand-back carries on an escalation. */
export function escalationMenu(): EscalationMenuItem[] {
  return ESCALATION_MENU_ITEMS.map((item) => ({ ...item }));
}

/** Everything the final hand-back carries for an escalated ticket. */
export interface EscalationSummary {
  attempts: LadderAttempt[];
  last_failure: string;
  proposal: string;
  menu: EscalationMenuItem[];
}

/** Assemble the escalation summary from the journal and the chain's last evidence. */
export function escalationSummary(input: {
  effort: string;
  ticket: string;
  root: string;
  lastFailure: string;
  proposal: string;
}): EscalationSummary {
  const attempts = ladderAttempts(input.effort, input.ticket, input.root);
  const lastFailure = input.lastFailure.trim() !== "" ? input.lastFailure : lastFailureOf(attempts);
  return {
    attempts,
    last_failure: lastFailure,
    proposal: input.proposal,
    menu: escalationMenu(),
  };
}
