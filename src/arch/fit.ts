/**
 * The fit pipeline: fit an architecture description over a codebase at clean
 * HEAD and write it, with the report beside it, to the operator's chosen
 * destination.
 *
 * The run reads one fact set through the provider-selection seam (the native
 * TypeScript adapter where it applies, the Tree-sitter fallback elsewhere),
 * derives the unit tree, selectors, ownership, relationships and evidence from
 * those facts, drafts the authored intent, renders the diagrams and legend,
 * writes the canonical description and the report carrying the numbered
 * assumptions, and validates what it wrote.
 *
 * It refuses a destination that already holds an architecture or conflicting
 * files and writes only inside the destination directory and the report path
 * `dirname(destination)/report.md`.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { GitRun } from "../core/git-profile.js";
import {
  dependencyClaim,
  type Coverage,
  type DependencyClaim,
  type FactSet,
  type FileFact,
  type ImportFact,
  type ProviderRecord,
  type Tier,
} from "./fact.js";
import { renderDiagram, renderLegend } from "./diagram.js";
import {
  resolveOwner,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
  type DoesNotOwnEntry,
  type RelationshipProse,
  type Selector,
} from "./model.js";
import {
  extractFacts,
  typescriptAdapter,
  type FactAdapter,
} from "./providers/index.js";
import { treesitterAdapter } from "./providers/treesitter/index.js";
import { validateArchitecture, type Refusal } from "./validate.js";

/** One numbered assumption the fit made, and where its review note landed. */
export interface FitAssumption {
  number: number;
  text: string;
  /** The markdown file the review note sits in, relative to the destination. */
  file: string;
  /** The 1-based line of the review note in that file. */
  line: number;
}

/** One provider and coverage record in the root index front matter. */
export interface FitProviderRecord extends ProviderRecord {
  inventory: { inScope: number; owned: number; unowned: number };
  coverage: {
    complete: boolean;
    filesSeen: number;
    filesAnalyzed: number;
    gaps: Array<{ kind: string; path?: string; detail: string }>;
  };
  dependencies: {
    internalImports: number;
    crossUnitEdges: number;
    unresolvedImports: number;
  };
}

/** The options a fit reads. */
export interface FitOptions {
  /** The repository root whose clean HEAD is analyzed. */
  repoRoot: string;
  /** The chosen architecture directory; any path, including outside the repo. */
  destination: string;
  /** The git seam: HEAD resolution, the dirty check, and the clean worktree. */
  git: GitRun;
  /** Optional commit to record as the described commit; defaults to HEAD. */
  describeCommit?: string;
  /** Test seam: override the fact adapters; defaults to the production pair. */
  adapters?: { natives?: FactAdapter[]; fallback?: FactAdapter };
}

/** The coverage summary a fit reports. */
export interface FitCoverageSummary {
  complete: boolean;
  claim: "complete" | "gap";
  gaps: number;
  kindCounts: Record<string, number>;
  languages: Array<{
    language: string;
    complete: boolean;
    filesSeen: number;
    filesAnalyzed: number;
    gaps: number;
  }>;
}

/** Everything a fit produced and wrote. */
export interface FitResult {
  destination: string;
  reportPath: string;
  describedCommit: string;
  written: string[];
  units: string[];
  assumptions: FitAssumption[];
  providers: FitProviderRecord[];
  coverage: FitCoverageSummary;
  validation: { ok: boolean; refusals: Refusal[] };
}

// ─── Path and text helpers ────────────────────────────────────────────────────

function dirOfPath(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? "" : path.slice(0, at);
}

function baseOfPath(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? path : path.slice(at + 1);
}

function stemOfFile(file: string): string {
  const base = baseOfPath(file);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * A leaf unit named `index` would be written to `<parent>/index.md`, the file
 * the model reserves for the parent directory unit, so the slug is reserved.
 */
const RESERVED_SLUGS = new Set(["index"]);

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = slug === "" ? "unit" : slug;
  return RESERVED_SLUGS.has(base) ? `${base}-module` : base;
}

function uniqueSlug(base: string, used: Set<string>): string {
  let slug = base;
  let counter = 2;
  while (used.has(slug)) {
    slug = `${base}-${counter}`;
    counter += 1;
  }
  used.add(slug);
  return slug;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** The review-note line placed at the place an assumption landed. */
function noteLine(number: number, text: string): string {
  return (
    `<div data-arch-note="assumption ${number}">` +
    `<b>Assumption ${number}</b>: ${escapeHtml(text)}</div>`
  );
}

function commonDir(files: string[]): string {
  let parts: string[] | null = null;
  for (const file of files) {
    const dirParts = dirOfPath(file)
      .split("/")
      .filter((part) => part !== "");
    if (parts === null) {
      parts = dirParts;
      continue;
    }
    let i = 0;
    while (i < parts.length && i < dirParts.length && parts[i] === dirParts[i])
      i += 1;
    parts = parts.slice(0, i);
  }
  return (parts ?? []).join("/");
}

function normalizeResolved(resolved: string): string {
  let value = resolved.split(sep).join("/");
  while (value.startsWith("./")) value = value.slice(2);
  return value;
}

function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@") && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

// ─── Destination guard ────────────────────────────────────────────────────────

function assertDestinationFree(destination: string, reportPath: string): void {
  if (existsSync(destination)) {
    const stat = statSync(destination);
    if (!stat.isDirectory()) {
      throw new Error(
        `destination '${destination}' is a file, not a directory; a fit never overwrites an existing architecture`,
      );
    }
    if (existsSync(join(destination, "index.md"))) {
      throw new Error(
        `destination '${destination}' already holds an architecture description (index.md); a fit never overwrites an existing architecture`,
      );
    }
    const entries = readdirSync(destination);
    if (entries.length > 0) {
      throw new Error(
        `destination '${destination}' already holds conflicting files (${entries.sort().join(", ")}); a fit writes only into an empty or new destination`,
      );
    }
  }
  if (existsSync(reportPath)) {
    throw new Error(
      `report path '${reportPath}' already exists; a fit never overwrites the report beside the architecture`,
    );
  }
}

// ─── Unit derivation from facts ───────────────────────────────────────────────

interface UnitDraft {
  name: string;
  id: string;
  parent: string;
  selectors: Selector[];
  relDir?: string;
  file?: string;
  scopeFiles: string[];
  childNames: string[];
  subdivided: boolean;
  /** Files in the scope that match no derived child, named not swallowed. */
  unmapped: string[];
}

function deriveUnits(files: string[]): {
  drafts: UnitDraft[];
  scopeRoot: string;
} {
  const sorted = [...new Set(files)].sort();
  const scopeRoot = commonDir(sorted);
  const byDir = new Map<string, string[]>();
  for (const file of sorted) {
    const dir = dirOfPath(file);
    const list = byDir.get(dir) ?? [];
    list.push(file);
    byDir.set(dir, list);
  }
  const childDirsOf = (dir: string): string[] => {
    const prefix = dir === "" ? "" : `${dir}/`;
    const found = new Set<string>();
    for (const candidate of byDir.keys()) {
      if (candidate === dir) continue;
      if (!candidate.startsWith(prefix)) continue;
      const rest = candidate.slice(prefix.length);
      if (rest === "") continue;
      const first = rest.split("/")[0];
      if (first !== "") found.add(`${prefix}${first}`);
    }
    return [...found].sort();
  };
  const filesUnder = (dir: string): string[] => {
    if (dir === "") return [...sorted];
    const prefix = `${dir}/`;
    return sorted.filter((file) => file.startsWith(prefix));
  };

  const drafts: UnitDraft[] = [];

  const registerDir = (relDir: string, parent: string, id: string): string => {
    const name = parent === "" ? id : `${parent}/${id}`;
    const childDirs = childDirsOf(relDir);
    const directFiles = byDir.get(relDir) ?? [];
    const draft: UnitDraft = {
      name,
      id,
      parent,
      selectors: [{ form: "path-prefix", value: relDir }],
      relDir,
      scopeFiles: filesUnder(relDir),
      childNames: [],
      subdivided: childDirs.length > 0,
      unmapped: [],
    };
    drafts.push(draft);
    if (childDirs.length === 0) return name;
    const used = new Set<string>();
    for (const childDir of childDirs) {
      const childId = uniqueSlug(slugify(baseOfPath(childDir)), used);
      draft.childNames.push(registerDir(childDir, name, childId));
    }
    for (const file of directFiles) {
      const base = slugify(stemOfFile(file));
      if (used.has(base)) {
        // A child directory already carries this name. Never invent a name or
        // swallow the file into the parent: name it as unmapped.
        draft.unmapped.push(file);
        continue;
      }
      const fileId = uniqueSlug(base, used);
      const fileDraft: UnitDraft = {
        name: `${name}/${fileId}`,
        id: fileId,
        parent: name,
        selectors: [{ form: "path", value: file }],
        file,
        scopeFiles: [file],
        childNames: [],
        subdivided: false,
        unmapped: [],
      };
      drafts.push(fileDraft);
      draft.childNames.push(fileDraft.name);
    }
    draft.childNames.sort();
    return name;
  };

  const usedRoot = new Set<string>();
  for (const childDir of childDirsOf(scopeRoot)) {
    const id = uniqueSlug(slugify(baseOfPath(childDir)), usedRoot);
    registerDir(childDir, "", id);
  }
  for (const file of byDir.get(scopeRoot) ?? []) {
    const id = uniqueSlug(slugify(stemOfFile(file)), usedRoot);
    drafts.push({
      name: id,
      id,
      parent: "",
      selectors: [{ form: "path", value: file }],
      file,
      scopeFiles: [file],
      childNames: [],
      subdivided: false,
      unmapped: [],
    });
  }
  drafts.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return { drafts, scopeRoot };
}

function provisionalUnit(draft: UnitDraft): ArchitectureUnit {
  return {
    id: draft.id,
    name: draft.name,
    parent: draft.parent,
    selectors: draft.selectors,
    declaredRelationships: [],
    intendedApi: [],
    externalRules: { allow: [], forbid: [] },
    exceptions: [],
    undeclaredEdges: [],
    sections: {
      responsibility: "",
      boundary: "",
      rationale: "",
      owns: [],
      doesNotOwn: [],
      provides: [],
      relationships: [],
      observed: [],
    },
  };
}

// ─── Edges and evidence ───────────────────────────────────────────────────────

interface EdgeSite {
  path: string;
  line?: number;
  specifier: string;
  producer: string;
  tier: Tier;
  version: string;
  derivedFrom?: "path";
}

interface UnitEdge {
  from: string;
  to: string;
  sites: EdgeSite[];
}

const TIER_STRENGTH: Record<Tier, number> = { E1: 3, E2: 2, E3: 1 };

function strongestTier(tiers: Tier[]): Tier {
  return [...tiers].sort((a, b) => TIER_STRENGTH[b] - TIER_STRENGTH[a])[0];
}

function ownersForResolved(
  resolved: string,
  ownerOf: Map<string, string>,
  files: string[],
): string[] {
  const direct = ownerOf.get(resolved);
  if (direct !== undefined) return [direct];
  const prefix = `${resolved.replace(/\/+$/, "")}/`;
  const owners = new Set<string>();
  for (const file of files) {
    if (!file.startsWith(prefix)) continue;
    const owner = ownerOf.get(file);
    if (owner !== undefined) owners.add(owner);
  }
  return [...owners].sort();
}

function siteSummary(site: EdgeSite): string {
  const where =
    site.line === undefined ? site.path : `${site.path}:${site.line}`;
  return `${where} imports ${site.specifier}`;
}

function evidenceSummary(edge: UnitEdge): string {
  const strongest = strongestTier(edge.sites.map((site) => site.tier));
  const representative =
    edge.sites.find((site) => site.tier === strongest) ?? edge.sites[0];
  const pathDerived = edge.sites.some(
    (site) => site.derivedFrom === "path" && site.tier === strongest,
  );
  return (
    `${representative.producer} ${strongest} ${representative.version}` +
    `${pathDerived ? ", path-derived" : ""}`
  );
}

function relationshipLabel(target: string): string {
  return `imports from ${target}`;
}

// ─── Prose helpers ────────────────────────────────────────────────────────────

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

function proseBasis(parts: unknown): string {
  const digest = createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex");
  return `sha256:${digest.slice(0, 12)}`;
}

function coverageLineFor(
  files: string[],
  fileByPath: Map<string, FileFact>,
  facts: FactSet,
): { text: string; complete: boolean } {
  const records = files
    .map((file) => fileByPath.get(file))
    .filter((record): record is FileFact => record !== undefined);
  const analyzed = records.filter((record) => record.complete).length;
  const incompleteFiles = records
    .filter((record) => !record.complete)
    .map((record) => record.path);
  const languages = languagesFor(files, fileByPath);
  const coverages = languages
    .map((language) =>
      facts.languages.find((record) => record.language === language),
    )
    .filter((record): record is Coverage => record !== undefined);
  const languageComplete =
    coverages.length === languages.length &&
    coverages.every((record) => record.complete);
  const complete =
    files.length > 0 && incompleteFiles.length === 0 && languageComplete;
  if (complete) {
    return {
      complete: true,
      text:
        `coverage: ${analyzed} of ${files.length} files analyzed; ` +
        `${languages.join(", ")} coverage complete`,
    };
  }
  const gapKinds = [
    ...new Set(
      facts.gaps
        .filter((gap) => languages.includes(gap.language))
        .map((gap) => gap.kind),
    ),
  ].sort();
  const details: string[] = [];
  if (incompleteFiles.length > 0) {
    details.push(`incomplete files: ${incompleteFiles.join(", ")}`);
  }
  if (gapKinds.length > 0)
    details.push(`recorded gap kinds: ${gapKinds.join(", ")}`);
  return {
    complete: false,
    text:
      `coverage: incomplete; ${analyzed} of ${files.length} files analyzed; ` +
      `${languages.join(", ") || "no language"} language coverage incomplete` +
      `${details.length > 0 ? ` (${details.join("; ")})` : ""}`,
  };
}

function languagesFor(
  files: string[],
  fileByPath: Map<string, FileFact>,
): string[] {
  const languages = new Set<string>();
  for (const file of files) {
    const record = fileByPath.get(file);
    if (record !== undefined) languages.add(record.language);
  }
  return [...languages].sort();
}

function evidenceLineFor(
  languages: string[],
  facts: FactSet,
): string | undefined {
  if (languages.length === 0) return undefined;
  const parts = languages.map((language) => {
    const coverage = facts.languages.find(
      (record) => record.language === language,
    );
    const provider =
      facts.providers.find((record) => record.language === language) ??
      coverage?.provenance;
    if (provider === undefined) return language;
    return (
      `${language} via ${provider.producer} ${provider.version} ` +
      `(${provider.tier})`
    );
  });
  return `evidence: ${parts.join("; ")}`;
}

// ─── Assumption plan ──────────────────────────────────────────────────────────

interface AssumptionPlan {
  number: number;
  text: string;
  /** Which artifact place the review note lands in. */
  landing:
    | { kind: "overview" }
    | { kind: "responsibility"; unit: string }
    | { kind: "observed"; unit: string }
    | { kind: "relationship"; unit: string };
}

interface FitModelInput {
  facts: FactSet;
  commit: string;
  /** True when the recorded commit is not the analyzed HEAD commit. */
  commitOverridden: boolean;
}

interface FitModel {
  arch: Architecture;
  drafts: UnitDraft[];
  ownerOf: Map<string, string>;
  assumptions: AssumptionPlan[];
  providers: FitProviderRecord[];
  coverage: FitCoverageSummary;
  claim: DependencyClaim;
}

function buildAssumptionPlans(
  parts: Array<Omit<AssumptionPlan, "number">>,
): AssumptionPlan[] {
  return parts.map((part, index) => ({ ...part, number: index + 1 }));
}

function buildFitModel(input: FitModelInput): FitModel {
  const { facts, commit } = input;
  const files = facts.files.map((record) => record.path).sort();
  const fileByPath = new Map(
    facts.files.map((record) => [record.path, record]),
  );
  const { drafts } = deriveUnits(files);

  // Ownership resolves through the model's selectors, one owner per file.
  const provisional: Architecture = {
    rootDir: "",
    describedCommit: commit,
    units: Object.fromEntries(
      drafts.map((draft) => [draft.name, provisionalUnit(draft)]),
    ),
  };
  const ownerOf = new Map<string, string>();
  for (const file of files) {
    const resolution = resolveOwner(provisional, file);
    const owner = resolution.owner ?? resolution.tied[0];
    if (owner !== undefined && owner !== "") ownerOf.set(file, owner);
  }

  // Unit edges from resolved internal imports, grounded in each unit's owner.
  const edgeMap = new Map<string, UnitEdge>();
  for (const imported of facts.imports as ImportFact[]) {
    if (imported.resolution !== "resolved") continue;
    const from = ownerOf.get(imported.path);
    if (from === undefined) continue;
    const resolved = imported.resolved;
    if (resolved === undefined || resolved.trim() === "") continue;
    for (const to of ownersForResolved(
      normalizeResolved(resolved),
      ownerOf,
      files,
    )) {
      if (to === from) continue;
      const key = `${from}\u0000${to}`;
      const edge = edgeMap.get(key) ?? { from, to, sites: [] };
      edge.sites.push({
        path: imported.path,
        ...(imported.line !== undefined ? { line: imported.line } : {}),
        specifier: imported.specifier,
        producer: imported.provenance.producer,
        tier: imported.provenance.tier,
        version: imported.provenance.version,
        ...(imported.derivedFrom !== undefined
          ? { derivedFrom: imported.derivedFrom }
          : {}),
      });
      edgeMap.set(key, edge);
    }
  }
  const edges = [...edgeMap.values()].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );

  // External packages each unit imports (external packages plus builtins).
  const externalByUnit = new Map<string, Map<string, number>>();
  for (const imported of facts.imports) {
    const owner = ownerOf.get(imported.path);
    if (owner === undefined) continue;
    let name: string | undefined;
    if (imported.resolution === "external") {
      name = packageNameOf(imported.specifier);
    } else if (imported.resolution === "builtin") {
      name = imported.resolved ?? imported.specifier;
    }
    if (name === undefined || name === "") continue;
    const counts = externalByUnit.get(owner) ?? new Map<string, number>();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    externalByUnit.set(owner, counts);
  }

  // Exported declarations per unit: the authored symbol list from real exports.
  const apiByUnit = new Map<string, string[]>();
  for (const declaration of facts.declarations) {
    if (declaration.exported !== true) continue;
    if (declaration.containing !== undefined && declaration.containing !== "")
      continue;
    const owner = ownerOf.get(declaration.path);
    if (owner === undefined) continue;
    const list = apiByUnit.get(owner) ?? [];
    if (!list.includes(declaration.name)) list.push(declaration.name);
    apiByUnit.set(owner, list);
  }
  for (const [name, list] of apiByUnit) apiByUnit.set(name, list.sort());

  const claim = dependencyClaim(facts);

  // Per-unit scope, ownership and tiling computed from selectors and facts.
  interface UnitFacts {
    draft: UnitDraft;
    ownedFiles: string[];
    scopeFiles: string[];
    childOwned: string[];
    gaps: string[];
    edges: UnitEdge[];
    packages: Array<{ name: string; count: number }>;
    api: string[];
    coverage: { text: string; complete: boolean };
  }
  const unitFacts = new Map<string, UnitFacts>();
  for (const draft of drafts) {
    const scope = draft.scopeFiles;
    const owned = draft.subdivided
      ? []
      : scope.filter((file) => ownerOf.get(file) === draft.name);
    const childOwned = draft.subdivided
      ? scope.filter((file) => {
          const owner = ownerOf.get(file);
          return (
            owner !== undefined &&
            owner !== draft.name &&
            owner.startsWith(`${draft.name}/`)
          );
        })
      : [];
    const gaps = draft.subdivided
      ? scope.filter((file) => !childOwned.includes(file))
      : [];
    unitFacts.set(draft.name, {
      draft,
      ownedFiles: owned,
      scopeFiles: scope,
      childOwned,
      gaps,
      edges: edges.filter((edge) => edge.from === draft.name),
      packages: [...(externalByUnit.get(draft.name) ?? new Map())]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name, "en")),
      api: apiByUnit.get(draft.name) ?? [],
      coverage: coverageLineFor(scope, fileByPath, facts),
    });
  }

  // ── Assumption plan, numbered deterministically ────────────────────────────
  const planParts: Array<Omit<AssumptionPlan, "number">> = [];
  planParts.push({
    text: "The Overview and unit prose were drafted from the extracted facts and need review.",
    landing: { kind: "overview" },
  });
  const anyIncomplete = facts.languages.some((record) => !record.complete);
  if (!claim.complete || anyIncomplete) {
    const coverageText = facts.languages
      .map(
        (record) =>
          `${record.language} ${record.filesAnalyzed} of ${record.filesSeen} files analyzed (${record.complete ? "complete" : "incomplete"})`,
      )
      .join("; ");
    const kinds = [...new Set(claim.gaps.map((gap) => gap.kind))].sort();
    planParts.push({
      text:
        `Analysis is partial: ${coverageText || "no language coverage recorded"}; ` +
        `${claim.gaps.length} gap(s) recorded (${kinds.join(", ") || "none"}); ` +
        "an absent edge is a gap, not a claim.",
      landing: { kind: "overview" },
    });
  }
  if (input.commitOverridden) {
    planParts.push({
      text: `The recorded described commit is ${commit}, while the analysis ran at HEAD ${facts.commit}.`,
      landing: { kind: "overview" },
    });
  }
  for (const draft of drafts) {
    const factsForUnit = unitFacts.get(draft.name)!;
    if (factsForUnit.gaps.length > 0) {
      planParts.push({
        text:
          `Files matching no child of ${draft.name}: ${factsForUnit.gaps.join(", ")}; ` +
          "create a sub-unit for them.",
        landing: { kind: "observed", unit: draft.name },
      });
    }
  }
  for (const draft of drafts) {
    const factsForUnit = unitFacts.get(draft.name)!;
    const packageNames = factsForUnit.packages.map((pkg) => pkg.name);
    const externalClause =
      packageNames.length > 0
        ? `, with its observed external packages allowed (${packageNames.join(", ")})`
        : "";
    if (draft.subdivided) {
      planParts.push({
        text:
          `Assumed ${draft.name} is one unit covering the files under ${draft.relDir}, ` +
          `subdivided into ${draft.childNames.length} sub-unit(s)${externalClause}.`,
        landing: { kind: "responsibility", unit: draft.name },
      });
    } else if (draft.file !== undefined) {
      planParts.push({
        text: `Assumed ${draft.name} is one unit owning the single file ${draft.file}${externalClause}.`,
        landing: { kind: "responsibility", unit: draft.name },
      });
    } else {
      planParts.push({
        text: `Assumed ${draft.name} is one unit covering the files under ${draft.relDir}${externalClause}.`,
        landing: { kind: "responsibility", unit: draft.name },
      });
    }
  }
  for (const draft of drafts) {
    const factsForUnit = unitFacts.get(draft.name)!;
    if (factsForUnit.edges.length === 0) continue;
    const targets = factsForUnit.edges.map((edge) => edge.to).sort();
    planParts.push({
      text:
        `Assumed the observed dependencies of ${draft.name} on ${targets.join(", ")} ` +
        "are declared relationships.",
      landing: { kind: "relationship", unit: draft.name },
    });
  }
  const assumptions = buildAssumptionPlans(planParts);

  // ── Units ──────────────────────────────────────────────────────────────────
  const units: Record<string, ArchitectureUnit> = {};
  for (const draft of drafts) {
    const factsForUnit = unitFacts.get(draft.name)!;
    const languages = languagesFor(factsForUnit.scopeFiles, fileByPath);
    const claimForUnit = dependencyClaim(facts, languages);
    const boundaries = assumptions.filter(
      (assumption) =>
        assumption.landing.kind === "responsibility" &&
        assumption.landing.unit === draft.name,
    );
    const gapAssumptions = assumptions.filter(
      (assumption) =>
        assumption.landing.kind === "observed" &&
        assumption.landing.unit === draft.name,
    );
    const relationshipAssumptions = assumptions.filter(
      (assumption) =>
        assumption.landing.kind === "relationship" &&
        assumption.landing.unit === draft.name,
    );

    const packageNames = factsForUnit.packages.map((pkg) => pkg.name);
    const declaredRelationships = factsForUnit.edges.map((edge) => ({
      target: edge.to,
      kind: "depends-on",
      label: relationshipLabel(edge.to),
    }));
    const firstEdgeTarget = factsForUnit.edges[0]?.to;
    const relationships: RelationshipProse[] = factsForUnit.edges.map(
      (edge) => {
        const samples = edge.sites
          .slice(0, 3)
          .map((site) => siteSummary(site))
          .join("; ");
        const base =
          `Observed ${edge.sites.length} import site(s) from ${edge.to}: ${samples}. ` +
          `Evidence: ${evidenceSummary(edge)}.`;
        const notes =
          edge.to === firstEdgeTarget
            ? relationshipAssumptions.map((assumption) =>
                noteLine(assumption.number, assumption.text),
              )
            : [];
        return {
          target: edge.to,
          kind: "depends-on",
          heading: `Relationship: ${edge.to} (depends-on)`,
          body: [base, "", ...notes].join("\n").trim(),
        };
      },
    );

    const observed: string[] = [];
    if (draft.subdivided) {
      observed.push(
        `no direct ownership: subdivided into ${draft.childNames.join(", ")}`,
      );
      observed.push(`children: ${draft.childNames.join(", ")}`);
      observed.push(
        `scope files: ${factsForUnit.scopeFiles.length}, ` +
          `owned by sub-units: ${factsForUnit.childOwned.length}, ` +
          `gaps: ${factsForUnit.gaps.length > 0 ? factsForUnit.gaps.join(", ") : "none"}`,
      );
      if (factsForUnit.gaps.length > 0) {
        observed.push(
          `unmapped files: ${factsForUnit.gaps.join(", ")}; create a sub-unit for them`,
        );
      }
    } else {
      for (const edge of factsForUnit.edges) {
        const samples = edge.sites
          .slice(0, 3)
          .map((site) => siteSummary(site))
          .join("; ");
        observed.push(
          `depends on ${edge.to}: ${edge.sites.length} reference site(s) (${samples}) ` +
            `[${evidenceSummary(edge)}]`,
        );
      }
      if (factsForUnit.edges.length === 0) {
        observed.push(
          claimForUnit.complete
            ? "no outgoing dependency on another unit"
            : `no outgoing dependency observed; the dependency claim is a gap ` +
                `(${claimForUnit.gaps.length} recorded gap(s)), so this is not a claim`,
        );
      }
      observed.push(`owned files: ${factsForUnit.ownedFiles.length}`);
      observed.push(
        `external packages: ${
          factsForUnit.packages.length > 0
            ? factsForUnit.packages
                .map((pkg) => `${pkg.name} (${pkg.count})`)
                .join(", ")
            : "none"
        }`,
      );
      observed.push("external rules: all observed packages allowed");
    }
    observed.push(factsForUnit.coverage.text);
    const evidence = evidenceLineFor(languages, facts);
    if (evidence !== undefined) observed.push(evidence);
    const observedNotes = gapAssumptions.map((assumption) =>
      noteLine(assumption.number, assumption.text),
    );

    const responsibilityBase = draft.subdivided
      ? `The ${draft.name} unit covers the files under ${draft.relDir} and is ` +
        `subdivided into ${draft.childNames.length} sub-unit(s): ` +
        `${draft.childNames.join(", ")}.`
      : draft.file !== undefined
        ? `The ${draft.name} unit owns the single module ${draft.file}.`
        : `The ${draft.name} unit owns ${factsForUnit.ownedFiles.length} ` +
          `analyzed file(s) under ${draft.relDir}.`;
    const boundaryBase = draft.subdivided
      ? `Covers the subtree under ${draft.relDir}; every covered file is owned by one of its sub-units.`
      : draft.file !== undefined
        ? `Owns ${draft.file}; anything outside it belongs to another unit.`
        : `Owns the source under ${draft.relDir}; anything outside its selectors belongs to another unit.`;
    const rationaleBase = draft.subdivided
      ? `The directory holds sub-directories with analyzed files, so the unit is ` +
        `subdivided so every child owns a disjoint part of the scope.`
      : draft.file !== undefined
        ? `The file sits directly in ${dirOfPath(draft.file) || "the repository root"}; ` +
          `the unit boundary follows the source layout.`
        : `The source layout groups these files under ${draft.relDir}; ` +
          `the unit boundary follows that directory.`;

    const owns = draft.subdivided
      ? []
      : factsForUnit.ownedFiles.map((file) => file);
    const doesNotOwn: DoesNotOwnEntry[] = draft.subdivided
      ? draft.childNames.map((child) => ({
          what: `the code of ${child}`,
          unit: child,
        }))
      : factsForUnit.edges.map((edge) => ({
          what: `the code owned by ${edge.to}`,
          unit: edge.to,
        }));
    const provides =
      factsForUnit.api.length > 0
        ? chunk(factsForUnit.api, 20).map(
            (names) => `exported symbols (${names.join(", ")})`,
          )
        : draft.subdivided || factsForUnit.ownedFiles.length === 0
          ? []
          : ["no exported symbols were observed"];

    units[draft.name] = {
      id: draft.id,
      name: draft.name,
      parent: draft.parent,
      selectors: draft.selectors,
      declaredRelationships,
      intendedApi: factsForUnit.api,
      externalRules: { allow: packageNames, forbid: [] },
      exceptions: [],
      undeclaredEdges: [],
      proseBasis: proseBasis({
        edges: factsForUnit.edges.map((edge) => ({
          target: edge.to,
          sites: edge.sites.length,
        })),
        owned: factsForUnit.ownedFiles.length,
        external: packageNames,
        exports: factsForUnit.api,
        coverage: factsForUnit.coverage.text,
        claim: claimForUnit.claim,
      }),
      sections: {
        responsibility: [
          responsibilityBase,
          ...boundaries.map((assumption) =>
            noteLine(assumption.number, assumption.text),
          ),
        ].join("\n\n"),
        boundary: boundaryBase,
        rationale: rationaleBase,
        owns,
        doesNotOwn,
        provides,
        relationships,
        observed: [
          ...observed,
          ...(observedNotes.length > 0 ? [""] : []),
          ...observedNotes,
        ],
      },
      extra: {},
    };
  }

  // ── Root index ─────────────────────────────────────────────────────────────
  const claimed = new Set<string>();
  for (const factsForUnit of unitFacts.values()) {
    for (const file of factsForUnit.ownedFiles) claimed.add(file);
  }
  const providerRecords = buildProviderRecords(facts, claimed, edges);

  const languageCoverage = facts.languages.map((record) => ({
    language: record.language,
    complete: record.complete,
    filesSeen: record.filesSeen,
    filesAnalyzed: record.filesAnalyzed,
    gaps: facts.gaps.filter((gap) => gap.language === record.language).length,
  }));
  const kindCounts: Record<string, number> = {};
  for (const gap of claim.gaps)
    kindCounts[gap.kind] = (kindCounts[gap.kind] ?? 0) + 1;
  const coverage: FitCoverageSummary = {
    complete:
      claim.complete && facts.languages.every((record) => record.complete),
    claim: claim.claim,
    gaps: claim.gaps.length,
    kindCounts,
    languages: languageCoverage,
  };

  const overviewLines: string[] = [];
  const providerSummaries = facts.providers.map(
    (provider) =>
      `${provider.language} via ${provider.producer} ${provider.version} ` +
      `(${provider.tier}, ${provider.role})`,
  );
  overviewLines.push(
    `Fitted at ${commit} from ${files.length} analyzed file(s) in ` +
      `${languageCoverage.map((record) => record.language).join(", ") || "no language"}` +
      `${providerSummaries.length > 0 ? ` with ${providerSummaries.join("; ")}` : ""}.`,
  );
  overviewLines.push(
    `Coverage: ${
      languageCoverage
        .map(
          (record) =>
            `${record.language} ${record.filesAnalyzed} of ${record.filesSeen} files analyzed (${record.complete ? "complete" : "incomplete"})`,
        )
        .join("; ") || "no language coverage recorded"
    }.`,
  );
  if (claim.complete && coverage.complete) {
    overviewLines.push(
      "Dependency claim: complete; an absent edge means no dependency where coverage is complete.",
    );
  } else {
    const kinds = Object.entries(kindCounts)
      .map(([kind, count]) => `${kind} ${count}`)
      .join(", ");
    overviewLines.push(
      `Partial analysis: the dependency claim is a gap (${claim.gaps.length} recorded gap(s)` +
        `${kinds ? `: ${kinds}` : ""}); an absent edge is a gap, not a claim.`,
    );
  }
  const overviewNotes = assumptions
    .filter((assumption) => assumption.landing.kind === "overview")
    .map((assumption) => noteLine(assumption.number, assumption.text));
  overviewLines.push("", ...overviewNotes);

  const arch: Architecture = {
    rootDir: "",
    describedCommit: commit,
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: commit,
      providers: providerRecords,
      replacement_history: [],
    },
    overview: overviewLines.join("\n"),
    legend: renderLegend("regular"),
    units,
  };

  // Diagrams from the stored model: the root always, a unit when subdivided.
  if (drafts.length > 0) arch.diagram = renderDiagram(arch, "root");
  for (const unit of Object.values(arch.units)) {
    const hasChildren = Object.keys(arch.units).some((name) =>
      name.startsWith(`${unit.name}/`),
    );
    if (hasChildren) unit.sections.diagram = renderDiagram(arch, unit.name);
  }

  return {
    arch,
    drafts,
    ownerOf,
    assumptions,
    providers: providerRecords,
    coverage,
    claim,
  };
}

function buildProviderRecords(
  facts: FactSet,
  claimed: Set<string>,
  edges: UnitEdge[],
): FitProviderRecord[] {
  const languageOfFile = new Map(
    facts.files.map((file) => [file.path, file.language]),
  );
  return facts.providers.map((provider) => {
    const coverage = facts.languages.find(
      (record) => record.language === provider.language,
    );
    const languageFiles = facts.files.filter(
      (file) => file.language === provider.language,
    );
    const owned = languageFiles.filter((file) => claimed.has(file.path)).length;
    const languageImports = facts.imports.filter(
      (imported) => imported.language === provider.language,
    );
    const crossUnitEdges = edges.filter((edge) =>
      edge.sites.some(
        (site) => languageOfFile.get(site.path) === provider.language,
      ),
    ).length;
    return {
      language: provider.language,
      producer: provider.producer,
      tier: provider.tier,
      version: provider.version,
      role: provider.role,
      ...(provider.grammar !== undefined ? { grammar: provider.grammar } : {}),
      inventory: {
        inScope: languageFiles.length,
        owned,
        unowned: languageFiles.length - owned,
      },
      coverage: {
        complete: coverage?.complete === true,
        filesSeen: coverage?.filesSeen ?? languageFiles.length,
        filesAnalyzed:
          coverage?.filesAnalyzed ??
          languageFiles.filter((file) => file.complete).length,
        gaps: facts.gaps
          .filter((gap) => gap.language === provider.language)
          .map((gap) => ({
            kind: gap.kind,
            ...(gap.path !== undefined ? { path: gap.path } : {}),
            detail: gap.detail,
          })),
      },
      dependencies: {
        internalImports: languageImports.filter(
          (imported) => imported.resolution === "resolved",
        ).length,
        crossUnitEdges,
        unresolvedImports: languageImports.filter(
          (imported) => imported.resolution === "unresolved",
        ).length,
      },
    };
  });
}

// ─── Writing ──────────────────────────────────────────────────────────────────

function unitRelativeMarkdownPath(name: string, hasChildren: boolean): string {
  const segments = name.split("/");
  if (hasChildren) return [...segments, "index.md"].join("/");
  return [...segments.slice(0, -1), `${segments[segments.length - 1]}.md`].join(
    "/",
  );
}

function scanNoteLine(path: string, number: number): number | undefined {
  const lines = readFileSync(path, "utf-8").split("\n");
  const marker = `data-arch-note="assumption ${number}"`;
  const index = lines.findIndex((line) => line.includes(marker));
  return index === -1 ? undefined : index + 1;
}

function renderReport(input: {
  model: FitModel;
  describedCommit: string;
  headCommit: string;
  assumptions: FitAssumption[];
}): string {
  const { model, describedCommit, headCommit, assumptions } = input;
  const lines: string[] = [];
  lines.push("# Architecture fit report", "");
  lines.push(`Described commit: ${describedCommit}`);
  if (describedCommit !== headCommit) {
    lines.push(`Analyzed HEAD: ${headCommit}`);
  }
  lines.push(`Units: ${model.drafts.length}`);
  lines.push("");
  lines.push("## Providers", "");
  for (const record of model.providers) {
    lines.push(
      `- ${record.language}: producer ${record.producer}, tier ${record.tier}, ` +
        `version ${record.version}, role ${record.role}` +
        `${record.grammar !== undefined ? `, grammar ${record.grammar}` : ""}`,
    );
    lines.push(
      `  - inventory: ${record.inventory.owned} of ${record.inventory.inScope} ` +
        `in-scope files owned, ${record.inventory.unowned} unowned`,
    );
    lines.push(
      `  - coverage: ${record.coverage.complete ? "complete" : "incomplete"}, ` +
        `${record.coverage.filesAnalyzed} of ${record.coverage.filesSeen} files analyzed`,
    );
    lines.push(
      `  - dependencies: ${record.dependencies.internalImports} internal imports, ` +
        `${record.dependencies.crossUnitEdges} cross-unit edges, ` +
        `${record.dependencies.unresolvedImports} unresolved imports`,
    );
  }
  if (model.providers.length === 0) lines.push("- none recorded");
  lines.push("");
  lines.push("## Coverage", "");
  for (const record of recordCoverage(model)) lines.push(`- ${record}`);
  lines.push("");
  if (model.coverage.complete) {
    lines.push(
      "Dependency claim: complete; an absent edge means no dependency where coverage is complete.",
    );
  } else {
    lines.push(
      `Partial analysis: the dependency claim is a gap ` +
        `(${model.coverage.gaps} recorded gap(s)); an absent edge is a gap, not a claim.`,
    );
  }
  lines.push("");
  lines.push("### Gaps", "");
  if (model.claim.gaps.length === 0) {
    lines.push("- none recorded");
  } else {
    for (const gap of model.claim.gaps) {
      lines.push(
        `- [${gap.language}/${gap.kind}]${gap.path !== undefined ? ` ${gap.path}:` : ""} ${gap.detail}`,
      );
    }
  }
  lines.push("");
  lines.push("## Units", "");
  for (const draft of model.drafts) {
    const scope = draft.file !== undefined ? draft.file : `${draft.relDir}/`;
    lines.push(
      `- ${draft.name} (${draft.subdivided ? "subdivided" : "leaf"}): ${scope}`,
    );
  }
  if (model.drafts.length === 0) lines.push("- none derived");
  lines.push("");
  lines.push("## Assumptions", "");
  if (assumptions.length === 0) {
    lines.push("No assumptions were made.");
  } else {
    for (const assumption of assumptions) {
      lines.push(
        `${assumption.number}. ${assumption.text} (landed at \`${assumption.file}:${assumption.line}\`)`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

function recordCoverage(model: FitModel): string[] {
  return model.coverage.languages.map(
    (record) =>
      `${record.language}: ${record.complete ? "complete" : "incomplete"}, ` +
      `${record.filesAnalyzed} of ${record.filesSeen} files analyzed, ` +
      `${record.gaps} gap(s)`,
  );
}

async function resolveDescribeCommit(
  repoRoot: string,
  git: GitRun,
  ref: string,
): Promise<string> {
  try {
    const resolved = (
      await git(["-C", repoRoot, "rev-parse", "--verify", `${ref}^{commit}`])
    ).trim();
    if (resolved === "") throw new Error("empty revision");
    return resolved;
  } catch {
    throw new Error(`cannot resolve describe_commit '${ref}' to a commit`);
  }
}

/**
 * Fit an architecture description over `repoRoot` at clean HEAD and write it
 * into the chosen destination with its report beside it.
 */
export async function fitArchitecture(options: FitOptions): Promise<FitResult> {
  const destination = resolve(options.destination);
  const reportPath = join(dirname(destination), "report.md");
  assertDestinationFree(destination, reportPath);

  const describeCommit =
    options.describeCommit !== undefined && options.describeCommit.trim() !== ""
      ? await resolveDescribeCommit(
          options.repoRoot,
          options.git,
          options.describeCommit.trim(),
        )
      : undefined;

  const natives = options.adapters?.natives ?? [typescriptAdapter()];
  const fallback =
    options.adapters !== undefined && "fallback" in options.adapters
      ? options.adapters.fallback
      : treesitterAdapter();
  const facts = await extractFacts(options.repoRoot, {
    git: options.git,
    natives,
    ...(fallback !== undefined ? { fallback } : {}),
  });

  const commit = describeCommit ?? facts.commit;
  const model = buildFitModel({
    facts,
    commit,
    commitOverridden:
      describeCommit !== undefined && describeCommit !== facts.commit,
  });

  writeArchitecture(destination, model.arch);

  const hasChildren = (name: string): boolean =>
    Object.keys(model.arch.units).some((other) => other.startsWith(`${name}/`));
  const resolvedAssumptions: FitAssumption[] = [];
  for (const assumption of model.assumptions) {
    const landing = assumption.landing;
    const relFile =
      landing.kind === "overview"
        ? "index.md"
        : unitRelativeMarkdownPath(landing.unit, hasChildren(landing.unit));
    const absFile = join(destination, ...relFile.split("/"));
    const line = scanNoteLine(absFile, assumption.number);
    if (line === undefined) {
      throw new Error(
        `the review note for assumption ${assumption.number} was not written into ${relFile}`,
      );
    }
    resolvedAssumptions.push({
      number: assumption.number,
      text: assumption.text,
      file: relFile,
      line,
    });
  }

  const report = renderReport({
    model,
    describedCommit: commit,
    headCommit: facts.commit,
    assumptions: resolvedAssumptions,
  });
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, report, "utf-8");

  const validation = validateArchitecture(destination);
  const written = [...listMarkdown(destination), reportPath].sort();
  return {
    destination,
    reportPath,
    describedCommit: commit,
    written,
    units: model.drafts.map((draft) => draft.name),
    assumptions: resolvedAssumptions,
    providers: model.providers,
    coverage: model.coverage,
    validation,
  };
}

function listMarkdown(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".md")) out.push(path);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}
