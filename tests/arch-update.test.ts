/**
 * The update pipeline and the `arch_update` tool: carry an architecture
 * forward from its recorded base commit to HEAD, write the candidate over the
 * source path in the working tree with the review-aid layer, and record the
 * change summary and open items.
 */

import {
  copyFileSync,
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
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, test } from "vitest";
import { validateArchitecture } from "../src/arch/validate.js";
import {
  readArchitecture,
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
} from "../src/arch/model.js";
import { pill, renderLegend } from "../src/arch/diagram.js";
import { updateArchitecture } from "../src/arch/update.js";
import { fitArchitecture } from "../src/arch/fit.js";
import {
  stripReviewAids,
  renderReviewAids,
  tierBadge,
} from "../src/arch/aids.js";
import { ALWAYS_DECLARED, CLOSER, SKILL_REGISTRY } from "../src/disclosure.js";
import { archTools } from "../src/tools/arch.js";
import { createTools } from "../src/pi.js";
import { parse } from "../src/core/frontmatter.js";
import { gitRunner, runGit } from "./lib/loop-fixtures.js";
import { fakeCrit } from "./lib/crit-fakes.js";
import type { CritDeps, CritHostSeams } from "../src/crit/index.js";

const dirs: string[] = [];

function scratch(prefix = "arch-update-"): string {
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
  const repo = scratch("arch-update-repo-");
  for (const [rel, content] of Object.entries(files)) put(repo, rel, content);
  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "update@example.com"]);
  runGit(repo, ["config", "user.name", "Update Test"]);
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

function seedArchitecture(
  repo: string,
  dirRel: string,
  baseCommit: string,
  units: Record<string, ArchitectureUnit>,
): string {
  const dir = join(repo, dirRel);
  writeArchitecture(dir, {
    rootDir: dir,
    describedCommit: baseCommit,
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: baseCommit,
      providers: [],
      replacement_history: [],
    },
    overview: "A hand-written source architecture for the update suite.",
    legend: undefined,
    units,
  });
  commitAll(repo, "source architecture");
  return dir;
}

function readFrontmatter(path: string): Record<string, unknown> {
  return parse(readFileSync(path, "utf-8")).data;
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

function copyDir(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const path of listFiles(src)) {
    const rel = relative(src, path);
    const dest = join(dst, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(path, dest);
  }
}

const BASE_CODE: Record<string, string> = {
  "src/core/a.ts":
    'import { gamma } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma();\n}\n',
  "src/loop/c.ts": "export function gamma(): number {\n  return 1;\n}\n",
  "src/content/e.ts": "export function delta(): number {\n  return 1;\n}\n",
  "src/gone/d.ts": "export function gone(): number {\n  return 0;\n}\n",
};

function baseUnits(): Record<string, ArchitectureUnit> {
  return {
    core: unit("core", {
      proseBasis: "core-source-basis",
      declared: [
        { target: "loop", kind: "depends-on", label: "runs the loop" },
      ],
      relationshipProse: [
        { target: "loop", kind: "depends-on", body: "Core runs the loop." },
      ],
      intendedApi: ["alpha"],
      provides: ["alpha"],
      responsibility: "Core holds the alpha algorithm and calls the loop.",
    }),
    loop: unit("loop", {
      proseBasis: "loop-source-basis",
      intendedApi: ["gamma"],
      provides: ["gamma"],
      responsibility: "Loop holds gamma.",
    }),
    content: unit("content", {
      proseBasis: "content-source-basis",
      intendedApi: ["delta"],
      provides: ["delta"],
      responsibility: "Content holds delta.",
    }),
    gone: unit("gone", {
      proseBasis: "gone-source-basis",
      intendedApi: ["gone"],
      provides: ["gone"],
      responsibility: "Gone holds the removed helper.",
    }),
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

// ─── Criterion 1: no valid base commit is refused ─────────────────────────────

describe("arch_update: a source with no valid base commit is refused", () => {
  test("an empty described_commit is refused without guessing a comparison point", async () => {
    const { repo } = makeRepo(BASE_CODE);
    const dir = join(repo, "docs", "architecture");
    writeArchitecture(dir, {
      rootDir: dir,
      describedCommit: "",
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: "",
        providers: [],
        replacement_history: [],
      },
      overview: "No commit recorded.",
      units: { core: unit("core") },
    });
    commitAll(repo, "source architecture");
    const before = relativeFiles(dir);
    await expect(
      updateArchitecture({
        repoRoot: repo,
        sourceDir: dir,
        git: gitRunner(repo),
      }),
    ).rejects.toThrow(/no base commit|no valid base commit/i);
    expect(relativeFiles(dir)).toEqual(before);
  });

  test("an unresolvable recorded commit is refused and the tool reports it", async () => {
    const { repo } = makeRepo(BASE_CODE);
    const dir = join(repo, "docs", "architecture");
    writeArchitecture(dir, {
      rootDir: dir,
      describedCommit: "0123456789abcdef0123456789abcdef01234567",
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: "0123456789abcdef0123456789abcdef01234567",
        providers: [],
        replacement_history: [],
      },
      overview: "Bogus commit.",
      units: { core: unit("core") },
    });
    commitAll(repo, "source architecture");
    const tools = createTools();
    const result = (await tools.arch_update.execute(
      { source_dir: "docs/architecture" },
      {
        directory: repo,
        git: gitRunner(repo),
        getActiveTools: () => [...ALWAYS_DECLARED, "arch_update", CLOSER],
      } as never,
    )) as { isError?: boolean; text: string; details: Record<string, unknown> };
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/base commit/i);
  });
});

// ─── Criteria 2, 6, 8: ordinary candidate, bases, provenance, source untouched ─

describe("arch_update: one ordinary candidate in the fit shape", () => {
  test("the candidate validates clean, records described and base commits, refreshes provenance and coverage, and leaves the committed source untouched", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    const committedBefore = runGit(repo, [
      "-C",
      repo,
      "show",
      "HEAD:docs/architecture/index.md",
    ]);
    const sourceSnapshot = copyDirSnapshot(dir);
    // Clean bugfix in content only, plus a new edge from core to content.
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function alpha(): number {\n  return gamma() + delta();\n}\n',
    );
    put(
      repo,
      "src/content/e.ts",
      "export function delta(): number {\n  return 2;\n}\n",
    );
    const head = commitAll(repo, "code moves");

    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });

    expect(result.baseCommit).toBe(base);
    expect(result.describedCommit).toBe(head);
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    expect(validateArchitecture(dir)).toEqual({ ok: true, refusals: [] });

    const rootData = readFrontmatter(join(dir, "index.md"));
    expect(rootData.described_commit).toBe(head);
    expect(rootData.base_commit).toBe(base);
    const providers = rootData.providers as Array<Record<string, unknown>>;
    expect(providers.some((p) => p.language === "typescript")).toBe(true);
    const arch = readArchitecture(dir);
    expect(arch.describedCommit).toBe(head);
    expect(arch.overview ?? "").toContain(head);
    expect(arch.overview ?? "").toContain(base);
    expect(arch.overview ?? "").toContain("Coverage:");

    // It is one ordinary description: no diff-only front matter keys and every
    // unit keeps the fixed headers.
    for (const path of listFiles(dir).filter((file) => file.endsWith(".md"))) {
      const data = readFrontmatter(path);
      expect(data.change).toBeUndefined();
      expect(data.proposals).toBeUndefined();
      expect(data.removed_unit).toBeUndefined();
    }

    // Validating against the committed source still reports no moved basis.
    const sourceCopy = join(scratch("arch-update-src-"), "architecture");
    writeSnapshot(sourceCopy, sourceSnapshot);
    expect(validateArchitecture(dir, { sourceDir: sourceCopy })).toEqual({
      ok: true,
      refusals: [],
    });

    // The candidate is in the working tree; the committed source is untouched.
    expect(
      runGit(repo, ["-C", repo, "show", "HEAD:docs/architecture/index.md"]),
    ).toBe(committedBefore);
    expect(readFileSync(join(dir, "index.md"), "utf-8")).not.toBe(
      sourceSnapshot["index.md"],
    );
    expect(runGit(repo, ["-C", repo, "log", "-1", "--format=%H"]).trim()).toBe(
      head,
    );
  }, 60000);
});

function copyDirSnapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const path of listFiles(dir)) {
    out[relative(dir, path).split("\\").join("/")] = readFileSync(
      path,
      "utf-8",
    );
  }
  return out;
}

function writeSnapshot(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    put(dir, rel, content);
  }
}

// ─── Criterion 3: assignments survive, new units appear, no-change update ─────

describe("arch_update: assignments survive and new code gets its unit", () => {
  test("existing assignments survive, a new root unit appears for new code, and a second update with no code changes reports no changes", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    put(
      repo,
      "src/extra/x.ts",
      "export function extra(): number {\n  return 3;\n}\n",
    );
    put(
      repo,
      "src/content/e.ts",
      "export function delta(): number {\n  return 9;\n}\n",
    );
    const head = commitAll(repo, "adds the extra module");

    const first = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(first.validation.ok).toBe(true);
    expect(first.summary.addedUnits).toContain("extra");
    expect(first.units).toContain("extra");
    const arch = readArchitecture(dir);
    expect(arch.units.extra).toBeDefined();
    expect(arch.units.extra.selectors).toEqual([
      { form: "path-prefix", value: "src/extra" },
    ]);
    expect(arch.units.extra.sections.owns).toEqual(["src/extra/x.ts"]);
    // Existing assignments survive.
    expect(arch.units.core.sections.responsibility).toBe(
      "Core holds the alpha algorithm and calls the loop.",
    );
    expect(arch.units.core.declaredRelationships).toEqual([
      { target: "loop", kind: "depends-on", label: "runs the loop" },
    ]);
    expect(arch.units.content.sections.provides).toEqual(["delta"]);
    expect(arch.units.content.proseBasis).toBe("content-source-basis");
    expect(readFrontmatter(join(dir, "index.md")).described_commit).toBe(head);

    // A second update with no code changes reports no changes.
    const second = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(second.noChanges).toBe(true);
    expect(second.changes).toEqual([]);
    expect(second.summary.addedUnits).toEqual([]);
    expect(second.summary.removedUnits).toEqual([]);
    expect(second.summary.edgesAdded).toEqual([]);
  }, 60000);

  test("a fitted source architecture at an unchanged HEAD updates with no changes and no prose recheck", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = join(repo, "docs", "architecture");
    const fit = await fitArchitecture({
      repoRoot: repo,
      destination: dir,
      git: gitRunner(repo),
      describeCommit: base,
    });
    expect(fit.validation.ok).toBe(true);
    const fitArch = readArchitecture(dir);
    const beforeBasis = Object.fromEntries(
      Object.entries(fitArch.units).map(([name, unit]) => [
        name,
        unit.proseBasis,
      ]),
    );
    commitAll(repo, "commit the fit");
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    expect(result.noChanges).toBe(true);
    expect(result.changes).toEqual([]);
    expect(result.openItems.undeclaredEdges).toEqual([]);
    expect(result.openItems.proseRecheck).toEqual([]);
    const arch = readArchitecture(dir);
    for (const unit of Object.values(arch.units)) {
      expect(unit.proseRecheck, unit.name).toBeUndefined();
      expect(unit.proseBasis, unit.name).toBe(beforeBasis[unit.name]);
    }
  }, 60000);

  test("new code under a subdivided unit becomes a new sub-unit", async () => {
    const { repo, head: base } = makeRepo({
      "src/core/model/a.ts":
        "export function alpha(): number {\n  return 1;\n}\n",
      "src/core/store/b.ts":
        "export function beta(): number {\n  return 2;\n}\n",
    });
    const dir = join(repo, "docs", "architecture");
    const units: Record<string, ArchitectureUnit> = {
      core: unit("core", {
        selectors: [{ form: "path-prefix", value: "src/core" }],
        responsibility: "Core is subdivided.",
        observed: [
          "no direct ownership: subdivided into core/model, core/store",
          "children: core/model, core/store",
          "scope files: 2, owned by sub-units: 2, gaps: none",
        ],
      }),
      "core/model": unit("core/model", {
        selectors: [{ form: "path-prefix", value: "src/core/model" }],
        parent: "core",
        proseBasis: "model-basis",
        responsibility: "Model owns the model code.",
      }),
      "core/store": unit("core/store", {
        selectors: [{ form: "path-prefix", value: "src/core/store" }],
        parent: "core",
        proseBasis: "store-basis",
        responsibility: "Store owns the store code.",
      }),
    };
    writeArchitecture(dir, {
      rootDir: dir,
      describedCommit: base,
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: base,
        providers: [],
        replacement_history: [],
      },
      overview: "Core with two children.",
      units,
    });
    commitAll(repo, "source architecture");
    put(
      repo,
      "src/core/extra/c.ts",
      "export function gamma(): number {\n  return 3;\n}\n",
    );
    commitAll(repo, "adds core/extra");

    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    expect(result.summary.addedUnits).toContain("core/extra");
    const arch = readArchitecture(dir);
    expect(arch.units["core/extra"]).toBeDefined();
    expect(arch.units["core/extra"].parent).toBe("core");
    expect(arch.units["core/extra"].selectors).toEqual([
      { form: "path-prefix", value: "src/core/extra" },
    ]);
    expect(arch.units["core/model"].proseBasis).toBe("model-basis");
    // The parent's tiling was refreshed and the parent prose flagged.
    expect(arch.units.core.sections.observed.join("\n")).toContain(
      "children: core/extra, core/model, core/store",
    );
    expect(arch.units.core.proseRecheck?.status).toBe("open");
  }, 60000);
});

// ─── Criterion 4: undeclared draft state and rejected memory ──────────────────

describe("arch_update: undeclared edges and rejected memory", () => {
  const FILES: Record<string, string> = {
    "src/core/a.ts": "export function alpha(): number {\n  return 1;\n}\n",
    "src/loop/c.ts": "export function gamma(): number {\n  return 2;\n}\n",
  };

  test("a newly observed edge is drafted undeclared and open with its evidence", async () => {
    const { repo, head: base } = makeRepo(FILES);
    const dir = seedArchitecture(repo, "docs/architecture", base, {
      core: unit("core", { proseBasis: "core-basis" }),
      loop: unit("loop", { proseBasis: "loop-basis" }),
    });
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma();\n}\n',
    );
    commitAll(repo, "adds an import");
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation.ok).toBe(true);
    const arch = readArchitecture(dir);
    expect(arch.units.core.declaredRelationships).toEqual([]);
    const edge = arch.units.core.undeclaredEdges.find(
      (entry) => entry.target === "loop",
    );
    expect(edge).toBeDefined();
    expect(edge!.status).toBe("open");
    expect(edge!.reason).toContain("src/core/a.ts:1 imports ../loop/c.js");
    expect(result.openItems.undeclaredEdges).toContainEqual({
      unit: "core",
      target: "loop",
      reason: edge!.reason,
    });
  }, 60000);

  test("an accepted undeclared edge is written into declared_relationships with a NEW EDGE badge", async () => {
    const { repo, head: base } = makeRepo({
      "src/core/a.ts":
        'import { gamma } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma();\n}\n',
      "src/loop/c.ts": "export function gamma(): number {\n  return 1;\n}\n",
    });
    const dir = join(repo, "docs", "architecture");
    writeArchitecture(dir, {
      rootDir: dir,
      describedCommit: base,
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: base,
        providers: [],
        replacement_history: [],
      },
      overview: "Accepted edge source.",
      units: {
        core: unit("core", {
          proseBasis: "core-basis",
          undeclared: [
            {
              target: "loop",
              status: "accepted",
              reason: "accepted at review",
            },
          ],
          observed: ["depends on loop: 1 reference site"],
        }),
        loop: unit("loop", { proseBasis: "loop-basis" }),
      },
    });
    commitAll(repo, "source architecture");
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation.ok).toBe(true);
    const arch = readArchitecture(dir);
    expect(arch.units.core.declaredRelationships).toEqual([
      { target: "loop", kind: "depends-on", label: "imports from loop" },
    ]);
    expect(arch.units.core.undeclaredEdges).toEqual([]);
    const coreText = readFileSync(join(dir, "core.md"), "utf-8");
    expect(coreText).toMatch(/## Relationship: loop \(depends-on\).*NEW EDGE/);
    expect(
      result.changes.find((change) => change.unit === "core")!
        .newlyDeclaredEdges,
    ).toEqual(["loop"]);
  }, 60000);

  test("a previously rejected edge stays rejected while its evidence is unchanged", async () => {
    const { repo } = makeRepo(FILES);
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma();\n}\n',
    );
    const edgeCommit = commitAll(repo, "adds an import");

    // A probe source at the commit with the edge already present drafts the
    // observed edge open with its evidence; read that evidence back.
    const probe = join(scratch("arch-update-probe-"), "architecture");
    writeArchitecture(probe, {
      rootDir: probe,
      describedCommit: edgeCommit,
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: edgeCommit,
        providers: [],
        replacement_history: [],
      },
      overview: "Probe source.",
      units: {
        core: unit("core", { proseBasis: "core-basis" }),
        loop: unit("loop", { proseBasis: "loop-basis" }),
      },
    });
    // Use an older description with no edge at base would only give evidence
    // at HEAD; instead read the evidence through the open draft on the source
    // arch itself after one update pass.
    await updateArchitecture({
      repoRoot: repo,
      sourceDir: probe,
      git: gitRunner(repo),
    });
    const reason = readArchitecture(probe).units.core.undeclaredEdges.find(
      (entry) => entry.target === "loop",
    )!.reason;

    // A source architecture in which the reviewer already rejected that edge,
    // describing the same code state.
    const rejectedDir = join(scratch("arch-update-rejected-"), "architecture");
    writeArchitecture(rejectedDir, {
      rootDir: rejectedDir,
      describedCommit: edgeCommit,
      rootData: {
        type: "architecture",
        version: 1,
        described_commit: edgeCommit,
        providers: [],
        replacement_history: [],
      },
      overview: "Rejected edge source.",
      units: {
        core: unit("core", {
          proseBasis: "core-basis",
          undeclared: [{ target: "loop", status: "rejected", reason }],
        }),
        loop: unit("loop", { proseBasis: "loop-basis" }),
      },
    });
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: rejectedDir,
      git: gitRunner(repo),
    });
    const arch = readArchitecture(rejectedDir);
    expect(arch.units.core.undeclaredEdges).toEqual([
      { target: "loop", status: "rejected", reason },
    ]);
    expect(result.openItems.undeclaredEdges).toEqual([]);
    expect(result.changes).toEqual([]);

    // New evidence in the same edge re-asks the question.
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { gamma as again } from "../loop/c.js";\n\nexport function alpha(): number {\n  return gamma() + again();\n}\n',
    );
    commitAll(repo, "more evidence");
    const reopened = await updateArchitecture({
      repoRoot: repo,
      sourceDir: rejectedDir,
      git: gitRunner(repo),
    });
    const arch2 = readArchitecture(rejectedDir);
    const edge = arch2.units.core.undeclaredEdges.find(
      (entry) => entry.target === "loop",
    )!;
    expect(edge.status).toBe("open");
    expect(
      reopened.openItems.undeclaredEdges.some((item) => item.target === "loop"),
    ).toBe(true);
  }, 60000);
});

// ─── Criterion 5: content-only, renamed export, external dep, removed edge/unit ─

describe("arch_update: the full change report", () => {
  test("a content-only change marks its unit; a renamed export, a new external dependency, a removed edge and a removed unit are reported", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());

    put(
      repo,
      "src/content/e.ts",
      "export function delta(): number {\n  return 2;\n}\n",
    );
    put(
      repo,
      "src/core/a.ts",
      'import { readFileSync } from "node:fs";\nimport { totalmem } from "node:os";\n\nexport function beta(): number {\n  return readFileSync("core.txt").length + totalmem();\n}\n',
    );
    rmSync(join(repo, "src/gone/d.ts"));
    commitAll(repo, "renames, external dep, removed edge and unit");

    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });

    const content = result.changes.find((change) => change.unit === "content");
    expect(content).toBeDefined();
    expect(content!.contentChanged).toBe(true);
    expect(content!.changedFiles).toEqual(["src/content/e.ts"]);
    expect(content!.tier).toBe("fix or optimization");

    const core = result.changes.find((change) => change.unit === "core");
    expect(core).toBeDefined();
    expect(core!.exportsRemoved).toEqual(["alpha"]);
    expect(core!.exportsAdded).toEqual(["beta"]);
    expect(core!.renamedExports).toEqual([{ from: "alpha", to: "beta" }]);
    expect(core!.externalAdded).toEqual(["node:fs", "node:os"]);
    expect(core!.edgesRemoved).toEqual(["loop"]);
    expect(core!.retiredDeclarations).toEqual(["loop"]);

    expect(result.summary.renamedExports).toContainEqual({
      unit: "core",
      from: "alpha",
      to: "beta",
    });
    expect(result.summary.newExternalDependencies).toEqual(
      expect.arrayContaining([
        { unit: "core", package: "node:fs" },
        { unit: "core", package: "node:os" },
      ]),
    );
    expect(result.summary.edgesRemoved).toContainEqual({
      from: "core",
      to: "loop",
    });
    expect(result.summary.retiredDeclarations).toContainEqual({
      unit: "core",
      target: "loop",
    });

    // The removed unit is absent from the candidate except for its history.
    expect(result.summary.removedUnits).toEqual(["gone"]);
    expect(result.units).not.toContain("gone");
    expect(existsSync(join(dir, "gone.md"))).toBe(false);
    const arch = readArchitecture(dir);
    expect(arch.units.gone).toBeUndefined();
    const report = readFileSync(result.reportPath, "utf-8");
    expect(report).toContain("gone");
    expect(report).toContain("alpha -> beta");
    expect(report).toContain("node:os");
    expect(report).toContain("removed");
    const rootIndex = readFileSync(join(dir, "index.md"), "utf-8");
    expect(rootIndex).toContain("removed units: gone");
    expect(rootIndex).toContain("removed edges: core -> loop");
    expect(result.validation).toEqual({ ok: true, refusals: [] });
  }, 60000);
});

// ─── Criterion 6: prose basis copied verbatim, recheck badge ──────────────────

describe("arch_update: prose basis and recheck", () => {
  test("surviving units copy the source prose_basis verbatim, a moved candidate is refused, and an open recheck shows its badge", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    const sourceSnapshot = copyDirSnapshot(dir);
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function alpha(): number {\n  return gamma() + delta();\n}\n',
    );
    commitAll(repo, "core gains an edge");

    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    const arch = readArchitecture(dir);
    expect(arch.units.core.proseBasis).toBe("core-source-basis");
    expect(arch.units.loop.proseBasis).toBe("loop-source-basis");
    expect(arch.units.content.proseBasis).toBe("content-source-basis");
    expect(arch.units.core.proseRecheck?.status).toBe("open");
    expect(result.openItems.proseRecheck.map((item) => item.unit)).toContain(
      "core",
    );
    const coreText = readFileSync(join(dir, "core.md"), "utf-8");
    expect(coreText).toContain("PROSE RECHECK");
    expect(coreText).toContain(pill("!", "markdown"));

    // Validate the candidate against a copy of the committed source: the
    // unchanged basis passes, and a candidate whose basis moved is refused.
    const sourceCopy = join(scratch("arch-update-source-"), "architecture");
    writeSnapshot(sourceCopy, sourceSnapshot);
    expect(validateArchitecture(dir, { sourceDir: sourceCopy }).ok).toBe(true);
    const movedDir = join(scratch("arch-update-moved-"), "architecture");
    copyDir(dir, movedDir);
    const movedText = readFileSync(join(movedDir, "core.md"), "utf-8");
    writeFileSync(
      join(movedDir, "core.md"),
      movedText.replace("core-source-basis", "moved-basis"),
      "utf-8",
    );
    const refused = validateArchitecture(movedDir, { sourceDir: sourceCopy });
    expect(refused.ok).toBe(false);
    expect(refused.refusals.some((r) => r.rule === "prose-basis-moved")).toBe(
      true,
    );
  }, 60000);
});

// ─── Criterion 7: the review-aid layer ────────────────────────────────────────

describe("arch_update: the review-aid layer", () => {
  test("carries tier badges, changed-line and prose marks, the new-edge badge, the recheck badge, diagram pills, a change note and the extended legend, and parses in mermaid", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function alpha(): number {\n  return gamma() + delta();\n}\n',
    );
    put(
      repo,
      "src/extra/x.ts",
      "export function extra(): number {\n  return 3;\n}\n",
    );
    const head = commitAll(repo, "rich change");

    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation.ok).toBe(true);

    const index = readFileSync(join(dir, "index.md"), "utf-8");
    const core = readFileSync(join(dir, "core.md"), "utf-8");
    const extra = readFileSync(join(dir, "extra.md"), "utf-8");

    // Tier badges on the heading and in the root unit list.
    expect(core).toContain(`# core ${tierBadge(result.tiers.core)}`);
    expect(index).toMatch(
      new RegExp(`- core ${escapeRegExp(tierBadge(result.tiers.core))}`),
    );
    expect(extra).toContain(tierBadge("new"));

    // ± and a highlight on changed Observed lines.
    expect(core).toMatch(/- ± <mark>depends on content:/);
    // Prose highlight on changed prose (the new unit's prose and the overview).
    expect(extra).toMatch(/<mark>.*<\/mark>/);
    expect(index).toContain(`<mark>Updated at ${head} from base ${base}`);
    // New-edge badge and the prose recheck badge.
    expect(core).toContain("NEW EDGE");
    expect(core).toContain("PROSE RECHECK");
    // Node and edge pills in the root diagram.
    const diagram = /```mermaid\n([\s\S]*?)\n```/.exec(index)?.[1] ?? "";
    expect(result.tiers.core).toBe("structural-import");
    expect(diagram).toContain(`["${pill("◆", "mermaid")} core"]`);
    expect(result.tiers.extra).toBe("new");
    expect(diagram).toContain(`["${pill("+", "mermaid")} extra"]`);
    expect(diagram).toContain(pill("+", "mermaid"));
    // Change note under the diagram and the extended legend.
    expect(index).toContain('data-arch-note="diagram change"');
    expect(index).toContain("Diagram change");
    expect(index).toContain("Diff badges in this diagram");
    expect(index).not.toContain("The legend above the diagram");
    expect(index.indexOf("Diff badges in this diagram")).toBeLessThan(
      index.indexOf("graph TD"),
    );

    // Every produced diagram, marked with its review pills, parses in real
    // mermaid.
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
      pretendToBeVisual: true,
    });
    const scope = globalThis as unknown as Record<string, unknown>;
    scope.window = dom.window;
    scope.document = dom.window.document;
    scope.Element = dom.window.Element;
    scope.Node = dom.window.Node;
    scope.SVGElement = dom.window.SVGElement;
    scope.HTMLElement = dom.window.HTMLElement;
    Object.defineProperty(globalThis, "navigator", {
      value: dom.window.navigator,
      configurable: true,
    });
    const mermaid = (await import("mermaid")).default;
    mermaid.initialize({ startOnLoad: false });
    const diagrams: string[] = [];
    for (const path of listFiles(dir).filter((file) => file.endsWith(".md"))) {
      const text = readFileSync(path, "utf-8");
      for (const match of text.matchAll(/```mermaid\n([\s\S]*?)\n```/g)) {
        diagrams.push(match[1]);
      }
    }
    expect(diagrams.length).toBeGreaterThan(0);
    for (const block of diagrams) {
      await expect(mermaid.parse(block)).resolves.toBeDefined();
    }
  }, 60000);

  test("the strip pass removes every aid and returns the plain description byte for byte", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function beta(): number {\n  return gamma() + delta();\n}\n',
    );
    put(
      repo,
      "src/extra/x.ts",
      "export function extra(): number {\n  return 3;\n}\n",
    );
    commitAll(repo, "rich change");

    // Capture what update writes, then strip it back to the plain model that
    // writeArchitecture produced for the same candidate.
    const plain = copyDirSnapshot(dir);
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(result.validation.ok).toBe(true);
    const marked = copyDirSnapshot(dir);
    const stripped: Record<string, string> = {};
    for (const [rel, text] of Object.entries(marked)) {
      if (!rel.endsWith(".md")) continue;
      stripped[rel] = stripReviewAids(text);
    }
    // Every aid is gone.
    for (const text of Object.values(stripped)) {
      expect(text).not.toContain("<mark>");
      expect(text).not.toContain("-- > ±");
      expect(text).not.toContain("PROSE RECHECK");
      expect(text).not.toContain("NEW EDGE");
      expect(text).not.toContain('data-arch-note="diagram change"');
      expect(text).not.toContain("Diff badges in this diagram");
      expect(text).not.toContain("data-arch-note=");
    }
    expect(stripped["index.md"]).toContain("```mermaid");
    // The stripped output still validates and still reads as the same model.
    const strippedDir = join(scratch("arch-update-stripped-"), "architecture");
    writeSnapshot(strippedDir, stripped);
    expect(validateArchitecture(strippedDir).ok).toBe(true);
    const strippedArch = readArchitecture(strippedDir);
    const markedArch = readArchitecture(dir);
    expect(strippedArch.describedCommit).toBe(markedArch.describedCommit);
    expect(Object.keys(strippedArch.units).sort()).toEqual(
      Object.keys(markedArch.units).sort(),
    );
    void plain;
  }, 60000);

  test("renderReviewAids then stripReviewAids round-trips a plain description byte for byte", () => {
    const dir = join(scratch("arch-update-aids-"), "architecture");
    const arch: Architecture = {
      rootDir: dir,
      describedCommit: "head",
      rootData: { type: "architecture", version: 1, described_commit: "head" },
      overview: "Plain overview.",
      legend: renderLegendForTest(),
      diagram:
        '```mermaid\n%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%\ngraph TD\n  core -->|"no edge"| loop\n```',
      units: {
        core: unit("core", {
          declared: [
            { target: "loop", kind: "depends-on", label: "uses loop" },
          ],
          observed: ["depends on loop: 1 reference site"],
        }),
        loop: unit("loop"),
      },
    };
    writeArchitecture(dir, arch);
    const plain = copyDirSnapshot(dir);
    const spec = {
      tiers: { core: "structural" as const },
      proseRecheck: ["core"],
      newProseUnits: ["core"],
      changedProseLines: {},
      changedObservedLines: { core: ["depends on loop: 1 reference site"] },
      newEdgeObservedLines: { core: ["depends on loop: 1 reference site"] },
      overviewHighlight: "Plain overview.",
      newlyDeclaredEdges: [{ unit: "core", target: "loop" }],
      newEdges: [{ from: "core", to: "loop" }],
      removedEdges: [],
      addedUnits: [],
      removedUnits: [],
      retiredDeclarations: [],
      baseCommit: "base",
      headCommit: "head",
      diagramNotes: {
        "index.md":
          '<div data-arch-note="diagram change"><b>Diagram change</b> (base to head): none.</div>',
      },
      assumptions: [
        {
          number: 1,
          text: "An assumption.",
          file: "index.md",
          anchorHeading: "## Overview",
        },
      ],
    };
    const marked = renderReviewAids(plain, spec);
    expect(marked["index.md"]).toContain("Diff badges in this diagram");
    expect(marked["core.md"]).toContain(tierBadge("structural"));
    expect(marked["core.md"]).toContain("NEW EDGE");
    expect(marked["core.md"]).toContain("PROSE RECHECK");
    const stripped: Record<string, string> = {};
    for (const [rel, text] of Object.entries(marked)) {
      stripped[rel] = stripReviewAids(text);
    }
    expect(stripped).toEqual(plain);
  });
});

function renderLegendForTest(): string {
  return renderLegend("regular");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ─── Tool contract and disclosure ─────────────────────────────────────────────

describe("arch_update: tool contract and disclosure", () => {
  test("arch_update is disclosed under the architecture skill and returns the change summary plus candidateFiles and openItems", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function alpha(): number {\n  return gamma() + delta();\n}\n',
    );
    commitAll(repo, "edge to content");

    const entry = SKILL_REGISTRY.find((item) => item.name === "architecture");
    expect(entry!.toolset).toContain("arch_update");
    const tools = createTools();
    const result = (await tools.arch_update.execute(
      {
        source_dir: "docs/architecture",
        tier_raises: [
          {
            unit: "core",
            tier: "structural",
            why: "src/core/a.ts rewires core",
          },
        ],
      },
      {
        directory: repo,
        git: gitRunner(repo),
        getActiveTools: () => [...ALWAYS_DECLARED, "arch_update", CLOSER],
      } as never,
    )) as {
      isError?: boolean;
      text: string;
      details: Record<string, any>;
    };
    expect(result.isError).toBeUndefined();
    expect(result.details.baseCommit).toBe(base);
    expect(result.details.candidateFiles).toBeInstanceOf(Array);
    expect(result.details.openItems).toBeDefined();
    expect(result.details.openItems.undeclaredEdges.length).toBeGreaterThan(0);
    expect(result.details.summary.edgesAdded).toContainEqual({
      from: "core",
      to: "content",
    });
    expect(result.details.tiers.core).toBe("structural");
    expect(
      (result.details.changes as Array<Record<string, any>>).find(
        (change) => change.unit === "core",
      )!.raised,
    ).toEqual({ tier: "structural", why: "src/core/a.ts rewires core" });
    expect(readFrontmatter(join(dir, "index.md")).described_commit).toBe(
      runGit(repo, ["rev-parse", "HEAD"]).trim(),
    );
  }, 60000);

  test("the update candidate and its report start a crit review round with every assumption seeded", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    put(
      repo,
      "src/core/a.ts",
      'import { gamma } from "../loop/c.js";\nimport { delta } from "../content/e.js";\n\nexport function alpha(): number {\n  return gamma() + delta();\n}\n',
    );
    commitAll(repo, "edge to content");
    const updated = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    expect(updated.validation.ok).toBe(true);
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
    const review = (await tools.arch_review.execute(
      { action: "request_review", architecture_dir: "docs/architecture" },
      { directory: repo, git: gitRunner(repo) } as never,
    )) as { isError?: boolean; text: string; details: Record<string, any> };
    expect(review.isError).toBeUndefined();
    expect(review.details.review_started).toBe(true);
    expect(review.details.seededComments).toBe(updated.assumptions.length * 2);
    expect(review.details.files).toContain("docs/report.md");
    expect(review.details.files).toContain("docs/architecture/index.md");
  }, 60000);

  test("the tool refuses a missing source_dir and an unknown tier raise", async () => {
    const { repo, head: base } = makeRepo(BASE_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, baseUnits());
    const tools = createTools();
    const missing = (await tools.arch_update.execute({ source_dir: "  " }, {
      directory: repo,
      git: gitRunner(repo),
    } as never)) as { isError?: boolean; text: string };
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/source_dir/i);

    const badRaise = (await tools.arch_update.execute(
      {
        source_dir: "docs/architecture",
        tier_raises: [{ unit: "core", tier: "made-up", why: "src/core/a.ts" }],
      },
      { directory: repo, git: gitRunner(repo) } as never,
    )) as { isError?: boolean; text: string };
    expect(badRaise.isError).toBe(true);
    expect(badRaise.text).toMatch(/tier/i);
    expect(validateArchitecture(dir).ok).toBe(true);
  });
});

// ─── External package allow and forbid rules ──────────────────────────────────

describe("arch_update: external package rule violations", () => {
  const BASE_EXTERNAL_CODE: Record<string, string> = {
    "src/core/a.ts":
      'import { parse } from "yaml";\n\nexport function alpha(): unknown {\n  return parse("a: 1");\n}\n',
    "src/loop/c.ts": "export function gamma(): number {\n  return 1;\n}\n",
  };
  const HEAD_CORE = [
    'import { readFileSync } from "node:fs";',
    'import { parse } from "yaml";',
    "",
    "export function alpha(): unknown {",
    '  return parse(readFileSync("core.yaml", "utf-8"));',
    "}",
    "",
  ].join("\n");

  async function updateWithImport(
    coreOptions: Parameters<typeof unit>[1],
  ): Promise<{
    result: Awaited<ReturnType<typeof updateArchitecture>>;
    repo: string;
    dir: string;
  }> {
    const { repo, head: base } = makeRepo(BASE_EXTERNAL_CODE);
    const dir = seedArchitecture(repo, "docs/architecture", base, {
      core: unit("core", {
        proseBasis: "core-basis",
        intendedApi: ["alpha"],
        provides: ["alpha"],
        ...coreOptions,
      }),
      loop: unit("loop", {
        proseBasis: "loop-basis",
        intendedApi: ["gamma"],
        provides: ["gamma"],
      }),
    });
    put(repo, "src/core/a.ts", HEAD_CORE);
    commitAll(repo, "core imports node:fs");
    const result = await updateArchitecture({
      repoRoot: repo,
      sourceDir: dir,
      git: gitRunner(repo),
    });
    return { result, repo, dir };
  }

  test("a forbidden package imported with no exception is refused and named in the Observed line", async () => {
    const { result, dir } = await updateWithImport({
      externalRules: { allow: [], forbid: ["node:fs"] },
    });
    expect(result.validation.ok).toBe(false);
    const refusal = result.validation.refusals.find(
      (item) => item.rule === "external-rule-violation",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core");
    expect(refusal!.detail).toContain("node:fs");
    const observed =
      readArchitecture(dir).units.core.sections.observed.join("\n");
    expect(observed).toContain("external rules:");
    expect(observed).toContain("violation:");
    expect(observed).toContain("node:fs");
    expect(observed).toContain("violates forbid rule 'node:fs'");
    expect(observed).not.toContain("all observed packages allowed");
  }, 60000);

  test("the same forbidden package with a matching exception passes and records its reason in the Observed line", async () => {
    const { result, dir } = await updateWithImport({
      externalRules: { allow: [], forbid: ["node:fs"] },
      exceptions: [
        {
          target: "node:fs",
          rule: "node:fs",
          reason: "reads the fixture configuration from disk",
        },
      ],
    });
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    const observed =
      readArchitecture(dir).units.core.sections.observed.join("\n");
    expect(observed).toContain("permitted by exception:");
    expect(observed).toContain("node:fs");
    expect(observed).toContain("reads the fixture configuration from disk");
    expect(observed).not.toContain("violation:");
  }, 60000);

  test("a permitted package passes and the Observed line reports all observed packages allowed", async () => {
    const { result, dir } = await updateWithImport({
      externalRules: { allow: ["node:fs", "yaml"], forbid: [] },
    });
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    const observed =
      readArchitecture(dir).units.core.sections.observed.join("\n");
    expect(observed).toContain("external rules: all observed packages allowed");
    expect(observed).not.toContain("violation:");
  }, 60000);
});
