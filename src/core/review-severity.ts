/**
 * The review severity vocabulary: the values a review finding may carry and
 * the type derived from them.
 *
 * One module owns the list so the review writer's validation, the loop's
 * triage mapping, the step schemas, and the review tool's schema all read the
 * same values. Adding or removing a severity is one edit here.
 */

export const REVIEW_SEVERITIES = ["major", "minor", "nitpick"] as const;

export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];
