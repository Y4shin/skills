/**
 * The repair ledger: the structured record of bounded mechanical repairs, its
 * writer, reader, and summary renderer, and the result shape the loop's
 * mechanical repairer returns.
 *
 * The ledger is a journal row kind (see `journal.ts`), not a second artifact
 * store: every repair dispatch writes one `repair` row carrying its trigger,
 * rung, outcome, changed paths, reason, and any detail or deviation note. Spend
 * totals and resume selection never read these rows.
 */

import { resolve } from "node:path";

import { oneLine, numberOrNull } from "../core/shape.js";
import { appendJournalRow, readJournal, type RepairRow } from "./journal.js";

// ─── Vocabulary ───────────────────────────────────────────────────────────────

/** What mechanical failure sent one repair out. */
export type RepairTrigger =
  "gate" | "refresh" | "landing" | "mechanical" | "ci";

/** What the bounded repairer reported. */
export type RepairOutcome = "repaired" | "unrepairable" | "contract-change";

/**
 * The structured result one repair dispatch returns: its outcome, the paths it
 * changed in the working tree, its reason, and any proposed contract change.
 */
export interface RepairResult {
  outcome: RepairOutcome;
  changed_paths: string[];
  reason: string;
  contract_change: string;
}

// ─── Writing and reading the ledger ───────────────────────────────────────────

/** Everything one repair row is built from, including its effort. */
export interface RepairRowInput {
  effort: string;
  ticket: string;
  rung?: number | null;
  trigger: RepairTrigger;
  outcome: RepairOutcome;
  changed_paths?: readonly string[];
  reason?: string;
  detail?: string;
  deviation?: string;
  timestamp?: string;
}

/** Everything `appendRepairRow` takes beyond the effort it writes under. */
export type RepairRecordInput = Omit<RepairRowInput, "effort">;

function defaultRoot(): string {
  return resolve(process.cwd());
}

function timestampOf(value: string | undefined): string {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : new Date().toISOString();
}

function pathList(value: readonly string[] | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item !== "");
}

function optionalText(value: string | undefined): string | undefined {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : undefined;
}

/** Build one normalized repair row without writing it to the journal. */
export function repairRow(input: RepairRowInput): RepairRow {
  const detail = optionalText(input.detail);
  const deviation = optionalText(input.deviation);
  return {
    kind: "repair",
    timestamp: timestampOf(input.timestamp),
    effort: oneLine(input.effort),
    ticket: oneLine(input.ticket),
    rung: numberOrNull(input.rung),
    trigger: input.trigger,
    outcome: input.outcome,
    changed_paths: pathList(input.changed_paths),
    reason: typeof input.reason === "string" ? input.reason : "",
    ...(detail !== undefined ? { detail } : {}),
    ...(deviation !== undefined ? { deviation } : {}),
  };
}

/**
 * Append one repair row to the effort's journal. A journal write failure is
 * swallowed like the rung and deviation writers: the local record never breaks
 * the chain.
 */
export function appendRepairRow(
  effort: string,
  input: RepairRecordInput,
  root: string = defaultRoot(),
): void {
  try {
    appendJournalRow(effort, repairRow({ ...input, effort }), root);
  } catch {
    // The journal is a local record beside the effort; a write failure never breaks the chain.
  }
}

/** The journal's repair rows for one effort, in file order. */
export function repairRows(
  effort: string,
  root: string = defaultRoot(),
): RepairRow[] {
  return readJournal(effort, root).filter(
    (row): row is RepairRow => row.kind === "repair",
  );
}

/**
 * The operator-facing repair summary: one line carrying the total count and
 * the outcome breakdown, or an empty list for an empty ledger.
 */
export function repairSummaryLines(rows: readonly RepairRow[]): string[] {
  if (rows.length === 0) return [];
  const count = (outcome: RepairOutcome): number =>
    rows.filter((row) => row.outcome === outcome).length;
  return [
    `repairs: ${rows.length} (repaired: ${count("repaired")}, unrepairable: ${count("unrepairable")}, contract-change: ${count("contract-change")})`,
  ];
}
