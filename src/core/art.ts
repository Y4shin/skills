/**
 * Artifact model: represents the OKF artifacts in the docs/tasks/ tree.
 *
 * Pure data, no file I/O. The extension manages reading/writing files.
 *
 * Two frontmatter shapes are read:
 * - v4: OKF `type` (the artifact kind) plus `subtype` (the workflow category).
 * - v3: `kind` (the artifact kind) plus `type` (the workflow category).
 * Schema 5 is an additive delta on top: the `architecture` and `review`
 * effort-root types, the `ready_for_spec` and `origin_effort` map fields, and
 * the `## Non-goals` / `## Non-negotiable facts` map section names. The
 * producers write v5; the legacy `arch spec` / `arch-spec.md` pair stays
 * readable as a v4 shape, and v3 is recognized and mapped, never written.
 */

import type { FrontmatterData } from "./frontmatter.js";

/** The OKF type values this workflow knows. Unknown values are tolerated. */
export const KNOWN_TYPES = [
  "task",
  "ticket",
  "map",
  "spec",
  "findings",
  "changelog",
  "out-of-scope note",
  "deviation report",
  "arch spec",
  "architecture",
  "review",
] as const;
export type KnownType = (typeof KNOWN_TYPES)[number];

/** Workflow category: task subtypes, then ticket subtypes. */
export const TASK_SUBTYPES = [
  "research",
  "prototype",
  "grilling",
  "manual",
] as const;
export const TICKET_SUBTYPES = ["feature", "bug"] as const;

export type OkfStatus = "draft" | "stable" | "deprecated";
export type WorkflowStateValue =
  "todo" | "ready" | "in-progress" | "blocked" | "done";

export type ArtifactShape = "v3" | "v4";

export interface Artifact {
  /** OKF type. v4 `type:`, or v3 `kind:` mapped. */
  type: string;
  /** Workflow category. v4 `subtype:`, or v3 `type:` mapped. */
  subtype: string | null;
  /** OKF status; absent means stable. */
  status: string | null;
  /** Companion workflow field; absent on spec/map/aux. */
  workflow_state: string | null;
  /** v4: the directory name. v3: the `slug:` field. */
  slug: string;
  title: string | null;
  /** "human" or absent. */
  mode: string | null;
  /** Tickets only; absent means "m". */
  size: string | null;
  /** Kind-scoped, effort-scoped. */
  blocked_by: string[];
  /**
   * Map only (schema 5): the spec gate flag Wayfinder's reconcile sets last.
   * Absent reads as false, and an explicit false is allowed: the two are
   * treated identically by every consumer. Only the boolean true reads true.
   */
  ready_for_spec: boolean;
  /**
   * Map only (schema 5): the effort this one spun out of, set on a follow-up
   * effort's map. A field on the child, never a graph edge.
   */
  origin_effort: string | null;
  /** Which frontmatter shape was read. */
  shape: ArtifactShape;
  /**
   * The artifact's file path, when the caller knows it. Set by the resolver
   * so location-based anomaly checks can run across a scanned set.
   */
  path?: string;
  /** The raw frontmatter, untouched. */
  data: FrontmatterData;
}

/** A dependency-graph node used by maps and the Wayfinder workflow. */
export interface WorkItemInfo {
  slug: string;
  status: string | null;
  type: string | null;
  size: string | null;
  blocked_by: string[];
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}

/**
 * Parse an Artifact from frontmatter data.
 *
 * `dirName` supplies the slug when the frontmatter carries none (the v4
 * Concept-ID convention: the directory name is the slug).
 *
 * A non-empty type (v4 `type`, or v3 `kind`) is required: a file with
 * neither is not an artifact. An unknown type value is tolerated (OKF
 * requires consumers to tolerate unknown values).
 */
export function fromFrontmatter(
  data: FrontmatterData,
  dirName?: string,
): Artifact {
  const v3Kind = str(data.kind);
  const shape: ArtifactShape = v3Kind !== null ? "v3" : "v4";

  const type = v3Kind ?? str(data.type);
  if (type === null) {
    throw new Error(
      "missing 'type' in frontmatter: an artifact needs a non-empty OKF type (v4 'type' or v3 'kind')",
    );
  }

  // v4 `subtype` and v3 `type` are the same field under two names. A v3 file
  // with a `type` equal to its `kind` (a bare `kind: task, type: task`) has no
  // workflow category, so treat that as absent. In v4 the field is read
  // verbatim, since `subtype` is its own key there.
  const subtype = shape === "v4" ? str(data.subtype) : str(data.type);
  const effectiveSubtype = shape === "v3" && subtype === type ? null : subtype;

  return {
    type,
    subtype: effectiveSubtype,
    status: str(data.status),
    workflow_state: str(data.workflow_state),
    slug: str(data.slug) ?? dirName ?? "",
    title: str(data.title),
    mode: str(data.mode),
    size: str(data.size),
    blocked_by: strList(data.blocked_by),
    ready_for_spec: data.ready_for_spec === true,
    origin_effort: str(data.origin_effort),
    shape,
    data,
  };
}

/**
 * Check an OKF status against its companion workflow_state.
 *
 * Returns null when the pair is valid, else a human-readable reason.
 * An absent status means stable (OKF omitted-implies-stable). An absent
 * workflow_state has no combination to check.
 */
export function validateCombination(
  status: string | null,
  workflow_state: string | null,
): string | null {
  if (status === null || workflow_state === null) return null;
  if (status === "draft" && workflow_state !== "todo") {
    return `status 'draft' pairs only with workflow_state 'todo', not '${workflow_state}'`;
  }
  if (status === "deprecated" && workflow_state !== "done") {
    return `status 'deprecated' pairs only with workflow_state 'done', not '${workflow_state}'`;
  }
  return null;
}

export interface Anomaly {
  kind:
    | "invalid-combination"
    | "missing-type"
    | "orphan"
    | "missing-blocked-by-target";
  /** Slug, or path when the slug is unknown. */
  artifact: string;
  /** One sentence, actionable. */
  detail: string;
}

/** Shape checks that need only one artifact. */
export function validateArtifact(art: Artifact): Anomaly[] {
  const anomalies: Anomaly[] = [];
  const label = art.slug || art.path || "(unknown)";

  if (art.type.trim() === "") {
    anomalies.push({
      kind: "missing-type",
      artifact: label,
      detail: `artifact '${label}' has no non-empty OKF type`,
    });
  }

  const reason = validateCombination(art.status, art.workflow_state);
  if (reason !== null) {
    anomalies.push({
      kind: "invalid-combination",
      artifact: label,
      detail: `artifact '${label}' has an invalid status/workflow_state pair: ${reason}`,
    });
  }

  return anomalies;
}

// ─── Location-derived checks ──────────────────────────────────────────────────

/** Split a path into its non-empty segments. */
function pathParts(path: string): string[] {
  return path.split(/[\\/]/).filter((p) => p !== "");
}

/** The final path segment (the filename). */
function basenameOf(path: string): string {
  return pathParts(path).pop() ?? "";
}

/**
 * The effort directory an artifact path belongs to, or null.
 *
 * Shape-aware, so two artifacts are siblings only when they really share an
 * effort:
 * - v4 effort-grouped: `docs/tasks/<effort>/...` -> `<effort>`.
 * - v3 archived: `docs/tasks/archive/<effort>/...` -> `archive/<effort>`, so
 *   archived efforts stay distinct instead of collapsing into one bucket.
 * - v3 maps subtree: `docs/tasks/maps/<map>/...` -> `maps/<map>`, so each map
 *   is its own scope instead of collapsing into one bucket.
 * - v3 flat task: `docs/tasks/<task>/...` -> `<task>` (its own effort).
 */
export function effortDirOf(path: string): string | null {
  const parts = pathParts(path);
  let marker = -1;
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === "docs" && parts[i + 1] === "tasks") {
      marker = i + 1;
      break;
    }
  }
  if (marker === -1) marker = parts.indexOf("tasks");
  if (marker === -1) return null;

  const first = parts[marker + 1];
  if (first === undefined) return null;

  if (first === "archive") {
    const archived = parts[marker + 2];
    return archived === undefined ? "archive" : `archive/${archived}`;
  }
  if (first === "maps") {
    const map = parts[marker + 2];
    return map === undefined ? "maps" : `maps/${map}`;
  }
  return first;
}

/**
 * The filename each artifact type lives in, in directory-selector preference
 * order. This is the single source of the type-to-filename mapping: the
 * model's location check and the resolver's directory/priority logic all
 * derive from it, so the layout cannot drift between them.
 *
 * `task.md` is deliberately absent: it is both the v3 flat-task filename and
 * the v4 decision-task filename, so on its own it implies no type.
 *
 * `architecture.md` and `review.md` are the schema-5 effort-root documents;
 * `arch-spec.md` stays as the legacy shape the reader keeps tolerating.
 */
export const TYPE_LEAVES: readonly (readonly [type: string, file: string])[] = [
  ["map", "map.md"],
  ["ticket", "ticket.md"],
  ["task", "task.md"],
  ["spec", "spec.md"],
  ["arch spec", "arch-spec.md"],
  ["architecture", "architecture.md"],
  ["review", "review.md"],
];

/** Type to filename, derived from TYPE_LEAVES. */
export const TYPE_LEAF: Record<string, string> =
  Object.fromEntries(TYPE_LEAVES);

/**
 * The type a filename implies, or null when the filename is type-neutral.
 *
 * `task.md` is neutral in the v3 shape (its only artifact filename) but in the
 * v4 effort-grouped layout it sits under `tasks/`, where it does imply `task`.
 * The path is consulted so the v4 case is caught without flagging every v3
 * task as an orphan.
 */
function typeForFilename(file: string, path: string): string | null {
  if (file === "task.md") {
    return isV4TaskPath(path) ? "task" : null;
  }
  for (const [type, name] of TYPE_LEAVES) {
    if (file === name) return type;
  }
  return null;
}

/**
 * True for the v4 `docs/tasks/<effort>/tasks/<task>/task.md` shape. Anchored
 * on the `docs/tasks` pair and then requiring `tasks` as the segment directly
 * after the effort, so a task directory that happens to be named `tasks` does
 * not confuse the check.
 */
function isV4TaskPath(path: string): boolean {
  const parts = pathParts(path);
  let marker = -1;
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === "docs" && parts[i + 1] === "tasks") {
      marker = i + 1;
      break;
    }
  }
  if (marker === -1) return false;
  // docs/tasks/<effort>/tasks/<task-dir>/task.md
  return parts[marker + 2] === "tasks" && parts.length >= marker + 5;
}

/**
 * The effort scope an artifact belongs to, as a comparable key.
 *
 * The two shapes group differently, so the key is shape-aware:
 * - v3: the frontmatter `map:` field is the grouping (v3 flat task dirs each
 *   carry `map: <effort>`), so siblings share a map. Falling back to the
 *   directory keeps a map-less v3 artifact scoped to itself.
 * - v4: placement is the grouping (the `map:` field is dropped), so the key is
 *   the effort directory from the path.
 * - maps are their own scope in every shape: a map's `blocked_by` carries
 *   feature-to-feature edges, so its targets are other efforts' maps by
 *   design. Scoping maps to their own effort would flag every real edge.
 *
 * The prefixes keep the namespaces from colliding.
 */
export function effortKeyOf(art: Artifact): string {
  if (art.type === "map") return "maps:";
  if (art.shape === "v3") {
    const m = art.data.map;
    if (typeof m === "string" && m !== "") return `map:${m}`;
  }
  const effort = art.path ? effortDirOf(art.path) : null;
  return effort === null ? "" : `dir:${effort}`;
}

// ─── Map body sections ─────────────────────────────────────────────────────

/**
 * The map body sections schema 5 knows, by their canonical heading names:
 * the non-goals (which absorbs the v4 `## Out of scope`) and the
 * non-negotiable facts, whose first line is the bolded effort-level success
 * test. Body sections, never frontmatter.
 */
export const MAP_SECTION_NON_GOALS = "Non-goals";
export const MAP_SECTION_NON_NEGOTIABLE_FACTS = "Non-negotiable facts";

/** The legacy heading each canonical map section name answers to. */
const MAP_SECTION_ALIASES: Record<string, string> = {
  "Out of scope": MAP_SECTION_NON_GOALS,
};

/**
 * The map's heading resolution: the v4 `## Out of scope` answers to Non-goals.
 * Only the map carries that alias; every other document reads its own
 * headings literally, so a specification or architecture `## Out of scope`
 * stays its own section.
 */
function canonicalMapSectionName(name: string): string {
  const trimmed = name.trim();
  return MAP_SECTION_ALIASES[trimmed] ?? trimmed;
}

/**
 * Read one `##` section out of a map body.
 *
 * Returns the section's content lines, with blank margins trimmed so an
 * empty placeholder reads as `[]` and a non-empty check is a length check;
 * `null` when the section is absent. A section runs to the next `##`
 * heading, so `###` sub-headings stay inside it. Heading names resolve
 * through the map's legacy aliases in both directions, so `## Out of scope`
 * reads as Non-goals and either name finds either heading; when both headings
 * appear, the first wins.
 */
export function readMapSection(body: string, name: string): string[] | null {
  const wanted = canonicalMapSectionName(name);
  let collecting = false;
  const lines: string[] = [];
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading !== null) {
      if (collecting) break;
      if (canonicalMapSectionName(heading[1]) === wanted) collecting = true;
      continue;
    }
    if (collecting) lines.push(line);
  }
  if (!collecting) return null;
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  return lines;
}

/**
 * Write one `##` section into a body: the one section-writing seam both
 * exported writers stand on, differing only in how a heading name resolves.
 * The section to replace is found by canonical name (first match wins,
 * running to the next `##` heading), and its content lines are replaced; the
 * existing heading text is preserved, because renames belong to the
 * migration. A section the body does not carry yet is appended after a blank
 * margin under its canonical name. Empty content seeds an empty placeholder,
 * which reads as `[]` through `readMapSection`.
 */
function writeBodySection(
  body: string,
  name: string,
  content: string,
  resolve: (name: string) => string,
): string {
  const wanted = resolve(name);
  const lines = body.split("\n");
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const heading = /^##\s+(.+?)\s*$/.exec(lines[i]);
    if (heading === null) continue;
    if (start >= 0) {
      end = i;
      break;
    }
    if (resolve(heading[1]) === wanted) start = i;
  }
  const contentLines = content
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
    .split("\n");
  if (start === -1) {
    const trimmed = [...lines];
    while (trimmed.length > 0 && trimmed[trimmed.length - 1] === "")
      trimmed.pop();
    return [...trimmed, "", `## ${wanted}`, "", ...contentLines, ""].join("\n");
  }
  const out = [...lines.slice(0, start + 1), "", ...contentLines];
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  const after = lines.slice(end);
  if (after.length > 0) out.push("", ...after);
  else out.push("");
  return out.join("\n");
}

/**
 * Write one `##` section into a body whose heading names are taken literally:
 * the writer behind the architecture and specification section writes. The
 * map's v4 `## Out of scope` alias does not apply here, so a document's own
 * `## Out of scope` is replaced in place rather than answered with a second
 * `## Non-goals`.
 */
export function writeSection(
  body: string,
  name: string,
  content: string,
): string {
  return writeBodySection(body, name.trim(), content, (n) => n.trim());
}

/**
 * Write one `##` section into a map body: the writer side of the section
 * seam `readMapSection` reads, with the map's legacy heading aliases resolved
 * in both directions.
 */
export function writeMapSection(
  body: string,
  name: string,
  content: string,
): string {
  return writeBodySection(body, name, content, canonicalMapSectionName);
}

// ─── Whole-set checks ─────────────────────────────────────────────────────

/**
 * Compute the anomalies that need the whole scanned set: orphaned artifacts
 * (type disagrees with location) and blocked_by targets no artifact provides.
 */
export function findAnomalies(artifacts: Artifact[]): Anomaly[] {
  const anomalies: Anomaly[] = [];
  for (const art of artifacts) anomalies.push(...validateArtifact(art));

  // Effort directories that provide a map or a spec.
  const effortsWithAnchor = new Set<string>();
  for (const art of artifacts) {
    if (!art.path) continue;
    const effort = effortDirOf(art.path);
    if (effort === null) continue;
    const file = basenameOf(art.path);
    if (file === "map.md" || file === "spec.md") effortsWithAnchor.add(effort);
  }

  for (const art of artifacts) {
    if (!art.path) continue;
    const label = art.slug || art.path;
    const file = basenameOf(art.path);
    const implied = typeForFilename(file, art.path);
    if (implied !== null && implied !== art.type) {
      anomalies.push({
        kind: "orphan",
        artifact: label,
        detail: `artifact '${label}' is in '${file}' but declares type '${art.type}', not '${implied}'`,
      });
      continue;
    }
    if (art.type === "task" || art.type === "ticket") {
      const effort = effortDirOf(art.path);
      // Only the v4 effort-grouped layout requires an anchor. A v3 flat task
      // directory is its own effort and carries no map or spec by design, so
      // checking it there would flag every live v3 task.
      if (
        art.shape === "v4" &&
        effort !== null &&
        !effortsWithAnchor.has(effort)
      ) {
        anomalies.push({
          kind: "orphan",
          artifact: label,
          detail: `artifact '${label}' sits in effort '${effort}', which has neither a map nor a spec`,
        });
      }
    }
  }

  // blocked_by targets, scoped to the referring artifact's effort.
  const provided = new Map<string, Set<string>>();
  for (const art of artifacts) {
    const key = effortKeyOf(art);
    if (!provided.has(key)) provided.set(key, new Set());
    provided.get(key)!.add(art.slug);
  }
  for (const art of artifacts) {
    const key = effortKeyOf(art);
    const available = provided.get(key) ?? new Set<string>();
    for (const target of art.blocked_by) {
      if (!available.has(target)) {
        const label = art.slug || art.path || "(unknown)";
        anomalies.push({
          kind: "missing-blocked-by-target",
          artifact: label,
          detail: `artifact '${label}' is blocked by '${target}', which no artifact in the same effort provides`,
        });
      }
    }
  }

  return anomalies;
}

/** Extract dependency levels from a list of graph nodes using BFS. */
export function dependencyLevels(items: WorkItemInfo[]): string[][] {
  const bySlug = new Map(items.map((s) => [s.slug, s]));
  const slugSet = new Set(items.map((s) => s.slug));

  // Remaining items to assign
  const remaining = new Set(items.map((s) => s.slug));
  const levels: string[][] = [];

  while (remaining.size > 0) {
    const level: string[] = [];

    for (const slug of remaining) {
      const s = bySlug.get(slug)!;
      // An item is ready if all its blockers are either not in the set
      // (already assigned to a previous level) or don't exist
      const blockers = s.blocked_by.filter((b) => slugSet.has(b));
      const ready = blockers.every((b) => !remaining.has(b));
      if (ready) level.push(slug);
    }

    if (level.length === 0) {
      // Circular dependency or orphaned blockers: assign the remaining
      // ones anyway so the process doesn't deadlock
      for (const slug of remaining) level.push(slug);
    }

    for (const slug of level) remaining.delete(slug);
    levels.push(level);
  }

  return levels;
}
