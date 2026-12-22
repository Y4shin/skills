/**
 * Phase state: the one place an effort's phase is decided.
 *
 * Two questions, answered from an effort's readable artifacts and nothing
 * else: `phaseThrough` (is this phase done) and `phaseState` (the whole
 * effort's phase list, the position inside the current phase, and the
 * per-artifact rows behind it). The opener gate asks this module instead of
 * carrying its own copies, so the phase a gate refuses to leave and the phase
 * the effort view draws can never disagree.
 *
 * Pure, like art.ts and graph.ts: no file I/O and no in-process input. The
 * phase a session happens to have open is never consulted, which is why an
 * archived effort and a fresh process both read correctly.
 *
 * Phases, in the effort's own order, and what "through" means for each:
 *
 * - intake: the effort directory and its map exist.
 * - wayfinder: the map's `ready_for_spec` flag is set.
 * - to-spec: the specification exists and is stable.
 * - to-tickets: the ticket graph exists, and the architecture document exists
 *   and is stable unless every ticket is a bug.
 * - implement-ticket: every ticket is done, deprecated counting as done.
 * - finalize-effort: the review's findings are dispositioned.
 * - archive: the effort sits under the archive and not the live tree.
 */

import { basename } from "node:path";
import { type Artifact } from "./art.js";
import {
  effortGraphs,
  itemDone,
  itemFinalizable,
  type EffortGraph,
  type ScanIndexLike,
} from "./graph.js";

/** The phases, in the order an effort walks them. */
export const PHASES = [
  "intake",
  "wayfinder",
  "to-spec",
  "to-tickets",
  "implement-ticket",
  "finalize-effort",
  "archive",
] as const;

export type PhaseKind = (typeof PHASES)[number];

/** A phase is behind the effort, the one it is on, or not reached yet. */
export type PhaseStatus = "through" | "current" | "not-started";

/**
 * Why a phase is not through: a code, never prose.
 *
 * The opener keeps its own refusal wording and its "legal next" hints; it
 * chooses them by hold, so the wording stays where a user has always read it
 * while the decision that produced it is made here.
 */
export type PhaseHold =
  | "no-map"
  | "map-not-ready"
  | "no-spec"
  | "spec-not-stable"
  | "no-tickets"
  | "no-architecture"
  | "architecture-unstable"
  | "tickets-unfinished"
  | "findings-undispositioned"
  | "not-archived";

/** An artifact named by what it is: its slug and its type. */
export interface ArtifactRef {
  slug: string;
  /** The artifact type: map, task, ticket, spec, architecture, review. */
  type: string;
}

/** One artifact as a phase sees it: what it is, where it sits, and whether it is done. */
export interface ArtifactRow extends ArtifactRef {
  /** The artifact's file path, or "" for an artifact the scanner did not locate. */
  path: string;
  /** The phase's own notion of done for this artifact. */
  done: boolean;
  /** The workflow state the artifact was read with, or null when it carries none. */
  workflowState: string | null;
}

/** How far through its own artifacts a phase is. */
export interface PhasePosition {
  done: number;
  total: number;
  /** The artifact the phase is working on now, or null when nothing is in flight. */
  inFlight: ArtifactRow | null;
}

export interface PhaseRow extends PhasePosition {
  phase: PhaseKind;
  status: PhaseStatus;
  /** The phase's artifacts: the current phase's rows are the ones a view draws. */
  artifacts: ArtifactRow[];
}

export interface EffortPhaseState {
  /** The effort slug the state was read for. */
  effort: string;
  /** True when the effort sits under the archive. */
  archived: boolean;
  /** True when every phase, the archive move included, is through. */
  through: boolean;
  /** The phases in order, each with its status and its position. */
  phases: PhaseRow[];
}

/**
 * Everything the module needs about one effort: its artifact graph, the
 * architecture document, and its reviews.
 *
 * Built once per question from the scan index. The effort is a live effort
 * unless the caller says otherwise: an archived effort is the same artifacts
 * read from under the archive, never a second source.
 */
export interface EffortFacts {
  slug: string;
  /** The effort's directory, absolute. */
  dir: string;
  archived: boolean;
  graph: EffortGraph;
  /** The effort's architecture document, preferring the schema-5 name. */
  architecture: Artifact | null;
  /** The effort's review artifacts, superseded and advisory ones included. */
  reviews: Artifact[];
}

/** True when `path` sits inside `dir`. Pure: no filesystem, no cwd. */
function inside(dir: string, path: string): boolean {
  const rel = path.startsWith(dir) ? path.slice(dir.length) : null;
  if (rel === null) return false;
  return rel.startsWith("/") || rel.startsWith("\\");
}

/** An effort view with no artifacts: a directory the scanner read nothing from. */
function emptyGraph(slug: string): EffortGraph {
  return {
    slug,
    map: null,
    spec: null,
    tasks: [],
    tickets: [],
    deprecated: [],
    anomalies: [],
  };
}

/**
 * Read one effort out of a scan index.
 *
 * The graph is the effort's own group from `effortGraphs`, found by
 * containment, so every count and every gate answer comes from the same view
 * the graph tools report. An artifact outside the directory never leaks into
 * the effort's facts.
 */
export function effortFacts(
  index: ScanIndexLike,
  dir: string,
  archived = false,
): EffortFacts {
  const slug = basename(dir);
  let graph: EffortGraph | null = null;
  for (const candidate of effortGraphs(index).values()) {
    const arts = [
      candidate.map,
      candidate.spec,
      ...candidate.tasks,
      ...candidate.tickets,
      ...candidate.deprecated,
    ];
    if (arts.some((a) => a?.path !== undefined && inside(dir, a.path))) {
      graph = candidate;
      break;
    }
  }
  const local = index.hits.filter((hit) => inside(dir, hit.path));
  // The schema-5 name wins over the legacy one the migration renames, exactly
  // as the opener has always read it.
  const archHits = local.filter(
    (hit) => hit.art.type === "architecture" || hit.art.type === "arch spec",
  );
  const architecture =
    (archHits.find((hit) => hit.art.type === "architecture") ?? archHits[0])
      ?.art ?? null;
  const reviews = local
    .filter((hit) => hit.art.type === "review")
    .map((hit) => hit.art);
  return {
    slug: graph?.slug ?? slug,
    dir,
    archived,
    graph: graph ?? emptyGraph(slug),
    architecture,
    reviews,
  };
}

// ─── The two questions ────────────────────────────────────────────────────

/** Every ticket of the effort, deprecated ones included. */
export function allTickets(facts: EffortFacts): Artifact[] {
  return [
    ...facts.graph.tickets,
    ...facts.graph.deprecated.filter((a) => a.type === "ticket"),
  ];
}

/** Every planning task of the effort, deprecated ones included. */
function allTasks(facts: EffortFacts): Artifact[] {
  return [
    ...facts.graph.tasks,
    ...facts.graph.deprecated.filter((a) => a.type === "task"),
  ];
}

/** Bug-only efforts carry no architecture document by design. */
export function bugOnly(facts: EffortFacts): boolean {
  return (
    facts.graph.tickets.length > 0 &&
    facts.graph.tickets.every((t) => t.subtype === "bug")
  );
}

/** True when the artifact's document is published: an absent status means stable. */
export function isStable(art: Artifact): boolean {
  return art.status === null || art.status === "stable";
}

/**
 * A review the archive gate reads: the finalize pass's own, neither superseded
 * nor the advisory end-of-effort pass (whose findings are an input to the close,
 * never a gate). The archive tool reads it too, so the question "is the
 * effort's review settled" has one implementation.
 */
export function gatingReviews(facts: EffortFacts): Artifact[] {
  return facts.reviews.filter(
    (r) => r.status !== "deprecated" && r.data.pass !== "end-of-effort",
  );
}

/**
 * The reviews whose findings still block the archive: the finalize-effort
 * phase's own completion question, answered for the phase state and for the
 * archive tool's refusal alike.
 */
export function undispositionedReviews(facts: EffortFacts): Artifact[] {
  return gatingReviews(facts).filter((r) => r.data.dispositioned !== true);
}

/**
 * Why a phase is not through, as codes. Empty means through.
 *
 * An archived effort is through every phase: the archive move is the last step
 * of the lifecycle, and the tree it leaves behind (a deprecated map, a
 * deprecated item set) is not required to re-prove the gates it already passed.
 * That answer lives here, so no caller special-cases an archived effort.
 */
export function phaseHolds(facts: EffortFacts, phase: PhaseKind): PhaseHold[] {
  if (facts.archived) return [];
  return answerOf(facts, phase).holds;
}

/**
 * The single question the opener gate asks: is this phase through. A caller
 * that needs one answer does not compute six, and a caller that needs the
 * reason reads `phaseHolds`.
 */
export function phaseThrough(facts: EffortFacts, phase: PhaseKind): boolean {
  return phaseHolds(facts, phase).length === 0;
}

// ─── The position and the rows ────────────────────────────────────────────

function rowOf(art: Artifact, done: boolean): ArtifactRow {
  return {
    type: art.type,
    slug: art.slug,
    path: art.path ?? "",
    done,
    workflowState: art.workflow_state,
  };
}

/** The order a phase walks its tickets: the one in flight, then the ready ones. */
const TICKET_ORDER: Record<string, number> = {
  "in-progress": 0,
  ready: 1,
  todo: 2,
  blocked: 3,
};

function ticketRank(row: ArtifactRow): number {
  return row.workflowState === null
    ? 4
    : (TICKET_ORDER[row.workflowState] ?? 4);
}

/** Rows in working order: the unfinished ones first, the done ones behind them. */
function ordered(
  rows: ArtifactRow[],
  rank: (r: ArtifactRow) => number,
): ArtifactRow[] {
  return [...rows].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return rank(a) - rank(b);
  });
}

/**
 * One phase's answer to both questions it is asked: what keeps it from being
 * through, and the artifacts it works.
 *
 * The hold and the rows describe the same phase read from the same facts, so
 * they are decided together rather than in two switch cascades over the same
 * case labels. A new phase is one entry here, and a phase's hold cannot drift
 * from the rows it reports.
 *
 * `holds` is in the order the opener diagnoses them, and empty means through.
 * `missing` counts a single expected artifact that is absent (1 or 0), so a
 * phase whose one artifact does not exist yet reports unfinished work rather
 * than an empty position. `met` counts a phase that is complete by a fact
 * rather than by an artifact row, which only the archive move is.
 */
interface PhaseAnswer {
  holds: PhaseHold[];
  rows: ArtifactRow[];
  missing: number;
  met: number;
}

/** The rules, one per phase, in the order the effort walks them. */
const PHASE_RULES: Record<PhaseKind, (facts: EffortFacts) => PhaseAnswer> = {
  intake: (facts) =>
    facts.graph.map === null
      ? { holds: ["no-map"], rows: [], missing: 1, met: 0 }
      : { holds: [], rows: [rowOf(facts.graph.map, true)], missing: 0, met: 0 },
  wayfinder: (facts) => {
    // ready_for_spec is the only thing this phase checks: the producer (the
    // Wayfinder reconcile) owns every other precondition.
    const holds: PhaseHold[] =
      facts.graph.map === null
        ? ["no-map"]
        : facts.graph.map.ready_for_spec
          ? []
          : ["map-not-ready"];
    return {
      holds,
      rows: allTasks(facts).map((a) => rowOf(a, itemDone(a))),
      missing: 0,
      met: 0,
    };
  },
  "to-spec": (facts) => {
    if (facts.graph.spec === null)
      return { holds: ["no-spec"], rows: [], missing: 1, met: 0 };
    const stable = isStable(facts.graph.spec);
    return {
      holds: stable ? [] : ["spec-not-stable"],
      rows: [rowOf(facts.graph.spec, stable)],
      missing: 0,
      met: 0,
    };
  },
  "to-tickets": (facts) => {
    const holds: PhaseHold[] = [];
    // A spec with no tickets is diagnosed as the ticket graph first: that is
    // the step to-tickets exists to take. An effort with no spec at all is
    // diagnosed by the architecture document, which is what the opener has
    // always reported there.
    if (facts.graph.spec !== null && allTickets(facts).length === 0)
      holds.push("no-tickets");
    if (!bugOnly(facts)) {
      if (facts.architecture === null) holds.push("no-architecture");
      else if (!isStable(facts.architecture))
        holds.push("architecture-unstable");
    }
    // Every ticket counts as produced once it exists; the architecture
    // document counts once it is published.
    const tickets = allTickets(facts).map((a) => rowOf(a, true));
    const rows =
      facts.architecture === null
        ? tickets
        : [...tickets, rowOf(facts.architecture, isStable(facts.architecture))];
    return {
      holds,
      rows,
      missing: facts.architecture === null ? 1 : 0,
      met: 0,
    };
  },
  "implement-ticket": (facts) => {
    // Done-ness is the workflow's own rule: workflow_state done, deprecated
    // counting as done (the shared `itemDone`). An effort with no tickets has
    // no implementation work to be through, so it never reports this phase
    // through.
    const tickets = allTickets(facts);
    const unfinished = tickets.length === 0 || !tickets.every(itemDone);
    return {
      holds: unfinished ? ["tickets-unfinished"] : [],
      rows: ordered(
        tickets.map((a) => rowOf(a, itemDone(a))),
        ticketRank,
      ),
      missing: 0,
      met: 0,
    };
  },
  "finalize-effort": (facts) => ({
    holds:
      undispositionedReviews(facts).length > 0
        ? ["findings-undispositioned"]
        : [],
    rows: facts.reviews.map((r) =>
      rowOf(
        r,
        r.status === "deprecated" ||
          r.data.pass === "end-of-effort" ||
          r.data.dispositioned === true,
      ),
    ),
    missing: facts.reviews.length === 0 ? 1 : 0,
    met: 0,
  }),
  archive: (facts) =>
    facts.archived
      ? { holds: [], rows: [], missing: 0, met: 1 }
      : { holds: ["not-archived"], rows: [], missing: 1, met: 0 },
};

/** One phase's answer, from its rule in the table. */
function answerOf(facts: EffortFacts, phase: PhaseKind): PhaseAnswer {
  return PHASE_RULES[phase](facts);
}

function positionOf(
  facts: EffortFacts,
  phase: PhaseKind,
): PhasePosition & { artifacts: ArtifactRow[] } {
  const { rows, missing, met } = answerOf(facts, phase);
  const done = rows.filter((r) => r.done).length + met;
  return {
    done,
    total: rows.length + missing + met,
    inFlight: rows.find((r) => !r.done) ?? null,
    artifacts: rows,
  };
}

/**
 * The whole effort's phase state: the phases in order, each through, current,
 * or not started, with the position inside the current phase and the rows
 * behind every phase that has artifacts.
 */
export function phaseState(facts: EffortFacts): EffortPhaseState {
  // One index decides the statuses, so the list is monotone: the effort moves
  // forward one phase at a time, and a later phase whose predicate happens to
  // hold vacuously (an effort with no review artifact has nothing
  // undispositioned) is not reported as work already done.
  const currentIndex = PHASES.findIndex((phase) => !phaseThrough(facts, phase));
  const phases: PhaseRow[] = PHASES.map((phase, index) => ({
    phase,
    status:
      currentIndex === -1 || index < currentIndex
        ? "through"
        : index === currentIndex
          ? "current"
          : "not-started",
    ...positionOf(facts, phase),
  }));
  return {
    effort: facts.slug,
    archived: facts.archived,
    through: currentIndex === -1,
    phases,
  };
}
