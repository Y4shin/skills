/**
 * The status note: one short line a model writes onto the live line, held in
 * process memory and never written to disk.
 *
 * Memory only is a requirement, not an oversight. Two agents working in one
 * directory must not collide over the note, and a repository with no workflow
 * must need no setup to have a status surface at all. Nothing here imports a
 * file-system module: the note lives in this module's own variable and dies
 * with the process.
 *
 * The text is bounded and stripped to a single line, because the surface it
 * lands on is one terminal line shared with the derived segments. A note an
 * operator cannot read is worse than no note.
 *
 * Clearing is event-driven, not timed: `tw_open` and `tw_close` clear it when
 * they change the phase, so a stale note can never describe a phase that is no
 * longer open, and a nested discipline opening or closing under a phase that
 * stays open leaves the note where it is. This module holds the state and the
 * rules; the tools and the footer read them.
 */

/** The longest note the line carries, in characters. */
export const STATUS_NOTE_BOUND = 120;

/**
 * Strip a note to what the line can hold: one line, no run of whitespace, and
 * at most `STATUS_NOTE_BOUND` characters. Anything that is not a string reads
 * as an empty note, which clears.
 */
export function normalizeStatusNote(text: unknown): string {
  if (typeof text !== "string") return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > STATUS_NOTE_BOUND ? flat.slice(0, STATUS_NOTE_BOUND) : flat;
}

/** The note the line currently carries, or null when there is none. */
let note: string | null = null;

/** The note the footer draws, or null when there is none. Never reads a file. */
export function currentStatusNote(): string | null {
  return note;
}

/**
 * Set the note. An empty (or all-whitespace) note clears it, so one call both
 * sets and clears and no second verb has to be taught. Returns the normalized
 * text the line now carries, empty when the note was cleared.
 */
export function setStatusNote(text: unknown): string {
  note = normalizeStatusNote(text);
  const written = note;
  if (written === "") note = null;
  return written;
}

/**
 * Clear the note. The opener and the closer call this on a real phase change,
 * so a note never outlives the phase it was written for and is never wiped by
 * a nested discipline that rides a phase already open.
 */
export function clearStatusNote(): void {
  note = null;
}
