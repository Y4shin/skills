/**
 * The architecture description model: read and write the root index, the
 * recursive unit tree, authored front matter, and the fixed prose sections.
 *
 * The file format is canonical: fixed section order, stable key order, and the
 * unit form (directory with index.md, or plain file) chosen by whether the unit
 * has children. A description written by `writeArchitecture` reads back through
 * `readArchitecture` as the same model, and writes back byte for byte.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { dump, parse } from "../core/frontmatter.js";

// ─── Model types ──────────────────────────────────────────────────────────────

/** A form-tagged source selector. The form names the identifier kind. */
export interface Selector {
  form: string;
  value: string;
}

/** An authored relationship declaration on a unit. */
export interface DeclaredRelationship {
  target: string;
  kind: string;
  label: string;
  note?: string;
}

/** The authored external package allow and forbid lists of a unit. */
export interface ExternalRules {
  allow: string[];
  forbid: string[];
}

/** A knowingly permitted violation: the target, the rule it breaks, and why. */
export interface ExceptionEntry {
  target: string;
  rule: string;
  reason: string;
}

export type UndeclaredEdgeStatus = "open" | "accepted" | "rejected";

/** An observed edge nobody declared, with its review status and reason. */
export interface UndeclaredEdge {
  target: string;
  status: UndeclaredEdgeStatus | string;
  reason: string;
}

/** The prose recheck record: open, or cleared with how and the source basis. */
export interface ProseRecheck {
  status: string;
  how?: string;
  source_basis?: string;
  [key: string]: unknown;
}

/** A `does not own` entry: what this unit does not own and which unit does. */
export interface DoesNotOwnEntry {
  what: string;
  unit: string;
}

/** The prose body of one declared relationship's section. */
export interface RelationshipProse {
  target: string;
  kind: string;
  heading: string;
  body: string;
}

/** The authored and generated sections of one unit body. */
export interface UnitSections {
  responsibility: string;
  boundary: string;
  rationale: string;
  owns: string[];
  doesNotOwn: DoesNotOwnEntry[];
  provides: string[];
  relationships: RelationshipProse[];
  observed: string[];
  diagram?: string;
}

/** One architectural unit, keyed in the architecture by fully qualified name. */
export interface ArchitectureUnit {
  /** The free-form slug: the directory or file name. */
  id: string;
  /** The fully qualified name built from the root down. */
  name: string;
  parent: string;
  /** Absolute path of the markdown file that describes this unit, set on read. */
  path?: string;
  selectors: Selector[];
  declaredRelationships: DeclaredRelationship[];
  intendedApi: string[];
  externalRules: ExternalRules;
  exceptions: ExceptionEntry[];
  undeclaredEdges: UndeclaredEdge[];
  proseBasis?: string;
  proseRecheck?: ProseRecheck;
  sections: UnitSections;
  /** Unknown extra front matter keys, preserved in order for a clean round trip. */
  extra?: Record<string, unknown>;
  /** Section headings that appeared more than once, for validation. */
  duplicateHeadings?: string[];
}

/** A whole architecture description: root index plus the unit tree. */
export interface Architecture {
  rootDir: string;
  describedCommit: string;
  /** The full root index front matter, preserving tool-derived fields. */
  rootData?: Record<string, unknown>;
  overview?: string;
  /** The legend block between the fixed comment markers, when present. */
  legend?: string;
  /** The root index Diagram section body, when present. */
  diagram?: string;
  /** The root index Units section body, when present. */
  unitList?: string;
  /** Units keyed by fully qualified name built from the root down. */
  units: Record<string, ArchitectureUnit>;
  /** Root index section headings that appeared more than once. */
  duplicateHeadings?: string[];
}

/** A source element to resolve ownership for. A bare string is a path. */
export interface SourceElement {
  form?: string;
  value: string;
}

/** The result of resolving ownership for one source element. */
export interface OwnershipResolution {
  owner?: string;
  selector?: Selector;
  tied: string[];
  matches: Array<{ unit: string; selector: Selector; rank: SelectorRank }>;
}

export interface SelectorRank {
  kind: number;
  length: number;
}

// ─── Section parsing and rendering ────────────────────────────────────────────

interface ParsedSection {
  heading: string;
  body: string;
}

const LEGEND_START = "<!-- arch-diagram-legend:start -->";
const LEGEND_END = "<!-- arch-diagram-legend:end -->";

/**
 * Strip the trailing run of review-badge spans from one line. The one badge
 * grammar, shared by the reader that ignores review-aid marks and the
 * promotion strip pass that removes them.
 */
export function stripTrailingReviewBadges(text: string): string {
  return text.replace(/(\s*<span\b[^>]*>[\s\S]*?<\/span>)+\s*$/i, "");
}

function stripReviewBadges(text: string): string {
  return stripTrailingReviewBadges(
    text.replace(/<mark\b[^>]*>/gi, "").replace(/<\/mark>/gi, ""),
  ).trim();
}

function cleanHeading(raw: string): string {
  return stripReviewBadges(raw.trim());
}

function stripReviewNoteBlocks(body: string): string {
  return body.replace(
    /<div\b[^>]*data-arch-note=[^>]*>[\s\S]*?<\/div>\s*/gi,
    "",
  );
}

function cleanBodyLines(body: string): string {
  const cleaned = stripReviewNoteBlocks(body)
    .replace(/<mark\b[^>]*>/gi, "")
    .replace(/<\/mark>/gi, "")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n");
  return cleaned.replace(/^\n+/, "").replace(/\n+$/, "");
}

function parseSections(body: string): {
  sections: ParsedSection[];
  duplicates: string[];
} {
  const lines = body.split("\n");
  const sections: ParsedSection[] = [];
  const seen = new Set<string>();
  const duplicates: string[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  const push = (): void => {
    if (current === null) return;
    sections.push({
      heading: current.heading,
      body: cleanBodyLines(current.lines.join("\n")),
    });
    current = null;
  };
  for (const line of lines) {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match) {
      push();
      const heading = cleanHeading(match[1]);
      if (seen.has(heading) && !duplicates.includes(heading)) {
        duplicates.push(heading);
      }
      seen.add(heading);
      current = { heading, lines: [] };
    } else if (current !== null) {
      current.lines.push(line);
    }
  }
  push();
  return { sections, duplicates };
}

function parseBullets(body: string): string[] {
  const items: string[] = [];
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (line === "") continue;
    if (/^<div\b[^>]*data-arch-note/i.test(line)) continue;
    const cleaned = stripReviewBadges(line);
    const bullet = /^[-*]\s+(.*)$/.exec(cleaned);
    if (bullet) {
      items.push(bullet[1].replace(/^±\s*/, "").trim());
    }
  }
  if (items.length === 0 && body.trim() !== "") {
    items.push(stripReviewBadges(body.trim()).replace(/^±\s*/, ""));
  }
  return items;
}

function parseDoesNotOwnBody(body: string): DoesNotOwnEntry[] {
  return parseBullets(body).map((item) => {
    const match = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(item);
    if (!match) return { what: item.trim(), unit: "" };
    return { what: match[1].trim(), unit: match[2].trim() };
  });
}

function formatDoesNotOwn(entry: DoesNotOwnEntry): string {
  return entry.unit === "" ? entry.what : `${entry.what} (${entry.unit})`;
}

function parseObservedBody(body: string): string[] {
  const cleanedBody = stripReviewNoteBlocks(body);
  const items: string[] = [];
  for (const rawLine of cleanedBody.split("\n")) {
    const line = rawLine.trim();
    if (line === "") continue;
    if (/^<div\b[^>]*data-arch-note/i.test(line)) continue;
    let text = stripReviewBadges(line);
    const bullet = /^[-*]\s+(.*)$/.exec(text);
    if (bullet) text = bullet[1];
    text = text.replace(/^±\s*/, "").trim();
    if (text !== "") items.push(text);
  }
  return items;
}

function parseRelationshipHeading(
  heading: string,
): { target: string; kind: string } | undefined {
  const match = /^Relationship:\s*(.+?)\s*\(([^()]*)\)\s*$/.exec(heading);
  if (!match) return undefined;
  return { target: match[1].trim(), kind: match[2].trim() };
}

function extractLegend(overviewBody: string): {
  overview: string;
  legend?: string;
} {
  const start = overviewBody.indexOf(LEGEND_START);
  if (start === -1) return { overview: overviewBody };
  const end = overviewBody.indexOf(LEGEND_END, start);
  if (end === -1) return { overview: overviewBody };
  const endAt = end + LEGEND_END.length;
  const legend = overviewBody.slice(start, endAt).trim();
  const overview =
    `${overviewBody.slice(0, start)}\n${overviewBody.slice(endAt)}`
      .replace(/\n{2,}/g, "\n\n")
      .trim();
  return { overview, legend };
}

// ─── Front matter coercion ────────────────────────────────────────────────────

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

function asSelectors(value: unknown): Selector[] {
  if (!Array.isArray(value)) return [];
  const out: Selector[] = [];
  for (const entry of value) {
    if (typeof entry === "string") {
      out.push({ form: "path", value: entry });
      continue;
    }
    if (entry === null || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.form !== "string" || typeof obj.value !== "string") continue;
    out.push({ form: obj.form, value: obj.value });
  }
  return out;
}

function asDeclaredRelationships(value: unknown): DeclaredRelationship[] {
  if (!Array.isArray(value)) return [];
  const out: DeclaredRelationship[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (typeof obj.target !== "string") continue;
    const rel: DeclaredRelationship = {
      target: obj.target,
      kind: asString(obj.kind),
      label: asString(obj.label),
    };
    if (typeof obj.note === "string") rel.note = obj.note;
    out.push(rel);
  }
  return out;
}

function asExternalRules(rules: unknown, legacy: unknown): ExternalRules {
  const source =
    rules !== null && typeof rules === "object"
      ? (rules as Record<string, unknown>)
      : legacy !== null && typeof legacy === "object"
        ? (legacy as Record<string, unknown>)
        : {};
  return {
    allow: asStringArray(source.allow),
    forbid: asStringArray(source.forbid),
  };
}

function asExceptions(value: unknown): ExceptionEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ExceptionEntry[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    out.push({
      target: asString(obj.target),
      rule: asString(obj.rule),
      reason: asString(obj.reason),
    });
  }
  return out;
}

function asUndeclaredEdges(value: unknown): UndeclaredEdge[] {
  if (!Array.isArray(value)) return [];
  const out: UndeclaredEdge[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    out.push({
      target: asString(obj.target),
      status: asString(obj.status, "open"),
      reason: asString(obj.reason),
    });
  }
  return out;
}

function asProseRecheck(value: unknown): ProseRecheck | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.status !== "string") return undefined;
  const out: ProseRecheck = { ...obj, status: obj.status } as ProseRecheck;
  if (typeof obj.how === "string") out.how = obj.how;
  if (typeof obj.source_basis === "string") out.source_basis = obj.source_basis;
  return out;
}

function orderedProseRecheck(recheck: ProseRecheck): Record<string, unknown> {
  const out: Record<string, unknown> = { status: recheck.status };
  if (recheck.how !== undefined) out.how = recheck.how;
  if (recheck.source_basis !== undefined)
    out.source_basis = recheck.source_basis;
  for (const [key, value] of Object.entries(recheck)) {
    if (key === "status" || key === "how" || key === "source_basis") continue;
    out[key] = value;
  }
  return out;
}

// ─── Reading ──────────────────────────────────────────────────────────────────

const UNIT_KNOWN_KEYS = new Set([
  "type",
  "id",
  "parent",
  "selectors",
  "declared_relationships",
  "intended_api",
  "external_rules",
  "external",
  "exceptions",
  "undeclared_edges",
  "prose_basis",
  "prose_recheck",
]);

function readUnitFile(
  path: string,
  slug: string,
  name: string,
  parent: string,
): ArchitectureUnit {
  let data: Record<string, unknown>;
  let body: string;
  try {
    const doc = parse(readFileSync(path, "utf-8"));
    data = doc.data;
    body = doc.body;
  } catch (error) {
    throw new Error(
      `unreadable front matter in ${path}: ${(error as Error).message}`,
    );
  }
  const { sections, duplicates } = parseSections(body);
  const byHeading = new Map<string, ParsedSection>();
  for (const section of sections) {
    if (!byHeading.has(section.heading))
      byHeading.set(section.heading, section);
  }
  const relationships: RelationshipProse[] = [];
  for (const section of sections) {
    const rel = parseRelationshipHeading(section.heading);
    if (rel === undefined) continue;
    relationships.push({
      target: rel.target,
      kind: rel.kind,
      heading: section.heading,
      body: section.body,
    });
  }
  const diagramSection = byHeading.get("Diagram");
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!UNIT_KNOWN_KEYS.has(key)) extra[key] = value;
  }
  const unit: ArchitectureUnit = {
    id: asString(data.id, slug),
    name,
    parent: asString(data.parent, parent),
    path,
    selectors: asSelectors(data.selectors),
    declaredRelationships: asDeclaredRelationships(data.declared_relationships),
    intendedApi: asStringArray(data.intended_api),
    externalRules: asExternalRules(data.external_rules, data.external),
    exceptions: asExceptions(data.exceptions),
    undeclaredEdges: asUndeclaredEdges(data.undeclared_edges),
    sections: {
      responsibility: byHeading.get("Responsibility")?.body ?? "",
      boundary: byHeading.get("Boundary")?.body ?? "",
      rationale: byHeading.get("Rationale")?.body ?? "",
      owns: parseBullets(byHeading.get("Owns")?.body ?? ""),
      doesNotOwn: parseDoesNotOwnBody(
        byHeading.get("Does not own")?.body ?? "",
      ),
      provides: parseBullets(byHeading.get("Provides")?.body ?? ""),
      relationships,
      observed: parseObservedBody(byHeading.get("Observed")?.body ?? ""),
      ...(diagramSection !== undefined ? { diagram: diagramSection.body } : {}),
    },
    extra,
  };
  const basis = data.prose_basis;
  if (typeof basis === "string") unit.proseBasis = basis;
  const recheck = asProseRecheck(data.prose_recheck);
  if (recheck !== undefined) unit.proseRecheck = recheck;
  if (duplicates.length > 0) unit.duplicateHeadings = duplicates;
  return unit;
}

function walkUnitDir(
  dir: string,
  parentFqn: string,
  units: Record<string, ArchitectureUnit>,
): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const index = join(path, "index.md");
      if (!existsSync(index)) continue;
      const name = parentFqn === "" ? entry.name : `${parentFqn}/${entry.name}`;
      units[name] = readUnitFile(index, entry.name, name, parentFqn);
      walkUnitDir(path, name, units);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    if (entry.name === "index.md") continue;
    const slug = entry.name.slice(0, -".md".length);
    const name = parentFqn === "" ? slug : `${parentFqn}/${slug}`;
    units[name] = readUnitFile(path, slug, name, parentFqn);
  }
}

/** Read an architecture description from `dir`. */
export function readArchitecture(dir: string): Architecture {
  const rootPath = join(dir, "index.md");
  if (!existsSync(rootPath)) {
    throw new Error(`no architecture root index at ${rootPath}`);
  }
  let data: Record<string, unknown>;
  let body: string;
  try {
    const doc = parse(readFileSync(rootPath, "utf-8"));
    data = doc.data;
    body = doc.body;
  } catch (error) {
    throw new Error(
      `unreadable front matter in ${rootPath}: ${(error as Error).message}`,
    );
  }
  const { sections, duplicates } = parseSections(body);
  const byHeading = new Map<string, ParsedSection>();
  for (const section of sections) {
    if (!byHeading.has(section.heading))
      byHeading.set(section.heading, section);
  }
  const rawOverview = byHeading.get("Overview")?.body ?? "";
  const { overview, legend } = extractLegend(rawOverview);
  const diagramSection = byHeading.get("Diagram");
  const unitsSection = byHeading.get("Units");
  const units: Record<string, ArchitectureUnit> = {};
  walkUnitDir(dir, "", units);
  const arch: Architecture = {
    rootDir: dir,
    describedCommit: asString(data.described_commit),
    rootData: data,
    overview,
    ...(legend !== undefined ? { legend } : {}),
    ...(diagramSection !== undefined ? { diagram: diagramSection.body } : {}),
    ...(unitsSection !== undefined ? { unitList: unitsSection.body } : {}),
    units,
  };
  if (duplicates.length > 0) arch.duplicateHeadings = duplicates;
  return arch;
}

// ─── Writing ──────────────────────────────────────────────────────────────────

const ROOT_KNOWN_KEYS = [
  "type",
  "version",
  "described_commit",
  "base_commit",
  "providers",
  "replacement_history",
];

function renderRootData(arch: Architecture): Record<string, unknown> {
  const source = arch.rootData ?? {};
  const out: Record<string, unknown> = {};
  out.type = typeof source.type === "string" ? source.type : "architecture";
  out.version = source.version !== undefined ? source.version : 1;
  out.described_commit =
    arch.describedCommit !== ""
      ? arch.describedCommit
      : asString(source.described_commit);
  for (const key of ["base_commit", "providers", "replacement_history"]) {
    if (key in source) out[key] = source[key];
  }
  for (const [key, value] of Object.entries(source)) {
    if (ROOT_KNOWN_KEYS.includes(key)) continue;
    out[key] = value;
  }
  return out;
}

function renderRootBody(arch: Architecture): string {
  const parts: string[] = ["# Architecture"];
  parts.push("## Overview");
  const overview = (arch.overview ?? "").trim();
  if (overview !== "") parts.push(overview);
  if (arch.legend !== undefined && arch.legend.trim() !== "") {
    parts.push(arch.legend.trim());
  }
  if (arch.diagram !== undefined) {
    parts.push("## Diagram");
    const diagram = arch.diagram.trim();
    if (diagram !== "") parts.push(diagram);
  }
  if (arch.unitList !== undefined) {
    parts.push("## Units");
    const list = arch.unitList.trim();
    if (list !== "") parts.push(list);
  } else {
    parts.push("## Units");
    const generated = generateUnitList(arch.units);
    if (generated !== "") parts.push(generated);
  }
  return `${parts.join("\n\n")}\n`;
}

function generateUnitList(units: Record<string, ArchitectureUnit>): string {
  const lines: string[] = [];
  const childrenOf = (parent: string): string[] =>
    Object.keys(units)
      .filter(
        (name) =>
          units[name].parent === parent ||
          (parent !== "" &&
            name.startsWith(`${parent}/`) &&
            !name.slice(parent.length + 1).includes("/")) ||
          (parent === "" && !name.includes("/")),
      )
      .sort();
  const visit = (name: string, depth: number): void => {
    lines.push(`${"  ".repeat(depth)}- ${name}`);
    for (const child of childrenOf(name)) visit(child, depth + 1);
  };
  for (const root of childrenOf("")) visit(root, 0);
  return lines.join("\n");
}

function unitHasChildren(
  units: Record<string, ArchitectureUnit>,
  name: string,
): boolean {
  return Object.keys(units).some((other) => other.startsWith(`${name}/`));
}

const UNIT_KEY_ORDER = [
  "type",
  "id",
  "parent",
  "selectors",
  "declared_relationships",
  "intended_api",
  "external_rules",
  "exceptions",
  "undeclared_edges",
  "prose_basis",
  "prose_recheck",
];

function renderUnitData(unit: ArchitectureUnit): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  out.type = typeof unit.extra?.type === "string" ? unit.extra.type : "unit";
  out.id = unit.id;
  out.parent = unit.parent;
  out.selectors = unit.selectors.map((selector) => ({
    form: selector.form,
    value: selector.value,
  }));
  out.declared_relationships = unit.declaredRelationships.map((rel) => {
    const entry: Record<string, unknown> = {
      target: rel.target,
      kind: rel.kind,
      label: rel.label,
    };
    if (rel.note !== undefined) entry.note = rel.note;
    return entry;
  });
  out.intended_api = [...unit.intendedApi];
  out.external_rules = {
    allow: [...(unit.externalRules?.allow ?? [])],
    forbid: [...(unit.externalRules?.forbid ?? [])],
  };
  out.exceptions = unit.exceptions.map((entry) => ({
    target: entry.target,
    rule: entry.rule,
    reason: entry.reason,
  }));
  out.undeclared_edges = unit.undeclaredEdges.map((entry) => ({
    target: entry.target,
    status: entry.status,
    reason: entry.reason,
  }));
  if (unit.proseBasis !== undefined) out.prose_basis = unit.proseBasis;
  if (unit.proseRecheck !== undefined) {
    out.prose_recheck = orderedProseRecheck(unit.proseRecheck);
  }
  for (const [key, value] of Object.entries(unit.extra ?? {})) {
    if (key === "type" || UNIT_KEY_ORDER.includes(key)) continue;
    out[key] = value;
  }
  return out;
}

function renderUnitBody(unit: ArchitectureUnit): string {
  const sections = unit.sections;
  const parts: string[] = [`# ${unit.name}`];
  const push = (heading: string, body: string): void => {
    parts.push(`## ${heading}`);
    const cleaned = body.trim();
    if (cleaned !== "") parts.push(cleaned);
  };
  push("Responsibility", sections.responsibility);
  push("Boundary", sections.boundary);
  push("Rationale", sections.rationale);
  push("Owns", sections.owns.map((item) => `- ${item}`).join("\n"));
  push(
    "Does not own",
    sections.doesNotOwn
      .map((entry) => `- ${formatDoesNotOwn(entry)}`)
      .join("\n"),
  );
  push("Provides", sections.provides.map((item) => `- ${item}`).join("\n"));
  for (const rel of unit.declaredRelationships) {
    const prose = sections.relationships.find(
      (section) => section.target === rel.target && section.kind === rel.kind,
    );
    push(`Relationship: ${rel.target} (${rel.kind})`, prose?.body ?? "");
  }
  push("Observed", sections.observed.map((item) => `- ${item}`).join("\n"));
  if (sections.diagram !== undefined) push("Diagram", sections.diagram);
  return `${parts.join("\n\n")}\n`;
}

function unitPathFor(dir: string, name: string, hasChildren: boolean): string {
  const segments = name.split("/");
  if (hasChildren) return join(dir, ...segments, "index.md");
  const parentSegments = segments.slice(0, -1);
  const file = `${segments[segments.length - 1]}.md`;
  return join(dir, ...parentSegments, file);
}

/**
 * Every markdown file under `dir`, recursively, as sorted POSIX paths relative
 * to `dir`. Dot-prefixed entries are skipped everywhere, so review state such
 * as `.crit` is never read as a unit nor pruned by the writer.
 */
export function markdownRelativePaths(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string, prefix: string): void => {
    let names: string[];
    try {
      names = readdirSync(current).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const path = join(current, name);
      let isDirectory = false;
      try {
        isDirectory = statSync(path).isDirectory();
      } catch {
        continue;
      }
      if (isDirectory) {
        walk(path, prefix === "" ? name : `${prefix}/${name}`);
        continue;
      }
      if (!name.endsWith(".md")) continue;
      out.push(prefix === "" ? name : `${prefix}/${name}`);
    }
  };
  walk(dir, "");
  return out;
}

function listMarkdown(dir: string): string[] {
  return markdownRelativePaths(dir).map((rel) => join(dir, rel));
}

function removeEmptyDirs(dir: string, root: string): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    removeEmptyDirs(join(dir, entry.name), root);
  }
  if (dir !== root && readdirSync(dir).length === 0)
    rmSync(dir, { recursive: true, force: true });
}

/** Write `arch` into its directory, emitting the exact canonical bytes. */
export function writeArchitecture(dir: string, arch: Architecture): void {
  mkdirSync(dir, { recursive: true });
  const targets = new Set<string>();
  const rootPath = join(dir, "index.md");
  targets.add(rootPath);
  writeFileSync(
    rootPath,
    dump({ data: renderRootData(arch), body: renderRootBody(arch) }),
    "utf-8",
  );
  for (const unit of Object.values(arch.units)) {
    const path = unitPathFor(
      dir,
      unit.name,
      unitHasChildren(arch.units, unit.name),
    );
    targets.add(path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      dump({ data: renderUnitData(unit), body: renderUnitBody(unit) }),
      "utf-8",
    );
  }
  for (const existing of listMarkdown(dir)) {
    if (!targets.has(existing)) rmSync(existing, { force: true });
  }
  removeEmptyDirs(dir, dir);
}

// ─── Ownership resolution and subtree coverage ────────────────────────────────

function selectorDomain(form: string): string {
  const f = form.toLowerCase();
  if (
    f === "path" ||
    f === "path-prefix" ||
    f === "file" ||
    f === "directory" ||
    f === "dir"
  ) {
    return "path";
  }
  if (f === "go-import-prefix" || f === "go-import-path") return "go-import";
  if (f === "python-module" || f === "python-module-prefix")
    return "python-module";
  return f;
}

function isPrefixSelector(form: string): boolean {
  const f = form.toLowerCase();
  return (
    f.endsWith("-prefix") || f === "python-module" || f === "go-import-path"
  );
}

/** The specificity of a selector: an exact form beats a prefix, then longer wins. */
export function selectorRank(selector: Selector): SelectorRank {
  return {
    kind: isPrefixSelector(selector.form) ? 1 : 2,
    length: selector.value.length,
  };
}

function compareRank(a: SelectorRank, b: SelectorRank): number {
  if (a.kind !== b.kind) return a.kind - b.kind;
  return a.length - b.length;
}

/** True when `selector` claims `element`. */
export function selectorMatches(
  selector: Selector,
  element: SourceElement,
): boolean {
  const elementForm = element.form ?? "path";
  if (selectorDomain(selector.form) !== selectorDomain(elementForm))
    return false;
  const value = element.value;
  const wanted = selector.value;
  const domain = selectorDomain(selector.form);
  if (isPrefixSelector(selector.form)) {
    if (domain === "python-module") {
      return value === wanted || value.startsWith(`${wanted}.`);
    }
    if (domain === "path" || domain === "go-import") {
      const base = wanted.replace(/\/+$/, "");
      return value === wanted || value.startsWith(`${base}/`);
    }
    return value === wanted || value.startsWith(wanted);
  }
  return value === wanted;
}

function selectorsOverlap(a: Selector, b: Selector): boolean {
  if (selectorDomain(a.form) !== selectorDomain(b.form)) return false;
  const aPrefix = isPrefixSelector(a.form);
  const bPrefix = isPrefixSelector(b.form);
  if (!aPrefix && !bPrefix) return a.value === b.value;
  if (aPrefix && bPrefix) {
    if (a.value === b.value) return true;
    if (selectorMatches(a, { form: b.form, value: b.value })) return true;
    if (selectorMatches(b, { form: a.form, value: a.value })) return true;
    return false;
  }
  if (aPrefix) return selectorMatches(a, { form: "path", value: b.value });
  if (bPrefix) return selectorMatches(b, { form: "path", value: a.value });
  return false;
}

/**
 * Pairwise selector conflicts between different units: a source element claimed
 * by two units at the same winning specificity has more than one owner.
 */
export function selectorConflicts(arch: Architecture): Array<{
  a: { unit: string; selector: Selector };
  b: { unit: string; selector: Selector };
}> {
  const all: Array<{ unit: string; selector: Selector }> = [];
  for (const unit of Object.values(arch.units)) {
    for (const selector of unit.selectors)
      all.push({ unit: unit.name, selector });
  }
  const conflicts: Array<{
    a: { unit: string; selector: Selector };
    b: { unit: string; selector: Selector };
  }> = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.unit === b.unit) continue;
      if (
        compareRank(selectorRank(a.selector), selectorRank(b.selector)) !== 0
      ) {
        continue;
      }
      if (!selectorsOverlap(a.selector, b.selector)) continue;
      conflicts.push({ a, b });
    }
  }
  return conflicts;
}

/** Resolve the single most-specific selector claiming `element`. */
export function resolveOwner(
  arch: Architecture,
  element: string | SourceElement,
): OwnershipResolution {
  const descriptor: SourceElement =
    typeof element === "string" ? { form: "path", value: element } : element;
  const matches: OwnershipResolution["matches"] = [];
  for (const unit of Object.values(arch.units)) {
    for (const selector of unit.selectors) {
      if (!selectorMatches(selector, descriptor)) continue;
      matches.push({ unit: unit.name, selector, rank: selectorRank(selector) });
    }
  }
  if (matches.length === 0) return { matches, tied: [] };
  matches.sort((a, b) => compareRank(b.rank, a.rank));
  const best = matches[0].rank;
  const top = matches.filter((match) => compareRank(match.rank, best) === 0);
  const units = [...new Set(top.map((match) => match.unit))];
  if (units.length > 1) return { tied: units, matches };
  return { owner: units[0], selector: top[0].selector, tied: [], matches };
}

function parentNameOf(name: string): string {
  const at = name.lastIndexOf("/");
  return at === -1 ? "" : name.slice(0, at);
}

/**
 * The declared relationship covering an observed edge from `fromUnit` to
 * `target`, walking the unit and its ancestors: a parent's declaration covers
 * its whole subtree.
 */
export function resolveDeclaredRelationship(
  arch: Architecture,
  fromUnit: string,
  target: string,
): { unit: string; relationship: DeclaredRelationship } | undefined {
  let current = fromUnit;
  while (current !== "") {
    const unit = arch.units[current];
    if (unit !== undefined) {
      const relationship = unit.declaredRelationships.find(
        (rel) => rel.target === target,
      );
      if (relationship !== undefined) return { unit: current, relationship };
    }
    current = parentNameOf(current);
  }
  return undefined;
}

/** True when the unit or one of its ancestors declares `target`. */
export function declaredRelationshipCovers(
  arch: Architecture,
  fromUnit: string,
  target: string,
): boolean {
  return resolveDeclaredRelationship(arch, fromUnit, target) !== undefined;
}

/** True when `name` is `ancestor` itself or lives in its subtree. */
export function isUnitInSubtree(
  arch: Architecture,
  ancestor: string,
  name: string,
): boolean {
  if (ancestor === name) return true;
  if (!Object.prototype.hasOwnProperty.call(arch.units, name)) return false;
  let current = parentNameOf(name);
  while (current !== "") {
    if (current === ancestor) return true;
    current = parentNameOf(current);
  }
  return false;
}

/** Re-exported helpers for tests that inspect raw relative paths. */
export function relativeMarkdownPath(rootDir: string, path: string): string {
  return relative(rootDir, path).split(sep).join("/");
}

/** True when a path is a file (used by readers that check units on disk). */
export function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
