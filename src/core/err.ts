/** Domain error types and the one error-to-message helper. */

export class FrontmatterError extends Error {}
export class ResolutionError extends Error {}

/** One error as a single-line message: an Error's message, or the value's string form. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
