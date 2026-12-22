/**
 * The live line: the phase the session has open, the position inside it read
 * from the artifact tree, and the footer redraw.
 *
 * The phase is never read from disk: it is derived from the same active tool
 * set `tw_open` and `tw_close` change, through the skill registry. The position
 * is never remembered: every refresh reads the effort named by the state
 * pointer through the one phase-state module, so a tool that writes an
 * artifact is reflected on the next refresh without a counter anywhere.
 *
 * Refresh is event-triggered and coalesced: a `tw_*` completion, a phase open,
 * a phase close, and a session start schedule one read, and a burst of
 * completions inside one turn collapses into that one read. No timer and no
 * count carried between refreshes.
 */

import type {
  ExtensionAPI,
  ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { openSkillsIn } from "./disclosure.js";
import {
  effortFacts,
  PHASES,
  phaseState,
  type ArtifactRef,
  type PhaseKind,
} from "./core/phase-state.js";
import {
  composeLiveLine,
  spendSegment,
  type LiveSegment,
} from "./core/status-line.js";
import { spendTotals } from "./loop/journal.js";
import { readStatusSettings, UNKNOWN_VALUE_MARKER } from "./core/repo-gate.js";
import { currentStatusNote } from "./status-note.js";
import {
  findRoot,
  loadState,
  resolveEffort,
  scanMemo,
} from "./tools/support.js";

/** The footer key the line is drawn under, and cleared under. */
export const LIVE_STATUS_KEY = "task-workflow";

/** The status surface the refresh draws on: the extension UI, narrowed. */
export interface LiveStatusSurface {
  setStatus(key: string, text: string | undefined): void;
  notify?(message: string, level?: "info" | "warning" | "error"): void;
}

/** What the phase state says about the open phase, narrowed for composition. */
export interface LiveState {
  phase: PhaseKind;
  effort: string;
  position: {
    done: number;
    total: number;
    inFlight: ArtifactRef | null;
  };
}

/**
 * The workflow phase the active tool set names, or null when no phase skill is
 * open. A nested discipline (skill-creator) is not a phase: it rides an open
 * phase, and on its own it draws nothing.
 */
export function openPhase(activeTools: readonly string[]): PhaseKind | null {
  const open = openSkillsIn(activeTools);
  for (const phase of PHASES) {
    if (open.has(phase)) return phase;
  }
  return null;
}

/**
 * Read the open phase and its position from the effort the state pointer
 * names. One bounded read per call; nothing is cached across calls, so the
 * answer always reflects the tree as it is now.
 */
export function liveStateFor(
  root: string,
  activeTools: readonly string[],
): LiveState | null {
  const phase = openPhase(activeTools);
  if (phase === null) return null;
  const pointer = loadState(root).map;
  if (pointer === null) {
    return {
      phase,
      effort: "",
      position: { done: 0, total: 0, inFlight: null },
    };
  }
  const resolution = resolveEffort(root, pointer);
  if (resolution.kind === "refused") {
    return {
      phase,
      effort: pointer,
      position: { done: 0, total: 0, inFlight: null },
    };
  }
  const facts = effortFacts(
    scanMemo(root)(),
    resolution.dir,
    resolution.archived,
  );
  const row = phaseState(facts).phases.find(
    (candidate) => candidate.phase === phase,
  );
  if (row === undefined) {
    return {
      phase,
      effort: facts.slug,
      position: { done: 0, total: 0, inFlight: null },
    };
  }
  return {
    phase,
    effort: facts.slug,
    position: {
      done: row.done,
      total: row.total,
      // An artifact row carries a slug and a type, so it is the composition's
      // artifact by structure and needs no second projection to become one.
      inFlight: row.inFlight,
    },
  };
}

/**
 * The line's optional segments, read at draw time and never remembered here.
 * One seam for both: a source is a function returning the segment text or null,
 * so a test substitutes either one and the composition reads both the same way.
 */
export interface LiveSegmentSources {
  /** The spend segment, read from the journal's in-memory totals unless given. */
  spend?: () => string | LiveSegment | null;
  /** The running children segment, drawn after the derived one. */
  children?: () => string | null;
  /** The manual note, drawn last; the in-process note store unless given. */
  note?: () => string | null;
}

/** One segment, read from its source. A source that throws loses the segment, never the line. */
function readSegment(source: () => string | LiveSegment | null): string | null {
  try {
    const value = source();
    if (value === null) return null;
    return typeof value === "string" ? value : value.text;
  } catch {
    return null;
  }
}

export { spendSegment };

/**
 * What was last reported, per setting: the offending value and scope, as the
 * diagnostic's own tail. In memory only, and cleared at session start, so a
 * settings typo draws one notification per session instead of one per refresh.
 * The signature is read at `UNKNOWN_VALUE_MARKER`, the phrase the settings read
 * writes, so the writer and the reader share one constant.
 */
const reportedDiagnostics = new Map<string, string>();

/** Forget every reported diagnostic, so a new session reports again. */
export function resetStatusDiagnosticMemory(): void {
  reportedDiagnostics.clear();
}

/** One diagnostic's setting key and its value-and-scope tail, split for comparison. */
function diagnosticSignature(diagnostic: string): {
  setting: string;
  value: string;
} {
  const at = diagnostic.indexOf(UNKNOWN_VALUE_MARKER);
  if (at === -1) return { setting: diagnostic, value: "" };
  return { setting: diagnostic.slice(0, at), value: diagnostic.slice(at) };
}

/**
 * Report each diagnostic once per session: a refresh naming the same offending
 * value in the same scope stays silent, and a changed value or scope speaks
 * again. A diagnostic that names no value at all is reported once.
 */
function reportDiagnostics(
  diagnostics: readonly string[],
  ui: LiveStatusSurface,
): void {
  for (const diagnostic of diagnostics) {
    const { setting, value } = diagnosticSignature(diagnostic);
    if (reportedDiagnostics.get(setting) === value) continue;
    reportedDiagnostics.set(setting, value);
    ui.notify?.(`task-workflow status: ${diagnostic}`, "info");
  }
}

/**
 * One refresh: read the detail level from the settings, read the effort's
 * position once, and draw or clear the footer. The settings are read per
 * refresh and never cached, as the architecture requires.
 *
 * Both optional segments come from their sources at draw time. A source that
 * throws loses its own segment, never the derived line: the footer degrades to
 * what the extension knows for certain.
 */
export function refreshLiveLine(
  root: string,
  activeTools: readonly string[],
  ui: LiveStatusSurface,
  segments: LiveSegmentSources = {},
): void {
  const settings = readStatusSettings(root);
  reportDiagnostics(settings.diagnostics, ui);
  if (settings.live === "off") {
    ui.setStatus(LIVE_STATUS_KEY, undefined);
    return;
  }
  const note = readSegment(segments.note ?? currentStatusNote);
  const state = liveStateFor(root, activeTools);
  if (state === null) {
    // Outside any workflow skill the note is the whole line, so a session in a
    // repository with no workflow still has somewhere to say what it is doing,
    // and clearing the note clears the line.
    ui.setStatus(LIVE_STATUS_KEY, note === null ? undefined : note);
    return;
  }
  const spend =
    segments.spend !== undefined
      ? readSegment(segments.spend)
      : state.effort === ""
        ? null
        : readSegment(() => spendSegment(spendTotals(state.effort, root)));
  const children =
    segments.children === undefined ? null : readSegment(segments.children);
  const line = composeLiveLine({
    phase: state.phase,
    effort: state.effort,
    position: state.position,
    detail: settings.live,
    spend,
    children,
    note,
  });
  ui.setStatus(LIVE_STATUS_KEY, line === "" ? undefined : line);
}

/** What one registration hands back: the coalesced refresh the entry schedules. */
export interface LiveLineController {
  /** Queue one refresh for a session context; a burst collapses into one read. */
  schedule(ctx: { cwd: string; ui: ExtensionUIContext }): void;
  /** End this line: drop a queued read and refuse every later schedule. */
  stop(): void;
}

/**
 * The coalescing core. One queued task serves every trigger, so a burst of
 * completions inside one turn produces one read. The latest active tool set is
 * read when the read actually runs, so the line always shows the newest state.
 * The queue is a one-shot task, not a polling timer: it draws once and stops.
 */
export function createLiveLine(
  pi: ExtensionAPI,
  refresh: (
    root: string,
    activeTools: string[],
    surface: LiveStatusSurface,
    segments?: LiveSegmentSources,
  ) => void = refreshLiveLine,
  segments: LiveSegmentSources = {},
): LiveLineController {
  let queued: (() => void) | null = null;
  let scheduled = false;
  let stopped = false;

  const schedule = (ctx: { cwd: string; ui: ExtensionUIContext }): void => {
    if (stopped) return;
    const root = findRoot(ctx.cwd);
    const surface: LiveStatusSurface = {
      setStatus: (key, text) => ctx.ui.setStatus(key, text),
      notify: (message, level) => ctx.ui.notify(message, level),
    };
    // A queued read can outlive the session that scheduled it (a replacement,
    // a reload, or a test disposing the session). The footer is never
    // load-bearing, so `stop()` drops the queued read and refuses the next one
    // instead of drawing into a surface the session no longer owns.
    queued = () => {
      try {
        refresh(root, pi.getActiveTools(), surface, segments);
      } catch {
        /* the session moved on: no line to draw for it */
      }
    };
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      const run = queued;
      queued = null;
      run?.();
    }, 0);
  };

  return {
    schedule,
    stop: () => {
      stopped = true;
      queued = null;
    },
  };
}

/**
 * Register the live-line listeners: every `tw_*` tool completion (which is
 * where a phase opens and closes too, since the opener and the closer are
 * workflow tools). No other tool completion refreshes. The entry's existing
 * session-start handler calls `schedule` for the first read, so the extension
 * keeps one session-start handler rather than a second one.
 */
export function registerLiveLine(
  pi: ExtensionAPI,
  refresh: (
    root: string,
    activeTools: string[],
    surface: LiveStatusSurface,
    segments?: LiveSegmentSources,
  ) => void = refreshLiveLine,
  segments: LiveSegmentSources = {},
): LiveLineController {
  const controller = createLiveLine(pi, refresh, segments);
  pi.on("tool_execution_end", async (event, ctx) => {
    if (event.toolName.startsWith("tw_")) controller.schedule(ctx);
  });
  return controller;
}
