/**
 * The loop's progress seam: one line per meaningful transition, rendered for
 * the operator's notification channel and emitted by the drive and the ticket
 * chain when a caller supplies the sink. An absent sink emits nothing, and the
 * seam is information only: the command notifies at info level and sends no
 * triggered-turn message.
 */

import { oneLine } from "../core/shape.js";

/** The prefix every progress line starts with. */
export const LOOP_PROGRESS_PREFIX = "effort-loop:";

/** The transitions a running loop reports. */
export type LoopProgressKind =
  | "effort-start"
  | "ticket-start"
  | "step"
  | "ticket-closed"
  | "level-reconciled"
  | "effort-pass"
  | "review";

/** One transition: the effort, and the ticket, step and detail where they apply. */
export interface LoopProgressEvent {
  kind: LoopProgressKind;
  effort: string;
  ticket?: string;
  step?: string;
  detail?: string;
}

/** The sink the loop emits progress events to; absent means nothing is emitted. */
export type LoopProgress = (event: LoopProgressEvent) => void;

/**
 * Render one event as the single line the operator sees: it starts with the
 * prefix, names the effort, and carries the ticket, step and detail when the
 * event has them. Every field is collapsed onto the one line.
 */
export function progressLine(event: LoopProgressEvent): string {
  const segments: string[] = [`effort ${oneLine(event.effort)}`, event.kind];
  if (event.ticket !== undefined && event.ticket !== "") {
    segments.push(`ticket ${oneLine(event.ticket)}`);
  }
  if (event.step !== undefined && event.step !== "") {
    segments.push(`step ${oneLine(event.step)}`);
  }
  if (event.detail !== undefined && event.detail !== "") {
    segments.push(oneLine(event.detail));
  }
  return `${LOOP_PROGRESS_PREFIX} ${segments.join(": ")}`;
}
