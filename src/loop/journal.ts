/**
 * The run journal: an append-only newline-delimited JSON file under the
 * effort's `.work/` directory.
 *
 * Every row carries a `kind`: `dispatch` (the per-dispatch spend row), `rung`
 * (the escalation ladder's start and end row per attempt), `deviation` (one
 * recorded deviation in the ledger), `repair` (one bounded repair attempt in
 * its ledger) and `note` (anything else the loop leaves). One row per line, so
 * a crash cannot corrupt the rows already written; the reader tolerates a
 * truncated final line and a missing file reads as an empty journal. Spend
 * totals count only dispatch rows, and resume selection reads only rung rows,
 * so a deviation, repair, or note row never shifts either.
 *
 * The spend row takes the provider-reported cost from the dispatch response;
 * when the response carries tokens but no cost, the model store's price table
 * supplies a number and the row is marked `priced: false`. Nothing here writes
 * to telemetry: the journal is the local attributed record.
 *
 * The in-memory spend totals are updated when a dispatch row is appended, so
 * the live line can show the effort total and the current ticket's total at the
 * next redraw with no timer. The journal path is under `.work/`, which the
 * repository ignores and the archive moves with the effort directory.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { codingAgentDir } from "../core/repo-gate.js";
import type { SpendTotals } from "../core/status-line.js";
import { finiteNonNegative, isObject, numberOrNull } from "../core/shape.js";
import type { DeviationCategory, DeviationDisposition } from "./deviations.js";
import type { RepairOutcome, RepairTrigger } from "./repair.js";

// ─── Constants and row types ──────────────────────────────────────────────────

/** The effort-local scratch directory the journal lives in. */
export const JOURNAL_WORK_DIR = ".work";

/** The journal file's name beside the effort. */
export const JOURNAL_FILE_NAME = "journal.jsonl";

/** The five row kinds every journal row names. */
export const JOURNAL_KINDS = [
  "dispatch",
  "rung",
  "note",
  "deviation",
  "repair",
] as const;
export type JournalRowKind = (typeof JOURNAL_KINDS)[number];

/** The usage numbers a dispatch response reports; `cost` is absent on a token-only response. */
export interface JournalUsage {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: number | null;
}

/** One finished dispatch's spend row: every settled field is present. */
export interface DispatchRow {
  kind: "dispatch";
  timestamp: string;
  effort: string;
  ticket: string | null;
  step: string;
  nodeId: string;
  role: string;
  provider: string | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: number;
  priced: boolean;
  requestId: string | null;
  level: number | null;
  rung: number | null;
  runId: string | null;
  [key: string]: unknown;
}

/** One escalation-ladder attempt's start or end row. */
export interface RungRow {
  kind: "rung";
  /** A start row opens an attempt; an end row closes it. */
  event: "start" | "end";
  timestamp: string;
  effort: string;
  ticket: string;
  rung: number;
  /** The outcome an end row records, when one is known. */
  outcome?: string;
  reason?: string;
  [key: string]: unknown;
}

/** One free-form note the loop leaves in the journal. */
export interface NoteRow {
  kind: "note";
  timestamp: string;
  effort: string;
  note: string;
  ticket?: string | null;
  [key: string]: unknown;
}

/** One recorded deviation in the ledger: its category, evidence, and disposition. */
export interface DeviationRow {
  kind: "deviation";
  timestamp: string;
  effort: string;
  ticket: string;
  level: number | null;
  rung: number | null;
  report_path: string | null;
  categories: DeviationCategory[];
  divergences: string[];
  out_of_scope: boolean;
  api_surface_changed: boolean;
  disposition: DeviationDisposition;
  decision?: string;
  reason?: string;
  [key: string]: unknown;
}

/** One bounded repair attempt in the repair ledger: its trigger, outcome, and evidence. */
export interface RepairRow {
  kind: "repair";
  timestamp: string;
  effort: string;
  ticket: string;
  rung: number | null;
  trigger: RepairTrigger;
  outcome: RepairOutcome;
  changed_paths: string[];
  reason: string;
  detail?: string;
  deviation?: string;
  [key: string]: unknown;
}

export type JournalRow =
  DispatchRow | RungRow | NoteRow | DeviationRow | RepairRow;

/** What a caller hands the writer: a row with a kind, with timestamp and effort filled when omitted. */
export interface JournalRowInput {
  kind: JournalRowKind;
  timestamp?: string;
  effort?: string;
  [key: string]: unknown;
}

// ─── Paths and roots ──────────────────────────────────────────────────────────

/**
 * The repository root a bare call resolves against when no root is given. The
 * deviation and repair ledgers read and write through the same journal, so they
 * share this default rather than repeating it.
 */
export function defaultRoot(): string {
  return resolve(process.cwd());
}

/**
 * The effort's directory: the live one when it exists, else the archived copy
 * (the normal case after the archive, which moves `.work/` with it), else the
 * live path so a first append creates it.
 */
function effortDirOf(root: string, effort: string): string {
  const live = join(root, "docs", "tasks", effort);
  if (existsSync(live)) return live;
  const archived = join(root, "docs", "tasks", "archive", effort);
  if (existsSync(archived)) return archived;
  return live;
}

/** The journal file for one effort: `<effort>/.work/journal.jsonl`, archived or live. */
export function journalPath(root: string, effort: string): string {
  return join(effortDirOf(root, effort), JOURNAL_WORK_DIR, JOURNAL_FILE_NAME);
}

// ─── Pricing fallback ─────────────────────────────────────────────────────────

/** Per-million-token prices as the model store records them. */
export interface ModelPricing {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** The agent directory's model store path, overridable through the environment for tests. */
export function defaultModelsStorePath(): string {
  return join(codingAgentDir(), "models-store.json");
}

function priceFromStore(
  provider: string,
  model: string,
  storePath: string,
): ModelPricing | null {
  if (!existsSync(storePath)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(storePath, "utf-8"));
  } catch {
    return null;
  }
  if (!isObject(parsed)) return null;
  const raw = parsed as Record<string, unknown>;
  const providers = isObject(raw.providers) ? raw.providers : raw;
  const block = providers[provider];
  if (!isObject(block)) return null;
  const models = (block as { models?: unknown }).models;
  if (!Array.isArray(models)) return null;
  for (const entry of models) {
    if (!isObject(entry)) continue;
    const candidate = entry;
    if (candidate.id !== model) continue;
    const cost = candidate.cost;
    if (!isObject(cost)) return null;
    const rates = cost;
    const input = finiteNonNegative(rates.input) ?? 0;
    const output = finiteNonNegative(rates.output) ?? 0;
    const cacheRead = finiteNonNegative(rates.cacheRead) ?? input;
    const cacheWrite = finiteNonNegative(rates.cacheWrite) ?? input;
    return { input, output, cacheRead, cacheWrite };
  }
  return null;
}

function costFromPricing(
  pricing: ModelPricing,
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  },
): number {
  return (
    (tokens.input * pricing.input +
      tokens.output * pricing.output +
      tokens.cacheRead * pricing.cacheRead +
      tokens.cacheWrite * pricing.cacheWrite) /
    1_000_000
  );
}

/** The cost a response reports directly, or null when the response carried no number. */
function reportedCost(value: unknown): number | null {
  const direct = finiteNonNegative(value);
  if (direct !== null) return direct;
  if (isObject(value)) {
    const total = finiteNonNegative(value.total);
    if (total !== null) return total;
  }
  return null;
}

// ─── The dispatch row builder ─────────────────────────────────────────────────

/** Everything one dispatch row is built from. */
export interface DispatchRowInput {
  timestamp?: string | number | Date;
  effort: string;
  ticket?: string | null;
  step: string;
  nodeId: string;
  role: string;
  /** The provider, when already known; otherwise split from `model`. */
  provider?: string | null;
  /** The effective model, usually `provider/id` as the dispatch response reports it. */
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** An explicit cost, when a caller already priced the row. */
  cost?: number;
  /** The priced flag paired with an explicit cost; provider cost is priced by default. */
  priced?: boolean;
  requestId?: string | null;
  level?: number | null;
  rung?: number | null;
  runId?: string | null;
  /** The raw dispatch response usage; token-only usage falls back to the model store. */
  usage?: JournalUsage | null;
  /** The model store path for the price-lookup fallback; tests inject their own. */
  modelsStorePath?: string;
}

function timestampOf(value: DispatchRowInput["timestamp"]): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" && Number.isFinite(value))
    return new Date(value).toISOString();
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  return new Date().toISOString();
}

function slugOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Split a `provider/model` (or `provider/model-with/slashes`) into its two columns. */
function splitModel(
  rawModel: string | null,
  rawProvider: string | null,
): { provider: string | null; model: string | null } {
  const value = slugOrNull(rawModel);
  if (value === null) return { provider: slugOrNull(rawProvider), model: null };
  const explicitProvider = slugOrNull(rawProvider);
  if (explicitProvider !== null) {
    const prefix = `${explicitProvider}/`;
    return {
      provider: explicitProvider,
      model: value.startsWith(prefix) ? value.slice(prefix.length) : value,
    };
  }
  const slash = value.indexOf("/");
  if (slash <= 0) return { provider: null, model: value };
  return { provider: value.slice(0, slash), model: value.slice(slash + 1) };
}

/**
 * Build one dispatch row with every settled field. Provider-reported cost wins;
 * a token-only usage falls back to the model store's price table and marks the
 * row `priced: false`.
 */
export function dispatchRow(input: DispatchRowInput): DispatchRow {
  const usage = input.usage ?? null;
  const inputTokens =
    finiteNonNegative(input.inputTokens) ??
    finiteNonNegative(usage?.input) ??
    0;
  const outputTokens =
    finiteNonNegative(input.outputTokens) ??
    finiteNonNegative(usage?.output) ??
    0;
  const cacheReadTokens =
    finiteNonNegative(input.cacheReadTokens) ??
    finiteNonNegative(usage?.cacheRead) ??
    0;
  const cacheWriteTokens =
    finiteNonNegative(input.cacheWriteTokens) ??
    finiteNonNegative(usage?.cacheWrite) ??
    0;
  const tokens = {
    input: inputTokens,
    output: outputTokens,
    cacheRead: cacheReadTokens,
    cacheWrite: cacheWriteTokens,
  };
  const { provider, model } = splitModel(
    input.model ?? null,
    input.provider ?? null,
  );

  let cost = 0;
  let priced = false;
  const explicitCost = finiteNonNegative(input.cost);
  if (explicitCost !== null) {
    cost = explicitCost;
    priced = input.priced ?? true;
  } else {
    const reported = reportedCost(usage?.cost);
    if (reported !== null) {
      cost = reported;
      priced = true;
    } else if (
      inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens >
      0
    ) {
      const storePath = input.modelsStorePath ?? defaultModelsStorePath();
      const pricing =
        provider !== null && model !== null
          ? priceFromStore(provider, model, storePath)
          : null;
      cost = pricing === null ? 0 : costFromPricing(pricing, tokens);
      priced = false;
    } else if (typeof input.priced === "boolean") {
      priced = input.priced;
    }
  }

  return {
    kind: "dispatch",
    timestamp: timestampOf(input.timestamp),
    effort: input.effort,
    ticket: slugOrNull(input.ticket),
    step: input.step,
    nodeId: input.nodeId,
    role: input.role,
    provider,
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cost,
    priced,
    requestId: slugOrNull(input.requestId),
    level: numberOrNull(input.level),
    rung: numberOrNull(input.rung),
    runId: slugOrNull(input.runId),
  };
}

// ─── The in-memory spend totals ───────────────────────────────────────────────

/** The running totals the live line reads, owned by the status line module and re-exported here. */
export type { SpendTotals };

interface TotalsState {
  effortCost: number;
  byTicket: Map<string, number>;
  currentTicket: string | null;
}

const spendStore = new Map<string, TotalsState>();

function totalsKey(root: string, effort: string): string {
  return `${resolve(root)}\u0000${effort}`;
}

function newTotals(): TotalsState {
  return { effortCost: 0, byTicket: new Map(), currentTicket: null };
}

function applyRowToTotals(totals: TotalsState, row: JournalRow): void {
  if (row.kind !== "dispatch") return;
  const cost = finiteNonNegative(row.cost) ?? 0;
  totals.effortCost += cost;
  const ticket =
    typeof row.ticket === "string" && row.ticket.trim() !== ""
      ? row.ticket.trim()
      : null;
  if (ticket !== null) {
    totals.byTicket.set(ticket, (totals.byTicket.get(ticket) ?? 0) + cost);
    totals.currentTicket = ticket;
  }
}

function loadTotals(root: string, effort: string): TotalsState {
  const key = totalsKey(root, effort);
  const cached = spendStore.get(key);
  if (cached !== undefined) return cached;
  const totals = newTotals();
  for (const row of readJournal(effort, root)) applyRowToTotals(totals, row);
  spendStore.set(key, totals);
  return totals;
}

/**
 * The in-memory spend totals for one effort: the effort's running cost, the
 * current ticket's running cost, and which ticket that is. Seeded once from
 * the journal on first read, then updated by every `appendJournalRow` call.
 */
export function spendTotals(
  effort: string,
  root: string = defaultRoot(),
): SpendTotals {
  const totals = loadTotals(root, effort);
  const ticketCost =
    totals.currentTicket === null
      ? 0
      : (totals.byTicket.get(totals.currentTicket) ?? 0);
  return {
    effortCost: totals.effortCost,
    ticketCost,
    currentTicket: totals.currentTicket,
  };
}

/** Forget every in-memory spend total; a fresh session or a test starts clean. */
export function resetSpendTotals(): void {
  spendStore.clear();
}

// ─── Reading and writing ──────────────────────────────────────────────────────

function isJournalKind(value: unknown): value is JournalRowKind {
  return (
    typeof value === "string" &&
    (JOURNAL_KINDS as readonly string[]).includes(value)
  );
}

/**
 * Read the effort's journal. A missing file is an empty journal; a line that
 * does not parse (a crash-truncated final line, most of all) is skipped, so the
 * earlier rows still read.
 */
export function readJournal(
  effort: string,
  root: string = defaultRoot(),
): JournalRow[] {
  const path = journalPath(root, effort);
  if (!existsSync(path)) return [];
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch {
    return [];
  }
  const rows: JournalRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(parsed) || !isJournalKind(parsed.kind)) continue;
    rows.push(parsed as JournalRow);
  }
  return rows;
}

/** Whether the file's last byte is not a newline, so the next row needs one prepended. */
function missingTrailingNewline(path: string): boolean {
  try {
    const size = statSync(path).size;
    if (size === 0) return false;
    const fd = openSync(path, "r");
    try {
      const buffer = Buffer.alloc(1);
      const read = readSync(fd, buffer, 0, 1, size - 1);
      return read === 1 && buffer[0] !== 0x0a;
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * Append one journal row as one line. The directory is created when absent; a
 * truncated final line left by a crash still gets a newline before this row,
 * so a new row never glues itself onto a partial one. Returns the journal path.
 */
export function appendJournalRow(
  effort: string,
  row: JournalRowInput,
  root: string = defaultRoot(),
): string {
  const path = journalPath(root, effort);
  mkdirSync(dirname(path), { recursive: true });
  const timestamp =
    typeof row.timestamp === "string" && row.timestamp.trim() !== ""
      ? row.timestamp
      : new Date().toISOString();
  const rowEffort =
    typeof row.effort === "string" && row.effort.trim() !== ""
      ? row.effort
      : effort;
  const normalized: Record<string, unknown> = {
    kind: row.kind,
    timestamp,
    effort: rowEffort,
  };
  for (const [key, value] of Object.entries(row)) {
    if (key === "kind" || key === "timestamp" || key === "effort") continue;
    if (value !== undefined) normalized[key] = value;
  }
  // Seed the totals from the rows already on disk before this row exists, so
  // the new row is counted exactly once below.
  const totals = row.kind === "dispatch" ? loadTotals(root, effort) : null;
  const prefix = existsSync(path) && missingTrailingNewline(path) ? "\n" : "";
  appendFileSync(path, `${prefix}${JSON.stringify(normalized)}\n`, "utf-8");
  if (totals !== null) {
    applyRowToTotals(totals, normalized as unknown as DispatchRow);
  }
  return path;
}

// ─── Resume state ─────────────────────────────────────────────────────────────

function rungRowsOf(effort: string, root: string): RungRow[] {
  return readJournal(effort, root).filter(
    (row): row is RungRow => row.kind === "rung",
  );
}

/**
 * Whether a rung row closes its attempt. Every writer sets `event`, and the
 * ladder's own readers treat only a row that names `start` as an open attempt,
 * so a row that names no event reads as closed here too: one row cannot be an
 * unterminated start to the resume rule and an ended attempt to the hand-back.
 */
function isTerminalRung(row: RungRow): boolean {
  return row.event !== "start";
}

function ticketOfRung(row: RungRow): string | null {
  return typeof row.ticket === "string" && row.ticket.trim() !== ""
    ? row.ticket.trim()
    : null;
}

function rungNumberOf(row: RungRow): number {
  return typeof row.rung === "number" && Number.isFinite(row.rung)
    ? row.rung
    : 1;
}

function rungOutcomeOf(row: RungRow): string {
  return typeof row.outcome === "string" ? row.outcome.trim() : "";
}

/**
 * The end-row outcomes that move a resumed ticket past the rung it ended on: a
 * climbing failure ends `failed` (rung 1 to rung 2, and a failed redeploy rung 4
 * to rung 5), the diagnostic rung's `redeploy` opens rung 4 with its
 * `nextBudgetMs`, and the diagnostic rung's `escalated` hand-back opens rung 4
 * too, so the operator's next run takes the hand-back's redeploy option for one
 * more dispatched attempt at the clamped 100 percent base budget. A failed rung
 * 4 then advances to rung 5, where the chain's ladder-ended escalation ends at
 * the operator with no dispatch and no new row; clearing the ticket's rung rows
 * is what re-enables a fresh attempt (its dispatch rows carry its spend
 * record). Every other outcome is a stop that restarts the same rung (a
 * blocked or cancelled verification, an uncertainty stop, planning work, the
 * absent-command-config stop or a cancelled diagnostic).
 */
const ADVANCING_RUNG_OUTCOMES: ReadonlySet<string> = new Set([
  "failed",
  "redeploy",
  "escalated",
]);

/**
 * The ticket a resumed run continues first: the ticket of the journal's last
 * rung row when that row is an unterminated start row. An ended rung is not an
 * unfinished ticket (the caller lets the tree's selection decide), and a
 * missing or rung-less journal answers null. The caller still excludes a
 * ticket the tree marks done.
 */
export function unfinishedTicket(
  effort: string,
  root: string = defaultRoot(),
): string | null {
  const rungs = rungRowsOf(effort, root);
  if (rungs.length === 0) return null;
  const last = rungs[rungs.length - 1]!;
  if (isTerminalRung(last)) return null;
  return ticketOfRung(last);
}

/**
 * The rung a resumed ticket starts at: an unterminated rung restarts at that
 * rung with its full budget, a rung that ended in an advancing outcome (a
 * failed attempt, a diagnostic redeploy or a diagnostic hand-back escalation)
 * starts at the next rung, and any other ended rung (a non-climbing stop)
 * restarts at the same rung. No rows means rung 1. After a hand-back at rung 3
 * this puts the next run at rung 4 (the redeploy attempt); after a failed rung
 * 4 it puts the run at rung 5, where the chain ends the ladder at the operator
 * without dispatching.
 */
export function startingRung(
  effort: string,
  ticket: string,
  root: string = defaultRoot(),
): number {
  const slug = ticket.trim();
  const rows = rungRowsOf(effort, root).filter(
    (row) => ticketOfRung(row) === slug,
  );
  if (rows.length === 0) return 1;
  const last = rows[rows.length - 1]!;
  const rung = rungNumberOf(last);
  if (!isTerminalRung(last)) return rung;
  return ADVANCING_RUNG_OUTCOMES.has(rungOutcomeOf(last)) ? rung + 1 : rung;
}
