/**
 * The deviation ledger: the structured record of architecture, specification,
 * scope, and product deviations, the brief and operator summary renderers that
 * read it, and the feasibility policy the chain applies to a reviewing agent's
 * structured judgment.
 *
 * The ledger is a journal row kind (see `journal.ts`), not a second artifact
 * store: the per-ticket deviation report stays the committed evidence, and this
 * module owns the one writer, reader, brief, and summary over the `deviation`
 * rows. Spend totals and resume selection never read these rows.
 */

import { oneLine, numberOrNull } from "../core/shape.js";
import {
  appendJournalRow,
  defaultRoot,
  readJournal,
  type DeviationRow,
} from "./journal.js";

// ─── Vocabulary ───────────────────────────────────────────────────────────────

/** The four deviation categories the ledger records. */
export const DEVIATION_CATEGORIES = [
  "architecture",
  "spec",
  "scope",
  "product",
] as const;

/** One deviation category. */
export type DeviationCategory = (typeof DEVIATION_CATEGORIES)[number];

/** How the chain acted on a recorded deviation. */
export type DeviationDisposition = "recorded" | "sent-back" | "escalated";

/** What the chain does after the feasibility policy reads a judgment. */
export type DeviationAction = "continue" | "send-back" | "climb";

/**
 * The structured judgment a reviewing agent returns: whether the work diverges
 * from the spirit or mission, whether a feasible in-scope fix exists, the
 * feasibility justification, and optional send-back guidance.
 */
export interface DeviationJudgment {
  spirit_divergence: boolean;
  fix_feasible: boolean;
  feasibility_reason: string;
  send_back: string;
}

// ─── Feasibility policy ───────────────────────────────────────────────────────

/**
 * Turn one structured judgment into the chain's policy action.
 *
 * A spirit divergence with a feasible, justified in-scope fix is sent back to
 * the implementation worker; a spirit divergence without a feasible or
 * justified fix climbs the ladder; everything else continues and records the
 * deviation. A justification is either the feasibility reason or the send-back
 * guidance.
 */
export function deviationAction(judgment: DeviationJudgment): DeviationAction {
  if (!judgment.spirit_divergence) return "continue";
  const justified =
    judgment.send_back.trim() !== "" ||
    judgment.feasibility_reason.trim() !== "";
  if (judgment.fix_feasible && justified) return "send-back";
  return "climb";
}

// ─── Writing the ledger ───────────────────────────────────────────────────────

// ─── Empty judgment and row detection ─────────────────────────────────────────

function hasNamedDivergence(
  divergences: readonly unknown[] | undefined,
): boolean {
  return (
    Array.isArray(divergences) &&
    divergences.some((item) => oneLine(item) !== "")
  );
}

/**
 * True when a deviation judgment names no divergence at all: no spirit
 * divergence, no named divergences, and neither boundary flag. Such a clean
 * report keeps its committed report but writes no ledger row.
 */
export function cleanDeviationJudgment(input: {
  spirit_divergence?: boolean;
  divergences?: readonly unknown[];
  out_of_scope?: boolean;
  api_surface_changed?: boolean;
}): boolean {
  return (
    input.spirit_divergence !== true &&
    input.out_of_scope !== true &&
    input.api_surface_changed !== true &&
    !hasNamedDivergence(input.divergences)
  );
}

/**
 * True when a ledger row records nothing: a `recorded` row with no named
 * divergence and neither boundary flag, as an older clean report wrote. The
 * readers filter these out so existing journals stay readable and a legacy
 * empty row never reopens the reconcile gate.
 */
export function isEmptyDeviationRow(row: DeviationRow): boolean {
  return (
    row.disposition === "recorded" &&
    cleanDeviationJudgment({
      divergences: row.divergences,
      out_of_scope: row.out_of_scope,
      api_surface_changed: row.api_surface_changed,
    })
  );
}

/** Everything one deviation row is built from, beyond its kind and effort. */
export interface DeviationRecordInput {
  ticket: string;
  level?: number | null;
  rung?: number | null;
  /** The committed deviation report path, or null for a repair-originated deviation. */
  report_path?: string | null;
  categories: readonly DeviationCategory[];
  divergences: readonly string[];
  out_of_scope: boolean;
  api_surface_changed: boolean;
  disposition: DeviationDisposition;
  decision?: string;
  reason?: string;
  timestamp?: string;
}

function normalizedPath(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * Append one deviation row to the effort's journal. A journal write failure is
 * swallowed like the rung writers: the local record never breaks the chain.
 */
export function appendDeviationRow(
  effort: string,
  input: DeviationRecordInput,
  root: string = defaultRoot(),
): void {
  try {
    appendJournalRow(
      effort,
      {
        kind: "deviation",
        ...(input.timestamp !== undefined
          ? { timestamp: input.timestamp }
          : {}),
        ticket: input.ticket,
        level: numberOrNull(input.level),
        rung: numberOrNull(input.rung),
        report_path: normalizedPath(input.report_path),
        categories: [...input.categories],
        divergences: [...input.divergences],
        out_of_scope: input.out_of_scope === true,
        api_surface_changed: input.api_surface_changed === true,
        disposition: input.disposition,
        ...(input.decision !== undefined && input.decision !== ""
          ? { decision: input.decision }
          : {}),
        ...(input.reason !== undefined && input.reason !== ""
          ? { reason: input.reason }
          : {}),
      },
      root,
    );
  } catch {
    // The journal is a local record beside the effort; a write failure never breaks the chain.
  }
}

// ─── Reading and rendering the ledger ─────────────────────────────────────────

/** The journal's deviation rows for one effort, in file order. */
export function deviationRows(
  effort: string,
  root: string = defaultRoot(),
): DeviationRow[] {
  return readJournal(effort, root).filter(
    (row): row is DeviationRow => row.kind === "deviation",
  );
}

function categorySummary(row: DeviationRow): string {
  const categories = Array.isArray(row.categories)
    ? row.categories.filter((name) => oneLine(name) !== "")
    : [];
  return categories.length === 0 ? "none" : categories.join(", ");
}

function reportSummary(row: DeviationRow): string {
  const path = normalizedPath(row.report_path);
  return path === null ? "none" : path;
}

/**
 * The brief carried as the `deviations` pointer: one
 * `ticket <ticket>: <disposition>; categories: <summary>; report: <path>`
 * summary per row, newline-joined. The task layer renders every pointer value
 * through `oneLine`, so an agent sees the summaries run together on one
 * `deviations:` line rather than one prompt line per row. An empty ledger
 * renders the empty string, so the pointer drops out.
 */
export function deviationBrief(
  effort: string,
  root: string = defaultRoot(),
): string {
  return deviationRows(effort, root)
    .filter((row) => !isEmptyDeviationRow(row))
    .map(
      (row) =>
        `ticket ${oneLine(row.ticket)}: ${row.disposition}; categories: ${categorySummary(row)}; report: ${reportSummary(row)}`,
    )
    .join("\n");
}

/**
 * The operator-facing deviation lines the report, hand-back, and finalize
 * review body render from the ledger: one line per recorded deviation naming
 * its ticket, disposition, categories, divergences, report path, and any
 * decision or reason.
 */
export function deviationSummaryLines(rows: readonly DeviationRow[]): string[] {
  return rows
    .filter((row) => !isEmptyDeviationRow(row))
    .map((row) => {
      const divergences =
        Array.isArray(row.divergences) && row.divergences.length > 0
          ? row.divergences.map((item) => oneLine(item)).join("; ")
          : "no divergence named";
      const parts = [
        `ticket ${oneLine(row.ticket)}: ${row.disposition}`,
        `[${categorySummary(row)}]`,
        divergences,
        `report: ${reportSummary(row)}`,
      ];
      if (typeof row.decision === "string" && row.decision.trim() !== "")
        parts.push(`decision: ${oneLine(row.decision)}`);
      if (typeof row.reason === "string" && row.reason.trim() !== "")
        parts.push(`reason: ${oneLine(row.reason)}`);
      return parts.join("; ");
    });
}
