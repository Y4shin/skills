/**
 * Promotion: turn an approved architecture candidate into the clean
 * authoritative architecture, mechanically.
 *
 * Promotion validates the closed state, strips the review-aid layer, swaps the
 * extended legend back to the regular one, recomputes each unit's prose basis
 * from the described facts, normalizes the unit form, sets the described
 * commit, appends the replacement history entry, asks once for the operator's
 * explicit confirmation before replacing an existing source, and commits the
 * promoted copy. It never re-analyzes the architecture content and reads the
 * code facts only for the prose basis recomputation.
 */

import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { messageOf } from "../core/err.js";
import { parse } from "../core/frontmatter.js";
import type { GitRun } from "../core/git-profile.js";
import { stripReviewAidsInDir } from "./aids.js";
import { renderDiagram } from "./diagram.js";
import {
  readArchitecture,
  writeArchitecture,
  type Architecture,
} from "./model.js";
import { observeUnits, proseBasisFor } from "./observe.js";
import { extractFacts, typescriptAdapter } from "./providers/index.js";
import { treesitterAdapter } from "./providers/treesitter/index.js";
import { validateArchitecture } from "./validate.js";

const REVIEW_STATE_FILE = "review-state.json";

/** One replacement recorded in the root index's `replacement_history`. */
export interface ReplacementHistoryEntry {
  old_described_commit: string;
  new_described_commit: string;
  when: string;
}

/** The unit-form normalizations promotion performed. */
export interface UnitFormChanges {
  /** Subdivided units whose every child was removed, written as leaves. */
  collapsed: string[];
  /** Leaf units on disk that have gained children, written as directories. */
  toDirectory: string[];
}

/** The options promotion reads. */
export interface PromoteOptions {
  repoRoot: string;
  sourceDir: string;
  git: GitRun;
  /** Asked once before an existing source architecture is replaced. */
  confirm?: (title: string, message: string) => Promise<boolean> | boolean;
  /** Clock seam for the replacement history's `when`; defaults to now. */
  now?: () => Date;
}

/** Everything one promotion produced. */
export interface PromoteResult {
  ok: true;
  promoted: boolean;
  declined: boolean;
  sourceDir: string;
  describedCommit: string;
  previousDescribedCommit?: string;
  historyEntry?: ReplacementHistoryEntry;
  proseBasis: Record<string, string>;
  units: string[];
  form: UnitFormChanges;
  stripped: string[];
  committed: boolean;
  commit?: string;
}

/** Why the stored review state still leaves a comment open, if it does. */
function reviewGuard(archDir: string): string | null {
  const path = join(archDir, REVIEW_STATE_FILE);
  if (!existsSync(path)) return null;
  let state: Record<string, unknown>;
  try {
    state = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  } catch (error) {
    return `the stored review state at ${path} is unreadable: ${messageOf(error)}`;
  }
  if (state.status !== "finished") {
    return "a crit review round is in progress; promotion waits for the reviewer to finish and approve the round";
  }
  const unresolved =
    typeof state.unresolvedCount === "number" ? state.unresolvedCount : 0;
  if (unresolved > 0) {
    return `${unresolved} review comment(s) are still unresolved; resolve every review thread before promotion`;
  }
  if (state.approved !== true) {
    return "the review round finished without the reviewer's approval; nothing is promoted while the review is not approved";
  }
  return null;
}

/** Refuse every open item the candidate still carries. */
function assertClosed(archDir: string): void {
  const arch = readArchitecture(archDir);
  const problems: string[] = [];
  const validation = validateArchitecture(archDir);
  for (const refusal of validation.refusals) {
    problems.push(
      `${refusal.rule}${refusal.unit !== undefined ? ` (unit ${refusal.unit})` : ""}: ${refusal.detail}`,
    );
  }
  for (const unit of Object.values(arch.units)) {
    for (const edge of unit.undeclaredEdges) {
      if (edge.status !== "open") continue;
      problems.push(
        `unit '${unit.name}' has an open undeclared edge to '${edge.target}'; accept or reject it before promotion`,
      );
    }
    if (unit.proseRecheck?.status === "open") {
      problems.push(
        `unit '${unit.name}' has an open prose recheck; clear it before promotion`,
      );
    }
  }
  const review = reviewGuard(archDir);
  if (review !== null) problems.push(review);
  if (problems.length > 0) {
    throw new Error(`cannot promote: ${problems.join("; ")}`);
  }
}

async function resolveCommitRef(
  repoRoot: string,
  git: GitRun,
  ref: string,
): Promise<string> {
  const resolved = (
    await git(["-C", repoRoot, "rev-parse", "--verify", `${ref}^{commit}`])
  ).trim();
  if (resolved === "") throw new Error(`'${ref}' does not resolve to a commit`);
  return resolved;
}

/** The markdown files the committed source holds under the description path. */
async function committedMarkdownFiles(
  repoRoot: string,
  git: GitRun,
  sourceDir: string,
): Promise<string[]> {
  const rel = relative(repoRoot, sourceDir);
  if (rel !== "" && (rel.startsWith("..") || isAbsolute(rel))) return [];
  const spec = rel === "" ? "." : rel.split(sep).join("/");
  try {
    const listing = await git([
      "-C",
      repoRoot,
      "ls-tree",
      "-r",
      "--name-only",
      "HEAD",
      "--",
      spec,
    ]);
    return listing
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".md"));
  } catch {
    return [];
  }
}

/** The committed source's described commit, read from git when it exists. */
async function committedDescribedCommit(
  repoRoot: string,
  git: GitRun,
  committedFiles: string[],
): Promise<string> {
  const indexRel = committedFiles.find((line) => line.endsWith("index.md"));
  if (indexRel === undefined) return "";
  try {
    const content = await git(["-C", repoRoot, "show", `HEAD:${indexRel}`]);
    const data = parse(content).data as Record<string, unknown>;
    if (
      typeof data.base_commit === "string" &&
      data.base_commit.trim() !== ""
    ) {
      return data.base_commit.trim();
    }
    if (typeof data.described_commit === "string") {
      return data.described_commit.trim();
    }
  } catch {
    return "";
  }
  return "";
}

async function resolveDescribedCommit(
  repoRoot: string,
  git: GitRun,
  arch: Architecture,
): Promise<string> {
  const declared = arch.describedCommit.trim();
  if (declared !== "") {
    try {
      const resolved = (
        await git([
          "-C",
          repoRoot,
          "rev-parse",
          "--verify",
          `${declared}^{commit}`,
        ])
      ).trim();
      if (resolved !== "") return resolved;
    } catch {
      /* reported below */
    }
    throw new Error(
      `the candidate's described commit '${declared}' does not resolve to a commit`,
    );
  }
  try {
    const head = (await git(["-C", repoRoot, "rev-parse", "HEAD"])).trim();
    if (head !== "") return head;
  } catch {
    /* reported below */
  }
  throw new Error(`cannot resolve HEAD for '${repoRoot}'`);
}

async function recomputeProseBasis(
  options: PromoteOptions,
  arch: Architecture,
  commit: string,
): Promise<Record<string, string>> {
  const facts = await extractFacts(options.repoRoot, {
    git: options.git,
    natives: [typescriptAdapter()],
    fallback: treesitterAdapter(),
    commit,
  });
  const infos = Object.values(arch.units).map((member) => ({
    name: member.name,
    selectors: member.selectors,
  }));
  const observed = observeUnits(facts, infos);
  const basis: Record<string, string> = {};
  for (const info of infos) {
    const observation = observed.units.get(info.name);
    if (observation === undefined) {
      throw new Error(`no observation was computed for unit '${info.name}'`);
    }
    basis[info.name] = proseBasisFor(observation);
  }
  return basis;
}

function normalizeUnits(arch: Architecture): UnitFormChanges {
  const names = new Set(Object.keys(arch.units));
  const form: UnitFormChanges = { collapsed: [], toDirectory: [] };
  for (const unit of Object.values(arch.units)) {
    const hasChildren = [...names].some((name) =>
      name.startsWith(`${unit.name}/`),
    );
    const wasDirectory =
      unit.path !== undefined && basename(unit.path) === "index.md";
    if (!hasChildren) {
      if (wasDirectory) form.collapsed.push(unit.name);
      if (unit.sections.diagram !== undefined) delete unit.sections.diagram;
      continue;
    }
    if (!wasDirectory) form.toDirectory.push(unit.name);
    if (unit.sections.diagram === undefined)
      unit.sections.diagram = renderDiagram(arch, unit.name);
  }
  form.collapsed.sort();
  form.toDirectory.sort();
  return form;
}

/**
 * Promote the candidate at `sourceDir` into the clean authoritative
 * architecture.
 */
export async function promoteArchitecture(
  options: PromoteOptions,
): Promise<PromoteResult> {
  const sourceDir = resolve(options.sourceDir);
  assertClosed(sourceDir);
  const candidate = readArchitecture(sourceDir);
  const describedCommit = await resolveDescribedCommit(
    options.repoRoot,
    options.git,
    candidate,
  );
  const proseBasis = await recomputeProseBasis(
    options,
    candidate,
    describedCommit,
  );
  const committedFiles = await committedMarkdownFiles(
    options.repoRoot,
    options.git,
    sourceDir,
  );
  let previousDescribedCommit =
    typeof candidate.rootData?.base_commit === "string"
      ? candidate.rootData.base_commit.trim()
      : "";
  if (previousDescribedCommit === "") {
    previousDescribedCommit = await committedDescribedCommit(
      options.repoRoot,
      options.git,
      committedFiles,
    );
  }
  if (previousDescribedCommit !== "") {
    try {
      previousDescribedCommit = await resolveCommitRef(
        options.repoRoot,
        options.git,
        previousDescribedCommit,
      );
    } catch {
      /* keep the recorded value when it no longer resolves */
    }
  }
  const existingSource =
    previousDescribedCommit !== "" || committedFiles.length > 0;
  if (existingSource) {
    if (options.confirm === undefined) {
      throw new Error(
        "the source architecture would be replaced, but no operator confirmation seam is available; the source was left untouched",
      );
    }
    const confirmed = await options.confirm(
      "Replace the source architecture",
      `Replace the source architecture at ${sourceDir} with the promoted copy ` +
        `(described commit ${describedCommit}` +
        `${previousDescribedCommit !== "" ? `, replacing ${previousDescribedCommit}` : ""})? ` +
        "Declining leaves the source untouched.",
    );
    if (!confirmed) {
      return {
        ok: true,
        promoted: false,
        declined: true,
        sourceDir,
        describedCommit,
        ...(previousDescribedCommit !== "" ? { previousDescribedCommit } : {}),
        proseBasis,
        units: Object.keys(candidate.units).sort(),
        form: { collapsed: [], toDirectory: [] },
        stripped: [],
        committed: false,
      };
    }
  }
  const stripped = stripReviewAidsInDir(sourceDir);
  const arch = readArchitecture(sourceDir);
  const form = normalizeUnits(arch);
  for (const name of Object.keys(arch.units)) {
    arch.units[name].proseBasis = proseBasis[name];
  }
  // Regenerate the root unit list from the normalized unit tree so a
  // collapsed or removed unit is no longer listed.
  arch.unitList = undefined;
  arch.describedCommit = describedCommit;
  const rootData: Record<string, unknown> = { ...(arch.rootData ?? {}) };
  delete rootData.base_commit;
  rootData.described_commit = describedCommit;
  let historyEntry: ReplacementHistoryEntry | undefined;
  if (previousDescribedCommit !== "") {
    const prior = Array.isArray(rootData.replacement_history)
      ? [...rootData.replacement_history]
      : [];
    historyEntry = {
      old_described_commit: previousDescribedCommit,
      new_described_commit: describedCommit,
      when: (options.now?.() ?? new Date()).toISOString(),
    };
    prior.push(historyEntry);
    rootData.replacement_history = prior;
  }
  arch.rootData = rootData;
  writeArchitecture(sourceDir, arch);
  const units = Object.keys(arch.units).sort();

  // Commit the promoted copy, scoped to the architecture directory so any
  // unrelated staged work stays untouched.
  let committed = false;
  let commit: string | undefined;
  const rel = relative(options.repoRoot, sourceDir);
  const insideRepo = rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  if (insideRepo) {
    const spec = rel === "" ? "." : rel.split(sep).join("/");
    const exclude = `:(exclude)${spec === "." ? ".crit" : `${spec}/.crit`}`;
    try {
      await options.git([
        "-C",
        options.repoRoot,
        "add",
        "-A",
        "--",
        spec,
        exclude,
      ]);
      await options.git([
        "-C",
        options.repoRoot,
        "commit",
        "-q",
        "-m",
        `architecture: promote description at ${describedCommit}`,
        "--",
        spec,
      ]);
      committed = true;
      commit = (
        await options.git(["-C", options.repoRoot, "rev-parse", "HEAD"])
      ).trim();
    } catch (error) {
      if (!/nothing (?:to commit|added to commit)/i.test(messageOf(error))) {
        throw error;
      }
    }
  }
  return {
    ok: true,
    promoted: true,
    declined: false,
    sourceDir,
    describedCommit,
    ...(previousDescribedCommit !== "" ? { previousDescribedCommit } : {}),
    ...(historyEntry !== undefined ? { historyEntry } : {}),
    proseBasis,
    units,
    form,
    stripped,
    committed,
    ...(commit !== undefined ? { commit } : {}),
  };
}
