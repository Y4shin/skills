/**
 * The fit pipeline and the `arch_fit` tool: fit an architecture description
 * over a codebase at clean HEAD and write it, with its report, to the chosen
 * destination.
 */

import { execFileSync } from "node:child_process";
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
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, test } from "vitest";
import { fitArchitecture } from "../src/arch/fit.js";
import type { FactSetPart } from "../src/arch/fact.js";
import type { FactAdapter } from "../src/arch/providers/index.js";
import { readArchitecture, resolveOwner } from "../src/arch/model.js";
import {
  evidenceSummary,
  observedEdgeTarget,
  strongestTier,
} from "../src/arch/observe.js";
import { validateArchitecture } from "../src/arch/validate.js";
import { parse } from "../src/core/frontmatter.js";
import { ALWAYS_DECLARED, CLOSER, SKILL_REGISTRY } from "../src/disclosure.js";
import type { CritDeps, CritHostSeams } from "../src/crit/index.js";
import { archTools } from "../src/tools/arch.js";
import { fakeCrit } from "./lib/crit-fakes.js";
import { createTools } from "../src/pi.js";
import { gitRunner, runGit } from "./lib/loop-fixtures.js";

const dirs: string[] = [];

function scratch(prefix = "arch-fit-"): string {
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
  const repo = scratch("arch-fit-repo-");
  for (const [rel, content] of Object.entries(files)) put(repo, rel, content);
  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "fit@example.com"]);
  runGit(repo, ["config", "user.name", "Fit Test"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "initial"]);
  const head = runGit(repo, ["rev-parse", "HEAD"]).trim();
  return { repo, head };
}

function headOf(repo: string): string {
  return execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], {
    encoding: "utf-8",
  }).trim();
}

function readFrontmatter(path: string): Record<string, unknown> {
  return parse(readFileSync(path, "utf-8")).data;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

function toolCtx(directory: string, git = gitRunner(directory)) {
  return { directory, git } as never;
}

function parseToolResult(result: unknown): {
  text: string;
  details: Record<string, unknown>;
  isError?: boolean;
} {
  return result as never;
}

const BASIC_FILES: Record<string, string> = {
  "src/core/a.ts":
    'import { helper } from "./model/b.js";\n\nexport function alpha(): number {\n  return helper();\n}\n',
  "src/core/model/b.ts": "export function helper(): number {\n  return 1;\n}\n",
  "src/loop/c.ts": "export function gamma(): number {\n  return 2;\n}\n",
};

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("arch_fit: a clean fit naming provider, tier, version and commit", () => {
  test("a fit over this repository validates clean and names its provider, tier, version and described commit", async () => {
    const repo = process.cwd();
    const head = headOf(repo);
    const destination = join(scratch("arch-fit-real-"), "architecture");

    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });

    expect(result.validation).toEqual({ ok: true, refusals: [] });
    expect(validateArchitecture(destination)).toEqual({
      ok: true,
      refusals: [],
    });

    const rootData = readFrontmatter(join(destination, "index.md"));
    expect(rootData.described_commit).toBe(head);
    const providers = rootData.providers as Array<Record<string, unknown>>;
    expect(Array.isArray(providers)).toBe(true);
    const typescript = providers.find(
      (provider) => provider.language === "typescript",
    );
    expect(typescript).toBeDefined();
    expect(typescript!.producer).toBe("typescript");
    expect(typescript!.tier).toBe("E1");
    expect(typescript!.version).toBe("5.9.3");
    expect(typescript!.role).toBe("native");

    const arch = readArchitecture(destination);
    expect(arch.describedCommit).toBe(head);
    expect(arch.overview ?? "").toContain("5.9.3");
    expect(arch.overview ?? "").toContain("E1");
    expect(arch.overview ?? "").toContain(head);
    expect(arch.legend ?? "").toContain("<!-- arch-diagram-legend:start -->");
    expect(arch.diagram ?? "").toContain("```mermaid");

    // Units, sub-units and the sub-unit diagram come from the source layout.
    expect(arch.units["src/core"]).toBeDefined();
    expect(arch.units["src/arch"]).toBeDefined();
    expect(arch.units["src/arch/providers"]).toBeDefined();
    const archSubunits = Object.values(arch.units).filter(
      (unit) => unit.parent === "src/arch",
    );
    expect(archSubunits.length).toBeGreaterThan(0);
    const archFile = join(destination, "src", "arch", "index.md");
    expect(existsSync(archFile)).toBe(true);
    expect(readFileSync(archFile, "utf-8")).toContain("## Diagram");
    expect(arch.units["src/arch"].sections.diagram ?? "").toContain(
      "```mermaid",
    );
    expect(result.units).toContain("src/core");
    expect(result.assumptions.length).toBeGreaterThan(0);
  }, 60000);

  test("the arch_fit tool is disclosed under the architecture skill and writes the description", async () => {
    const { repo, head } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-tool-");
    const destination = join(out, "architecture");
    const entry = SKILL_REGISTRY.find((item) => item.name === "architecture");
    expect(entry!.toolset).toContain("arch_fit");

    const tools = createTools();
    const result = parseToolResult(
      await tools.arch_fit.execute({ destination }, {
        directory: repo,
        git: gitRunner(repo),
        getActiveTools: () => [...ALWAYS_DECLARED, "arch_fit", CLOSER],
      } as never),
    );
    expect(result.isError).toBeUndefined();
    expect(result.details.written).toBeInstanceOf(Array);
    expect(result.details.units).toContain("core");
    expect((result.details.assumptions as unknown[]).length).toBeGreaterThan(0);
    expect(result.details.describedCommit).toBe(head);

    const arch = readArchitecture(destination);
    expect(arch.describedCommit).toBe(head);
    expect(validateArchitecture(destination)).toEqual({
      ok: true,
      refusals: [],
    });
    const rootData = readFrontmatter(join(destination, "index.md"));
    const providers = rootData.providers as Array<Record<string, unknown>>;
    expect(providers.some((p) => p.language === "typescript")).toBe(true);
    const written = result.details.written as string[];
    expect(written).toContain(join(destination, "index.md"));
    expect(written).toContain(join(dirname(destination), "report.md"));
  }, 60000);
});

describe("arch_fit: the destination question and outside-repository destinations", () => {
  test("the tool description names the suggested default and accepts any path", () => {
    const tools = createTools();
    const description = tools.arch_fit.description;
    expect(description).toContain("${REPO_ROOT}/docs/architecture/");
    expect(description).toContain("outside the repository");
    expect(description).toMatch(/ask the operator once/i);
  });

  test("the architecture skill carries the destination question and the suggested default", () => {
    const skill = readFileSync(
      join(process.cwd(), "skills", "engineering", "architecture", "SKILL.md"),
      "utf-8",
    );
    expect(skill).toContain("${REPO_ROOT}/docs/architecture/");
    expect(skill).toMatch(/ask once where to write the result/i);
    expect(skill).toMatch(/outside the repository/i);
  });

  test("accepts an absolute destination outside the repository and writes only there and the report beside it", async () => {
    const { repo, head } = makeRepo(BASIC_FILES);
    const before = listFiles(repo);
    const outside = scratch("arch-fit-outside-");
    const destination = join(outside, "somewhere", "architecture");

    const tools = createTools();
    const result = parseToolResult(
      await tools.arch_fit.execute({ destination }, toolCtx(repo)),
    );

    expect(result.isError).toBeUndefined();
    expect(result.details.describedCommit).toBe(head);
    expect(validateArchitecture(destination)).toEqual({
      ok: true,
      refusals: [],
    });
    const created = listFiles(outside);
    expect(created).toContain(join(destination, "index.md"));
    expect(created).toContain(join(dirname(destination), "report.md"));
    // Nothing was written into the repository under analysis.
    for (const path of created) {
      expect(path.startsWith(repo)).toBe(false);
    }
    expect(listFiles(repo)).toEqual(before);
  }, 60000);

  test("resolves a relative destination against the session directory", async () => {
    const { repo, head } = makeRepo(BASIC_FILES);
    const destination = join(repo, "docs", "architecture");
    const tools = createTools();
    const result = parseToolResult(
      await tools.arch_fit.execute(
        { destination: "docs/architecture" },
        toolCtx(repo),
      ),
    );
    expect(result.isError).toBeUndefined();
    expect(readArchitecture(destination).describedCommit).toBe(head);
    expect(validateArchitecture(destination)).toEqual({
      ok: true,
      refusals: [],
    });
  }, 60000);

  test("refuses a missing destination with the suggested default in the refusal", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const tools = createTools();
    const result = parseToolResult(
      await tools.arch_fit.execute({ destination: "  " }, toolCtx(repo)),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain("${REPO_ROOT}/docs/architecture/");
  });

  test("records an explicit describe_commit when one is given and refuses an unresolvable one", async () => {
    const { repo, head } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-commit-");
    const destination = join(out, "architecture");
    const tools = createTools();
    const first = parseToolResult(
      await tools.arch_fit.execute(
        { destination, describe_commit: head.slice(0, 12) },
        toolCtx(repo),
      ),
    );
    expect(first.isError).toBeUndefined();
    expect(first.details.describedCommit).toBe(head);
    expect(readArchitecture(destination).describedCommit).toBe(head);

    const second = parseToolResult(
      await tools.arch_fit.execute(
        {
          destination: join(out, "other", "architecture"),
          describe_commit: "not-a-real-revision",
        },
        toolCtx(repo),
      ),
    );
    expect(second.isError).toBe(true);
    expect(second.text).toMatch(/describe_commit/i);
  }, 60000);
});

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

describe("arch_fit: clean-HEAD isolation", () => {
  test("a dirty working tree yields the same result as the clean run and leaves the tree and index untouched", async () => {
    const { repo, head } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-dirty-");
    const cleanDestination = join(out, "clean", "architecture");
    const dirtyDestination = join(out, "dirty", "architecture");
    const git = gitRunner(repo);

    await fitArchitecture({
      repoRoot: repo,
      destination: cleanDestination,
      git,
    });

    // Uncommitted changes: a modified tracked file, a staged change and an
    // untracked file that must never be analyzed or touched.
    put(
      repo,
      "src/core/a.ts",
      "export function alpha(): number {\n  return 99;\n}\n",
    );
    put(repo, "src/core/untracked.ts", "export const untracked = true;\n");
    put(
      repo,
      "src/loop/c.ts",
      "export function gamma(): number {\n  return 3;\n}\n",
    );
    runGit(repo, ["add", "src/loop/c.ts"]);
    const statusBefore = runGit(repo, ["status", "--porcelain"]);
    const stagedBefore = runGit(repo, ["diff", "--cached"]);
    const treeBefore = relativeFiles(repo);
    const worktreesBefore = runGit(repo, ["worktree", "list"]);

    const dirty = await fitArchitecture({
      repoRoot: repo,
      destination: dirtyDestination,
      git,
    });

    expect(dirty.describedCommit).toBe(head);
    expect(dirty.validation).toEqual({ ok: true, refusals: [] });
    expect(relativeFiles(dirtyDestination)).toEqual(
      relativeFiles(cleanDestination),
    );
    expect(runGit(repo, ["status", "--porcelain"])).toBe(statusBefore);
    expect(runGit(repo, ["diff", "--cached"])).toBe(stagedBefore);
    expect(relativeFiles(repo)).toEqual(treeBefore);
    // The temporary detached worktree is removed again.
    expect(runGit(repo, ["worktree", "list"]).trim().split("\n")).toHaveLength(
      worktreesBefore.trim().split("\n").length,
    );
  }, 60000);
});

const NESTED_FILES: Record<string, string> = {
  "src/core/model/b.ts":
    'import { store } from "../store/c.js";\n\nexport function helper(): number {\n  return store();\n}\n',
  "src/core/store/c.ts": "export function store(): number {\n  return 2;\n}\n",
  "src/loop/other.ts": "export const other = 5;\n",
};

const COLLIDING_FILES: Record<string, string> = {
  "src/core/a.ts": "export const a = 1;\n",
  "src/core/model/b.ts": "export const b = 2;\n",
  "src/core/store/c.ts": "export const c = 3;\n",
  // The file stem collides with the sibling `model` directory, so this file
  // matches no derived child of `core`.
  "src/core/model.ts": "export const modelModule = 4;\n",
  "src/loop/other.ts": "export const other = 5;\n",
};

describe("arch_fit: ownership, sub-units and tiling from selectors and facts", () => {
  test("units, sub-units and ownership come from the directory selectors and the facts", async () => {
    const { repo } = makeRepo(NESTED_FILES);
    const destination = join(scratch("arch-fit-nested-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });

    expect(result.validation).toEqual({ ok: true, refusals: [] });
    const arch = readArchitecture(destination);
    expect(arch.units.core.selectors).toEqual([
      { form: "path-prefix", value: "src/core" },
    ]);
    expect(arch.units["core/model"].selectors).toEqual([
      { form: "path-prefix", value: "src/core/model" },
    ]);
    expect(arch.units["core/store"].selectors).toEqual([
      { form: "path-prefix", value: "src/core/store" },
    ]);
    expect(arch.units.loop.selectors).toEqual([
      { form: "path-prefix", value: "src/loop" },
    ]);

    // Ownership resolves through the selectors, one owner per file.
    expect(resolveOwner(arch, "src/core/model/b.ts").owner).toBe("core/model");
    expect(resolveOwner(arch, "src/core/store/c.ts").owner).toBe("core/store");
    expect(resolveOwner(arch, "src/loop/other.ts").owner).toBe("loop");
    // A subdivided unit owns nothing directly.
    expect(arch.units.core.sections.owns).toEqual([]);
    expect(arch.units["core/model"].sections.owns).toEqual([
      "src/core/model/b.ts",
    ]);
    expect(arch.units["core/store"].sections.owns).toEqual([
      "src/core/store/c.ts",
    ]);

    // The tiling is shown in the parent's Observed section: children, scope
    // file count, and gaps none.
    const observed = arch.units.core.sections.observed.join("\n");
    expect(observed).toContain("children: core/model, core/store");
    expect(observed).toContain(
      "scope files: 2, owned by sub-units: 2, gaps: none",
    );
    // The subdivided unit carries its diagram.
    expect(arch.units.core.sections.diagram ?? "").toContain("```mermaid");
    expect(arch.units.core.sections.diagram ?? "").toContain("core/model");
    expect(arch.units.core.sections.diagram ?? "").toContain("core/store");
  }, 60000);

  test("a loose file matching no child is named with the instruction to create a sub-unit and not swallowed", async () => {
    const { repo } = makeRepo(COLLIDING_FILES);
    const out = scratch("arch-fit-tiling-");
    const destination = join(out, "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });

    expect(result.units).toEqual([
      "core",
      "core/a",
      "core/model",
      "core/store",
      "loop",
    ]);
    expect(result.validation.ok).toBe(false);
    const refusal = result.validation.refusals.find(
      (item) => item.rule === "unmapped-files",
    );
    expect(refusal).toBeDefined();
    expect(refusal!.unit).toBe("core");
    expect(refusal!.detail).toContain("src/core/model.ts");
    expect(refusal!.detail.toLowerCase()).toContain("create a sub-unit");

    const arch = readArchitecture(destination);
    // The unmapped file is named in the parent's Observed tiling line with
    // the instruction, and no unit's owns list swallowed it.
    const observed = arch.units.core.sections.observed.join("\n");
    expect(observed).toContain(
      "scope files: 4, owned by sub-units: 3, gaps: src/core/model.ts",
    );
    expect(observed.toLowerCase()).toContain("create a sub-unit");
    for (const unit of Object.values(arch.units)) {
      expect(unit.sections.owns).not.toContain("src/core/model.ts");
    }
    expect(resolveOwner(arch, "src/core/model.ts").owner).toBe("core");
    expect(arch.units["core/a"].selectors).toEqual([
      { form: "path", value: "src/core/a.ts" },
    ]);

    // A report note records the assumption about the unmapped file.
    const report = readFileSync(
      join(dirname(destination), "report.md"),
      "utf-8",
    );
    expect(report).toContain("src/core/model.ts");
    expect(report.toLowerCase()).toContain("create a sub-unit");
  }, 60000);
});

describe("arch_fit: assumptions in the report and as review notes where they landed", () => {
  test("every assumption appears in the report's numbered list and as a review note at its landing line", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const destination = join(scratch("arch-fit-notes-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });
    const reportPath = join(dirname(destination), "report.md");
    const report = readFileSync(reportPath, "utf-8");
    expect(report).toContain("## Assumptions");

    const section = report.slice(report.indexOf("## Assumptions"));
    const items = [...section.matchAll(/^\s*(\d+)\.\s+(.+)$/gm)].map(
      (match) => ({ number: Number(match[1]), text: match[2] }),
    );
    expect(items.length).toBe(result.assumptions.length);
    expect(items.map((item) => item.number)).toEqual(
      items.map((_, index) => index + 1),
    );

    // Every note written into the artifact is in the report, at the named line.
    const noted = new Map<number, string[]>();
    for (const path of listFiles(destination)) {
      if (!path.endsWith(".md")) continue;
      const rel = relative(destination, path).split("\\").join("/");
      readFileSync(path, "utf-8")
        .split("\n")
        .forEach((line, index) => {
          const match = /data-arch-note="assumption (\d+)"/.exec(line);
          if (match === null) return;
          const number = Number(match[1]);
          const entries = noted.get(number) ?? [];
          entries.push(`${rel}:${index + 1}`);
          noted.set(number, entries);
        });
    }
    expect([...noted.keys()].sort((a, b) => a - b)).toEqual(
      items.map((item) => item.number),
    );

    for (const item of items) {
      const landing = /landed at `([^`]+?\.md):(\d+)`/.exec(item.text);
      expect(landing, `assumption ${item.number} names its landing`).not.toBe(
        null,
      );
      const file = landing![1];
      const line = Number(landing![2]);
      expect(noted.get(item.number)).toContain(`${file}:${line}`);
      const lines = readFileSync(
        join(destination, ...file.split("/")),
        "utf-8",
      ).split("\n");
      expect(line).toBeGreaterThanOrEqual(1);
      expect(line).toBeLessThanOrEqual(lines.length);
      expect(lines[line - 1]).toContain(
        `data-arch-note="assumption ${item.number}"`,
      );
      expect(lines[line - 1]).toContain(`Assumption ${item.number}`);
    }

    // The report is an input to arch_review: it seeds one comment per
    // assumption at the landing line and one at the report entry.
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
    const review = parseToolResult(
      await tools.arch_review.execute(
        { action: "request_review", architecture_dir: destination },
        toolCtx(repo),
      ),
    );
    expect(review.isError).toBeUndefined();
    expect(review.details.review_started).toBe(true);
    expect(review.details.seededComments).toBe(items.length * 2);
    expect(review.details.files).toContain(reportPath);
  }, 60000);

  test("the review note for each assumption sits where the assumption landed", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const destination = join(scratch("arch-fit-notes2-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });
    const landingText = (example: string): string => {
      const found = result.assumptions.find((assumption) =>
        assumption.text.includes(example),
      );
      expect(found, example).toBeDefined();
      const lines = readFileSync(
        join(destination, ...found!.file.split("/")),
        "utf-8",
      ).split("\n");
      return lines[found!.line - 1];
    };
    // The prose assumption lands in the root index overview.
    expect(result.assumptions[0].file).toBe("index.md");
    expect(landingText("Overview and unit prose")).toContain("Overview");
    // A unit boundary assumption lands in that unit's responsibility section.
    const boundary = landingText("Assumed core is one unit");
    expect(boundary).toContain("Assumption");
    const coreFile = result.assumptions.find((assumption) =>
      assumption.text.includes("Assumed core is one unit"),
    )!.file;
    expect(
      readFileSync(join(destination, ...coreFile.split("/")), "utf-8"),
    ).toContain("## Responsibility");
    // The relationship assumption lands at the declared relationship prose.
    const relationship = result.assumptions.find((assumption) =>
      assumption.text.includes("are declared relationships"),
    )!;
    const relLines = readFileSync(
      join(destination, ...relationship.file.split("/")),
      "utf-8",
    ).split("\n");
    const heading = relLines
      .slice(0, relationship.line - 1)
      .reverse()
      .find((line) => line.startsWith("## Relationship:"));
    expect(heading).toBeDefined();
  }, 60000);
});

describe("arch_fit: an existing architecture at the destination is never overwritten", () => {
  test("refuses a destination holding an existing architecture and leaves it byte for byte", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-existing-");
    const destination = join(out, "architecture");
    const git = gitRunner(repo);
    const first = await fitArchitecture({
      repoRoot: repo,
      destination,
      git,
    });
    const before = relativeFiles(out);

    await expect(
      fitArchitecture({ repoRoot: repo, destination, git }),
    ).rejects.toThrow(/never overwrites an existing architecture/i);
    expect(relativeFiles(out)).toEqual(before);
    expect(first.validation.ok).toBe(true);

    const tools = createTools();
    const refused = parseToolResult(
      await tools.arch_fit.execute({ destination }, toolCtx(repo)),
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/never overwrites an existing architecture/i);
    expect(relativeFiles(out)).toEqual(before);
  }, 60000);

  test("refuses a destination holding conflicting files and an existing report", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-conflict-");
    const destination = join(out, "architecture");
    put(out, "architecture/notes.md", "not an architecture\n");
    put(out, "architecture/other.txt", "keep me\n");
    const before = relativeFiles(out);

    const tools = createTools();
    const refused = parseToolResult(
      await tools.arch_fit.execute({ destination }, toolCtx(repo)),
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/conflicting files/i);
    expect(relativeFiles(out)).toEqual(before);

    const out2 = scratch("arch-fit-report-exists-");
    const destination2 = join(out2, "architecture");
    put(out2, "report.md", "# Someone else's report\n");
    const refusedReport = parseToolResult(
      await tools.arch_fit.execute(
        { destination: destination2 },
        toolCtx(repo),
      ),
    );
    expect(refusedReport.isError).toBe(true);
    expect(refusedReport.text).toMatch(/report path/i);
    expect(readFileSync(join(out2, "report.md"), "utf-8")).toBe(
      "# Someone else's report\n",
    );
    expect(existsSync(join(destination2, "index.md"))).toBe(false);
  }, 60000);

  test("refuses a destination that is a file rather than a directory", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const out = scratch("arch-fit-file-dest-");
    put(out, "architecture", "a plain file\n");
    const tools = createTools();
    const refused = parseToolResult(
      await tools.arch_fit.execute(
        { destination: join(out, "architecture") },
        toolCtx(repo),
      ),
    );
    expect(refused.isError).toBe(true);
    expect(readFileSync(join(out, "architecture"), "utf-8")).toBe(
      "a plain file\n",
    );
  }, 60000);
});

function partialTypescriptAdapter(): FactAdapter {
  const provenance = {
    producer: "fake-ts",
    tier: "E2" as const,
    version: "1.2.3",
  };
  return {
    language: "typescript",
    tier: "E2",
    producer: "fake-ts",
    version: "1.2.3",
    extract(): FactSetPart {
      const gap = {
        language: "typescript",
        kind: "parse-error",
        path: "src/core/broken.ts",
        detail: "src/core/broken.ts failed to parse with grammar x at 1:1",
        provenance,
      };
      return {
        languages: [
          {
            language: "typescript",
            complete: false,
            filesSeen: 2,
            filesAnalyzed: 1,
            gaps: [gap],
            provenance,
          },
        ],
        files: [
          {
            path: "src/core/good.ts",
            language: "typescript",
            complete: true,
            gaps: [],
            provenance,
          },
          {
            path: "src/core/broken.ts",
            language: "typescript",
            complete: false,
            gaps: [gap],
            provenance,
          },
        ],
        declarations: [
          {
            language: "typescript",
            path: "src/core/good.ts",
            name: "good",
            kind: "function",
            exported: true,
            provenance,
          },
        ],
        imports: [],
        usages: [],
        packages: [],
        gaps: [gap],
      };
    },
  };
}

describe("arch_fit: a partial analysis is reported, never rendered as complete", () => {
  test("a partial fact set is reported with its coverage and gaps and makes no absent-edge claim", async () => {
    const { repo } = makeRepo({
      "src/core/good.ts": "export function good(): number {\n  return 1;\n}\n",
      "src/core/broken.ts": "export function broken(: number {\n",
    });
    const destination = join(scratch("arch-fit-partial-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
      adapters: { natives: [partialTypescriptAdapter()] },
    });

    expect(result.coverage.complete).toBe(false);
    expect(result.coverage.claim).toBe("gap");
    expect(result.coverage.gaps).toBe(1);
    expect(result.coverage.kindCounts["parse-error"]).toBe(1);

    const rootData = readFrontmatter(join(destination, "index.md"));
    const providers = rootData.providers as Array<Record<string, unknown>>;
    const provider = providers.find(
      (item) => item.producer === "fake-ts",
    ) as Record<string, any>;
    expect(provider.coverage.complete).toBe(false);
    expect(provider.coverage.filesSeen).toBe(2);
    expect(provider.coverage.filesAnalyzed).toBe(1);
    expect(
      provider.coverage.gaps.some(
        (gap: { kind: string; path?: string }) =>
          gap.kind === "parse-error" && gap.path === "src/core/broken.ts",
      ),
    ).toBe(true);

    const arch = readArchitecture(destination);
    const overview = arch.overview ?? "";
    expect(overview).toContain("Partial analysis");
    expect(overview).toContain("incomplete");
    expect(overview).toContain("parse-error");
    expect(overview).toContain("not a claim");
    expect(overview).not.toContain(
      "Dependency claim: complete; an absent edge means no dependency",
    );

    // No unit claims an absent edge: the dependency claim is a gap.
    const good = arch.units.good;
    const goodObserved = good.sections.observed.join("\n");
    expect(goodObserved).toContain("coverage:");
    expect(goodObserved).toContain("incomplete");
    expect(goodObserved).toContain("parse-error");
    expect(goodObserved).not.toContain(
      "no outgoing dependency on another unit",
    );
    expect(goodObserved).toContain("not a claim");
    const brokenObserved = arch.units.broken.sections.observed.join("\n");
    expect(brokenObserved).toContain("incomplete");
    expect(brokenObserved).toContain("src/core/broken.ts");

    // The report carries the coverage and the gaps, and the assumption list
    // records the partial analysis.
    const report = readFileSync(
      join(dirname(destination), "report.md"),
      "utf-8",
    );
    expect(report).toContain("Partial analysis");
    expect(report).toContain("parse-error");
    expect(report).toContain("src/core/broken.ts");
    expect(
      result.assumptions.some(
        (assumption) =>
          assumption.text.includes("Analysis is partial") &&
          assumption.text.includes("parse-error"),
      ),
    ).toBe(true);
  }, 60000);

  test("a complete fact set reports coverage complete and lets an isolated unit claim no outgoing dependency", async () => {
    const { repo } = makeRepo(BASIC_FILES);
    const destination = join(scratch("arch-fit-complete-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });
    expect(result.coverage.complete).toBe(true);
    expect(result.coverage.claim).toBe("complete");
    expect(result.coverage.gaps).toBe(0);

    const arch = readArchitecture(destination);
    expect(arch.overview ?? "").toContain(
      "Dependency claim: complete; an absent edge means no dependency",
    );
    expect(arch.units.loop.sections.observed).toContain(
      "no outgoing dependency on another unit",
    );
  }, 60000);
});

describe("arch_fit: produced diagrams pass a real mermaid parser", () => {
  test("the root diagram and every sub-unit diagram parse in mermaid", async () => {
    const { repo } = makeRepo(NESTED_FILES);
    const destination = join(scratch("arch-fit-mermaid-"), "architecture");
    await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });
    const arch = readArchitecture(destination);
    const diagrams = [
      arch.diagram ?? "",
      ...Object.values(arch.units).map((unit) => unit.sections.diagram ?? ""),
    ].filter((diagram) => diagram !== "");
    expect(diagrams.length).toBeGreaterThanOrEqual(2);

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

    for (const diagram of diagrams) {
      const match = /```mermaid\n([\s\S]*?)\n```/.exec(diagram);
      expect(match, diagram).not.toBeNull();
      await expect(mermaid.parse(match![1])).resolves.toBeDefined();
    }
  }, 60000);
});

describe("observed edge helpers", () => {
  test("an edge with no sites reports no evidence instead of crashing", () => {
    expect(strongestTier([])).toBeUndefined();
    expect(evidenceSummary({ from: "a", to: "b", sites: [] })).toBe(
      "no evidence",
    );
  });

  test("one grammar reads the generated Observed edge line", () => {
    expect(
      observedEdgeTarget(
        "depends on src/core: 3 reference site(s) (src/a.ts:2 imports x)",
      ),
    ).toBe("src/core");
    expect(observedEdgeTarget("owned files: 2")).toBeUndefined();
  });
});

describe("arch_fit: external package rules and observations", () => {
  test("a fit records observed external packages without authoring a vacuous allow list", async () => {
    const { repo } = makeRepo({
      "src/core/a.ts":
        'import { parse } from "yaml";\n\nexport function alpha(): unknown {\n  return parse("a: 1");\n}\n',
      "src/loop/c.ts": "export function gamma(): number {\n  return 2;\n}\n",
    });
    const destination = join(scratch("arch-fit-external-"), "architecture");
    const result = await fitArchitecture({
      repoRoot: repo,
      destination,
      git: gitRunner(repo),
    });
    expect(result.validation).toEqual({ ok: true, refusals: [] });
    const arch = readArchitecture(destination);
    expect(arch.units.core.externalRules).toEqual({ allow: [], forbid: [] });
    const observed = arch.units.core.sections.observed.join("\n");
    expect(observed).toContain("external packages: yaml (1)");
    expect(observed).toContain("external rules: no rules authored");
    expect(observed).not.toContain("all observed packages allowed");
  }, 60000);
});
