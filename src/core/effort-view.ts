/**
 * The effort view renderer: one block of plain lines, drawn from the phase
 * state and nothing else.
 *
 * A pure function of `EffortPhaseState`, like migrate-report.ts is a pure
 * function of its report: no file I/O, no terminal, no theme. `/effort-status`
 * appends the lines as a custom entry, and the effort-state tool's result
 * renderer will draw the same lines from the same function, so the two
 * surfaces cannot drift.
 *
 * Marks, one per state, and the same three for a phase and for an artifact
 * behind it:
 *
 *   [x] through            [x] done
 *   [~] current            [~] in progress
 *   [ ] not started        [>] next, [ ] not reached yet
 */

import { cutTo, ELLIPSIS } from "./shape.js";
import type { ArtifactRow, EffortPhaseState, PhaseRow } from "./phase-state.js";

/** The longest phase name, so the position column lines up. */
const PHASE_WIDTH = 16;

/**
 * Cut a line to the width it is given, so it never runs past it, and mark the
 * cut. The marker is one character and the width counts it, so a cut line
 * fills the width exactly; a width with no room for the marker draws nothing.
 */
function fit(line: string, width: number): string {
  if (line.length <= width) return line;
  if (width <= 0) return "";
  return cutTo(line, width - ELLIPSIS.length);
}

function phaseMark(status: PhaseRow["status"]): string {
  switch (status) {
    case "through":
      return "[x]";
    case "current":
      return "[~]";
    case "not-started":
      return "[ ]";
  }
}

/** How far through its own artifacts a phase is, or the state word when it has none. */
function positionText(row: PhaseRow): string {
  if (row.status === "not-started") return "not started";
  if (row.total > 0) return `${row.done}/${row.total}`;
  return row.status === "through" ? "done" : "current";
}

/**
 * One artifact behind the current phase. The phase state has already decided
 * which artifact is in flight; the mark reads that answer rather than a second
 * rule, and the one after it is the next the phase will work.
 */
function artifactLine(
  art: ArtifactRow,
  inFlight: ArtifactRow | null,
  next: ArtifactRow | null,
): string {
  if (art.done) return `      [x] ${art.slug} (done)`;
  if (art === inFlight) return `      [~] ${art.slug} (in progress)`;
  if (art === next) return `      [>] ${art.slug} (next)`;
  return `      [ ] ${art.slug}${art.workflowState === null ? "" : ` (${art.workflowState})`}`;
}

/**
 * The one line the model pays for: the effort, the phase it is on, and the
 * position inside that phase. Single-line and plain, like the block's lines:
 * a tool result is context, so the text form says the facts and leaves the
 * picture to the result renderer.
 */
export function renderEffortLine(state: EffortPhaseState): string {
  const where = state.archived ? " (archived)" : "";
  const current = state.phases.find((row) => row.status === "current") ?? null;
  if (current === null)
    return `effort ${state.effort}${where}: every phase through`;
  const position =
    current.total > 0 ? `${current.done}/${current.total}` : "no artifacts yet";
  const inFlight =
    current.inFlight === null ? "" : `, ${current.inFlight.slug} in progress`;
  return `effort ${state.effort}${where}: ${current.phase}, ${position}${inFlight}`;
}

/**
 * The block: a header naming the effort and whether it is archived, then every
 * phase in the effort's order, with the current phase expanded into its
 * artifacts.
 *
 * `width` is the pane the block is drawn into. When it is supplied every line
 * is cut to it and marked with the ellipsis; when it is absent the lines come
 * back whole, which is what the command path wants, because it stores the
 * block in an entry and draws it at whatever width the transcript has. The
 * live line is not drawn here and takes no width: `ui.setStatus` hands the
 * line to the host's own status surface, so the host wraps it and the
 * composition invents no width of its own.
 */
export function renderEffortBlock(
  state: EffortPhaseState,
  width?: number,
): string[] {
  const lines = [
    `effort ${state.effort} (${state.archived ? "archived" : "live"})`,
  ];
  for (const row of state.phases) {
    lines.push(
      `  ${phaseMark(row.status)} ${row.phase.padEnd(PHASE_WIDTH)} ${positionText(row)}`,
    );
    if (row.status !== "current") continue;
    // The position names the artifact in flight (or the first unfinished one);
    // "next" is the unfinished artifact after it, so a phase that has something
    // running still shows what comes after it. The in-flight artifact is the
    // phase state's answer, the same one `renderEffortLine` reads, so the two
    // halves of one answer cannot contradict each other.
    const inFlight = row.inFlight;
    const next = row.artifacts.find((a) => !a.done && a !== inFlight) ?? null;
    for (const art of row.artifacts)
      lines.push(artifactLine(art, inFlight, next));
  }
  return width === undefined ? lines : lines.map((line) => fit(line, width));
}
