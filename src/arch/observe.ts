/**
 * The shared observation layer: derived units from the analyzed file layout,
 * ownership through the model's selectors, aggregated unit edges, external
 * packages and exports per unit, coverage statements, and the prose-basis
 * fingerprint. Fit and update both read one fact set through this module, so
 * fitting and updating share one implementation.
 */

import { createHash } from "node:crypto";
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
import {
  resolveOwner,
  type Architecture,
  type ArchitectureUnit,
  type ExceptionEntry,
  type ExternalRules,
  type Selector,
} from "./model.js";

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

/** One location an import edge was observed at. */
export interface EdgeSite {
  path: string;
  line?: number;
  specifier: string;
  producer: string;
  tier: Tier;
  version: string;
  derivedFrom?: "path";
}

/** One aggregated cross-unit edge with its observed sites. */
export interface UnitEdge {
  from: string;
  to: string;
  sites: EdgeSite[];
}

/** One unit's observed facts at a commit. */
export interface UnitObservation {
  name: string;
  scopeFiles: string[];
  ownedFiles: string[];
  childOwned: string[];
  gaps: string[];
  edges: UnitEdge[];
  packages: Array<{ name: string; count: number }>;
  api: string[];
  languages: string[];
  coverage: { text: string; complete: boolean };
  claim: DependencyClaim;
}

/** The whole observed picture of one fact set under a set of units. */
export interface Observation {
  ownerOf: Map<string, string>;
  edges: UnitEdge[];
  units: Map<string, UnitObservation>;
}

/** A unit the observation resolves ownership and scope for. */
export interface UnitInfo {
  name: string;
  selectors: Selector[];
}

// ─── Path and slug helpers ────────────────────────────────────────────────────

export function dirOfPath(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? "" : path.slice(0, at);
}

export function baseOfPath(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? path : path.slice(at + 1);
}

export function stemOfFile(file: string): string {
  const base = baseOfPath(file);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * A leaf unit named `index` would be written to `<parent>/index.md`, the file
 * the model reserves for the parent directory unit, so the slug is reserved.
 */
const RESERVED_SLUGS = new Set(["index"]);

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = slug === "" ? "unit" : slug;
  return RESERVED_SLUGS.has(base) ? `${base}-module` : base;
}

export function uniqueSlug(base: string, used: Set<string>): string {
  let slug = base;
  let counter = 2;
  while (used.has(slug)) {
    slug = `${base}-${counter}`;
    counter += 1;
  }
  used.add(slug);
  return slug;
}

export function commonDir(files: string[]): string {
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

export function normalizeResolved(resolved: string): string {
  let value = resolved.split("\\").join("/");
  while (value.startsWith("./")) value = value.slice(2);
  return value;
}

export function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@") && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

// ─── Unit derivation from facts ───────────────────────────────────────────────

export interface UnitDraft {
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

/**
 * Derive the unit tree from the analyzed directory layout.
 *
 * The root scope is the deepest directory every analyzed file shares, so root
 * units drop that common prefix. A directory becomes a subdivided unit with a
 * `path-prefix` selector; a loose file sitting directly under a subdivided
 * directory becomes its own leaf sub-unit with a `path` selector, unless its
 * stem collides with a sibling sub-unit's slug, which is the unmapped case.
 */
export function deriveUnits(
  files: string[],
  scopeRootOverride?: string,
): { drafts: UnitDraft[]; scopeRoot: string } {
  const sorted = [...new Set(files)].sort();
  const scopeRoot = scopeRootOverride ?? commonDir(sorted);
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

// ─── Edges and evidence ───────────────────────────────────────────────────────

const TIER_STRENGTH: Record<Tier, number> = { E1: 3, E2: 2, E3: 1 };

export function strongestTier(tiers: Tier[]): Tier | undefined {
  if (tiers.length === 0) return undefined;
  return [...tiers].sort((a, b) => TIER_STRENGTH[b] - TIER_STRENGTH[a])[0];
}

/** The evidence tier a fact carries: a path-derived resolution is E3-grade. */
export function effectiveTier(
  provenanceTier: Tier,
  derivedFrom?: "path",
): Tier {
  return derivedFrom === "path" ? "E3" : provenanceTier;
}

export function ownersForResolved(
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

export function siteSummary(site: EdgeSite): string {
  const where =
    site.line === undefined ? site.path : `${site.path}:${site.line}`;
  return `${where} imports ${site.specifier}`;
}

export function evidenceSummary(edge: UnitEdge): string {
  const strongest = strongestTier(
    edge.sites.map((site) => effectiveTier(site.tier, site.derivedFrom)),
  );
  const representative =
    edge.sites.find(
      (site) => effectiveTier(site.tier, site.derivedFrom) === strongest,
    ) ?? edge.sites[0];
  if (strongest === undefined || representative === undefined) {
    return "no evidence";
  }
  const pathDerived = edge.sites.some((site) => site.derivedFrom === "path");
  return (
    `${representative.producer} ${strongest} ${representative.version}` +
    `${pathDerived ? ", path-derived" : ""}`
  );
}

/**
 * The target named by a generated Observed `depends on <target>:` line, or
 * undefined when the line is not an observed dependency line. One grammar for
 * the generated format, read by diagram rendering and review-aid edge marking.
 */
export function observedEdgeTarget(line: string): string | undefined {
  const match = /^depends on\s+([^\s:(),]+)/i.exec(line.trim());
  if (match === null) return undefined;
  const target = match[1].replace(/^`+|`+$/g, "");
  return target === "" ? undefined : target;
}

/** One observed package that a unit's authored external rules refuse. */
export interface ExternalRuleViolation {
  package: string;
  kind: "forbidden" | "not-on-allow-list";
  /** The forbid rule the package matched, for a forbidden violation. */
  rule?: string;
  /** The authored exception reason when an exception permits the violation. */
  exceptionReason?: string;
}

/** The result of comparing a unit's observed packages with its external rules. */
export interface ExternalRuleCheck {
  observed: string[];
  rulesAuthored: boolean;
  /** Violations no authored exception permits. */
  violations: ExternalRuleViolation[];
  /** Violations an authored exception knowingly permits, with its reason. */
  permitted: ExternalRuleViolation[];
}

/**
 * Compare the observed external packages of one unit with its authored allow
 * and forbid rules, honouring the authored exceptions. A forbid entry names a
 * package it forbids; a non-empty allow list admits only the packages it names,
 * while an empty allow list restricts nothing. A forbidden package passes when
 * an exception names that package and the forbid rule it breaks with a
 * non-blank reason, and an allow-list violation passes when an exception names
 * the package with a non-blank reason.
 */
export function checkExternalRules(
  packages: string[],
  rules: ExternalRules | undefined,
  exceptions: ExceptionEntry[] | undefined,
): ExternalRuleCheck {
  const allow = rules?.allow ?? [];
  const forbid = rules?.forbid ?? [];
  const observed = [...new Set(packages)].sort((a, b) =>
    a.localeCompare(b, "en"),
  );
  const rulesAuthored = allow.length > 0 || forbid.length > 0;
  const violations: ExternalRuleViolation[] = [];
  const permitted: ExternalRuleViolation[] = [];
  for (const pkg of observed) {
    const forbidRule = forbid.find((rule) => rule === pkg);
    const violation: ExternalRuleViolation | undefined =
      forbidRule !== undefined
        ? { package: pkg, kind: "forbidden", rule: forbidRule }
        : allow.length > 0 && !allow.includes(pkg)
          ? { package: pkg, kind: "not-on-allow-list" }
          : undefined;
    if (violation === undefined) continue;
    const exception = (exceptions ?? []).find(
      (entry) =>
        entry.target === pkg &&
        entry.reason.trim() !== "" &&
        (violation.kind === "forbidden"
          ? entry.rule === violation.rule
          : entry.rule.trim() !== ""),
    );
    if (exception !== undefined) {
      permitted.push({ ...violation, exceptionReason: exception.reason });
    } else {
      violations.push(violation);
    }
  }
  return { observed, rulesAuthored, violations, permitted };
}

function externalViolationClause(violation: ExternalRuleViolation): string {
  return violation.kind === "forbidden"
    ? `${violation.package} violates forbid rule '${violation.rule}'`
    : `${violation.package} is not on the allow list`;
}

/**
 * The generated Observed `external rules` line of one unit, derived from the
 * unit's authored rules and exceptions and its observed packages. An empty rule
 * set claims nothing about the packages; a permitted violation keeps its
 * recorded exception reason.
 */
export function externalRulesLineFor(
  packages: string[],
  rules: ExternalRules | undefined,
  exceptions: ExceptionEntry[] | undefined,
): string {
  const check = checkExternalRules(packages, rules, exceptions);
  if (!check.rulesAuthored) return "external rules: no rules authored";
  const clauses = [
    ...check.permitted.map(
      (violation) =>
        `permitted by exception: ${externalViolationClause(violation)} (${violation.exceptionReason})`,
    ),
    ...check.violations.map(
      (violation) => `violation: ${externalViolationClause(violation)}`,
    ),
  ];
  if (clauses.length > 0) return `external rules: ${clauses.join("; ")}`;
  if (check.observed.length === 0) {
    return "external rules: no external packages observed";
  }
  return "external rules: all observed packages allowed";
}

/**
 * The observed external package names named by a unit's generated Observed
 * section, one grammar for the `external packages:` line.
 */
export function observedExternalPackages(lines: string[]): string[] {
  for (const line of lines) {
    const match = /^external packages:\s*(.*)$/i.exec(line.trim());
    if (match === null) continue;
    const value = match[1].trim();
    if (value === "" || /^none$/i.test(value)) return [];
    return value
      .split(",")
      .map((part) => part.trim().replace(/\s*\(\d+\)\s*$/, ""))
      .filter((name) => name !== "" && !/^none$/i.test(name));
  }
  return [];
}

/**
 * The generated `## Observed` lines of one unit: the tiling for a subdivided
 * unit, or the observed edges, ownership, external packages and rules for a
 * leaf, followed by the coverage statement and the language evidence line.
 */
export function observedLinesFor(
  observation: UnitObservation,
  children: string[],
  subdivided: boolean,
  facts: FactSet,
  external: { rules?: ExternalRules; exceptions?: ExceptionEntry[] } = {},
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
    lines.push(
      externalRulesLineFor(
        observation.packages.map((pkg) => pkg.name),
        external.rules,
        external.exceptions,
      ),
    );
  }
  lines.push(observation.coverage.text);
  const evidence = evidenceLineFor(observation.languages, facts);
  if (evidence !== undefined) lines.push(evidence);
  return lines;
}

export function relationshipLabel(target: string): string {
  return `imports from ${target}`;
}

export function compareSites(a: EdgeSite, b: EdgeSite): number {
  if (a.path !== b.path) return a.path.localeCompare(b.path);
  const al = a.line ?? 0;
  const bl = b.line ?? 0;
  if (al !== bl) return al - bl;
  return a.specifier.localeCompare(b.specifier);
}

// ─── Prose helpers ────────────────────────────────────────────────────────────

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

export function proseBasis(parts: unknown): string {
  const digest = createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex");
  return `sha256:${digest.slice(0, 12)}`;
}

export function coverageLineFor(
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

export function languagesFor(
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

export function evidenceLineFor(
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

// ─── Unit observation over one fact set ───────────────────────────────────────

function stubUnit(name: string, selectors: Selector[]): ArchitectureUnit {
  return {
    id: name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name,
    name,
    parent: name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "",
    selectors,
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

/**
 * Resolve ownership, aggregate cross-unit edges, and collect per-unit scope,
 * ownership, tiling, packages, exports, coverage and dependency claim over one
 * fact set under the given units.
 */
export function observeUnits(facts: FactSet, units: UnitInfo[]): Observation {
  const files = facts.files.map((record) => record.path).sort();
  const fileByPath = new Map(
    facts.files.map((record) => [record.path, record]),
  );
  const provisional: Architecture = {
    rootDir: "",
    describedCommit: facts.commit,
    units: Object.fromEntries(
      units.map((unit) => [unit.name, stubUnit(unit.name, unit.selectors)]),
    ),
  };
  const ownerOf = new Map<string, string>();
  for (const file of files) {
    const resolution = resolveOwner(provisional, file);
    const owner = resolution.owner ?? resolution.tied[0];
    if (owner !== undefined && owner !== "") ownerOf.set(file, owner);
  }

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
  for (const edge of edges) edge.sites.sort(compareSites);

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

  const names = units.map((unit) => unit.name);
  const isSubdivided = (name: string): boolean =>
    names.some((other) => other.startsWith(`${name}/`));

  const observed = new Map<string, UnitObservation>();
  for (const unit of units) {
    const subdivided = isSubdivided(unit.name);
    const scope = files.filter((file) => {
      const owner = ownerOf.get(file);
      return (
        owner !== undefined &&
        (owner === unit.name || owner.startsWith(`${unit.name}/`))
      );
    });
    const ownedFiles = subdivided
      ? []
      : scope.filter((file) => ownerOf.get(file) === unit.name);
    const childOwned = subdivided
      ? scope.filter((file) => {
          const owner = ownerOf.get(file);
          return (
            owner !== undefined &&
            owner !== unit.name &&
            owner.startsWith(`${unit.name}/`)
          );
        })
      : [];
    const gaps = subdivided
      ? scope.filter((file) => !childOwned.includes(file))
      : [];
    const languages = languagesFor(scope, fileByPath);
    const packages = [...(externalByUnit.get(unit.name) ?? new Map())]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "en"));
    observed.set(unit.name, {
      name: unit.name,
      scopeFiles: scope,
      ownedFiles,
      childOwned,
      gaps,
      edges: edges.filter((edge) => edge.from === unit.name),
      packages,
      api: apiByUnit.get(unit.name) ?? [],
      languages,
      coverage: coverageLineFor(scope, fileByPath, facts),
      claim: dependencyClaim(facts, languages),
    });
  }

  return { ownerOf, edges, units: observed };
}

/** The prose-basis fingerprint of one observed unit. */
export function proseBasisFor(observation: UnitObservation): string {
  return proseBasis({
    edges: observation.edges.map((edge) => ({
      target: edge.to,
      sites: edge.sites.length,
    })),
    owned: observation.ownedFiles.length,
    external: observation.packages.map((pkg) => pkg.name),
    exports: observation.api,
    coverage: observation.coverage.text,
    claim: observation.claim.claim,
  });
}

/** Build the root index provider records from one fact set. */
export function buildProviderRecords(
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

/** The coverage summary of one fact set, shaped like a fit reports it. */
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

export function coverageSummary(facts: FactSet): FitCoverageSummary {
  const claim = dependencyClaim(facts);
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
  return {
    complete:
      claim.complete && facts.languages.every((record) => record.complete),
    claim: claim.claim,
    gaps: claim.gaps.length,
    kindCounts,
    languages: languageCoverage,
  };
}

/** The git seam is threaded through fact extraction; re-exported for callers. */
export type { GitRun };
