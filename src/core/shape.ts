/**
 * The shape guards and the one-line helpers: what a string is, what an object
 * is, how a value reads as one line, and how it reads when the line has a
 * limit.
 *
 * A shape guard answers a question about a value's runtime type and nothing
 * else, so this module imports nothing. Anything that needs to ask the question
 * can depend on it without inheriting a dependency, and two modules that ask it
 * cannot answer differently.
 *
 * The guards answer runtime type questions wherever a value is untrusted: the
 * git resolver, which reads a profile from a config file; the repo gate's
 * settings reader, which reads the repository's settings files; the spawn
 * guard, which reads a tool call's arguments; the run journal's reader, which
 * parses the journal back off disk; and the loop's structured dispatch and
 * step request composers. They live here rather than beside the resolver
 * because a module about branches is the wrong place to look for a generic
 * type guard.
 *
 * The numeric guards read a value as a number only when it is a finite one:
 * `finiteNonNegative` also requires zero or more, which is what a token count,
 * a price or a reported cost needs, and `numberOrNull` keeps any finite value,
 * which is what a rung number or a budget reads.
 *
 * `oneLine` is the one whitespace collapse every single-line surface calls: the
 * status note, the live line's position segment, the subagent client's child
 * rows, the changesets refusals, the effort tools' reconcile record, the
 * loop's step request lines, the layered prompt blocks, the main-thread
 * prompt builder's pointer lines, the end-of-effort
 * pass's inconsistency list, the review loop's disposition mapping, the
 * pull-request body file's title, the command gate's brief, the ladder's
 * attempt history, the loop's progress line, the loop chain's deviation guidance
 * and details, the deviation ledger's brief and summary lines, the repair
 * ledger's summary line, and the wayfinder command's
 * map write-back line. It
 * replaced five hand-rolled copies,
 * so a single-line surface cannot disagree about what one line means. `cutTo` and `ELLIPSIS` are its bounded companion:
 * the effort block, the child goals, the status note, the close-out excerpt,
 * and the command gate's long-output head all cut
 * through them, so a cut value is marked
 * one way wherever a surface is bounded.
 */

/** The trimmed string a value carries, or "" when the value is not a string. */
export function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * The value as one line: every run of whitespace collapses to one space and
 * the ends are trimmed. A value that is not a string reads as "", because a
 * single-line surface draws text and nothing else.
 */
export function oneLine(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/**
 * The one marker a bounded single-line value ends with when it is cut: one
 * character, so a caller bounding a drawn line can subtract its length and
 * still fit the width exactly.
 */
export const ELLIPSIS = "…";

/**
 * Cut `value` to at most `limit` of its own characters, marking the cut with
 * `marker`, which is drawn after the limit. A value at the limit is returned
 * whole, so a bound never marks a value it did not cut.
 *
 * `limit` counts the value, never the marker, because that is what a caller
 * bounding a body means (a child goal is bounded at 60, so a cut goal draws
 * 61). A caller bounding the drawn line instead subtracts the marker's length
 * when it passes the limit, as the effort block does. An empty marker bounds
 * the value without saying so, which is what the status note wants: it has the
 * footer's whole width to itself and a marker there would eat one character of
 * text for no information.
 */
export function cutTo(
  value: string,
  limit: number,
  marker: string = ELLIPSIS,
): string {
  return value.length > limit
    ? `${value.slice(0, Math.max(0, limit))}${marker}`
    : value;
}

/** Whether a value is a plain object: not null, and not an array. */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A finite number at or above zero, or null when the value is not one. */
export function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** A finite number, or null when the value is not one. */
export function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
