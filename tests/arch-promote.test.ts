/**
 * Promotion: turn an approved architecture candidate into the clean
 * authoritative architecture, mechanically: strip the review-aid layer, swap
 * the extended legend back to the regular one, recompute the prose basis,
 * normalize the unit form, set the described commit, record the replacement,
 * ask once before replacing the source, and commit the promoted copy.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { stripReviewAids, tierBadge } from "../src/arch/aids.js";
import { pill, renderDiagram, renderLegend } from "../src/arch/diagram.js";
import {
  readArchitecture,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
} from "../src/arch/model.js";
import {
  markdownRelativePaths,
  updateArchitecture,
} from "../src/arch/update.js";
import { observeUnits, proseBasisFor } from "../src/arch/observe.js";
import {
  extractFacts,
  typescriptAdapter,
} from "../src/arch/providers/index.js";
import { treesitterAdapter } from "../src/arch/providers/treesitter/index.js";
import { validateArchitecture } from "../src/arch/validate.js";
import { promoteArchitecture } from "../src/arch/promote.js";
import { renderReviewAids, type ReviewAidsSpec } from "../src/arch/aids.js";
import { parse } from "../src/core/frontmatter.js";
import { SKILL_REGISTRY } from "../src/disclosure.js";
import { createTools } from "../src/pi.js";
import { archTools } from "../src/tools/arch.js";
import type { CritDeps, CritHostSeams } from "../src/crit/index.js";
import { fakeCrit } from "./lib/crit-fakes.js";
import { gitRunner, runGit } from "./lib/loop-fixtures.js";

const dirs: string[] = [];

function scratch(prefix = "arch-promote-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function put(root: string, rel: string, content: string): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function makeRepo(files: Record<string, string>): {
  repo: string;
  head: string;
} {
  const repo = scratch("arch-promote-repo-");
  for (const [rel, content] of Object.entries(files)) put(repo, rel, content);
  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "promote@example.com"]);
  runGit(repo, ["config", "user.name", "Promote Test"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "initial"]);
  const head = runGit(repo, ["rev-parse", "HEAD"]).trim();
  return { repo, head };
}

function commitAll(repo: string, message = "next"): string {
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", message]);
  return runGit(repo, ["rev-parse", "HEAD"]).trim();
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    if (!existsSync(current)) return;
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk(dir);
  return out;
}

function relativeFiles(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const path of listFiles(root)) {
    out[relative(root, path).split("\\").join("/")] = readFileSync(
      path,
      "utf-8",
    );
  }
  return out;
}

function markdownFiles(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of markdownRelativePaths(dir)) {
    out[rel] = readFileSync(join(dir, ...rel.split("/")), "utf-8");
  }
  return out;
}

function unit(
  name: string,
  opts: {
    selectors?: Array<{ form: string; value: string }>;
    parent?: string;
    declared?: Array<{ target: string; kind: string; label: string }>;
    relationshipProse?: Array<{ target: string; kind: string; body: string }>;
    undeclared?: Array<{ target: string; status: string; reason: string }>;
    proseBasis?: string;
    responsibility?: string;
    boundary?: string;
    rationale?: string;
    owns?: string[];
    doesNotOwn?: Array<{ what: string; unit: string }>;
    provides?: string[];
    intendedApi?: string[];
    externalRules?: { allow: string[]; forbid: string[] };
    exceptions?: Array<{ target: string; rule: string; reason: string }>;
    observed?: string[];
    proseRecheck?: { status: string; how?: string; source_basis?: string };
  } = {},
): ArchitectureUnit {
  const id = name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name;
  const parent =
    opts.parent ??
    (name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "");
  const declared = opts.declared ?? [];
  const relationships = declared.map((rel) => {
    const prose = opts.relationshipProse?.find(
      (item) => item.target === rel.target && item.kind === rel.kind,
    );
    return {
      target: rel.target,
      kind: rel.kind,
      heading: `Relationship: ${rel.target} (${rel.kind})`,
      body: prose?.body ?? `Depends on ${rel.target}.`,
    };
  });
  return {
    id,
    name,
    parent,
    selectors: opts.selectors ?? [
      { form: "path-prefix", value: `src/${name}` },
    ],
    declaredRelationships: declared,
    intendedApi: opts.intendedApi ?? [],
    externalRules: opts.externalRules ?? { allow: [], forbid: [] },
    exceptions: opts.exceptions ?? [],
    undeclaredEdges: opts.undeclared ?? [],
    ...(opts.proseRecheck !== undefined
      ? { proseRecheck: { ...opts.proseRecheck } }
      : {}),
    proseBasis: opts.proseBasis ?? `${id}-basis`,
    sections: {
      responsibility: opts.responsibility ?? `The ${name} unit.`,
      boundary: opts.boundary ?? `Boundary of ${name}.`,
      rationale: opts.rationale ?? `Rationale of ${name}.`,
      owns: opts.owns ?? [],
      doesNotOwn: opts.doesNotOwn ?? [],
      provides: opts.provides ?? [],
      relationships,
      observed: opts.observed ?? ["no outgoing dependency on another unit"],
    },
    extra: {},
  };
}

function aidsSpec(over: Partial<ReviewAidsSpec> = {}): ReviewAidsSpec {
  return {
    tiers: {},
    proseRecheck: [],
    newProseUnits: [],
    changedProseLines: {},
    changedObservedLines: {},
    newEdgeObservedLines: {},
    newlyDeclaredEdges: [],
    newEdges: [],
    removedEdges: [],
    addedUnits: [],
    removedUnits: [],
    retiredDeclarations: [],
    baseCommit: "base",
    headCommit: "head",
    diagramNotes: {},
    assumptions: [],
    ...over,
  };
}

interface DescriptionOptions {
  describedCommit: string;
  baseCommit?: string;
  units: Record<string, ArchitectureUnit>;
  overview?: string;
  legend?: string;
  replacementHistory?: unknown[];
}

function writeDescription(dir: string, opts: DescriptionOptions): Architecture {
  const arch: Architecture = {
    rootDir: dir,
    describedCommit: opts.describedCommit,
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: opts.describedCommit,
      ...(opts.baseCommit !== undefined
        ? { base_commit: opts.baseCommit }
        : {}),
      providers: [],
      replacement_history: opts.replacementHistory ?? [],
    },
    overview: opts.overview ?? "A test architecture description.",
    legend: opts.legend ?? renderLegend("regular"),
    units: opts.units,
  };
  arch.diagram = renderDiagram(arch, "root");
  const names = Object.keys(arch.units);
  for (const member of Object.values(arch.units)) {
    if (names.some((name) => name.startsWith(`${member.name}/`))) {
      member.sections.diagram = renderDiagram(arch, member.name);
    }
  }
  writeArchitecture(dir, arch);
  return arch;
}

function markCandidate(dir: string, spec: ReviewAidsSpec): void {
  const plain = markdownFiles(dir);
  const marked = renderReviewAids(plain, spec);
  for (const [rel, content] of Object.entries(marked)) {
    writeFileSync(join(dir, ...rel.split("/")), content, "utf-8");
  }
}

function readFrontmatter(path: string): Record<string, unknown> {
  return parse(readFileSync(path, "utf-8")).data;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const SCENARIO_CODE: Record<string, string> = {
  "src/core/a.ts":
    'import { gamma } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma();\n}\n',
  "src/loop/c.ts": "export function gamma(): number {\n  return 1;\n}\n",
};

interface Scenario {
  repo: string;
  archDir: string;
  baseCommit: string;
  headCommit: string;
  sourceUnits: Record<string, ArchitectureUnit>;
  candidateUnits: Record<string, ArchitectureUnit>;
}

function scenario(options: {
  sourceUnits: Record<string, ArchitectureUnit>;
  candidateUnits: Record<string, ArchitectureUnit>;
  code?: Record<string, string>;
  extraCommit?: boolean;
}): Scenario {
  const { repo, head: baseCommit } = makeRepo(options.code ?? SCENARIO_CODE);
  const archDir = join(repo, "docs", "architecture");
  writeDescription(archDir, {
    describedCommit: baseCommit,
    units: options.sourceUnits,
  });
  commitAll(repo, "source architecture");
  let headCommit = baseCommit;
  if (options.extraCommit !== false) {
    put(
      repo,
      "src/loop/c.ts",
      "export function gamma(): number {\n  return 2;\n}\n",
    );
    headCommit = commitAll(repo, "code moves");
  }
  writeDescription(archDir, {
    describedCommit: headCommit,
    baseCommit,
    units: options.candidateUnits,
  });
  return {
    repo,
    archDir,
    baseCommit,
    headCommit,
    sourceUnits: options.sourceUnits,
    candidateUnits: options.candidateUnits,
  };
}

// ─── Criterion 1: strip byte for byte, legend swap, model pills stay ──────────

describe("arch_promote: stripping and the legend swap", () => {
  test("stripping a marked candidate reproduces the plain architecture byte for byte, swaps the extended legend to the regular one, and keeps the model's own pills", async () => {
    const sourceUnits = {
      core: unit("core", {
        proseBasis: "src-core-basis",
        declared: [
          { target: "loop", kind: "depends-on", label: "runs the loop" },
        ],
        relationshipProse: [
          { target: "loop", kind: "depends-on", body: "Core runs the loop." },
        ],
        intendedApi: ["alpha"],
        provides: ["alpha"],
        externalRules: { allow: [], forbid: ["no-loop-imports"] },
        exceptions: [
          { target: "loop", rule: "no-loop-imports", reason: "known cycle" },
        ],
        observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
      }),
      extra: unit("extra", {
        proseBasis: "src-extra-basis",
        undeclared: [
          { target: "loop", status: "rejected", reason: "kept rejected" },
        ],
        observed: ["depends on loop: 2 reference site(s) [E1, typescript]"],
      }),
      loop: unit("loop", {
        proseBasis: "src-loop-basis",
        intendedApi: ["gamma"],
        provides: ["gamma"],
      }),
    };
    const candidateUnits = {
      core: unit("core", {
        proseBasis: "src-core-basis",
        declared: [
          { target: "loop", kind: "depends-on", label: "runs the loop" },
        ],
        relationshipProse: [
          { target: "loop", kind: "depends-on", body: "Core runs the loop." },
        ],
        intendedApi: ["alpha"],
        provides: ["alpha"],
        externalRules: { allow: [], forbid: ["no-loop-imports"] },
        exceptions: [
          { target: "loop", rule: "no-loop-imports", reason: "known cycle" },
        ],
        observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
      }),
      extra: unit("extra", {
        proseBasis: "src-extra-basis",
        undeclared: [
          { target: "loop", status: "rejected", reason: "kept rejected" },
        ],
        observed: ["depends on loop: 2 reference site(s) [E1, typescript]"],
      }),
      loop: unit("loop", {
        proseBasis: "src-loop-basis",
        intendedApi: ["gamma"],
        provides: ["gamma"],
      }),
    };
    const built = scenario({ sourceUnits, candidateUnits });
    const plain = markdownFiles(built.archDir);

    markCandidate(
      built.archDir,
      aidsSpec({
        tiers: { core: "structural" },
        changedObservedLines: {
          core: ["depends on loop: 1 reference site(s) [E1, typescript]"],
        },
        changedProseLines: { core: ["Core runs the loop."] },
      }),
    );
    const marked = markdownFiles(built.archDir);
    expect(marked["core.md"]).toContain(tierBadge("structural"));
    expect(marked["index.md"]).toContain(renderLegend("extended"));
    expect(marked["index.md"]).not.toBe(plain["index.md"]);

    // The strip pass returns the plain description byte for byte, and the
    // model's own pills are not review aids.
    const stripped = Object.fromEntries(
      Object.entries(marked).map(([rel, text]) => [rel, stripReviewAids(text)]),
    );
    expect(stripped).toEqual(plain);
    expect(stripped["index.md"]).toContain(renderLegend("regular"));
    expect(stripped["index.md"]).not.toContain("Diff badges in this diagram");
    expect(stripped["index.md"]).toContain(pill("?", "mermaid"));
    expect(stripped["index.md"]).toContain(pill("≠", "mermaid"));

    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
    });
    expect(result.promoted).toBe(true);

    const promoted = markdownFiles(built.archDir);
    for (const text of Object.values(promoted)) {
      expect(text).not.toContain("<mark>");
      expect(text).not.toContain("data-arch-note");
      expect(text).not.toMatch(/<\/svg>\s*<b>[A-Z]/);
    }
    expect(promoted["index.md"]).toContain(renderLegend("regular"));
    expect(promoted["index.md"]).not.toContain("Diff badges in this diagram");
    // The model's own pills stay in the promoted diagrams.
    expect(promoted["index.md"]).toContain(pill("?", "mermaid"));
    expect(promoted["index.md"]).toContain(pill("≠", "mermaid"));
  }, 60000);
});

// ─── Criterion 2: the closed-state gate ──────────────────────────────────────

function reviewState(over: Record<string, unknown> = {}): string {
  return `${JSON.stringify(
    {
      sessionId: "abc123abc123",
      url: "http://127.0.0.1:4000",
      reviewFile: "docs/architecture/.crit/review.json",
      round: 1,
      status: "finished",
      approved: true,
      unresolvedCount: 0,
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...over,
    },
    null,
    2,
  )}\n`;
}

describe("arch_promote: the closed-state gate", () => {
  const baseUnits = (): Record<string, ArchitectureUnit> => ({
    core: unit("core", {
      proseBasis: "src-core-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
    }),
    loop: unit("loop", {
      proseBasis: "src-loop-basis",
      intendedApi: ["gamma"],
      provides: ["gamma"],
    }),
  });

  test("refuses while an undeclared edge is open and leaves the candidate untouched", async () => {
    const candidateUnits = baseUnits();
    candidateUnits.core = unit("core", {
      proseBasis: "src-core-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      undeclared: [
        { target: "loop", status: "open", reason: "observed at HEAD" },
      ],
      observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
    });
    const built = scenario({ sourceUnits: baseUnits(), candidateUnits });
    const before = relativeFiles(built.archDir);
    const headBefore = runGit(built.repo, ["rev-parse", "HEAD"]).trim();

    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
        confirm: async () => true,
      }),
    ).rejects.toThrow(/undeclared edge/i);

    expect(relativeFiles(built.archDir)).toEqual(before);
    expect(runGit(built.repo, ["rev-parse", "HEAD"]).trim()).toBe(headBefore);
  }, 60000);

  test("refuses while a prose recheck is open", async () => {
    const candidateUnits = baseUnits();
    candidateUnits.core = unit("core", {
      proseBasis: "src-core-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      proseRecheck: { status: "open", how: "facts changed" },
      observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
    });
    const built = scenario({ sourceUnits: baseUnits(), candidateUnits });
    const before = relativeFiles(built.archDir);

    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
        confirm: async () => true,
      }),
    ).rejects.toThrow(/prose recheck/i);
    expect(relativeFiles(built.archDir)).toEqual(before);
  }, 60000);

  test("refuses while a review comment is open or the review is not approved", async () => {
    const built = scenario({
      sourceUnits: baseUnits(),
      candidateUnits: baseUnits(),
    });
    const statePath = join(built.archDir, "review-state.json");
    const before = relativeFiles(built.archDir);

    // A finished round with an unresolved comment is open.
    writeFileSync(
      statePath,
      reviewState({ approved: false, unresolvedCount: 1 }),
      "utf-8",
    );
    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
        confirm: async () => true,
      }),
    ).rejects.toThrow(/review/i);

    // A round still in progress is open.
    writeFileSync(statePath, reviewState({ status: "in_progress" }), "utf-8");
    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
        confirm: async () => true,
      }),
    ).rejects.toThrow(/review/i);

    // A finished round without approval is open.
    writeFileSync(
      statePath,
      reviewState({ approved: false, unresolvedCount: 0 }),
      "utf-8",
    );
    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
        confirm: async () => true,
      }),
    ).rejects.toThrow(/review|approved/i);

    // An approved round with zero unresolved comments is closed.
    writeFileSync(statePath, reviewState(), "utf-8");
    const ok = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
    });
    expect(ok.promoted).toBe(true);
    expect(before["loop.md"]).toBeDefined();
  }, 60000);
});

// ─── Criterion 3: the recomputed prose basis ─────────────────────────────────

describe("arch_promote: the recomputed prose basis", () => {
  test("writes the recomputed prose_basis per unit, the only value a later update carries and compares against", async () => {
    const sourceUnits: Record<string, ArchitectureUnit> = {
      core: unit("core", {
        proseBasis: "src-core-basis",
        declared: [
          { target: "loop", kind: "depends-on", label: "runs the loop" },
        ],
        relationshipProse: [
          { target: "loop", kind: "depends-on", body: "Core runs the loop." },
        ],
        intendedApi: ["alpha"],
        provides: ["alpha"],
        observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
      }),
      loop: unit("loop", {
        proseBasis: "src-loop-basis",
        intendedApi: ["gamma"],
        provides: ["gamma"],
      }),
    };
    const built = scenario({
      sourceUnits,
      candidateUnits: { ...sourceUnits },
    });
    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
    });
    expect(result.promoted).toBe(true);

    const promoted = readArchitecture(built.archDir);
    const facts = await extractFacts(built.repo, {
      git: gitRunner(built.repo),
      natives: [typescriptAdapter()],
      fallback: treesitterAdapter(),
      commit: built.headCommit,
    });
    const observed = observeUnits(
      facts,
      Object.values(promoted.units).map((member) => ({
        name: member.name,
        selectors: member.selectors,
      })),
    );
    const expected: Record<string, string> = {};
    for (const name of Object.keys(promoted.units).sort()) {
      expected[name] = proseBasisFor(observed.units.get(name)!);
    }
    for (const name of Object.keys(expected)) {
      expect(promoted.units[name].proseBasis).toBe(expected[name]);
      expect(promoted.units[name].proseBasis).not.toContain("src-");
      expect(result.proseBasis[name]).toBe(expected[name]);
    }
    // Written into the file's front matter, not only reported.
    expect(readFrontmatter(join(built.archDir, "core.md")).prose_basis).toBe(
      expected.core,
    );
    expect(readFrontmatter(join(built.archDir, "loop.md")).prose_basis).toBe(
      expected.loop,
    );

    // A later update copies the promoted value verbatim and sees no moved basis.
    const snapshot = scratch("arch-promote-source-");
    for (const [rel, content] of Object.entries(markdownFiles(built.archDir))) {
      put(snapshot, rel, content);
    }
    const updated = await updateArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
    });
    expect(updated.validation.ok).toBe(true);
    const candidate = readArchitecture(built.archDir);
    for (const name of Object.keys(expected)) {
      expect(candidate.units[name].proseBasis).toBe(expected[name]);
    }
    const moved = validateArchitecture(built.archDir, {
      sourceDir: snapshot,
    }).refusals.filter((refusal) => refusal.rule === "prose-basis-moved");
    expect(moved).toEqual([]);
  }, 90000);
});

// ─── Criterion 4: unit form normalization ────────────────────────────────────

describe("arch_promote: unit form normalization", () => {
  test("a unit whose every child was removed collapses from a directory into a leaf file, dropping its stale diagram", async () => {
    const code = {
      "src/core/model/m.ts":
        "export function beta(): number {\n  return 1;\n}\n",
    };
    const sourceUnits: Record<string, ArchitectureUnit> = {
      core: unit("core", {
        proseBasis: "src-core-basis",
        selectors: [{ form: "path-prefix", value: "src/core" }],
        observed: ["children: core/model"],
      }),
      "core/model": unit("core/model", {
        proseBasis: "src-model-basis",
        selectors: [{ form: "path-prefix", value: "src/core/model" }],
        intendedApi: ["beta"],
        provides: ["beta"],
      }),
    };
    const built = scenario({
      code,
      sourceUnits,
      candidateUnits: {
        core: unit("core", {
          proseBasis: "src-core-basis",
          selectors: [{ form: "path-prefix", value: "src/core" }],
          observed: ["owned files: 1"],
        }),
      },
      extraCommit: false,
    });
    // The stale candidate still carries the collapsed unit as a directory with
    // its old diagram; the model reads it as a leaf with no children.
    writeDescription(built.archDir, {
      describedCommit: built.headCommit,
      baseCommit: built.baseCommit,
      units: {
        core: unit("core", {
          proseBasis: "src-core-basis",
          selectors: [{ form: "path-prefix", value: "src/core" }],
          observed: ["owned files: 1"],
        }),
        "core/model": unit("core/model", {
          proseBasis: "src-model-basis",
          selectors: [{ form: "path-prefix", value: "src/core/model" }],
          intendedApi: ["beta"],
          provides: ["beta"],
        }),
      },
    });
    rmSync(join(built.archDir, "core", "model.md"), { force: true });
    expect(existsSync(join(built.archDir, "core", "index.md"))).toBe(true);
    expect(
      readFileSync(join(built.archDir, "core", "index.md"), "utf-8"),
    ).toContain("## Diagram");

    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
    });

    expect(result.promoted).toBe(true);
    expect(result.form.collapsed).toEqual(["core"]);
    expect(existsSync(join(built.archDir, "core.md"))).toBe(true);
    expect(existsSync(join(built.archDir, "core", "index.md"))).toBe(false);
    expect(existsSync(join(built.archDir, "core"))).toBe(false);
    const promoted = readArchitecture(built.archDir);
    expect(Object.keys(promoted.units)).toEqual(["core"]);
    expect(promoted.units.core.sections.diagram).toBeUndefined();
    expect(readFileSync(join(built.archDir, "core.md"), "utf-8")).not.toContain(
      "## Diagram",
    );
    const index = readFileSync(join(built.archDir, "index.md"), "utf-8");
    expect(index).toContain("- core");
    expect(index).not.toContain("core/model");
  }, 60000);

  test("a unit that gained children normalizes from a file into a directory with its diagram", async () => {
    const code = {
      "src/core/sub/s.ts": "export function sub(): number {\n  return 1;\n}\n",
    };
    const built = scenario({
      code,
      sourceUnits: {
        core: unit("core", {
          proseBasis: "src-core-basis",
          selectors: [{ form: "path-prefix", value: "src/core" }],
          observed: ["owned files: 1"],
        }),
      },
      candidateUnits: {
        core: unit("core", {
          proseBasis: "src-core-basis",
          selectors: [{ form: "path-prefix", value: "src/core" }],
          observed: ["children: core/sub"],
        }),
        "core/sub": unit("core/sub", {
          proseBasis: "src-sub-basis",
          selectors: [{ form: "path-prefix", value: "src/core/sub" }],
          intendedApi: ["sub"],
          provides: ["sub"],
        }),
      },
      extraCommit: false,
    });
    // The candidate on disk still carries the parent in file form beside its
    // new child directory; the model reads both units.
    const indexText = readFileSync(
      join(built.archDir, "core", "index.md"),
      "utf-8",
    );
    writeFileSync(join(built.archDir, "core.md"), indexText, "utf-8");
    const candidate = readArchitecture(built.archDir);
    expect(candidate.units.core.path).toBe(join(built.archDir, "core.md"));
    expect(Object.keys(candidate.units).sort()).toEqual(["core", "core/sub"]);

    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
    });

    expect(result.promoted).toBe(true);
    expect(result.form.toDirectory).toEqual(["core"]);
    expect(existsSync(join(built.archDir, "core.md"))).toBe(false);
    expect(existsSync(join(built.archDir, "core", "index.md"))).toBe(true);
    expect(existsSync(join(built.archDir, "core", "sub.md"))).toBe(true);
    const promoted = readArchitecture(built.archDir);
    expect(Object.keys(promoted.units).sort()).toEqual(["core", "core/sub"]);
    expect(promoted.units.core.sections.diagram).toBeDefined();
    expect(promoted.units.core.sections.diagram).toContain("```mermaid");
  }, 60000);
});

// ─── Criterion 5: the described commit and the replacement history ───────────

describe("arch_promote: described commit and replacement history", () => {
  const units = (): Record<string, ArchitectureUnit> => ({
    core: unit("core", {
      proseBasis: "src-core-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
    }),
    loop: unit("loop", {
      proseBasis: "src-loop-basis",
      intendedApi: ["gamma"],
      provides: ["gamma"],
    }),
  });

  test("records the new described commit and appends the replacement history entry to the root index", async () => {
    const built = scenario({
      sourceUnits: units(),
      candidateUnits: units(),
    });
    // A short described commit is normalized to the full commit id.
    writeDescription(built.archDir, {
      describedCommit: built.headCommit.slice(0, 8),
      baseCommit: built.baseCommit,
      units: units(),
      replacementHistory: [],
    });
    const now = new Date("2026-03-04T05:06:07.000Z");

    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
      now: () => now,
    });

    expect(result.promoted).toBe(true);
    expect(result.describedCommit).toBe(built.headCommit);
    expect(result.previousDescribedCommit).toBe(built.baseCommit);
    expect(result.historyEntry).toEqual({
      old_described_commit: built.baseCommit,
      new_described_commit: built.headCommit,
      when: "2026-03-04T05:06:07.000Z",
    });
    const data = readFrontmatter(join(built.archDir, "index.md"));
    expect(data.described_commit).toBe(built.headCommit);
    expect(data.base_commit).toBeUndefined();
    expect(data.replacement_history).toEqual([
      {
        old_described_commit: built.baseCommit,
        new_described_commit: built.headCommit,
        when: "2026-03-04T05:06:07.000Z",
      },
    ]);
    expect(readArchitecture(built.archDir).describedCommit).toBe(
      built.headCommit,
    );
  }, 60000);

  test("appends to an existing replacement history rather than replacing it", async () => {
    const built = scenario({
      sourceUnits: units(),
      candidateUnits: units(),
    });
    const prior = {
      old_described_commit: "1111111111111111111111111111111111111111",
      new_described_commit: built.baseCommit,
      when: "2025-01-01T00:00:00.000Z",
    };
    writeDescription(built.archDir, {
      describedCommit: built.headCommit,
      baseCommit: built.baseCommit,
      units: units(),
      replacementHistory: [prior],
    });
    const now = new Date("2026-03-04T05:06:07.000Z");

    await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => true,
      now: () => now,
    });

    const data = readFrontmatter(join(built.archDir, "index.md"));
    const history = data.replacement_history as Array<Record<string, unknown>>;
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual(prior);
    expect(history[1]).toEqual({
      old_described_commit: built.baseCommit,
      new_described_commit: built.headCommit,
      when: "2026-03-04T05:06:07.000Z",
    });
  }, 60000);
});

// ─── Criterion 6: confirmation asked once, declining leaves the source ───────

describe("arch_promote: the operator's confirmation and the commit", () => {
  const units = (): Record<string, ArchitectureUnit> => ({
    core: unit("core", {
      proseBasis: "src-core-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
    }),
    loop: unit("loop", {
      proseBasis: "src-loop-basis",
      intendedApi: ["gamma"],
      provides: ["gamma"],
    }),
  });

  test("asks once before replacing the source, and declining leaves it untouched", async () => {
    const built = scenario({ sourceUnits: units(), candidateUnits: units() });
    markCandidate(built.archDir, aidsSpec({ tiers: { core: "structural" } }));
    const before = relativeFiles(built.archDir);
    const headBefore = runGit(built.repo, ["rev-parse", "HEAD"]).trim();

    let asks = 0;
    let prompt = "";
    const declined = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async (_title, message) => {
        asks += 1;
        prompt = message;
        return false;
      },
    });

    expect(asks).toBe(1);
    expect(prompt).toMatch(/replace/i);
    expect(declined.declined).toBe(true);
    expect(declined.promoted).toBe(false);
    expect(declined.committed).toBe(false);
    expect(relativeFiles(built.archDir)).toEqual(before);
    expect(runGit(built.repo, ["rev-parse", "HEAD"]).trim()).toBe(headBefore);
    expect(
      runGit(built.repo, ["status", "--porcelain", "docs/architecture"]).trim(),
    ).not.toBe("");
  }, 60000);

  test("a confirmed promotion replaces the source and commits the promoted copy", async () => {
    const built = scenario({ sourceUnits: units(), candidateUnits: units() });
    markCandidate(built.archDir, aidsSpec({ tiers: { core: "structural" } }));
    const headBefore = runGit(built.repo, ["rev-parse", "HEAD"]).trim();

    let asks = 0;
    const result = await promoteArchitecture({
      repoRoot: built.repo,
      sourceDir: built.archDir,
      git: gitRunner(built.repo),
      confirm: async () => {
        asks += 1;
        return true;
      },
    });

    expect(asks).toBe(1);
    expect(result.promoted).toBe(true);
    expect(result.declined).toBe(false);
    expect(result.committed).toBe(true);
    const headAfter = runGit(built.repo, ["rev-parse", "HEAD"]).trim();
    expect(headAfter).not.toBe(headBefore);
    expect(result.commit).toBe(headAfter);
    expect(
      runGit(built.repo, ["status", "--porcelain", "docs/architecture"]).trim(),
    ).toBe("");
    const committedIndex = runGit(built.repo, [
      "show",
      "HEAD:docs/architecture/index.md",
    ]);
    expect(committedIndex).toBe(
      readFileSync(join(built.archDir, "index.md"), "utf-8"),
    );
    expect(committedIndex).not.toContain("Diff badges in this diagram");
  }, 60000);

  test("refuses when an existing source would be replaced but no confirmation seam is available", async () => {
    const built = scenario({ sourceUnits: units(), candidateUnits: units() });
    const before = relativeFiles(built.archDir);
    const headBefore = runGit(built.repo, ["rev-parse", "HEAD"]).trim();
    await expect(
      promoteArchitecture({
        repoRoot: built.repo,
        sourceDir: built.archDir,
        git: gitRunner(built.repo),
      }),
    ).rejects.toThrow(/confirm/i);
    expect(relativeFiles(built.archDir)).toEqual(before);
    expect(runGit(built.repo, ["rev-parse", "HEAD"]).trim()).toBe(headBefore);
  }, 60000);

  test("the arch_promote tool is disclosed under the architecture skill and asks once through ctx.confirm", async () => {
    const row = SKILL_REGISTRY.find((entry) => entry.name === "architecture");
    expect(row?.toolset).toContain("arch_promote");
    const tools = createTools();
    expect(Object.keys(tools)).toContain("arch_promote");

    const built = scenario({ sourceUnits: units(), candidateUnits: units() });
    const headBefore = runGit(built.repo, ["rev-parse", "HEAD"]).trim();
    const before = relativeFiles(built.archDir);

    let asks = 0;
    const declined = (await tools.arch_promote.execute(
      { source_dir: "docs/architecture" },
      {
        directory: built.repo,
        git: gitRunner(built.repo),
        confirm: async () => {
          asks += 1;
          return false;
        },
      } as never,
    )) as { isError?: boolean; text: string; details: Record<string, unknown> };
    expect(asks).toBe(1);
    expect(declined.details.status).toBe("declined");
    expect(declined.text).toMatch(/untouched/i);
    expect(relativeFiles(built.archDir)).toEqual(before);
    expect(runGit(built.repo, ["rev-parse", "HEAD"]).trim()).toBe(headBefore);

    let asksAgain = 0;
    const promoted = (await tools.arch_promote.execute(
      { source_dir: "docs/architecture" },
      {
        directory: built.repo,
        git: gitRunner(built.repo),
        confirm: async () => {
          asksAgain += 1;
          return true;
        },
      } as never,
    )) as { isError?: boolean; text: string; details: Record<string, unknown> };
    expect(asksAgain).toBe(1);
    expect(promoted.isError).toBeUndefined();
    expect(promoted.details.status).toBe("promoted");
    expect(promoted.details.committed).toBe(true);
    expect(runGit(built.repo, ["rev-parse", "HEAD"]).trim()).not.toBe(
      headBefore,
    );
  }, 90000);

  test("the arch_promote tool refuses a missing source_dir and a missing git seam", async () => {
    const tools = createTools();
    const missing = (await tools.arch_promote.execute({ source_dir: "  " }, {
      directory: scratch(),
      git: gitRunner(scratch()),
    } as never)) as { isError?: boolean; text: string };
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/source_dir/i);

    const noGit = (await tools.arch_promote.execute(
      { source_dir: "docs/architecture" },
      { directory: scratch() } as never,
    )) as { isError?: boolean; text: string };
    expect(noGit.isError).toBe(true);
    expect(noGit.text).toMatch(/git/i);
  });
});

// ─── Criterion 7: corrected and resolved review threads ──────────────────────

async function waitUntil(
  check: () => boolean,
  timeoutMs = 4000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition did not settle in time");
}

describe("arch_promote: corrected and resolved review threads", () => {
  test("a corrected thread is applied before promotion and a resolved one is kept", async () => {
    const sourceUnits: Record<string, ArchitectureUnit> = {
      core: unit("core", {
        proseBasis: "src-core-basis",
        declared: [
          { target: "loop", kind: "depends-on", label: "runs the loop" },
        ],
        relationshipProse: [
          { target: "loop", kind: "depends-on", body: "Core runs the loop." },
        ],
        intendedApi: ["alpha"],
        provides: ["alpha"],
        responsibility: "Core holds alpha and calls the loop.",
        observed: ["depends on loop: 1 reference site(s) [E1, typescript]"],
      }),
      loop: unit("loop", {
        proseBasis: "src-loop-basis",
        intendedApi: ["gamma"],
        provides: ["gamma"],
        responsibility: "Loop holds gamma.",
      }),
    };
    const built = scenario({
      sourceUnits,
      candidateUnits: { ...sourceUnits },
    });
    markCandidate(
      built.archDir,
      aidsSpec({
        assumptions: [
          {
            number: 1,
            text: "Core holds alpha and calls the loop.",
            file: "core.md",
            anchorHeading: "## Responsibility",
          },
          {
            number: 2,
            text: "Loop holds gamma.",
            file: "loop.md",
            anchorHeading: "## Responsibility",
          },
        ],
      }),
    );
    const lineOf = (rel: string, marker: string): number => {
      const lines = readFileSync(join(built.archDir, rel), "utf-8").split("\n");
      return lines.findIndex((line) => line.includes(marker)) + 1;
    };
    const coreLine = lineOf("core.md", 'data-arch-note="assumption 1"');
    const loopLine = lineOf("loop.md", 'data-arch-note="assumption 2"');
    expect(coreLine).toBeGreaterThan(0);
    expect(loopLine).toBeGreaterThan(0);
    writeFileSync(
      join(dirname(built.archDir), "report.md"),
      [
        "# Architecture report",
        "",
        "## Assumptions",
        "",
        `1. Core holds alpha and calls the loop. Landed at \`docs/architecture/core.md:${coreLine}\`.`,
        `2. Loop holds gamma. Landed at \`docs/architecture/loop.md:${loopLine}\`.`,
        "",
      ].join("\n"),
      "utf-8",
    );

    const fake = fakeCrit({ onPath: "/usr/local/bin/crit" });
    const tools = archTools({
      critDeps: (seams: CritHostSeams): CritDeps => ({
        ...fake.deps,
        confirm: seams.confirm,
        ...(seams.sendMessage !== undefined
          ? { sendMessage: seams.sendMessage }
          : {}),
        live: seams.live,
      }),
    });
    const ctx = {
      directory: built.repo,
      git: gitRunner(built.repo),
    } as never;

    const started = (await tools.arch_review.execute(
      {
        action: "request_review",
        architecture_dir: "docs/architecture",
      },
      ctx,
    )) as { isError?: boolean; text: string; details: Record<string, unknown> };
    expect(started.isError).toBeUndefined();
    expect(started.details.status).toBe("review_started");

    // The reviewer resolves every thread, correcting the loop assumption by
    // reply and leaving the core assumption agreed as it stands.
    const review = fake.review();
    for (const file of Object.values(review.files)) {
      for (const comment of file.comments) comment.resolved = true;
    }
    const loopComment = review.files[
      "docs/architecture/loop.md"
    ]?.comments.find((comment) => comment.body.startsWith("Assumption 2"));
    expect(loopComment).toBeDefined();
    loopComment!.replies = [
      {
        id: "r_000001",
        body: "Correction: Loop contains only gamma.",
        author: "operator",
      },
    ];
    fake.disk.set(fake.reviewFile, JSON.stringify(review, null, 2));
    fake.finishRound({ approved: true, round: 1 });
    const statePath = join(built.archDir, "review-state.json");
    await waitUntil(() => {
      try {
        const state = JSON.parse(readFileSync(statePath, "utf-8")) as {
          status?: string;
        };
        return state.status === "finished";
      } catch {
        return false;
      }
    });

    const collected = (await tools.arch_review.execute(
      {
        action: "collect",
        architecture_dir: "docs/architecture",
        include_resolved: true,
      },
      ctx,
    )) as { isError?: boolean; details: Record<string, unknown> };
    expect(collected.isError).toBeUndefined();
    const comments = collected.details.comments as Array<{
      body: string;
      resolved: boolean;
      replies: Array<{ body: string }>;
    }>;
    const corrected = comments.find((comment) =>
      comment.body.startsWith("Assumption 2"),
    );
    expect(corrected?.resolved).toBe(true);
    expect(corrected?.replies[0].body).toContain("Correction");
    const kept = comments.find((comment) =>
      comment.body.startsWith("Assumption 1"),
    );
    expect(kept?.resolved).toBe(true);
    expect(kept?.replies).toEqual([]);

    // The run applies the correction to the artifact; the resolved assumption
    // is already in the artifact and is kept.
    const loopPath = join(built.archDir, "loop.md");
    writeFileSync(
      loopPath,
      readFileSync(loopPath, "utf-8")
        .split("Loop holds gamma.")
        .join("Loop contains only gamma."),
      "utf-8",
    );

    const promoted = (await tools.arch_promote.execute(
      { source_dir: "docs/architecture" },
      {
        directory: built.repo,
        git: gitRunner(built.repo),
        confirm: async () => true,
      } as never,
    )) as { isError?: boolean; text: string; details: Record<string, unknown> };
    expect(promoted.isError).toBeUndefined();
    expect(promoted.details.status).toBe("promoted");

    const coreText = readFileSync(join(built.archDir, "core.md"), "utf-8");
    const loopText = readFileSync(join(built.archDir, "loop.md"), "utf-8");
    expect(coreText).toContain("Core holds alpha and calls the loop.");
    expect(loopText).toContain("Loop contains only gamma.");
    expect(loopText).not.toContain("Loop holds gamma.");
    for (const text of [coreText, loopText]) {
      expect(text).not.toContain("data-arch-note");
      expect(text).not.toContain("<mark>");
    }
  }, 90000);
});
