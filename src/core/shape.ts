/**
 * The shape guards and the one-line helper: what a string is, what an object
 * is, and how a value reads as one line.
 *
 * A shape guard answers a question about a value's runtime type and nothing
 * else, so this module imports nothing. Anything that needs to ask the question
 * can depend on it without inheriting a dependency, and two modules that ask it
 * cannot answer differently.
 *
 * The guards have two consumers: the git resolver, which reads a profile from a
 * config file, and the spawn guard, which reads a tool call's arguments. Both
 * guards were first defined in the resolver, because the resolver needed them
 * first, and they live here rather than beside it because a module about
 * branches is the wrong place to look for a generic type guard.
 *
 * `oneLine` is the one whitespace collapse every single-line surface calls: the
 * status note, the subagent client's child rows, the changesets refusals, and
 * the effort tools' reconcile record. It replaced five hand-rolled copies, so a
 * single-line surface cannot disagree about what one line means.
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

/** Whether a value is a plain object: not null, and not an array. */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
