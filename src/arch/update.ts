/**
 * The update pipeline: carry an existing architecture description forward to
 * current HEAD and write the candidate into the working tree beside the
 * committed source as one ordinary description plus the thin review-aid layer.
 *
 * The source architecture's recorded commit is the comparison base. Facts are
 * extracted at that base commit and at HEAD through the one provider-selection
 * seam, compared, and applied to the preserved fitted architecture: authored
 * assignments survive, tool-derived facts are refreshed, new units appear
 * where new code fits nothing existing, newly observed edges are drafted
 * undeclared and open with their evidence, and units whose facts moved carry an
 * open prose recheck. `prose_basis` is copied verbatim from the source and
 * never recomputed for an existing unit.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { GitRun } from "../core/git-profile.js";
import {
  renderReviewAids,
  tierRank,
  CHANGE_TIERS,
  type ChangeTier,
  type ReviewAidAssumption,
  type ReviewAidsSpec,
} from "./aids.js";
import { renderDiagram, renderLegend } from "./diagram.js";
import type { FactSet } from "./fact.js";
import {
  readArchitecture,
  resolveOwner,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
  type DeclaredRelationship,
  type DoesNotOwnEntry,
  type ProseRecheck,
  type RelationshipProse,
  type Selector,
  type UndeclaredEdge,
} from "./model.js";
import {
  buildProviderRecords,
  chunk,
  commonDir,
  coverageSummary,
  deriveUnits,
  dirOfPath,
  evidenceLineFor,
  evidenceSummary,
  observeUnits,
  proseBasisFor,
  relationshipLabel,
  siteSummary,
  uniqueSlug,
  type FitCoverageSummary,
  type FitProviderRecord,
  type UnitEdge,
  type UnitInfo,
  type UnitObservation,
} from "./observe.js";
import {
  extractFacts,
  typescriptAdapter,
  type FactAdapter,
} from "./providers/index.js";
import { treesitterAdapter } from "./providers/treesitter/index.js";
import { validateArchitecture, type Refusal } from "./validate.js";

/** A tier the explaining agent raised above the fact-implied floor. */
export interface TierRaise {
  unit: string;
  tier: ChangeTier;
  why: string;
}

/** One unit's change between the base commit and HEAD. */
export interface UnitChange {
  unit: string;
  status: "added" | "removed" | "changed" | "unchanged";
  tier: ChangeTier | null;
  raised?: { tier: ChangeTier; why: string };
  ownershipAdded: string[];
  ownershipRemoved: string[];
  edgesAdded: string[];
  edgesRemoved: string[];
  newlyDeclaredEdges: string[];
  retiredDeclarations: string[];
  externalAdded: string[];
  externalRemoved: string[];
  exportsAdded: string[];
  exportsRemoved: string[];
  renamedExports: Array<{ from: string; to: string }>;
  contentChanged: boolean;
  changedFiles: string[];
  proseRecheck: ProseRecheck | null;
  childrenAdded: string[];
  childrenRemoved: string[];
  reason: string;
}

/** The whole change summary of one update. */
export interface ChangeSummary {
  baseCommit: string;
  describedCommit: string;
  addedUnits: string[];
  removedUnits: string[];
  changedUnits: string[];
  ownershipChanges: Array<{
    unit: string;
    added: string[];
    removed: string[];
  }>;
  edgesAdded: Array<{ from: string; to: string }>;
  edgesRemoved: Array<{ from: string; to: string }>;
  newlyDeclaredEdges: Array<{ unit: string; target: string }>;
  retiredDeclarations: Array<{ unit: string; target: string }>;
  newExternalDependencies: Array<{ unit: string; package: string }>;
  removedExternalDependencies: Array<{ unit: string; package: string }>;
  exportsAdded: Array<{ unit: string; symbol: string }>;
  exportsRemoved: Array<{ unit: string; symbol: string }>;
  renamedExports: Array<{ unit: string; from: string; to: string }>;
  contentChanges: Array<{ unit: string; files: string[] }>;
  tiers: Record<string, ChangeTier>;
  noChanges: boolean;
}

/** The items the candidate leaves open for review. */
export interface OpenItems {
  undeclaredEdges: Array<{ unit: string; target: string; reason: string }>;
  proseRecheck: Array<{ unit: string; reason: string }>;
  unmappedFiles: Array<{ unit: string; files: string[] }>;
}

/** One numbered assumption the update made, and where its note landed. */
export interface UpdateAssumption {
  number: number;
  text: string;
  file: string;
  line: number;
}

/** The options an update reads. */
export interface UpdateOptions {
  repoRoot: string;
  sourceDir: string;
  git: GitRun;
  tierRaises?: TierRaise[];
  /** Snake-case alias matching the tool argument name. */
  tier_raises?: TierRaise[];
  adapters?: { natives?: FactAdapter[]; fallback?: FactAdapter };
}

/** Everything an update produced and wrote. */
export interface UpdateResult {
  sourceDir: string;
  reportPath: string;
  baseCommit: string;
  describedCommit: string;
  headCommit: string;
  candidateFiles: string[];
  units: string[];
  changes: UnitChange[];
  summary: ChangeSummary;
  openItems: OpenItems;
  assumptions: UpdateAssumption[];
  providers: FitProviderRecord[];
  coverage: FitCoverageSummary;
  validation: { ok: boolean; refusals: Refusal[] };
  tiers: Record<string, ChangeTier>;
  noChanges: boolean;
}

// ─── Small helpers ────────────────────────────────────────────────────────────

function parentOf(name: string): string {
  const at = name.lastIndexOf("/");
  return at === -1 ? "" : name.slice(0, at);
}

function isSubdividedName(names: Set<string>, name: string): boolean {
  for (const other of names) {
    if (other.startsWith(`${name}/`)) return true;
  }
  return false;
}

function unitRelativeMarkdownPath(name: string, hasChildren: boolean): string {
  const segments = name.split("/");
  if (hasChildren) return [...segments, "index.md"].join("/");
  return [...segments.slice(0, -1), `${segments[segments.length - 1]}.md`].join(
    "/",
  );
}

function cloneUnit(unit: ArchitectureUnit): ArchitectureUnit {
  return {
    id: unit.id,
    name: unit.name,
    parent: unit.parent,
    ...(unit.path !== undefined ? { path: unit.path } : {}),
    selectors: unit.selectors.map((selector) => ({ ...selector })),
    declaredRelationships: unit.declaredRelationships.map((rel) => ({
      ...rel,
    })),
    intendedApi: [...unit.intendedApi],
    externalRules: {
      allow: [...(unit.externalRules?.allow ?? [])],
      forbid: [...(unit.externalRules?.forbid ?? [])],
    },
    exceptions: unit.exceptions.map((entry) => ({ ...entry })),
    undeclaredEdges: unit.undeclaredEdges.map((edge) => ({ ...edge })),
    ...(unit.proseBasis !== undefined ? { proseBasis: unit.proseBasis } : {}),
    ...(unit.proseRecheck !== undefined
      ? { proseRecheck: { ...unit.proseRecheck } }
      : {}),
    sections: {
      responsibility: unit.sections.responsibility,
      boundary: unit.sections.boundary,
      rationale: unit.sections.rationale,
      owns: [...unit.sections.owns],
      doesNotOwn: unit.sections.doesNotOwn.map((entry) => ({ ...entry })),
      provides: [...unit.sections.provides],
      relationships: unit.sections.relationships.map((rel) => ({ ...rel })),
      observed: [...unit.sections.observed],
      ...(unit.sections.diagram !== undefined
        ? { diagram: unit.sections.diagram }
        : {}),
    },
    ...(unit.extra !== undefined ? { extra: { ...unit.extra } } : {}),
  };
}

function flattenUnitProse(unit: ArchitectureUnit): string {
  const parts: string[] = [
    unit.sections.responsibility,
    unit.sections.boundary,
    unit.sections.rationale,
    ...unit.sections.owns,
    ...unit.sections.doesNotOwn.map((entry) => `${entry.what} (${entry.unit})`),
    ...unit.sections.provides,
    ...unit.sections.relationships.map((rel) => rel.body),
  ];
  return parts.join("\n");
}

function mentionsToken(text: string, token: string): boolean {
  if (token.trim() === "") return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w/-])${escaped}(?![\\w/-])`).test(text);
}

function edgeEvidence(edge: UnitEdge): string {
  const samples = edge.sites
    .slice(0, 3)
    .map((site) => siteSummary(site))
    .join(", ");
  return `observed at HEAD: ${edge.sites.length} reference site(s) (${samples})`;
}

function coverageOverviewLines(input: {
  facts: FactSet;
  providers: FitProviderRecord[];
  coverage: FitCoverageSummary;
  fileCount: number;
}): string[] {
  const { facts, providers, coverage } = input;
  const languageCoverage = coverage.languages;
  const providerSummaries = facts.providers.map(
    (provider) =>
      `${provider.language} via ${provider.producer} ${provider.version} ` +
      `(${provider.tier}, ${provider.role})`,
  );
  const lines: string[] = [];
  lines.push(
    `Coverage: ${
      languageCoverage
        .map(
          (record) =>
            `${record.language} ${record.filesAnalyzed} of ${record.filesSeen} files analyzed (${record.complete ? "complete" : "incomplete"})`,
        )
        .join("; ") || "no language coverage recorded"
    }.`,
  );
  if (coverage.complete) {
    lines.push(
      "Dependency claim: complete; an absent edge means no dependency where coverage is complete.",
    );
  } else {
    const kinds = Object.entries(coverage.kindCounts)
      .map(([kind, count]) => `${kind} ${count}`)
      .join(", ");
    lines.push(
      `Partial analysis: the dependency claim is a gap (${coverage.gaps} recorded gap(s)` +
        `${kinds ? `: ${kinds}` : ""}); an absent edge is a gap, not a claim.`,
    );
  }
  void providers;
  void input.fileCount;
  return lines;
}

// ─── Base commit validation ───────────────────────────────────────────────────

export async function resolveBaseCommit(
  repoRoot: string,
  git: GitRun,
  recorded: string,
): Promise<string> {
  const raw = recorded.trim();
  if (raw === "") {
    throw new Error(
      "source architecture records no base commit (described_commit is empty); update refuses to guess a comparison point",
    );
  }
  if (!/^[0-9a-f]{7,64}$/i.test(raw)) {
    throw new Error(
      `source architecture records no valid base commit ('${raw}' is not a commit id); update refuses to guess a comparison point`,
    );
  }
  try {
    const resolved = (
      await git(["-C", repoRoot, "rev-parse", "--verify", `${raw}^{commit}`])
    ).trim();
    if (resolved === "") throw new Error("empty revision");
    return resolved;
  } catch {
    throw new Error(
      `source architecture records no valid base commit ('${raw}' does not resolve to a commit); update refuses to guess a comparison point`,
    );
  }
}

async function resolveHeadCommit(
  repoRoot: string,
  git: GitRun,
): Promise<string> {
  const head = (await git(["-C", repoRoot, "rev-parse", "HEAD"])).trim();
  if (head === "") throw new Error(`cannot resolve HEAD for '${repoRoot}'`);
  return head;
}

// ─── New units for code that fits nothing existing ────────────────────────────

interface CandidateUnitInfo extends UnitInfo {
  id: string;
  parent: string;
  isNew: boolean;
  relDir?: string;
  file?: string;
}

function parentScopeDir(
  sourceArch: Architecture,
  parent: string,
  files: string[],
): string {
  if (parent === "") return commonDir(files);
  const unit = sourceArch.units[parent];
  if (unit === undefined) return commonDir(files);
  const values = unit.selectors
    .filter(
      (selector) => selector.form === "path-prefix" || selector.form === "path",
    )
    .map((selector) => selector.value)
    .filter((value) =>
      files.every((file) => file === value || file.startsWith(`${value}/`)),
    )
    .sort((a, b) => b.length - a.length);
  return values[0] ?? commonDir(files);
}

interface DerivedNewUnits {
  units: CandidateUnitInfo[];
  unmapped: Array<{ unit: string; files: string[] }>;
}

function deriveNewUnits(
  sourceArch: Architecture,
  headFiles: string[],
): DerivedNewUnits {
  const sourceNames = new Set(Object.keys(sourceArch.units));
  const groups = new Map<string, string[]>();
  for (const file of headFiles) {
    const resolution = resolveOwnerFor(sourceArch, file);
    const owner = resolution;
    if (owner === undefined) {
      const list = groups.get("") ?? [];
      list.push(file);
      groups.set("", list);
      continue;
    }
    if (isSubdividedName(sourceNames, owner)) {
      const list = groups.get(owner) ?? [];
      list.push(file);
      groups.set(owner, list);
    }
  }

  const units: CandidateUnitInfo[] = [];
  const unmapped: Array<{ unit: string; files: string[] }> = [];
  const rootScope = commonDir(headFiles);
  const addedSiblings = new Map<string, Set<string>>();
  const siblingIds = (parent: string): Set<string> => {
    const existing = addedSiblings.get(parent);
    if (existing !== undefined) return existing;
    const used = new Set<string>();
    for (const name of sourceNames) {
      if (parentOf(name) === parent) {
        used.add(
          name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name,
        );
      }
    }
    addedSiblings.set(parent, used);
    return used;
  };

  for (const [parent, files] of [...groups.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const scopeRoot =
      parent === "" ? rootScope : parentScopeDir(sourceArch, parent, files);
    const { drafts } = deriveUnits(files, scopeRoot);
    const finalByDerived = new Map<string, string>();
    for (const draft of drafts) {
      const finalParent =
        draft.parent === ""
          ? parent
          : (finalByDerived.get(draft.parent) ?? parent);
      const used = siblingIds(finalParent);
      let id = draft.id;
      if (used.has(id)) {
        const isLooseFile =
          draft.file !== undefined &&
          draft.selectors.some((selector) => selector.form === "path") &&
          !draft.subdivided;
        if (isLooseFile) {
          unmapped.push({
            unit: finalParent || "root",
            files: draft.scopeFiles,
          });
          continue;
        }
        id = uniqueSlug(id, used);
      } else {
        used.add(id);
      }
      const name = finalParent === "" ? id : `${finalParent}/${id}`;
      finalByDerived.set(draft.name, name);
      units.push({
        name,
        id,
        parent: finalParent,
        selectors: draft.selectors.map((selector) => ({ ...selector })),
        isNew: true,
        ...(draft.relDir !== undefined ? { relDir: draft.relDir } : {}),
        ...(draft.file !== undefined ? { file: draft.file } : {}),
      });
    }
    // A derived draft's own collisions with its children stay unmapped.
    for (const draft of drafts) {
      if (draft.unmapped.length === 0) continue;
      const finalName = finalByDerived.get(draft.name);
      if (finalName === undefined) continue;
      unmapped.push({ unit: finalName, files: [...draft.unmapped] });
    }
  }
  return { units, unmapped };
}

function resolveOwnerFor(
  sourceArch: Architecture,
  file: string,
): string | undefined {
  const resolution = resolveOwner(sourceArch, file);
  return resolution.owner ?? resolution.tied[0];
}

// ─── Observed lines for one unit ──────────────────────────────────────────────

function childNamesFor(names: string[], unit: string): string[] {
  return names
    .filter((name) => parentOf(name) === unit)
    .sort((a, b) => a.localeCompare(b));
}

function observedLinesFor(
  name: string,
  observation: UnitObservation,
  children: string[],
  subdivided: boolean,
  facts: FactSet,
): string[] {
  const lines: string[] = [];
  if (subdivided) {
    lines.push(`no direct ownership: subdivided into ${children.join(", ")}`);
    lines.push(`children: ${children.join(", ")}`);
    lines.push(
      `scope files: ${observation.scopeFiles.length}, ` +
        `owned by sub-units: ${observation.childOwned.length}, ` +
        `gaps: ${observation.gaps.length > 0 ? observation.gaps.join(", ") : "none"}`,
    );
    if (observation.gaps.length > 0) {
      lines.push(
        `unmapped files: ${observation.gaps.join(", ")}; create a sub-unit for them`,
      );
    }
  } else {
    for (const edge of observation.edges) {
      const samples = edge.sites
        .slice(0, 3)
        .map((site) => siteSummary(site))
        .join("; ");
      lines.push(
        `depends on ${edge.to}: ${edge.sites.length} reference site(s) (${samples}) ` +
          `[${evidenceSummary(edge)}]`,
      );
    }
    if (observation.edges.length === 0) {
      lines.push(
        observation.claim.complete
          ? "no outgoing dependency on another unit"
          : `no outgoing dependency observed; the dependency claim is a gap ` +
              `(${observation.claim.gaps.length} recorded gap(s)), so this is not a claim`,
      );
    }
    lines.push(`owned files: ${observation.ownedFiles.length}`);
    lines.push(
      `external packages: ${
        observation.packages.length > 0
          ? observation.packages
              .map((pkg) => `${pkg.name} (${pkg.count})`)
              .join(", ")
          : "none"
      }`,
    );
    lines.push("external rules: all observed packages allowed");
  }
  lines.push(observation.coverage.text);
  const evidence = evidenceLineFor(observation.languages, facts);
  if (evidence !== undefined) lines.push(evidence);
  return lines;
}

function fitStyleNewUnitProse(
  name: string,
  info: CandidateUnitInfo,
  observation: UnitObservation,
  children: string[],
  subdivided: boolean,
): {
  responsibility: string;
  boundary: string;
  rationale: string;
  owns: string[];
  doesNotOwn: DoesNotOwnEntry[];
  provides: string[];
} {
  const packageNames = observation.packages.map((pkg) => pkg.name);
  const externalClause =
    packageNames.length > 0
      ? `, with its observed external packages allowed (${packageNames.join(", ")})`
      : "";
  if (subdivided) {
    return {
      responsibility:
        `The ${name} unit covers the files under ${info.relDir} and is ` +
        `subdivided into ${children.length} sub-unit(s): ${children.join(", ")}.` +
        `${externalClause ? ` It was drafted${externalClause}.` : ""}`,
      boundary: `Covers the subtree under ${info.relDir}; every covered file is owned by one of its sub-units.`,
      rationale:
        "The directory holds sub-directories with analyzed files, so the unit is " +
        "subdivided so every child owns a disjoint part of the scope.",
      owns: [],
      doesNotOwn: children.map((child) => ({
        what: `the code of ${child}`,
        unit: child,
      })),
      provides: [],
    };
  }
  const ownsFiles = observation.ownedFiles;
  const responsibility =
    info.file !== undefined
      ? `The ${name} unit owns the single module ${info.file}.`
      : `The ${name} unit owns ${ownsFiles.length} analyzed file(s) under ${info.relDir}.`;
  const provides =
    observation.api.length > 0
      ? chunk(observation.api, 20).map(
          (names) => `exported symbols (${names.join(", ")})`,
        )
      : ownsFiles.length === 0
        ? []
        : ["no exported symbols were observed"];
  return {
    responsibility,
    boundary:
      info.file !== undefined
        ? `Owns ${info.file}; anything outside it belongs to another unit.`
        : `Owns the source under ${info.relDir}; anything outside its selectors belongs to another unit.`,
    rationale:
      info.file !== undefined
        ? `The file sits directly in ${dirOfPath(info.file) || "the repository root"}; the unit boundary follows the source layout.`
        : `The source layout groups these files under ${info.relDir}; the unit boundary follows that directory.`,
    owns: ownsFiles.map((file) => file),
    doesNotOwn: observation.edges.map((edge) => ({
      what: `the code owned by ${edge.to}`,
      unit: edge.to,
    })),
    provides,
  };
}

// ─── The update pipeline ──────────────────────────────────────────────────────

function adaptersOf(options: UpdateOptions): {
  natives: FactAdapter[];
  fallback: FactAdapter | undefined;
} {
  const natives = options.adapters?.natives ?? [typescriptAdapter()];
  const fallback =
    options.adapters !== undefined && "fallback" in options.adapters
      ? options.adapters.fallback
      : treesitterAdapter();
  return { natives, fallback };
}

async function extractAt(
  repoRoot: string,
  options: UpdateOptions,
  commit: string | undefined,
): Promise<FactSet> {
  const { natives, fallback } = adaptersOf(options);
  return extractFacts(repoRoot, {
    git: options.git,
    natives,
    ...(fallback !== undefined ? { fallback } : {}),
    ...(commit !== undefined ? { commit } : {}),
  });
}

function declarationCoversTarget(
  rel: DeclaredRelationship,
  target: string,
): boolean {
  return rel.target === target || target.startsWith(`${rel.target}/`);
}

function declarationsFor(
  unitName: string,
  declarationsByUnit: Map<string, DeclaredRelationship[]>,
  archNames: Set<string>,
): DeclaredRelationship[] {
  const out: DeclaredRelationship[] = [];
  let current = unitName;
  while (current !== "" && archNames.has(current)) {
    for (const rel of declarationsByUnit.get(current) ?? []) out.push(rel);
    current = parentOf(current);
  }
  return out;
}

/**
 * Carry the architecture at `sourceDir` forward to HEAD and write the
 * candidate into the working tree at the same path, with its report beside it.
 */
export async function updateArchitecture(
  options: UpdateOptions,
): Promise<UpdateResult> {
  const sourceDir = resolve(options.sourceDir);
  const reportPath = join(dirname(sourceDir), "report.md");
  const sourceArch = readArchitecture(sourceDir);
  const baseCommit = await resolveBaseCommit(
    options.repoRoot,
    options.git,
    sourceArch.describedCommit,
  );
  const headCommit = await resolveHeadCommit(options.repoRoot, options.git);

  const baseFacts = await extractAt(options.repoRoot, options, baseCommit);
  const headFacts = await extractAt(options.repoRoot, options, undefined);
  const resolvedHead = headFacts.commit || headCommit;

  const sourceNames = Object.keys(sourceArch.units).sort();
  const sourceInfos: UnitInfo[] = sourceNames.map((name) => ({
    name,
    selectors: sourceArch.units[name].selectors,
  }));
  const baseObs = observeUnits(baseFacts, sourceInfos);

  const headFiles = headFacts.files.map((record) => record.path).sort();
  const derived = deriveNewUnits(sourceArch, headFiles);
  const allInfos: UnitInfo[] = [
    ...sourceInfos,
    ...derived.units.map((unit) => ({
      name: unit.name,
      selectors: unit.selectors,
    })),
  ];
  const headObsAll = observeUnits(headFacts, allInfos);
  const sourceNameSet = new Set(sourceNames);
  const removedNames = new Set<string>();
  for (const name of sourceNames) {
    const alive = headFiles.some((file) => {
      const owner = headObsAll.ownerOf.get(file);
      return (
        owner !== undefined && (owner === name || owner.startsWith(`${name}/`))
      );
    });
    if (!alive) removedNames.add(name);
  }
  const candidateNewUnits = derived.units.filter(
    (unit) => !removedNames.has(unit.name),
  );
  const candidateNames = [
    ...sourceNames.filter((name) => !removedNames.has(name)),
    ...candidateNewUnits.map((unit) => unit.name),
  ].sort();
  const candidateNameSet = new Set(candidateNames);
  const candidateInfos: UnitInfo[] = [
    ...sourceInfos.filter((unit) => !removedNames.has(unit.name)),
    ...candidateNewUnits.map((unit) => ({
      name: unit.name,
      selectors: unit.selectors,
    })),
  ];
  const headObs = observeUnits(headFacts, candidateInfos);

  // ── File-level diff for content-only changes ────────────────────────────────
  const factFiles = new Set([
    ...baseFacts.files.map((file) => file.path),
    ...headFacts.files.map((file) => file.path),
  ]);
  let diffFiles = new Set<string>();
  try {
    const raw = await options.git([
      "-C",
      options.repoRoot,
      "diff",
      "--name-only",
      "--no-renames",
      baseCommit,
      resolvedHead,
    ]);
    diffFiles = new Set(
      raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "" && factFiles.has(line)),
    );
  } catch {
    diffFiles = new Set();
  }
  const baseFileSet = new Set(baseFacts.files.map((file) => file.path));
  const headFileSet = new Set(headFacts.files.map((file) => file.path));
  const modifiedContentFiles = new Set(
    [...diffFiles].filter(
      (file) => baseFileSet.has(file) && headFileSet.has(file),
    ),
  );

  // ── Stale names: removed units, paths and symbols ───────────────────────────
  const removedFilePaths = [...baseFileSet]
    .filter((file) => !headFileSet.has(file))
    .sort();
  const removedDirPaths = [
    ...new Set(removedFilePaths.map((file) => dirOfPath(file))),
  ]
    .filter(
      (dir) =>
        dir !== "" &&
        ![...headFileSet].some((file) => file.startsWith(`${dir}/`)),
    )
    .sort();
  const baseSymbols = new Set<string>();
  for (const declaration of baseFacts.declarations) {
    if (declaration.exported === true) baseSymbols.add(declaration.name);
  }
  const headSymbols = new Set<string>();
  for (const declaration of headFacts.declarations) {
    if (declaration.exported === true) headSymbols.add(declaration.name);
  }
  const removedSymbols = [...baseSymbols]
    .filter((symbol) => !headSymbols.has(symbol))
    .sort();

  function staleProseReasons(unit: ArchitectureUnit): string[] {
    const prose = flattenUnitProse(unit);
    const reasons: string[] = [];
    for (const removed of [...removedNames].sort()) {
      if (mentionsToken(prose, removed)) {
        reasons.push(`prose names removed unit '${removed}'`);
      }
    }
    for (const file of removedFilePaths) {
      if (prose.includes(file)) {
        reasons.push(`prose names removed path '${file}'`);
      }
    }
    for (const dir of removedDirPaths) {
      if (mentionsToken(prose, dir)) {
        reasons.push(`prose names removed path '${dir}'`);
      }
    }
    for (const symbol of removedSymbols) {
      if (mentionsToken(prose, symbol)) {
        reasons.push(`prose names removed symbol '${symbol}'`);
      }
    }
    return reasons;
  }

  // ── Unit change computation and draft state ─────────────────────────────────
  const newByName = new Map(candidateNewUnits.map((unit) => [unit.name, unit]));
  const candidateNamesList = candidateNames;
  const childrenOf = new Map<string, string[]>();
  for (const name of candidateNamesList) {
    const parent = parentOf(name);
    const list = childrenOf.get(parent) ?? [];
    list.push(name);
    childrenOf.set(parent, list);
  }
  for (const list of childrenOf.values()) list.sort();
  const sourceChildrenOf = new Map<string, string[]>();
  for (const name of sourceNames) {
    const parent = parentOf(name);
    const list = sourceChildrenOf.get(parent) ?? [];
    list.push(name);
    sourceChildrenOf.set(parent, list);
  }

  const changesByUnit = new Map<string, UnitChange>();
  const recheckChangedByUnit = new Set<string>();
  const undeclaredChangedByUnit = new Set<string>();
  const unitPlans = new Map<
    string,
    {
      info: CandidateUnitInfo;
      sourceUnit?: ArchitectureUnit;
      observation: UnitObservation;
      subdivided: boolean;
      children: string[];
    }
  >();

  // First pass: changes independent of declarations.
  for (const name of candidateNamesList) {
    const sourceUnit = sourceArch.units[name];
    const newInfo = newByName.get(name);
    const observation = headObs.units.get(name)!;
    const subdivided = isSubdividedName(candidateNameSet, name);
    const children = childrenOf.get(name) ?? [];
    const info: CandidateUnitInfo = newInfo ?? {
      name,
      id: sourceUnit.id,
      parent: sourceUnit.parent,
      selectors: sourceUnit.selectors,
      isNew: false,
    };
    unitPlans.set(name, {
      info,
      ...(sourceUnit !== undefined ? { sourceUnit } : {}),
      observation,
      subdivided,
      children,
    });

    const baseUnitObs = baseObs.units.get(name);
    const baseOwned = new Set(baseUnitObs?.ownedFiles ?? []);
    const headOwned = new Set(observation.ownedFiles);
    const ownershipAdded = [...headOwned]
      .filter((file) => !baseOwned.has(file))
      .sort();
    const ownershipRemoved = [...baseOwned]
      .filter((file) => !headOwned.has(file))
      .sort();
    const baseEdgeTargets = new Set(
      (baseUnitObs?.edges ?? []).map((edge) => edge.to),
    );
    const headEdgeTargets = new Set(observation.edges.map((edge) => edge.to));
    const edgesAdded = [...headEdgeTargets]
      .filter((target) => !baseEdgeTargets.has(target))
      .sort();
    const edgesRemoved = [...baseEdgeTargets]
      .filter((target) => !headEdgeTargets.has(target))
      .sort();
    const basePackages = new Set(
      (baseUnitObs?.packages ?? []).map((pkg) => pkg.name),
    );
    const headPackages = new Set(observation.packages.map((pkg) => pkg.name));
    const externalAdded = [...headPackages]
      .filter((name) => !basePackages.has(name))
      .sort();
    const externalRemoved = [...basePackages]
      .filter((name) => !headPackages.has(name))
      .sort();
    const baseExports = new Set(baseUnitObs?.api ?? []);
    const headExports = new Set(observation.api);
    const exportsAdded = [...headExports]
      .filter((name) => !baseExports.has(name))
      .sort();
    const exportsRemoved = [...baseExports]
      .filter((name) => !headExports.has(name))
      .sort();
    const renamedExports: Array<{ from: string; to: string }> = [];
    for (
      let index = 0;
      index < Math.min(exportsRemoved.length, exportsAdded.length);
      index += 1
    ) {
      renamedExports.push({
        from: exportsRemoved[index],
        to: exportsAdded[index],
      });
    }
    const ownedAtBase = new Set(baseOwned);
    const ownedAtHead = new Set(headOwned);
    const changedFiles = [...modifiedContentFiles]
      .filter((file) => ownedAtBase.has(file) || ownedAtHead.has(file))
      .sort();
    const contentChanged = changedFiles.length > 0;
    const previousChildren = new Set(
      (sourceChildrenOf.get(name) ?? []).filter(
        (child) => !removedNames.has(child),
      ),
    );
    const childrenAdded = children.filter(
      (child) => newByName.has(child) && !previousChildren.has(child),
    );
    const childrenRemoved = (sourceChildrenOf.get(name) ?? [])
      .filter((child) => removedNames.has(child))
      .sort();

    let proseRecheck: ProseRecheck | null = null;
    if (sourceUnit !== undefined) {
      const reasons: string[] = [];
      const baseObsUnit = baseObs.units.get(name);
      if (baseObsUnit !== undefined) {
        const baseFingerprint = proseBasisFor(baseObsUnit);
        const headFingerprint = proseBasisFor(observation);
        if (baseFingerprint !== headFingerprint) {
          reasons.push(
            `facts changed since the source prose basis (${baseFingerprint} -> ${headFingerprint})`,
          );
        }
      }
      reasons.push(...staleProseReasons(sourceUnit));
      if (reasons.length > 0) {
        proseRecheck = { status: "open", reason: reasons.join("; ") };
      } else if (sourceUnit.proseRecheck !== undefined) {
        proseRecheck = { ...sourceUnit.proseRecheck };
      }
      const before = sourceUnit.proseRecheck;
      if (
        (before?.status ?? "") !== (proseRecheck?.status ?? "") ||
        (before?.reason ?? "") !==
          (typeof proseRecheck?.reason === "string" ? proseRecheck.reason : "")
      ) {
        recheckChangedByUnit.add(name);
      }
    }

    changesByUnit.set(name, {
      unit: name,
      status: newInfo !== undefined ? "added" : "changed",
      tier: null,
      ownershipAdded,
      ownershipRemoved,
      edgesAdded,
      edgesRemoved,
      newlyDeclaredEdges: [],
      retiredDeclarations: [],
      externalAdded,
      externalRemoved,
      exportsAdded,
      exportsRemoved,
      renamedExports,
      contentChanged,
      changedFiles,
      proseRecheck,
      childrenAdded,
      childrenRemoved,
      reason: "",
    });
  }

  // Removed units: recorded for history, absent from the candidate model.
  for (const name of [...removedNames].sort()) {
    const baseUnitObs = baseObs.units.get(name);
    changesByUnit.set(name, {
      unit: name,
      status: "removed",
      tier: "removed",
      ownershipAdded: [],
      ownershipRemoved: [...(baseUnitObs?.ownedFiles ?? [])].sort(),
      edgesAdded: [],
      edgesRemoved: (baseUnitObs?.edges ?? []).map((edge) => edge.to).sort(),
      newlyDeclaredEdges: [],
      retiredDeclarations: (sourceArch.units[name]?.declaredRelationships ?? [])
        .map((rel) => rel.target)
        .sort(),
      externalAdded: [],
      externalRemoved: [],
      exportsAdded: [],
      exportsRemoved: [],
      renamedExports: [],
      contentChanged: false,
      changedFiles: [],
      proseRecheck: null,
      childrenAdded: [],
      childrenRemoved: [],
      reason: "no code at HEAD fits its selectors any more",
    });
  }

  // ── Declarations and undeclared draft state ─────────────────────────────────
  const declarationsByUnit = new Map<string, DeclaredRelationship[]>();
  const newlyDeclared: Array<{ unit: string; target: string }> = [];
  const retiredDeclarations: Array<{ unit: string; target: string }> = [];
  const acceptedEdgesByUnit = new Map<string, string[]>();
  for (const name of candidateNamesList) {
    const plan = unitPlans.get(name)!;
    const sourceUnit = plan.sourceUnit;
    const list: DeclaredRelationship[] = [];
    if (sourceUnit !== undefined) {
      for (const rel of sourceUnit.declaredRelationships) {
        if (!candidateNameSet.has(rel.target)) {
          retiredDeclarations.push({ unit: name, target: rel.target });
          continue;
        }
        list.push({ ...rel });
      }
      // An accepted undeclared edge is written into declared_relationships.
      for (const edge of sourceUnit.undeclaredEdges) {
        if (edge.status !== "accepted") continue;
        const observed = plan.observation.edges.find(
          (candidate) =>
            candidate.to === edge.target ||
            candidate.to.startsWith(`${edge.target}/`),
        );
        if (observed === undefined) continue;
        if (list.some((rel) => declarationCoversTarget(rel, observed.to))) {
          continue;
        }
        list.push({
          target: observed.to,
          kind: "depends-on",
          label: relationshipLabel(observed.to),
        });
        const accepted = acceptedEdgesByUnit.get(name) ?? [];
        accepted.push(observed.to);
        acceptedEdgesByUnit.set(name, accepted);
        newlyDeclared.push({ unit: name, target: observed.to });
      }
    }
    declarationsByUnit.set(name, list);
  }

  // Retired declarations: a surviving declaration whose edge no longer shows.
  for (const name of candidateNamesList) {
    const plan = unitPlans.get(name)!;
    const sourceUnit = plan.sourceUnit;
    if (sourceUnit === undefined) continue;
    const subtreeTargets = new Set<string>();
    const collect = (unitName: string): void => {
      for (const edge of headObs.units.get(unitName)?.edges ?? []) {
        subtreeTargets.add(edge.to);
      }
      for (const child of childrenOf.get(unitName) ?? []) collect(child);
    };
    collect(name);
    const declarations = declarationsByUnit.get(name) ?? [];
    const kept: DeclaredRelationship[] = [];
    for (const rel of declarations) {
      const observed =
        subtreeTargets.has(rel.target) ||
        [...subtreeTargets].some((target) =>
          declarationCoversTarget(rel, target),
        );
      if (observed) {
        kept.push(rel);
      } else {
        retiredDeclarations.push({ unit: name, target: rel.target });
      }
    }
    declarationsByUnit.set(name, kept);
  }

  const archNames = candidateNameSet;
  const undeclaredByUnit = new Map<string, UndeclaredEdge[]>();
  const openUndeclared: Array<{
    unit: string;
    target: string;
    reason: string;
  }> = [];
  for (const name of candidateNamesList) {
    const plan = unitPlans.get(name)!;
    const sourceUnit = plan.sourceUnit;
    const priorEntries = new Map<string, UndeclaredEdge>();
    for (const edge of sourceUnit?.undeclaredEdges ?? []) {
      priorEntries.set(edge.target, edge);
    }
    const baseEdges = new Map(
      (baseObs.units.get(name)?.edges ?? []).map((edge) => [edge.to, edge]),
    );
    const declarations = declarationsFor(name, declarationsByUnit, archNames);
    const entries: UndeclaredEdge[] = [];
    for (const edge of plan.observation.edges) {
      if (declarations.some((rel) => declarationCoversTarget(rel, edge.to))) {
        continue;
      }
      const evidence = edgeEvidence(edge);
      const prior = priorEntries.get(edge.to);
      if (prior !== undefined) {
        if (prior.status === "rejected") {
          const baseEdge = baseEdges.get(edge.to);
          const evidenceUnchanged =
            baseEdge !== undefined && edgeEvidence(baseEdge) === evidence;
          if (evidenceUnchanged || prior.reason === evidence) {
            entries.push({
              target: edge.to,
              status: "rejected",
              reason: prior.reason,
            });
            continue;
          }
          entries.push({ target: edge.to, status: "open", reason: evidence });
          continue;
        }
        if (prior.status === "accepted") {
          // Accepted but not declared (for example the target changed):
          // draft it open again with fresh evidence.
          entries.push({ target: edge.to, status: "open", reason: evidence });
          continue;
        }
        entries.push({ target: edge.to, status: "open", reason: evidence });
        continue;
      }
      // Any observed edge nobody declared is recorded open; this covers newly
      // observed edges as well as edges the source recorded nowhere.
      entries.push({ target: edge.to, status: "open", reason: evidence });
    }
    entries.sort((a, b) => a.target.localeCompare(b.target));
    undeclaredByUnit.set(name, entries);
    const priorSorted = [...(sourceUnit?.undeclaredEdges ?? [])].sort((a, b) =>
      a.target.localeCompare(b.target),
    );
    const sameUndeclared =
      priorSorted.length === entries.length &&
      priorSorted.every(
        (prior, index) =>
          prior.target === entries[index].target &&
          prior.status === entries[index].status &&
          prior.reason === entries[index].reason,
      );
    if (!sameUndeclared) undeclaredChangedByUnit.add(name);
    for (const entry of entries) {
      if (entry.status !== "open") continue;
      openUndeclared.push({
        unit: name,
        target: entry.target,
        reason: entry.reason,
      });
    }
  }

  // A unit's declared target whose edge is gone leaves its declaration and
  // prose in place only when the edge is observed; retired ones were filtered.
  for (const [name, change] of changesByUnit) {
    if (change.status === "removed") continue;
    change.retiredDeclarations = retiredDeclarations
      .filter((entry) => entry.unit === name)
      .map((entry) => entry.target);
    change.newlyDeclaredEdges = newlyDeclared
      .filter((entry) => entry.unit === name)
      .map((entry) => entry.target);
    change.status =
      change.status === "added"
        ? "added"
        : hasAnyChange(change) ||
            recheckChangedByUnit.has(name) ||
            undeclaredChangedByUnit.has(name)
          ? "changed"
          : "unchanged";
  }

  // ── Tier floors and raises ──────────────────────────────────────────────────
  const raiseByUnit = new Map<string, TierRaise>();
  for (const raise of options.tierRaises ?? options.tier_raises ?? []) {
    if (!CHANGE_TIERS.includes(raise.tier)) {
      throw new Error(
        `tier_raises names unknown tier '${raise.tier}' for unit '${raise.unit}'`,
      );
    }
    if (!candidateNameSet.has(raise.unit) && !removedNames.has(raise.unit)) {
      throw new Error(
        `tier_raises names unknown unit '${raise.unit}'; it is neither in the source architecture nor added at HEAD`,
      );
    }
    if (raise.why.trim() === "") {
      throw new Error(
        `tier_raises for unit '${raise.unit}' needs a why naming a file or symbol reference`,
      );
    }
    raiseByUnit.set(raise.unit, raise);
  }

  for (const change of changesByUnit.values()) {
    const floor = tierFloor(change, {
      recheckChanged: recheckChangedByUnit.has(change.unit),
      undeclaredChanged: undeclaredChangedByUnit.has(change.unit),
    });
    const raise = raiseByUnit.get(change.unit);
    let tier = floor;
    if (raise !== undefined) {
      if (tier === null || tierRank(raise.tier) > tierRank(tier)) {
        tier = raise.tier;
        change.raised = { tier: raise.tier, why: raise.why };
      }
    }
    change.tier = tier;
    if (change.status === "unchanged" && tier !== null)
      change.status = "changed";
    change.reason = describeChange(change);
  }

  // ── Build the candidate model ───────────────────────────────────────────────
  const candidateUnits: Record<string, ArchitectureUnit> = {};
  const candidateArchDraft: Architecture = {
    rootDir: "",
    describedCommit: resolvedHead,
    units: candidateUnits,
  };
  for (const name of candidateNamesList) {
    const plan = unitPlans.get(name)!;
    const sourceUnit = plan.sourceUnit;
    const observation = plan.observation;
    const children = plan.children;
    const change = changesByUnit.get(name)!;
    if (sourceUnit !== undefined) {
      const unit = cloneUnit(sourceUnit);
      unit.name = name;
      unit.declaredRelationships = declarationsByUnit.get(name) ?? [];
      unit.undeclaredEdges = undeclaredByUnit.get(name) ?? [];
      if (change.proseRecheck !== null) unit.proseRecheck = change.proseRecheck;
      else delete unit.proseRecheck;
      // Drop relationship prose for declarations that no longer exist and add
      // prose for an accepted declaration.
      const keptRelationships: RelationshipProse[] = [];
      for (const rel of unit.declaredRelationships) {
        const existing = sourceUnit.sections.relationships.find(
          (section) =>
            section.target === rel.target && section.kind === rel.kind,
        );
        if (existing !== undefined) {
          keptRelationships.push({ ...existing });
          continue;
        }
        const observed = observation.edges.find(
          (edge) => edge.to === rel.target,
        );
        keptRelationships.push({
          target: rel.target,
          kind: rel.kind,
          heading: `Relationship: ${rel.target} (${rel.kind})`,
          body:
            observed !== undefined
              ? `Accepted at review from ${edgeEvidence(observed)}.`
              : `Declared relationship to ${rel.target}.`,
        });
      }
      unit.sections.relationships = keptRelationships;
      // Drop `does not own` entries naming a unit that no longer exists.
      unit.sections.doesNotOwn = unit.sections.doesNotOwn.filter(
        (entry) => entry.unit === "" || candidateNameSet.has(entry.unit),
      );
      if (plan.subdivided) {
        unit.sections.owns = [];
      }
      unit.sections.observed = observedLinesFor(
        name,
        observation,
        children,
        plan.subdivided,
        headFacts,
      );
      candidateUnits[name] = unit;
    } else {
      // New unit: draft it from the facts like a fit, with its basis at
      // creation and every observed edge undeclared and open.
      const info = plan.info;
      const prose = fitStyleNewUnitProse(
        name,
        info,
        observation,
        children,
        plan.subdivided,
      );
      const packageNames = observation.packages.map((pkg) => pkg.name);
      const unit: ArchitectureUnit = {
        id: info.id,
        name,
        parent: info.parent,
        selectors: info.selectors,
        declaredRelationships: [],
        intendedApi: [...observation.api],
        externalRules: { allow: packageNames, forbid: [] },
        exceptions: [],
        undeclaredEdges: undeclaredByUnit.get(name) ?? [],
        proseBasis: proseBasisFor(observation),
        sections: {
          responsibility: prose.responsibility,
          boundary: prose.boundary,
          rationale: prose.rationale,
          owns: prose.owns,
          doesNotOwn: prose.doesNotOwn,
          provides: prose.provides,
          relationships: [],
          observed: observedLinesFor(
            name,
            observation,
            children,
            plan.subdivided,
            headFacts,
          ),
        },
        extra: {},
      };
      candidateUnits[name] = unit;
    }
  }

  // Render diagrams from the stored candidate model.
  if (candidateNamesList.length > 0) {
    candidateArchDraft.diagram = renderDiagram(candidateArchDraft, "root");
  }
  for (const name of candidateNamesList) {
    if (!isSubdividedName(candidateNameSet, name)) continue;
    candidateArchDraft.units[name].sections.diagram = renderDiagram(
      candidateArchDraft,
      name,
    );
  }

  // ── Root index: refreshed provenance and coverage ───────────────────────────
  const claimed = new Set<string>();
  for (const observation of headObs.units.values()) {
    for (const file of observation.ownedFiles) claimed.add(file);
  }
  const providerRecords = buildProviderRecords(
    headFacts,
    claimed,
    headObs.edges,
  );
  const coverage = coverageSummary(headFacts);
  const overviewSourceParts = (sourceArch.overview ?? "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part !== "" &&
        !part.startsWith("Updated at ") &&
        !part.startsWith("Updated from "),
    );
  const updateSummarySentence =
    `Updated at ${resolvedHead} from base ${baseCommit}: ` +
    `${headFiles.length} analyzed file(s); ` +
    `coverage: ${
      coverage.languages
        .map(
          (record) =>
            `${record.language} ${record.filesAnalyzed} of ${record.filesSeen} (${record.complete ? "complete" : "incomplete"})`,
        )
        .join("; ") || "no language coverage recorded"
    }; providers: ${
      headFacts.providers
        .map(
          (provider) =>
            `${provider.language} via ${provider.producer} ${provider.version} (${provider.tier})`,
        )
        .join("; ") || "none"
    }.`;
  const refreshedLines = coverageOverviewLines({
    facts: headFacts,
    providers: providerRecords,
    coverage,
    fileCount: headFiles.length,
  });
  const overview = [
    ...overviewSourceParts,
    [updateSummarySentence, ...refreshedLines].join("\n"),
  ].join("\n\n");

  const replacementHistory =
    sourceArch.rootData?.replacement_history !== undefined
      ? sourceArch.rootData.replacement_history
      : [];
  const candidateArch: Architecture = {
    ...candidateArchDraft,
    rootData: {
      ...(sourceArch.rootData ?? {}),
      type: "architecture",
      version: sourceArch.rootData?.version ?? 1,
      described_commit: resolvedHead,
      base_commit: baseCommit,
      providers: providerRecords,
      replacement_history: replacementHistory,
    },
    overview,
    legend: renderLegend("regular"),
  };

  // ── Open items ──────────────────────────────────────────────────────────────
  const openProseRecheck: Array<{ unit: string; reason: string }> = [];
  for (const name of candidateNamesList) {
    const recheck = candidateArch.units[name].proseRecheck;
    if (recheck !== undefined && recheck.status === "open") {
      openProseRecheck.push({
        unit: name,
        reason: typeof recheck.reason === "string" ? recheck.reason : "",
      });
    }
  }
  const unmappedItems = derived.unmapped.filter(
    (item) => item.unit === "root" || candidateNameSet.has(item.unit),
  );
  for (const name of candidateNamesList) {
    const observation = headObs.units.get(name)!;
    if (!isSubdividedName(candidateNameSet, name)) continue;
    if (observation.gaps.length === 0) continue;
    if (unmappedItems.some((item) => item.unit === name)) continue;
    unmappedItems.push({ unit: name, files: [...observation.gaps] });
  }
  const openItems: OpenItems = {
    undeclaredEdges: openUndeclared.sort(
      (a, b) =>
        a.unit.localeCompare(b.unit) || a.target.localeCompare(b.target),
    ),
    proseRecheck: openProseRecheck,
    unmappedFiles: unmappedItems.sort((a, b) => a.unit.localeCompare(b.unit)),
  };

  // ── Change summary ──────────────────────────────────────────────────────────
  const changes = [...changesByUnit.values()]
    .filter((change) => change.status !== "unchanged" || change.tier !== null)
    .sort((a, b) => a.unit.localeCompare(b.unit));
  const tiers: Record<string, ChangeTier> = {};
  for (const change of changes) {
    if (change.tier !== null) tiers[change.unit] = change.tier;
  }
  const allChanges = [...changesByUnit.values()];
  const summary: ChangeSummary = {
    baseCommit,
    describedCommit: resolvedHead,
    addedUnits: candidateNamesList.filter(
      (name) => changesByUnit.get(name)?.status === "added",
    ),
    removedUnits: [...removedNames].sort(),
    changedUnits: changes
      .filter((change) => change.status === "changed")
      .map((change) => change.unit),
    ownershipChanges: allChanges
      .filter(
        (change) =>
          change.ownershipAdded.length > 0 ||
          change.ownershipRemoved.length > 0,
      )
      .map((change) => ({
        unit: change.unit,
        added: change.ownershipAdded,
        removed: change.ownershipRemoved,
      })),
    edgesAdded: allChanges.flatMap((change) =>
      change.status === "removed"
        ? []
        : change.edgesAdded.map((to) => ({ from: change.unit, to })),
    ),
    edgesRemoved: allChanges.flatMap((change) =>
      change.edgesRemoved.map((to) => ({ from: change.unit, to })),
    ),
    newlyDeclaredEdges: newlyDeclared,
    retiredDeclarations,
    newExternalDependencies: allChanges.flatMap((change) =>
      change.status === "removed"
        ? []
        : change.externalAdded.map((name) => ({
            unit: change.unit,
            package: name,
          })),
    ),
    removedExternalDependencies: allChanges.flatMap((change) =>
      change.externalRemoved.map((name) => ({
        unit: change.unit,
        package: name,
      })),
    ),
    exportsAdded: allChanges.flatMap((change) =>
      change.status === "removed"
        ? []
        : change.exportsAdded.map((symbol) => ({ unit: change.unit, symbol })),
    ),
    exportsRemoved: allChanges.flatMap((change) =>
      change.exportsRemoved.map((symbol) => ({
        unit: change.unit,
        symbol,
      })),
    ),
    renamedExports: allChanges.flatMap((change) =>
      change.renamedExports.map((pair) => ({
        unit: change.unit,
        from: pair.from,
        to: pair.to,
      })),
    ),
    contentChanges: allChanges
      .filter((change) => change.contentChanged)
      .map((change) => ({ unit: change.unit, files: change.changedFiles })),
    tiers,
    noChanges: changes.length === 0,
  };
  const noChanges = summary.noChanges;

  // ── Assumption plan ─────────────────────────────────────────────────────────
  const assumed: Array<Omit<ReviewAidAssumption, "number">> = [];
  assumed.push({
    text:
      `Carried the source architecture forward from base ${baseCommit} to HEAD ${resolvedHead}; ` +
      "authored assignments and prose were preserved and tool-derived facts refreshed.",
    file: "index.md",
    anchorHeading: "## Overview",
  });
  for (const name of summary.removedUnits) {
    assumed.push({
      text: `Removed unit ${name}: no code at HEAD fits its selectors any more; it is absent from the candidate except for this history.`,
      file: "index.md",
      anchorHeading: "## Overview",
    });
  }
  for (const name of candidateNamesList) {
    const change = changesByUnit.get(name)!;
    const plan = unitPlans.get(name)!;
    const hasChildren = isSubdividedName(candidateNameSet, name);
    const file = unitRelativeMarkdownPath(name, hasChildren);
    if (change.status === "added") {
      assumed.push({
        text:
          `Assumed new unit ${name} where new code fits nothing existing` +
          `${plan.info.relDir !== undefined ? ` (scope ${plan.info.relDir})` : plan.info.file !== undefined ? ` (file ${plan.info.file})` : ""}; ` +
          "its observed edges are drafted undeclared and open.",
        file,
        anchorHeading: "## Responsibility",
      });
    }
    if (change.proseRecheck?.status === "open") {
      assumed.push({
        text: `Flagged ${name} for prose recheck: ${
          typeof change.proseRecheck.reason === "string"
            ? change.proseRecheck.reason
            : "facts moved since the source prose basis"
        }.`,
        file,
        anchorHeading: "## Responsibility",
      });
    }
    if (change.raised !== undefined) {
      assumed.push({
        text: `Raised ${name} to tier '${change.raised.tier}': ${change.raised.why}.`,
        file,
        anchorHeading: "## Responsibility",
      });
    }
    const newEdgesForUnit = (undeclaredByUnit.get(name) ?? []).filter(
      (edge) => edge.status === "open",
    );
    if (newEdgesForUnit.length > 0) {
      assumed.push({
        text:
          `Drafted ${newEdgesForUnit.length} undeclared edge(s) on ${name} as open: ` +
          `${newEdgesForUnit.map((edge) => edge.target).join(", ")}.`,
        file,
        anchorHeading: "## Observed",
      });
    }
  }
  for (const item of unmappedItems) {
    const unitName = item.unit === "root" ? "" : item.unit;
    if (unitName === "" || !candidateNameSet.has(unitName)) continue;
    assumed.push({
      text: `Files matching no child of ${unitName}: ${item.files.join(", ")}; create a sub-unit for them.`,
      file: unitRelativeMarkdownPath(
        unitName,
        isSubdividedName(candidateNameSet, unitName),
      ),
      anchorHeading: "## Observed",
    });
  }
  const assumptionPlans: ReviewAidAssumption[] = assumed.map((item, index) => ({
    ...item,
    number: index + 1,
  }));

  // ── Review-aid changes ──────────────────────────────────────────────────────
  const changedObservedLines: Record<string, string[]> = {};
  const newEdgeObservedLines: Record<string, string[]> = {};
  const changedProseLines: Record<string, string[]> = {};
  const newProseUnits: string[] = [];
  for (const name of candidateNamesList) {
    const unit = candidateArch.units[name];
    const plan = unitPlans.get(name)!;
    const observed = unit.sections.observed;
    const sourceObserved = new Set(plan.sourceUnit?.sections.observed ?? []);
    if (plan.sourceUnit === undefined) {
      changedObservedLines[name] = [...observed];
      newProseUnits.push(name);
    } else {
      changedObservedLines[name] = observed.filter(
        (line) => !sourceObserved.has(line),
      );
      const changedProse: string[] = [];
      const sourceProse = new Set(
        plan.sourceUnit.sections.relationships.map((rel) => rel.body),
      );
      for (const rel of unit.sections.relationships) {
        if (!sourceProse.has(rel.body)) changedProse.push(rel.body);
      }
      if (changedProse.length > 0) changedProseLines[name] = changedProse;
    }
    const addedTargets = new Set(changesByUnit.get(name)?.edgesAdded ?? []);
    const newlyDeclaredTargets = new Set(
      changesByUnit.get(name)?.newlyDeclaredEdges ?? [],
    );
    const newEdgeLines = observed.filter((line) => {
      const match = /^depends on ([^:]+):/.exec(line);
      if (match === null) return false;
      const target = match[1].trim();
      return addedTargets.has(target) || newlyDeclaredTargets.has(target);
    });
    if (newEdgeLines.length > 0) newEdgeObservedLines[name] = newEdgeLines;
  }

  const newEdges = allChanges.flatMap((change) =>
    change.status === "removed"
      ? []
      : change.edgesAdded.map((to) => ({ from: change.unit, to })),
  );
  for (const entry of newlyDeclared) {
    if (
      !newEdges.some(
        (edge) => edge.from === entry.unit && edge.to === entry.target,
      )
    ) {
      newEdges.push({ from: entry.unit, to: entry.target });
    }
  }
  const removedEdges = allChanges.flatMap((change) =>
    change.edgesRemoved.map((to) => ({ from: change.unit, to })),
  );

  const diagramNotes: Record<string, string> = {};
  const hasGraphChanges =
    summary.addedUnits.length > 0 ||
    summary.removedUnits.length > 0 ||
    newEdges.length > 0 ||
    removedEdges.length > 0 ||
    newlyDeclared.length > 0 ||
    retiredDeclarations.length > 0;
  if (!noChanges || hasGraphChanges) {
    const parts: string[] = [];
    if (summary.addedUnits.length > 0)
      parts.push(`added units: ${summary.addedUnits.join(", ")}`);
    if (summary.removedUnits.length > 0)
      parts.push(`removed units: ${summary.removedUnits.join(", ")}`);
    if (newEdges.length > 0)
      parts.push(
        `new edges: ${newEdges.map((edge) => `${edge.from} -> ${edge.to}`).join(", ")}`,
      );
    if (removedEdges.length > 0)
      parts.push(
        `removed edges: ${removedEdges.map((edge) => `${edge.from} -> ${edge.to}`).join(", ")}`,
      );
    if (newlyDeclared.length > 0)
      parts.push(
        `newly declared: ${newlyDeclared.map((edge) => `${edge.unit} -> ${edge.target}`).join(", ")}`,
      );
    if (retiredDeclarations.length > 0)
      parts.push(
        `retired declarations: ${retiredDeclarations.map((entry) => `${entry.unit} -> ${entry.target}`).join(", ")}`,
      );
    if (parts.length === 0)
      parts.push("content-only changes; no graph changes");
    diagramNotes["index.md"] =
      `<div data-arch-note="diagram change"><b>Diagram change</b> ` +
      `(base ${baseCommit} to head ${resolvedHead}): ${parts.join("; ")}.</div>`;
  }

  const aidsSpec: ReviewAidsSpec = {
    tiers,
    proseRecheck: openProseRecheck.map((item) => item.unit),
    newProseUnits,
    changedProseLines,
    changedObservedLines,
    newEdgeObservedLines,
    overviewHighlight: updateSummarySentence,
    newlyDeclaredEdges: newlyDeclared,
    newEdges,
    removedEdges,
    addedUnits: summary.addedUnits,
    removedUnits: summary.removedUnits,
    retiredDeclarations,
    baseCommit,
    headCommit: resolvedHead,
    diagramNotes,
    assumptions: assumptionPlans,
  };

  // ── Write the plain candidate, then the review-aid layer ────────────────────
  writeArchitecture(sourceDir, candidateArch);
  const plainFiles: Record<string, string> = {};
  for (const rel of markdownRelativePaths(sourceDir)) {
    plainFiles[rel] = readFileSync(join(sourceDir, ...rel.split("/")), "utf-8");
  }
  const markedFiles = renderReviewAids(plainFiles, aidsSpec);
  for (const [rel, content] of Object.entries(markedFiles)) {
    writeFileSync(join(sourceDir, ...rel.split("/")), content, "utf-8");
  }

  // Resolve where each assumption's note landed in the marked candidate.
  const assumptions: UpdateAssumption[] = [];
  for (const plan of assumptionPlans) {
    const abs = join(sourceDir, ...plan.file.split("/"));
    const lines = existsSync(abs) ? readFileSync(abs, "utf-8").split("\n") : [];
    const marker = `data-arch-note="assumption ${plan.number}"`;
    const index = lines.findIndex((line) => line.includes(marker));
    if (index === -1) {
      throw new Error(
        `the review note for assumption ${plan.number} was not written into ${plan.file}`,
      );
    }
    assumptions.push({
      number: plan.number,
      text: plan.text,
      file: plan.file,
      line: index + 1,
    });
  }

  const report = renderUpdateReport({
    sourceDir,
    reportPath,
    baseCommit,
    describedCommit: resolvedHead,
    sourceArch,
    changes,
    summary,
    openItems,
    providers: providerRecords,
    coverage,
    headFacts,
    assumptions,
    noChanges,
  });
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, report, "utf-8");

  const validation = validateArchitecture(sourceDir);
  const candidateFiles = [
    ...markdownPathsAbsolute(sourceDir),
    reportPath,
  ].sort();
  return {
    sourceDir,
    reportPath,
    baseCommit,
    describedCommit: resolvedHead,
    headCommit,
    candidateFiles,
    units: candidateNamesList,
    changes,
    summary,
    openItems,
    assumptions,
    providers: providerRecords,
    coverage,
    validation,
    tiers,
    noChanges,
  };
}

function hasAnyChange(change: UnitChange): boolean {
  return (
    change.ownershipAdded.length > 0 ||
    change.ownershipRemoved.length > 0 ||
    change.edgesAdded.length > 0 ||
    change.edgesRemoved.length > 0 ||
    change.retiredDeclarations.length > 0 ||
    change.newlyDeclaredEdges.length > 0 ||
    change.externalAdded.length > 0 ||
    change.externalRemoved.length > 0 ||
    change.exportsAdded.length > 0 ||
    change.exportsRemoved.length > 0 ||
    change.contentChanged ||
    change.childrenAdded.length > 0 ||
    change.childrenRemoved.length > 0
  );
}

function tierFloor(
  change: UnitChange,
  flags: { recheckChanged: boolean; undeclaredChanged: boolean },
): ChangeTier | null {
  if (change.status === "removed") return "removed";
  if (change.status === "added") return "new";
  const tiers: ChangeTier[] = [];
  if (change.childrenAdded.length > 0 || change.childrenRemoved.length > 0) {
    tiers.push("structural");
  }
  if (
    change.edgesAdded.length > 0 ||
    change.edgesRemoved.length > 0 ||
    change.retiredDeclarations.length > 0 ||
    change.newlyDeclaredEdges.length > 0
  ) {
    tiers.push("structural-import");
  }
  if (
    change.ownershipAdded.length > 0 ||
    change.externalAdded.length > 0 ||
    change.externalRemoved.length > 0 ||
    change.exportsAdded.length > 0 ||
    change.exportsRemoved.length > 0
  ) {
    tiers.push("feature");
  }
  if (change.ownershipRemoved.length > 0 || change.contentChanged) {
    tiers.push("fix or optimization");
  }
  if (flags.recheckChanged && change.proseRecheck?.status === "open") {
    tiers.push("fix or optimization");
  }
  if (flags.undeclaredChanged) {
    tiers.push("structural-import");
  }
  if (tiers.length === 0) return null;
  return tiers.sort((a, b) => tierRank(b) - tierRank(a))[0];
}

function describeChange(change: UnitChange): string {
  if (change.status === "removed") return "unit removed";
  const parts: string[] = [];
  if (change.status === "added") parts.push("unit added");
  if (change.childrenAdded.length > 0)
    parts.push(`children added: ${change.childrenAdded.join(", ")}`);
  if (change.childrenRemoved.length > 0)
    parts.push(`children removed: ${change.childrenRemoved.join(", ")}`);
  if (change.ownershipAdded.length > 0)
    parts.push(`files added: ${change.ownershipAdded.join(", ")}`);
  if (change.ownershipRemoved.length > 0)
    parts.push(`files removed: ${change.ownershipRemoved.join(", ")}`);
  if (change.contentChanged)
    parts.push(`content changed: ${change.changedFiles.join(", ")}`);
  if (change.edgesAdded.length > 0)
    parts.push(`edges added: ${change.edgesAdded.join(", ")}`);
  if (change.edgesRemoved.length > 0)
    parts.push(`edges removed: ${change.edgesRemoved.join(", ")}`);
  if (change.retiredDeclarations.length > 0)
    parts.push(
      `declarations retired: ${change.retiredDeclarations.join(", ")}`,
    );
  if (change.newlyDeclaredEdges.length > 0)
    parts.push(`declared at review: ${change.newlyDeclaredEdges.join(", ")}`);
  if (change.externalAdded.length > 0)
    parts.push(
      `external dependencies added: ${change.externalAdded.join(", ")}`,
    );
  if (change.externalRemoved.length > 0)
    parts.push(
      `external dependencies removed: ${change.externalRemoved.join(", ")}`,
    );
  if (change.exportsAdded.length > 0)
    parts.push(`exports added: ${change.exportsAdded.join(", ")}`);
  if (change.exportsRemoved.length > 0)
    parts.push(`exports removed: ${change.exportsRemoved.join(", ")}`);
  if (change.renamedExports.length > 0)
    parts.push(
      `renamed exports: ${change.renamedExports
        .map((pair) => `${pair.from} -> ${pair.to}`)
        .join(", ")}`,
    );
  if (change.proseRecheck?.status === "open") parts.push("prose recheck open");
  return parts.join("; ") || "changed";
}

export function markdownRelativePaths(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string, prefix: string): void => {
    if (!existsSync(current)) return;
    for (const name of readdirSync(current).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(current, name);
      if (statSync(path).isDirectory()) {
        walk(path, prefix === "" ? name : `${prefix}/${name}`);
        continue;
      }
      if (!name.endsWith(".md")) continue;
      out.push(prefix === "" ? name : `${prefix}/${name}`);
    }
  };
  walk(dir, "");
  return out.sort();
}

function markdownPathsAbsolute(dir: string): string[] {
  return markdownRelativePaths(dir).map((rel) => join(dir, ...rel.split("/")));
}

// ─── Report ───────────────────────────────────────────────────────────────────

function renderUpdateReport(input: {
  sourceDir: string;
  reportPath: string;
  baseCommit: string;
  describedCommit: string;
  sourceArch: Architecture;
  changes: UnitChange[];
  summary: ChangeSummary;
  openItems: OpenItems;
  providers: FitProviderRecord[];
  coverage: FitCoverageSummary;
  headFacts: FactSet;
  assumptions: UpdateAssumption[];
  noChanges: boolean;
}): string {
  const lines: string[] = [];
  lines.push("# Architecture update report", "");
  lines.push(`Base commit: ${input.baseCommit}`);
  lines.push(`Described commit: ${input.describedCommit}`);
  lines.push(`Source architecture: ${input.sourceDir}`);
  lines.push("");
  if (input.noChanges) {
    lines.push(
      "No changes: the code at HEAD matches the base commit recorded by the source architecture.",
    );
    lines.push("");
  }
  lines.push("## Changes", "");
  if (input.changes.length === 0) {
    lines.push("- none");
  } else {
    for (const change of input.changes) {
      lines.push(
        `- ${change.unit}: ${change.status}, tier ${change.tier ?? "unchanged"}: ${change.reason}`,
      );
      if (change.raised !== undefined) {
        lines.push(`  - raised to ${change.raised.tier}: ${change.raised.why}`);
      }
    }
  }
  lines.push("");
  lines.push("## Summary", "");
  const summary = input.summary;
  lines.push(`- Added units: ${summary.addedUnits.join(", ") || "none"}`);
  lines.push(`- Removed units: ${summary.removedUnits.join(", ") || "none"}`);
  lines.push(`- Changed units: ${summary.changedUnits.join(", ") || "none"}`);
  for (const item of summary.ownershipChanges) {
    lines.push(
      `- Ownership ${item.unit}: added ${item.added.join(", ") || "none"}; removed ${item.removed.join(", ") || "none"}`,
    );
  }
  lines.push(
    `- Edges added: ${summary.edgesAdded.map((edge) => `${edge.from} -> ${edge.to}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Edges removed: ${summary.edgesRemoved.map((edge) => `${edge.from} -> ${edge.to}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Retired declarations: ${summary.retiredDeclarations.map((entry) => `${entry.unit} -> ${entry.target}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Newly declared edges: ${summary.newlyDeclaredEdges.map((entry) => `${entry.unit} -> ${entry.target}`).join(", ") || "none"}`,
  );
  lines.push(
    `- New external dependencies: ${summary.newExternalDependencies.map((entry) => `${entry.unit}: ${entry.package}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Removed external dependencies: ${summary.removedExternalDependencies.map((entry) => `${entry.unit}: ${entry.package}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Renamed exports: ${summary.renamedExports.map((entry) => `${entry.unit}: ${entry.from} -> ${entry.to}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Exports added: ${summary.exportsAdded.map((entry) => `${entry.unit}: ${entry.symbol}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Exports removed: ${summary.exportsRemoved.map((entry) => `${entry.unit}: ${entry.symbol}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Content changes: ${summary.contentChanges.map((entry) => `${entry.unit} (${entry.files.join(", ")})`).join(", ") || "none"}`,
  );
  lines.push("");
  lines.push("## Open items", "");
  lines.push(
    `- Open undeclared edges: ${input.openItems.undeclaredEdges.map((item) => `${item.unit} -> ${item.target}`).join(", ") || "none"}`,
  );
  lines.push(
    `- Open prose recheck: ${input.openItems.proseRecheck.map((item) => item.unit).join(", ") || "none"}`,
  );
  lines.push(
    `- Unmapped files: ${input.openItems.unmappedFiles.map((item) => `${item.unit}: ${item.files.join(", ")}`).join("; ") || "none"}`,
  );
  lines.push("");
  lines.push("## Providers", "");
  for (const record of input.providers) {
    lines.push(
      `- ${record.language}: producer ${record.producer}, tier ${record.tier}, ` +
        `version ${record.version}, role ${record.role}` +
        `${record.grammar !== undefined ? `, grammar ${record.grammar}` : ""}`,
    );
  }
  if (input.providers.length === 0) lines.push("- none recorded");
  lines.push("");
  lines.push("## Coverage", "");
  for (const record of input.coverage.languages) {
    lines.push(
      `- ${record.language}: ${record.complete ? "complete" : "incomplete"}, ` +
        `${record.filesAnalyzed} of ${record.filesSeen} files analyzed, ${record.gaps} gap(s)`,
    );
  }
  lines.push("");
  if (input.coverage.complete) {
    lines.push(
      "Dependency claim: complete; an absent edge means no dependency where coverage is complete.",
    );
  } else {
    lines.push(
      `Partial analysis: the dependency claim is a gap (${input.coverage.gaps} recorded gap(s)); an absent edge is a gap, not a claim.`,
    );
  }
  lines.push("");
  lines.push("### Gaps", "");
  if (input.headFacts.gaps.length === 0) {
    lines.push("- none recorded");
  } else {
    for (const gap of input.headFacts.gaps) {
      lines.push(
        `- [${gap.language}/${gap.kind}]${gap.path !== undefined ? ` ${gap.path}:` : ""} ${gap.detail}`,
      );
    }
  }
  lines.push("");
  lines.push("## Units", "");
  for (const name of Object.keys(input.sourceArch.units).sort()) {
    if (summary.removedUnits.includes(name)) continue;
    lines.push(`- ${name}`);
  }
  for (const name of summary.addedUnits) lines.push(`- ${name}`);
  lines.push("");
  lines.push("## Assumptions", "");
  if (input.assumptions.length === 0) {
    lines.push("No assumptions were made.");
  } else {
    for (const assumption of input.assumptions) {
      lines.push(
        `${assumption.number}. ${assumption.text} (landed at \`${assumption.file}:${assumption.line}\`)`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

// Convenience alias matching the ticket vocabulary.
export const updateToHead = updateArchitecture;
export type { ChangeTier } from "./aids.js";
