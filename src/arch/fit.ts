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
import { dependencyClaim, type DependencyClaim, type FactSet } from "./fact.js";
import { renderDiagram, renderLegend } from "./diagram.js";
import {
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
  type DoesNotOwnEntry,
  type RelationshipProse,
} from "./model.js";
import {
  buildProviderRecords,
  chunk,
  deriveUnits,
  dirOfPath,
  evidenceLineFor,
  evidenceSummary,
  observeUnits,
  proseBasisFor,
  relationshipLabel,
  siteSummary,
  type FitCoverageSummary,
  type FitProviderRecord,
  type UnitDraft,
  type UnitObservation,
} from "./observe.js";
import {
  extractFacts,
  typescriptAdapter,
  type FactAdapter,
} from "./providers/index.js";
import { treesitterAdapter } from "./providers/treesitter/index.js";
import { validateArchitecture, type Refusal } from "./validate.js";

export type { FitCoverageSummary, FitProviderRecord } from "./observe.js";
export { deriveUnits } from "./observe.js";

/** One numbered assumption the fit made, and where its review note landed. */
export interface FitAssumption {
  number: number;
  text: string;
  /** The markdown file the review note sits in, relative to the destination. */
  file: string;
  /** The 1-based line of the review note in that file. */
  line: number;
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
  const { drafts } = deriveUnits(files);
  const observation = observeUnits(
    facts,
    drafts.map((draft) => ({ name: draft.name, selectors: draft.selectors })),
  );
  const { ownerOf, edges } = observation;
  const unitFacts = observation.units;
  const claim = dependencyClaim(facts);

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
    const languages = factsForUnit.languages;
    const claimForUnit = factsForUnit.claim;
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
      proseBasis: proseBasisFor(factsForUnit),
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
