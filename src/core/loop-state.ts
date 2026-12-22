/**
 * Loop state: the three states of the effort loop, the mechanical preflight,
 * the next eligible ticket behind the level barrier, and the ticket-budget
 * count, all derived from the artifact tree alone.
 *
 * Pure, like phase-state.ts: no file I/O and no in-process state. The caller
 * supplies the scan index and the state file's schema version, so a fresh
 * process and a resumed run read the same tree the same way. Nothing here is
 * stored in docs/tasks/state.yaml.
 */

import { type Artifact } from "./art.js";
import { itemDone, levelsOf } from "./graph.js";
import {
  allTickets,
  bugOnly,
  effortFacts,
  gatingReviews,
  isStable,
  type EffortFacts,
} from "./phase-state.js";

// ─── The three states ─────────────────────────────────────────────────────────

export const LOOP_STATES = [
  "open-tickets",
  "ready-for-review",
  "accepted-for-archival",
] as const;

export type LoopState = (typeof LOOP_STATES)[number];

/** The frontmatter field the review writer sets when the loop accepts the effort. */
export const ACCEPTED_FOR_ARCHIVAL_FIELD = "accepted_for_archival";

/**
 * Why the loop is not at the accepted-for-archival stop, in the style of
 * phaseHolds. Empty means the effort is accepted for archival.
 */
export type LoopHold =
  "tickets-unfinished" | "no-review" | "not-accepted-for-archival";

/** True when the finalize review artifact carries the accepted-for-archival marker. */
function acceptedForArchival(facts: EffortFacts): boolean {
  return gatingReviews(facts).some(
    (r) => r.data[ACCEPTED_FOR_ARCHIVAL_FIELD] === true,
  );
}

/** The loop's state, derived from the artifact tree alone. */
export function loopStateOf(facts: EffortFacts): LoopState {
  if (allTickets(facts).some((t) => !itemDone(t))) return "open-tickets";
  if (acceptedForArchival(facts)) return "accepted-for-archival";
  return "ready-for-review";
}

/**
 * The reason codes behind the state, in the style of phaseHolds: empty at the
 * accepted stop, one code naming what keeps the loop working otherwise.
 */
export function loopStateHolds(facts: EffortFacts): LoopHold[] {
  const state = loopStateOf(facts);
  if (state === "accepted-for-archival") return [];
  if (state === "open-tickets") return ["tickets-unfinished"];
  return gatingReviews(facts).length === 0
    ? ["no-review"]
    : ["not-accepted-for-archival"];
}

// ─── Facts with review bodies ────────────────────────────────────────────────

/** A review artifact with its markdown body, when the scan supplied the document. */
export interface LoopReview extends Artifact {
  body?: string;
}

/** EffortFacts with the review bodies the budget count reads. */
export interface LoopFacts extends EffortFacts {
  reviews: LoopReview[];
}

interface HitWithDoc {
  path: string;
  doc?: { body?: string };
}

/**
 * The effort facts for the loop: the phase-state facts plus the review
 * artifacts' bodies. The caller hands over the scan index; no file is read.
 */
export function loopFacts(
  index: EffortFactsSource,
  dir: string,
  archived = false,
): LoopFacts {
  const facts = effortFacts(index, dir, archived);
  const hits = index.hits as ReadonlyArray<HitWithDoc>;
  const bodies = new Map<string, string>();
  for (const hit of hits) {
    if (typeof hit.doc?.body === "string") bodies.set(hit.path, hit.doc.body);
  }
  return {
    ...facts,
    reviews: facts.reviews.map((r) => ({
      ...r,
      ...(r.path !== undefined && bodies.has(r.path)
        ? { body: bodies.get(r.path) }
        : {}),
    })),
  };
}

/** The scan index shape loopFacts reads: EffortFactsSource with optional document bodies. */
export interface EffortFactsSource {
  hits: ReadonlyArray<{ path: string; art: Artifact }>;
  anomalies: EffortFacts["graph"]["anomalies"];
}

// ─── The mechanical preflight ─────────────────────────────────────────────────

/** The tree snapshot the preflight reads: the scan index plus the state file's schema version. */
export interface LoopRoot {
  index: EffortFactsSource;
  /** docs/tasks/state.yaml's schema_version, or null when absent or unreadable. */
  schemaVersion: number | null;
}

/** One tree snapshot for the preflight: the scan index and the state schema version. */
export function loopRoot(
  index: EffortFactsSource,
  schemaVersion: number | null,
): LoopRoot {
  return { index, schemaVersion };
}

/** The mechanical preconditions, as reason codes in the style of phaseHolds. */
export type PreflightHold =
  | "tree-not-schema-5"
  | "effort-not-live"
  | "no-architecture"
  | "architecture-unstable"
  | "ticket-missing"
  | "ticket-done"
  | "ticket-blocked"
  | "ticket-not-ready"
  | "ticket-human-owned"
  | "subtype-mismatch";

const VALID_TICKET_SUBTYPES = ["feature", "bug"];

const DOCS_TASKS = "docs/tasks/";

/** The slice of a path up to the end of the `docs/tasks/<rest>` segments, or null. */
function dirUnderTasks(path: string, restPrefixes: string[]): string | null {
  const norm = path.replace(/\\/g, "/");
  const at = norm.indexOf(DOCS_TASKS);
  if (at === -1) return null;
  const before = at === 0 ? "" : norm[at - 1];
  if (before !== "" && before !== "/") return null;
  const rest = norm.slice(at + DOCS_TASKS.length);
  for (const prefix of restPrefixes) {
    if (rest.startsWith(`${prefix}/`)) {
      const end = at + DOCS_TASKS.length + prefix.length;
      return path.slice(0, end);
    }
  }
  return null;
}

/** The live directory of `effort` in the index, or null when no live artifact sits there. */
function liveDirOf(index: EffortFactsSource, effort: string): string | null {
  if (effort === "archive" || effort === "maps") return null;
  for (const hit of index.hits) {
    const dir = dirUnderTasks(hit.path, [effort]);
    if (dir !== null) return dir;
  }
  return null;
}

/** The archived directory of `effort`, when only an archived copy exists. */
function archivedDirOf(
  index: EffortFactsSource,
  effort: string,
): string | null {
  for (const hit of index.hits) {
    const dir = dirUnderTasks(hit.path, [`archive/${effort}`]);
    if (dir !== null) return dir;
  }
  return null;
}

/**
 * The mechanical preflight: a schema-5 tree, a live effort, an architecture
 * document present and stable unless the effort is bug-only, and, when a
 * ticket is named, a ticket that exists, is unfinished, unblocked, runnable
 * (ready, or in-progress for resume), not human-owned, and a feature or bug.
 * Empty means every precondition held.
 */
export function preflightHolds(
  root: LoopRoot,
  effort: string,
  ticket?: string,
): PreflightHold[] {
  const holds: PreflightHold[] = [];
  if (root.schemaVersion !== 5) holds.push("tree-not-schema-5");

  let facts: LoopFacts | null = null;
  const liveDir = liveDirOf(root.index, effort);
  if (liveDir !== null) {
    facts = loopFacts(root.index, liveDir, false);
  } else {
    holds.push("effort-not-live");
    // An archived copy still carries checks that need no live effort.
    const archivedDir = archivedDirOf(root.index, effort);
    if (archivedDir !== null) facts = loopFacts(root.index, archivedDir, true);
  }
  if (facts === null) return holds;

  if (!bugOnly(facts)) {
    const arch = facts.architecture;
    // Schema 5 requires the architecture.md leaf; the legacy arch-spec.md is not a loop input.
    if (arch === null || arch.type !== "architecture") {
      holds.push("no-architecture");
    } else if (!isStable(arch)) {
      holds.push("architecture-unstable");
    }
  }

  if (ticket !== undefined && ticket !== "") {
    const tickets = allTickets(facts);
    const target = tickets.find((t) => t.slug === ticket);
    if (target === undefined) {
      holds.push("ticket-missing");
      return holds;
    }
    if (itemDone(target)) holds.push("ticket-done");

    const done = new Set(tickets.filter(itemDone).map((t) => t.slug));
    const known = new Set(tickets.map((t) => t.slug));
    const blockedByUnfinished = target.blocked_by.some(
      (b) => known.has(b) && !done.has(b),
    );
    if (target.workflow_state === "blocked" || blockedByUnfinished)
      holds.push("ticket-blocked");
    if (
      !itemDone(target) &&
      target.workflow_state !== "blocked" &&
      !blockedByUnfinished &&
      target.workflow_state !== "ready" &&
      target.workflow_state !== "in-progress"
    ) {
      holds.push("ticket-not-ready");
    }
    if (target.mode === "human") holds.push("ticket-human-owned");
    if (
      target.subtype === null ||
      !VALID_TICKET_SUBTYPES.includes(target.subtype)
    ) {
      holds.push("subtype-mismatch");
    }
  }

  return holds;
}

// ─── The next eligible ticket ─────────────────────────────────────────────────

/**
 * The dependency levels over the effort's tickets, lowest first, every ticket
 * of the graph included (done ones too): the one traversal both the next-ticket
 * selection and the level-close reconcile read. Not `effortLevels` in
 * `graph.ts`, which levels only unfinished items for the graph tools: the loop
 * needs done members to keep occupying their level so the barrier holds.
 */
export function ticketLevels(facts: EffortFacts): string[][] {
  return levelsOf(facts.graph.tickets);
}

/**
 * The level `ticket` belongs to, when every ticket of that level is done:
 * the level-close boundary. Null while the level still has unfinished tickets
 * or the ticket sits in no level.
 */
export function closedLevelOf(
  facts: EffortFacts,
  ticket: string,
): { index: number; tickets: string[] } | null {
  const levels = ticketLevels(facts);
  const index = levels.findIndex((level) => level.includes(ticket));
  if (index === -1) return null;
  const members = levels[index]!;
  const done = new Set(
    allTickets(facts)
      .filter(itemDone)
      .map((t) => t.slug),
  );
  if (!members.every((slug) => done.has(slug))) return null;
  return { index, tickets: [...members] };
}

/**
 * The first ready ticket in dependency-level order, with the level barrier
 * applied: level N+1 is not eligible until every ticket in level N is done.
 * Returns null when no ticket in the lowest unfinished level is eligible.
 *
 * Levels are computed over every ticket of the graph, done ones included (see
 * `ticketLevels`; not `effortLevels` in `graph.ts`, which levels only the
 * unfinished set), so a finished blocker does not promote a level-1 ticket
 * past an unfinished level-0 sibling. An in-progress ticket in the level is
 * resumed before a ready one.
 */
export function nextTicket(facts: EffortFacts): Artifact | null {
  const tickets = facts.graph.tickets;
  if (tickets.length === 0) return null;
  const levels = ticketLevels(facts);
  const bySlug = new Map(tickets.map((t) => [t.slug, t]));
  const allTicketsOfEffort = allTickets(facts);
  const done = new Set(allTicketsOfEffort.filter(itemDone).map((t) => t.slug));
  const known = new Set(allTicketsOfEffort.map((t) => t.slug));

  for (const level of levels) {
    const members = level
      .map((slug) => bySlug.get(slug))
      .filter((t): t is Artifact => t !== undefined);
    if (members.length === 0) continue;
    if (members.every(itemDone)) continue;
    // The level barrier: an unfinished lower level stops the walk here.
    const eligible = members.filter((t) => {
      if (itemDone(t)) return false;
      if (t.workflow_state !== "ready" && t.workflow_state !== "in-progress")
        return false;
      return t.blocked_by.every((b) => !known.has(b) || done.has(b));
    });
    if (eligible.length === 0) return null;
    return (
      eligible.find((t) => t.workflow_state === "in-progress") ??
      eligible[0] ??
      null
    );
  }
  return null;
}

// ─── The budget count ─────────────────────────────────────────────────────────

const TICKET_TARGET = /:\s*ticket\s+`([^`]+)`/;

/** The ticket slugs a review's disposition record names, from its body and frontmatter. */
function reviewTicketTargets(review: LoopReview): Set<string> {
  const targets = new Set<string>();
  const body = review.body ?? "";
  if (body !== "") {
    // The writer's disposition record is the `## Dispositions` section; a
    // body without headings still gets the line scan.
    const section =
      body.indexOf("## Dispositions") !== -1
        ? body.slice(body.indexOf("## Dispositions"))
        : body;
    for (const line of section.split(/\r?\n/)) {
      if (!/^\s*[-*]\s+/.test(line)) continue;
      const match = TICKET_TARGET.exec(line);
      if (match !== null) targets.add(match[1]!.trim());
    }
  }
  // Tolerate a machine-readable findings list if a caller supplies one.
  const rawFindings = review.data.findings;
  if (Array.isArray(rawFindings)) {
    for (const entry of rawFindings) {
      const e = (entry ?? {}) as Record<string, unknown>;
      if (
        e.disposition === "ticket" &&
        typeof e.target === "string" &&
        e.target.trim() !== ""
      ) {
        targets.add(e.target.trim());
      }
    }
  }
  return targets;
}

/**
 * The count the ticket budget compares against: the tickets the review loop
 * created, not the effort's original pre-review tickets. A ticket the loop
 * created carries `review_created: true`, which counts it from the round it is
 * created, before any review artifact exists. For trees from before that mark,
 * the first finalize review's disposition targets name the tickets the review
 * created, so those count too.
 */
export function ticketsCreatedAfterFirstReview(facts: EffortFacts): number {
  const first = gatingReviews(facts)[0];
  const targets =
    first === undefined
      ? new Set<string>()
      : reviewTicketTargets(first as LoopReview);
  return allTickets(facts).filter(
    (t) => t.data.review_created === true || targets.has(t.slug),
  ).length;
}
