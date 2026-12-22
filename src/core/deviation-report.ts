/**
 * The deviation report's prose shape: the headings that carry a report's
 * divergences and the marker that names its planned baseline.
 *
 * `deviationLines` in the end-of-effort pass reads a report through these
 * constants, and the shared deviation procedure renders them into both
 * deviation-reporter agents, so the parser and the reporting template cannot
 * drift apart.
 */

/** The report heading names that carry divergences from the architecture. */
export const DEVIATION_SECTIONS = {
  apiSurface: "API surface changes",
  spec: "Specification deviations",
  abstractionUsage: "Abstraction usage",
  outOfScope: "Out-of-scope changes",
} as const;

/** The divergence section headings, as a list. */
export const DEVIATION_SECTION_HEADINGS = Object.values(DEVIATION_SECTIONS);

/** The bold lead-in that marks a report bullet's planned baseline. */
export const DEVIATION_PLANNED_MARKER = "**Planned:**";
