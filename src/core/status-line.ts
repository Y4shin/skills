/**
 * The live line composition: the pure function behind the footer.
 *
 * Four segments, drawn in a fixed order: the derived phase and position, the
 * running children, the manual note. The note is last by construction, so no
 * model-written text can displace a derived fact. This module owns the
 * cumulative detail thresholds, so `phase` is a prefix of `position` and
 * `position` is a prefix of `detail` by construction rather than by three
 * branches that can drift.
 *
 * Pure: no file I/O, no terminal, no in-process state. The extension entry
 * hands it a phase read from the open tool set plus a position read from the
 * phase-state module, and draws the returned string on the status surface.
 */

import type { ArtifactRef, PhaseKind } from "./phase-state.js";
import { oneLine } from "./shape.js";

/** The detail levels, least to most. Each level includes the one before it. */
export const LIVE_DETAIL_LEVELS = [
  "off",
  "phase",
  "position",
  "detail",
] as const;

export type LiveDetail = (typeof LIVE_DETAIL_LEVELS)[number];

/** The default detail level, used when the settings name none. */
export const DEFAULT_LIVE_DETAIL: LiveDetail = "position";

/** True when a settings value names a detail level. */
export function isLiveDetail(value: unknown): value is LiveDetail {
  return (
    typeof value === "string" &&
    (LIVE_DETAIL_LEVELS as readonly string[]).includes(value)
  );
}

/** The artifact in flight, as the composition needs it: a slug and its kind. */
export type LiveLineArtifact = ArtifactRef;

/** How far through its own artifacts the phase is, from the phase-state module. */
export interface LiveLinePosition {
  done: number;
  total: number;
  inFlight: LiveLineArtifact | null;
}

/**
 * One optional segment a source hands the line: the text to draw and the
 * priority that keeps it after the derived facts. A source with nothing to say
 * answers null rather than an empty segment.
 */
export interface LiveSegment {
  text: string;
  priority: number;
}

/** Where the spend segment sits among the optional segments: after the derived facts. */
export const SPEND_SEGMENT_PRIORITY = 15;

/** The running totals the live line reads: the effort total and the current ticket's total. */
export interface SpendTotals {
  effortCost: number;
  ticketCost: number;
  currentTicket: string | null;
}

/** One cost as the footer draws it: two decimals, with sub-cent totals kept readable. */
function formatSpendCost(amount: number): string {
  const value = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (value === 0) return "$0.00";
  if (value < 0.01) {
    const four = value.toFixed(4);
    return `$${four === "0.0000" ? value.toFixed(6) : four}`;
  }
  return `$${value.toFixed(2)}`;
}

/**
 * The spend segment: the effort's running total and the current ticket's
 * running total, read from the journal's in-memory spend totals. An effort
 * with no spend yet draws nothing rather than inventing a zero total.
 */
export function spendSegment(totals: SpendTotals): LiveSegment | null {
  const effortCost =
    Number.isFinite(totals.effortCost) && totals.effortCost > 0
      ? totals.effortCost
      : 0;
  const ticketCost =
    Number.isFinite(totals.ticketCost) && totals.ticketCost > 0
      ? totals.ticketCost
      : 0;
  const currentTicket =
    typeof totals.currentTicket === "string" &&
    totals.currentTicket.trim() !== ""
      ? totals.currentTicket.trim()
      : null;
  if (effortCost === 0 && currentTicket === null) return null;
  const parts = [`${formatSpendCost(effortCost)} effort`];
  if (currentTicket !== null)
    parts.push(`${formatSpendCost(ticketCost)} ticket`);
  return { text: parts.join(" · "), priority: SPEND_SEGMENT_PRIORITY };
}

/** Everything the composition reads: the derived facts and the optional slots. */
export interface LiveLineInput {
  phase: PhaseKind;
  effort: string;
  position: LiveLinePosition;
  detail: LiveDetail;
  /** The spend segment, drawn after the derived facts and before the children. */
  spend?: string | null;
  /** The running children segment, drawn after the derived one. */
  children?: string | null;
  /** The manual note, drawn last. */
  note?: string | null;
}

/** The ordinal the line reports: done plus the artifact in flight. */
function ordinal(position: LiveLinePosition): number {
  if (position.total === 0) return 0;
  const running = position.inFlight === null ? 0 : 1;
  return Math.min(position.total, position.done + running);
}

/** The kind word a position reads with: the artifact's type, or "" when nothing is in flight. */
function kindWord(position: LiveLinePosition): string {
  return position.inFlight?.type ?? "";
}

/**
 * The position segment: the artifact in flight and its ordinal inside the
 * total. The artifact's name and type come from the artifact tree, so they are
 * collapsed to one line before they reach the footer: the segment is one of the
 * single-line surfaces `oneLine` exists for.
 */
function positionSegment(position: LiveLinePosition): string {
  if (position.inFlight !== null) {
    const kind = kindWord(position);
    return oneLine(
      `${position.inFlight.slug} (${kind} ${ordinal(position)} of ${position.total})`,
    );
  }
  if (position.total > 0) {
    return `${ordinal(position)} of ${position.total}`;
  }
  return "";
}

/** The detail segment: the effort slug and the count still ahead. */
function detailSegment(input: LiveLineInput): string {
  const remaining = Math.max(0, input.position.total - input.position.done);
  const parts: string[] = [];
  if (input.effort !== "") parts.push(input.effort);
  if (remaining > 0) parts.push(`${remaining} remaining`);
  return parts.join(", ");
}

/**
 * Compose the live line.
 *
 * `off` clears it, `phase` draws the phase alone, `position` adds the artifact
 * in flight and the ordinal, and `detail` adds the effort slug and the
 * remaining count. Children and note are appended in that order at every level
 * that draws a line, so the note is always last. The answer is the line alone:
 * the status surface is the only consumer, so there is no second, structured
 * form for it to drift from.
 */
export function composeLiveLine(input: LiveLineInput): string {
  if (input.detail === "off") return "";

  const parts: string[] = [input.phase];
  if (input.detail === "position" || input.detail === "detail") {
    const position = positionSegment(input.position);
    if (position !== "") parts.push(position);
  }
  if (input.detail === "detail") {
    const detail = detailSegment(input);
    if (detail !== "") parts.push(detail);
  }
  if (input.spend !== null && input.spend !== undefined && input.spend !== "") {
    parts.push(input.spend);
  }
  if (
    input.children !== null &&
    input.children !== undefined &&
    input.children !== ""
  ) {
    parts.push(input.children);
  }
  if (input.note !== null && input.note !== undefined && input.note !== "") {
    parts.push(input.note);
  }

  return parts.length === 1
    ? parts[0]!
    : `${parts[0]}: ${parts.slice(1).join(" · ")}`;
}
