/**
 * The review-aid layer: the thin, strippable pictogram layer placed on top of
 * an ordinary architecture description while it is under review.
 *
 * Rendering takes the plain description files (as written by
 * `writeArchitecture`) and adds tier badges, changed-line marks, prose
 * highlights, the new-edge badge, the prose recheck badge, diagram node and
 * edge pills, a change note under each diagram, assumption notes, and the
 * extended diagram legend. The strip pass removes every one of those marks and
 * returns the plain description byte for byte.
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LEGEND_MARKERS, pill, renderLegend } from "./diagram.js";

/** The strict change-tier ladder, lowest to highest. */
export const CHANGE_TIERS = [
  "fix or optimization",
  "feature",
  "structural-import",
  "structural",
  "new",
  "removed",
] as const;

export type ChangeTier = (typeof CHANGE_TIERS)[number];

/** The ladder index of a tier: higher wins. */
export function tierRank(tier: ChangeTier): number {
  return CHANGE_TIERS.indexOf(tier);
}

export const TIER_GLYPH: Record<ChangeTier, string> = {
  "fix or optimization": "~",
  feature: "★",
  "structural-import": "◆",
  structural: "▲",
  new: "+",
  removed: "✕",
};

export const TIER_LABEL: Record<ChangeTier, string> = {
  "fix or optimization": "FIX OR OPTIMIZATION",
  feature: "FEATURE",
  "structural-import": "STRUCTURAL-IMPORT",
  structural: "STRUCTURAL",
  new: "NEW",
  removed: "REMOVED",
};

/** The tier badge placed after a changed unit's heading and in the unit list. */
export function tierBadge(tier: ChangeTier): string {
  return `<span>${pill(TIER_GLYPH[tier], "markdown")} <b>${TIER_LABEL[tier]}</b></span>`;
}

/** The prose recheck badge placed beside a unit with an open recheck. */
export function proseRecheckBadge(): string {
  return `<span>${pill("!", "markdown")} <b>PROSE RECHECK</b></span>`;
}

/** The new-edge badge placed on a newly declared relationship's heading. */
export function newEdgeBadge(): string {
  return `<span>${pill("+", "markdown")} <b>NEW EDGE</b></span>`;
}

/** One assumption the candidate made, and where its review note lands. */
export interface ReviewAidAssumption {
  number: number;
  text: string;
  /** The markdown file, relative to the description directory. */
  file: string;
  /** The exact heading line the note is placed after. */
  anchorHeading: string;
}

/** Everything the review-aid layer renders from. */
export interface ReviewAidsSpec {
  /** The tier of each changed unit in the candidate. */
  tiers: Record<string, ChangeTier>;
  /** Units whose prose recheck is open. */
  proseRecheck: string[];
  /** Units that are new at this update: all of their prose is highlighted. */
  newProseUnits: string[];
  /** Exact prose line texts to highlight inside existing units. */
  changedProseLines: Record<string, string[]>;
  /** Exact Observed line texts that changed since the source. */
  changedObservedLines: Record<string, string[]>;
  /** Observed line texts for newly observed edges, carrying `+ NEW EDGE`. */
  newEdgeObservedLines: Record<string, string[]>;
  /** The refreshed overview sentence to highlight in the root index. */
  overviewHighlight?: string;
  /** Declared relationships newly added to the candidate. */
  newlyDeclaredEdges: Array<{ unit: string; target: string }>;
  /** Cross-unit edges that appeared since the base commit. */
  newEdges: Array<{ from: string; to: string }>;
  /** Cross-unit edges that disappeared since the base commit. */
  removedEdges: Array<{ from: string; to: string }>;
  /** Units added and removed since the source. */
  addedUnits: string[];
  removedUnits: string[];
  /** Declarations whose observed edge is gone. */
  retiredDeclarations: Array<{ unit: string; target: string }>;
  baseCommit: string;
  headCommit: string;
  /** A change note placed under the diagram of a file, keyed by relative path. */
  diagramNotes: Record<string, string>;
  /** Assumption notes to inject and report. */
  assumptions: ReviewAidAssumption[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function assumptionNoteLine(assumption: ReviewAidAssumption): string {
  return (
    `<div data-arch-note="assumption ${assumption.number}">` +
    `<b>Assumption ${assumption.number}</b>: ${escapeHtml(assumption.text)}</div>`
  );
}

const MERMAID_FENCE = "```mermaid";
const FENCE = "```";

function isMermaidStart(line: string): boolean {
  return line.trim() === MERMAID_FENCE;
}

function isFenceEnd(line: string): boolean {
  return line.trim() === FENCE;
}

function paragraphLines(
  lines: string[],
  heading: string,
): { start: number; end: number } | null {
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && !/^##\s+/.test(lines[end])) end += 1;
  return { start, end };
}

function markBulletOrLine(line: string, text: string): string | null {
  const bullet = /^(\s*-\s+)(.*)$/.exec(line);
  if (bullet !== null) {
    if (bullet[2].trim() !== text.trim()) return null;
    return `${bullet[1]}<mark>${bullet[2]}</mark>`;
  }
  if (line.trim() === text.trim() && line.trim() !== "") {
    const indent = /^(\s*)/.exec(line)?.[1] ?? "";
    return `${indent}<mark>${line.trim()}</mark>`;
  }
  return null;
}

function mapTargetToNode(target: string, nodes: string[]): string {
  for (const node of nodes) {
    if (target === node || target.startsWith(`${node}/`)) return node;
  }
  return target;
}

function edgeIsNew(
  fromUnit: string,
  toUnit: string,
  nodes: string[],
  spec: ReviewAidsSpec,
): boolean {
  return spec.newEdges.some((edge) => {
    const fromMatches =
      edge.from === fromUnit || edge.from.startsWith(`${fromUnit}/`);
    const mapped = mapTargetToNode(edge.to, nodes);
    const toMatches = mapped === toUnit || edge.to === toUnit;
    return fromMatches && toMatches;
  });
}

interface MermaidMarkResult {
  lines: string[];
  closingFenceIndex: number;
}

function renderMermaidBlock(
  blockLines: string[],
  spec: ReviewAidsSpec,
): MermaidMarkResult {
  // First pass: map plain node ids to their labels so edges can be matched to
  // unit pairs.
  const idToLabel = new Map<string, string>();
  const used = new Set<string>();
  for (const line of blockLines) {
    const node = /^(\s*)([A-Za-z0-9_-]+)\["(.*)"\]\s*$/.exec(line);
    if (node === null) continue;
    idToLabel.set(node[2], node[3]);
    used.add(node[2]);
  }
  const nodes = [...idToLabel.values()];

  const out: string[] = [];
  let closingFenceIndex = -1;
  for (const line of blockLines) {
    if (isFenceEnd(line)) {
      closingFenceIndex = out.length;
      out.push(line);
      continue;
    }
    const node = /^(\s*)([A-Za-z0-9_-]+)\["(.*)"\]\s*$/.exec(line);
    if (node !== null) {
      const label = node[3];
      const tier = spec.tiers[label];
      if (tier !== undefined) {
        out.push(
          `${node[1]}${node[2]}["${pill(TIER_GLYPH[tier], "mermaid")} ${label}"]`,
        );
      } else {
        out.push(line);
      }
      continue;
    }
    const edge =
      /^(\s*)([A-Za-z0-9_-]+) (-->|-\.->)\|"(.*)"\| ([A-Za-z0-9_-]+)\s*$/.exec(
        line,
      );
    if (edge !== null) {
      const fromUnit = idToLabel.get(edge[2]) ?? edge[2];
      const toUnit = idToLabel.get(edge[5]) ?? edge[5];
      let label = edge[4];
      if (edgeIsNew(fromUnit, toUnit, nodes, spec)) {
        const modelPill = /^(<span style='[^']*'>[?∅≠]<\/span> )(.*)$/.exec(
          label,
        );
        const green = `${pill("+", "mermaid")} `;
        label =
          modelPill !== null
            ? `${modelPill[1]}${green}${modelPill[2]}`
            : `${green}${label}`;
      }
      out.push(`${edge[1]}${edge[2]} ${edge[3]}|"${label}"| ${edge[5]}`);
      continue;
    }
    out.push(line);
  }
  return { lines: out, closingFenceIndex };
}

interface FileContext {
  relPath: string;
  lines: string[];
  unitName?: string;
  isRoot: boolean;
}

function unitNameOfFile(lines: string[]): string | undefined {
  for (const line of lines) {
    if (line.trim() === "---") continue;
    const match = /^#\s+(.+?)\s*$/.exec(line);
    if (match !== null) return match[1];
    break;
  }
  // Front matter pushes the heading down; find the first `# ` heading.
  for (const line of lines) {
    const match = /^#\s+(.+?)\s*$/.exec(line);
    if (match !== null) return match[1];
  }
  return undefined;
}

function applyUnitFile(ctx: FileContext, spec: ReviewAidsSpec): string[] {
  const unit = ctx.unitName;
  const lines = [...ctx.lines];
  if (unit !== undefined) {
    const tier = spec.tiers[unit];
    const proseOpen = spec.proseRecheck.includes(unit);
    if (tier !== undefined || proseOpen) {
      for (let i = 0; i < lines.length; i += 1) {
        const heading = /^#\s+(.+?)\s*$/.exec(lines[i]);
        if (heading === null) continue;
        let line = lines[i];
        if (heading[1] === unit) {
          if (tier !== undefined) line = `${line} ${tierBadge(tier)}`;
          if (proseOpen) line = `${line} ${proseRecheckBadge()}`;
          lines[i] = line;
        }
        break;
      }
    }
    // Newly declared relationship headings carry the new-edge badge.
    for (const rel of spec.newlyDeclaredEdges) {
      if (rel.unit !== unit) continue;
      const prefix = `## Relationship: ${rel.target} (`;
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].startsWith(prefix)) {
          lines[i] = `${lines[i]} ${newEdgeBadge()}`;
          break;
        }
      }
    }
    // Highlight new-unit prose (every authored prose section) or explicit
    // changed prose lines in an existing unit.
    const markAllProse = spec.newProseUnits.includes(unit);
    const changedProse = spec.changedProseLines[unit] ?? [];
    if (markAllProse || changedProse.length > 0) {
      let inMermaid = false;
      let section = "";
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (isMermaidStart(line)) {
          inMermaid = true;
          continue;
        }
        if (inMermaid) {
          if (isFenceEnd(line)) inMermaid = false;
          continue;
        }
        const heading = /^##\s+(.*?)\s*$/.exec(line);
        if (heading !== null) {
          section = heading[1];
          continue;
        }
        if (line.trim() === "") continue;
        if (line.trim().startsWith("<div ")) continue;
        if (
          markAllProse &&
          [
            "Responsibility",
            "Boundary",
            "Rationale",
            "Owns",
            "Does not own",
            "Provides",
          ].includes(section)
        ) {
          const bullet = /^(\s*-\s+)(.*)$/.exec(line);
          lines[i] =
            bullet !== null
              ? `${bullet[1]}<mark>${bullet[2]}</mark>`
              : `<mark>${line.trim()}</mark>`;
          continue;
        }
        if (changedProse.length > 0) {
          for (const text of changedProse) {
            const marked = markBulletOrLine(line, text);
            if (marked !== null) {
              lines[i] = marked;
              break;
            }
          }
        }
      }
    }
    // Observed lines: mark changed ones with `±` and highlight; newly observed
    // edge lines also carry the `+ NEW EDGE` badge.
    const observed = paragraphLines(lines, "## Observed");
    if (observed !== null) {
      const changed = new Set(spec.changedObservedLines[unit] ?? []);
      const newEdgeLines = new Set(spec.newEdgeObservedLines[unit] ?? []);
      for (let i = observed.start + 1; i < observed.end; i += 1) {
        const bullet = /^(\s*-\s+)(.*)$/.exec(lines[i]);
        if (bullet === null) continue;
        const text = bullet[2].trim();
        if (!changed.has(text)) continue;
        const suffix = newEdgeLines.has(text) ? ` ${newEdgeBadge()}` : "";
        lines[i] = `${bullet[1]}± <mark>${text}</mark>${suffix}`;
      }
    }
  }
  return lines;
}

function applyRootIndex(ctx: FileContext, spec: ReviewAidsSpec): string[] {
  let lines = [...ctx.lines];
  // Swap the regular legend for the extended legend.
  const regular = renderLegend("regular");
  let legendExtended = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes(LEGEND_MARKERS.start)) {
      legendExtended = true;
      break;
    }
  }
  if (legendExtended) {
    const start = lines.findIndex((line) =>
      line.includes(LEGEND_MARKERS.start),
    );
    const end = lines.findIndex((line) => line.includes(LEGEND_MARKERS.end));
    if (start !== -1 && end !== -1 && end > start) {
      const extended = renderLegend("extended").split("\n");
      lines = [...lines.slice(0, start), ...extended, ...lines.slice(end + 1)];
    }
  }
  // Highlight the refreshed overview sentence.
  if (spec.overviewHighlight !== undefined && spec.overviewHighlight !== "") {
    for (let i = 0; i < lines.length; i += 1) {
      if (
        !lines[i].includes(spec.overviewHighlight) ||
        lines[i].includes("<mark>")
      ) {
        continue;
      }
      lines[i] = lines[i].replace(
        spec.overviewHighlight,
        `<mark>${spec.overviewHighlight}</mark>`,
      );
      break;
    }
  }
  // Unit list tier badges.
  const unitsSection = paragraphLines(lines, "## Units");
  if (unitsSection !== null) {
    for (let i = unitsSection.start + 1; i < unitsSection.end; i += 1) {
      const item = /^(\s*-\s+)(\S+)\s*$/.exec(lines[i]);
      if (item === null) continue;
      const tier = spec.tiers[item[2]];
      if (tier === undefined) continue;
      lines[i] = `${lines[i]} ${tierBadge(tier)}`;
    }
  }
  // Root-level diagram unit headings have no heading line; tier badges live in
  // the unit list and the diagram node pills.
  void regular;
  return lines;
}

function processMermaid(
  lines: string[],
  spec: ReviewAidsSpec,
  relPath: string,
): { lines: string[]; noteAt: number } {
  const out: string[] = [];
  const note = spec.diagramNotes[relPath];
  let inserted = false;
  let i = 0;
  while (i < lines.length) {
    if (!isMermaidStart(lines[i])) {
      out.push(lines[i]);
      i += 1;
      continue;
    }
    out.push(lines[i]);
    const blockStart = out.length;
    const block: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      block.push(lines[j]);
      if (isFenceEnd(lines[j])) break;
      j += 1;
    }
    const rendered = renderMermaidBlock(block, spec);
    out.push(...rendered.lines);
    const closing = blockStart + rendered.closingFenceIndex;
    if (note !== undefined && !inserted && closing !== -1) {
      // Insert directly after the closing fence line.
      out.splice(closing + 1, 0, note);
      inserted = true;
    }
    i = j + 1;
  }
  return { lines: out, noteAt: -1 };
}

function insertAssumptions(
  lines: string[],
  relPath: string,
  assumptions: ReviewAidAssumption[],
): string[] {
  const relevant = assumptions.filter((item) => item.file === relPath);
  if (relevant.length === 0) return lines;
  const byHeading = new Map<string, ReviewAidAssumption[]>();
  for (const item of relevant) {
    const list = byHeading.get(item.anchorHeading) ?? [];
    list.push(item);
    byHeading.set(item.anchorHeading, list);
  }
  const out: string[] = [];
  for (const line of lines) {
    out.push(line);
    for (const [heading, items] of byHeading) {
      if (line.trim() === heading) {
        for (const item of items) out.push(assumptionNoteLine(item));
        byHeading.delete(heading);
      }
    }
  }
  // Any assumption whose anchor was not found lands at the end of the file so
  // it is never silently dropped.
  for (const items of byHeading.values()) {
    for (const item of items) out.push(assumptionNoteLine(item));
  }
  return out;
}

/** Render the review-aid layer over a plain description's files. */
export function renderReviewAids(
  files: Record<string, string>,
  spec: ReviewAidsSpec,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [relPath, text] of Object.entries(files)) {
    let lines = text.split("\n");
    const isRoot = relPath === "index.md";
    const unitName = isRoot ? undefined : unitNameOfFile(lines);
    if (isRoot) {
      lines = applyRootIndex({ relPath, lines, isRoot }, spec);
    } else {
      lines = applyUnitFile({ relPath, lines, unitName, isRoot: false }, spec);
    }
    const mermaid = processMermaid(lines, spec, relPath);
    let result = mermaid.lines;
    result = insertAssumptions(result, relPath, spec.assumptions);
    out[relPath] = result.join("\n");
  }
  return out;
}

export const applyReviewAids = renderReviewAids;

// ─── Strip pass ───────────────────────────────────────────────────────────────

const TRAILING_BADGES =
  /(\s*<span><svg\b[\s\S]*?<\/svg>\s*<b>[^<]*<\/b><\/span>)+\s*$/;
const GREEN_PILL =
  /<span style='background:rgb\(30,126,52\)[^']*'>\+<\/span>\s*/g;
const REVIEW_NODE_PILL =
  /<span style='[^']*'>(?:\+|\u25b2|\u25c6|~|\u2605|\u2715|!|\u00b1)<\/span>\s*/g;
const NOTE_LINE = /^<div\b[^>]*data-arch-note=/;

function stripLine(line: string, inMermaid: boolean): string {
  if (inMermaid) {
    const node = /^(\s*[A-Za-z0-9_-]+\[")(.*)("\]\s*)$/.exec(line);
    if (node !== null) {
      return `${node[1]}${node[2].replace(REVIEW_NODE_PILL, "")}${node[3]}`;
    }
    const edge =
      /^(\s*[A-Za-z0-9_-]+ (?:-->|-\.->)\|")(.*)("\| [A-Za-z0-9_-]+\s*)$/.exec(
        line,
      );
    if (edge !== null) {
      return `${edge[1]}${edge[2].replace(GREEN_PILL, "")}${edge[3]}`;
    }
    return line;
  }
  let result = line.replace(/<mark\b[^>]*>/gi, "").replace(/<\/mark>/gi, "");
  result = result.replace(TRAILING_BADGES, "");
  const marked = /^(\s*[-*]\s+)\u00b1\s+(.*)$/.exec(result);
  if (marked !== null) result = `${marked[1]}${marked[2]}`;
  return result;
}

/**
 * Remove the review-aid layer from one markdown file, returning the plain
 * description bytes.
 */
export function stripReviewAids(text: string): string {
  let result = text.replace(
    /<!-- arch-diagram-legend:start -->[\s\S]*?<!-- arch-diagram-legend:end -->/,
    renderLegend("regular"),
  );
  const lines = result.split("\n");
  const out: string[] = [];
  let inMermaid = false;
  for (const line of lines) {
    if (NOTE_LINE.test(line.trim())) continue;
    if (isMermaidStart(line)) {
      inMermaid = true;
      out.push(line);
      continue;
    }
    if (inMermaid) {
      if (isFenceEnd(line)) {
        inMermaid = false;
        out.push(line);
        continue;
      }
      out.push(stripLine(line, true));
      continue;
    }
    out.push(stripLine(line, false));
  }
  return out.join("\n");
}

/** Strip every markdown file under a description directory in place. */
export function stripReviewAidsInDir(dir: string): string[] {
  const touched: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(current, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (!name.endsWith(".md")) continue;
      const before = readFileSync(path, "utf-8");
      const after = stripReviewAids(before);
      if (after !== before) writeFileSync(path, after, "utf-8");
      touched.push(path);
    }
  };
  walk(dir);
  return touched.sort();
}
