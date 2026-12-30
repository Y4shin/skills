/**
 * Mermaid diagram rendering from the stored architecture model, with the
 * model's own pictogram pills and the two diagram legends.
 *
 * Diagrams exist for the root index and for every unit that has sub-units.
 * Nodes are the direct children of the scope; edges roll up the observations,
 * declarations and exceptions of each node's whole subtree, so a child's
 * edge still appears in its parent's diagram. Edge colour is reserved for the
 * model's own states: a declared relationship is a solid arrow with its
 * authored label, an undeclared observed dependency is a dashed red arrow
 * with a red question pill, an unobserved declaration is a dashed amber arrow
 * with an amber empty-set pill, and a recorded exception is a grey-blue arrow
 * with a not-equal pill.
 */

import {
  resolveDeclaredRelationship,
  type Architecture,
  type ArchitectureUnit,
  type DeclaredRelationship,
  type ExceptionEntry,
} from "./model.js";

/** The fixed comment markers that bracket the diagram legend. */
export const LEGEND_MARKERS = {
  start: "<!-- arch-diagram-legend:start -->",
  end: "<!-- arch-diagram-legend:end -->",
} as const;

export type LegendKind = "regular" | "extended";
export type PillContext = "markdown" | "mermaid";
export type UnitRef = string | ArchitectureUnit;

interface PillColour {
  hex: string;
  rgb: string;
}

/**
 * The pictogram palette: the model's own glyphs (`?`, `∅`, `≠`), the review
 * badge glyphs (`+`, `▲`, `◆`, `~`, `★`, `✕`), the prose recheck mark (`!`)
 * and the changed-line mark (`±`).
 * Markdown context paints an inline SVG with hex fills; mermaid context paints
 * a styled span with `rgb()` colours, because mermaid's strict mode keeps the
 * span and mangles a `#` hex value.
 */
const PALETTE: Record<string, PillColour> = {
  "?": { hex: "#c0392b", rgb: "rgb(192,57,43)" },
  "∅": { hex: "#b45309", rgb: "rgb(180,83,9)" },
  "≠": { hex: "#475569", rgb: "rgb(71,85,105)" },
  "+": { hex: "#1e7e34", rgb: "rgb(30,126,52)" },
  "▲": { hex: "#c0392b", rgb: "rgb(192,57,43)" },
  "◆": { hex: "#b45309", rgb: "rgb(180,83,9)" },
  "~": { hex: "#6b7280", rgb: "rgb(107,114,128)" },
  "★": { hex: "#1d4ed8", rgb: "rgb(29,78,216)" },
  "✕": { hex: "#111827", rgb: "rgb(17,24,39)" },
  "!": { hex: "#a16207", rgb: "rgb(161,98,7)" },
  "±": { hex: "#0e7490", rgb: "rgb(14,116,144)" },
};

/** Render one pictogram pill for the markdown or mermaid context. */
export function pill(glyph: string, context: PillContext): string {
  const colour = PALETTE[glyph];
  if (colour === undefined) {
    throw new Error(`unknown pictogram glyph '${glyph}'`);
  }
  if (context === "mermaid") {
    return `<span style='background:${colour.rgb};color:white;border-radius:3px;padding:0 4px'>${glyph}</span>`;
  }
  return (
    `<svg width="14" height="14" viewBox="0 0 14 14">` +
    `<rect width="14" height="14" rx="3" fill="${colour.hex}"></rect>` +
    `<text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" ` +
    `fill="#ffffff">${glyph}</text></svg>`
  );
}

type EdgeState = "exception" | "declared" | "undeclared" | "unobserved";

const STATE_PRIORITY: Record<EdgeState, number> = {
  exception: 4,
  declared: 3,
  undeclared: 2,
  unobserved: 1,
};

const STATE_COLOUR: Partial<Record<EdgeState, string>> = {
  undeclared: "#c0392b",
  unobserved: "#b45309",
  exception: "#475569",
};

interface DiagramEdge {
  from: string;
  to: string;
  state: EdgeState;
  label: string;
}

function directChildren(arch: Architecture, scope: string): string[] {
  const prefix = scope === "" ? "" : `${scope}/`;
  return Object.keys(arch.units)
    .filter((name) => {
      if (scope === "") return !name.includes("/");
      if (!name.startsWith(prefix)) return false;
      return !name.slice(prefix.length).includes("/");
    })
    .sort();
}

function subtreeUnits(arch: Architecture, name: string): string[] {
  const descendants = Object.keys(arch.units)
    .filter((other) => other.startsWith(`${name}/`))
    .sort();
  return [name, ...descendants];
}

function observedTargets(unit: ArchitectureUnit): string[] {
  const targets = new Set<string>();
  for (const line of unit.sections.observed) {
    const match = /^depends on\s+(.+)$/i.exec(line.trim());
    if (match === null) continue;
    const token = match[1]
      .trim()
      .split(/[\s:,()]/)[0]
      .replace(/^`+|`+$/g, "");
    if (token !== "") targets.add(token);
  }
  for (const edge of unit.undeclaredEdges) {
    const target = edge.target.trim();
    if (target !== "") targets.add(target);
  }
  return [...targets].sort();
}

function mapTarget(target: string, nodes: string[]): string {
  for (const node of nodes) {
    if (target === node || target.startsWith(`${node}/`)) return node;
  }
  return target;
}

function relationshipLabel(
  relationship: DeclaredRelationship,
  fallback: string,
): string {
  if (relationship.label.trim() !== "") return relationship.label.trim();
  if (relationship.kind.trim() !== "") return relationship.kind.trim();
  return fallback;
}

function exceptionLabel(exception: ExceptionEntry): string {
  if (exception.reason.trim() !== "") return exception.reason.trim();
  if (exception.rule.trim() !== "") return exception.rule.trim();
  return exception.target.trim();
}

function quoteLabel(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/"/g, "&quot;");
}

function sanitizeId(name: string, used: Set<string>): string {
  let base = name.replace(/[^A-Za-z0-9_]+/g, "-").replace(/^-+|-+$/g, "");
  if (base === "") base = "unit";
  if (/^[0-9]/.test(base)) base = `u-${base}`;
  let id = base;
  let counter = 2;
  while (used.has(id)) {
    id = `${base}-${counter}`;
    counter += 1;
  }
  used.add(id);
  return id;
}

function buildEdges(arch: Architecture, nodes: string[]): DiagramEdge[] {
  const observedByUnit = new Map<string, string[]>();
  for (const [name, unit] of Object.entries(arch.units)) {
    observedByUnit.set(name, observedTargets(unit));
  }
  const subtreeObserved = (name: string): Set<string> => {
    const targets = new Set<string>();
    for (const member of subtreeUnits(arch, name)) {
      for (const target of observedByUnit.get(member) ?? []) {
        targets.add(target);
      }
    }
    return targets;
  };

  const edges = new Map<string, DiagramEdge>();
  const addEdge = (edge: DiagramEdge): void => {
    if (edge.from === edge.to) return;
    const key = `${edge.from}\u0000${edge.to}`;
    const existing = edges.get(key);
    if (
      existing === undefined ||
      STATE_PRIORITY[edge.state] > STATE_PRIORITY[existing.state]
    ) {
      edges.set(key, edge);
    }
  };

  for (const node of nodes) {
    const members = subtreeUnits(arch, node);
    for (const memberName of members) {
      const targets = observedByUnit.get(memberName) ?? [];
      for (const target of targets) {
        const to = mapTarget(target, nodes);
        const cover = resolveDeclaredRelationship(arch, memberName, target);
        if (cover !== undefined) {
          addEdge({
            from: node,
            to,
            state: "declared",
            label: relationshipLabel(cover.relationship, target),
          });
        } else {
          addEdge({ from: node, to, state: "undeclared", label: to });
        }
      }
    }
    for (const memberName of members) {
      const member = arch.units[memberName];
      if (member === undefined) continue;
      const memberObserved = subtreeObserved(memberName);
      for (const relationship of member.declaredRelationships) {
        if (memberObserved.has(relationship.target)) continue;
        addEdge({
          from: node,
          to: mapTarget(relationship.target, nodes),
          state: "unobserved",
          label: relationshipLabel(relationship, relationship.target),
        });
      }
      for (const exception of member.exceptions) {
        if (exception.target.trim() === "") continue;
        addEdge({
          from: node,
          to: mapTarget(exception.target.trim(), nodes),
          state: "exception",
          label: exceptionLabel(exception),
        });
      }
    }
  }

  return [...edges.values()].sort((a, b) => {
    if (a.from !== b.from) return a.from < b.from ? -1 : 1;
    if (a.to !== b.to) return a.to < b.to ? -1 : 1;
    return 0;
  });
}

/**
 * Render the mermaid diagram for the root index or for a subdivided unit,
 * as a fenced mermaid block ready for the `## Diagram` section.
 */
export function renderDiagram(
  arch: Architecture,
  target: "root" | UnitRef,
): string {
  let nodes: string[];
  if (target === "root") {
    nodes = directChildren(arch, "");
  } else {
    const name = typeof target === "string" ? target : target.name;
    if (arch.units[name] === undefined) {
      throw new Error(`unknown diagram target '${name}'`);
    }
    nodes = directChildren(arch, name);
    if (nodes.length === 0) {
      throw new Error(`unit '${name}' has no sub-units, so it has no diagram`);
    }
  }

  const edges = buildEdges(arch, nodes);
  const extras = new Set<string>();
  for (const edge of edges) {
    if (!nodes.includes(edge.from)) extras.add(edge.from);
    if (!nodes.includes(edge.to)) extras.add(edge.to);
  }
  const allNodes = [...nodes, ...[...extras].sort()];

  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const name of allNodes) ids.set(name, sanitizeId(name, used));

  const lines: string[] = [
    "```mermaid",
    '%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%',
    "graph TD",
  ];
  for (const name of allNodes) {
    lines.push(`  ${ids.get(name)!}["${quoteLabel(name)}"]`);
  }
  let index = 0;
  for (const edge of edges) {
    const arrow =
      edge.state === "declared" || edge.state === "exception" ? "-->" : "-.->";
    let label = edge.label;
    if (edge.state === "undeclared") {
      label = `${pill("?", "mermaid")} ${edge.label}`;
    } else if (edge.state === "unobserved") {
      label = `${pill("∅", "mermaid")} ${edge.label}`;
    } else if (edge.state === "exception") {
      label = `${pill("≠", "mermaid")} ${edge.label}`;
    }
    lines.push(
      `  ${ids.get(edge.from)!} ${arrow}|"${quoteLabel(label)}"| ${ids.get(edge.to)!}`,
    );
    const colour = STATE_COLOUR[edge.state];
    if (colour !== undefined) {
      lines.push(`  linkStyle ${index} stroke:${colour}`);
    }
    index += 1;
  }
  lines.push("```");
  return lines.join("\n");
}

/**
 * Render the diagram legend between the fixed comment markers. The regular
 * legend is always present and explains only the model's own symbols; the
 * extended legend adds one line naming the review badges.
 */
export function renderLegend(kind: LegendKind): string {
  const lines: string[] = [
    LEGEND_MARKERS.start,
    "",
    "> **Diagram legend.** An arrow from A to B means A depends on B.",
    ">",
    "> - solid arrow with a label: a declared relationship, labelled with its intent.",
    "> - dashed red arrow with a red " +
      pill("?", "markdown") +
      " badge: an observed dependency nobody declared (see the source unit's `undeclared_edges`).",
    "> - dashed amber arrow with an amber " +
      pill("∅", "markdown") +
      " badge: a declared relationship the code does not show.",
    "> - grey-blue arrow with a " +
      pill("≠", "markdown") +
      " badge: a recorded exception, a permitted violation with its reason.",
  ];
  if (kind === "extended") {
    lines.push(
      ">",
      "> Diff badges in this diagram: " +
        `${pill("+", "markdown")} new, ` +
        `${pill("▲", "markdown")} structural, ` +
        `${pill("◆", "markdown")} structural-import, ` +
        `${pill("~", "markdown")} fix or optimization, ` +
        `${pill("★", "markdown")} feature, ` +
        `${pill("✕", "markdown")} removed (the same tiers as the badges on the ` +
        "unit headings); `?`, `∅` and `≠` are the model's own markers, not review aids.",
    );
  }
  lines.push(LEGEND_MARKERS.end);
  return lines.join("\n");
}
