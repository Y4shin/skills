import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  writeArchitecture,
  type Architecture,
  type ArchitectureUnit,
} from "../src/arch/model.js";
import type { CritDeps, CritHostSeams } from "../src/crit/index.js";
import { archTools } from "../src/tools/arch.js";
import {
  fakeCrit,
  type FakeCrit,
  type FakeCritOptions,
} from "./lib/crit-fakes.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-review-tool-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".git"), { recursive: true });
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function unit(
  name: string,
  parent: string,
  selector: string,
  basis: string,
): ArchitectureUnit {
  const id = name.includes("/") ? name.slice(name.lastIndexOf("/") + 1) : name;
  return {
    id,
    name,
    parent,
    path: "",
    selectors: [{ form: "path-prefix", value: selector }],
    declaredRelationships: [],
    intendedApi: [],
    externalRules: { allow: [], forbid: [] },
    exceptions: [],
    undeclaredEdges: [],
    proseBasis: basis,
    extra: {},
    sections: {
      responsibility: `The ${name} unit.`,
      boundary: `Nothing outside ${name}.`,
      rationale: `One ${name}.`,
      owns: [`${name} code`],
      doesNotOwn: [],
      provides: [],
      relationships: [],
      observed: [],
    },
  };
}

function architecture(rootDir: string, basis = "basis"): Architecture {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  return {
    rootDir,
    describedCommit: commit,
    rootData: { type: "architecture", version: 1, described_commit: commit },
    overview: "Test architecture.",
    units: {
      loop: unit("loop", "", "src/loop", `${basis}-loop`),
      core: unit("core", "", "src/core", `${basis}-core`),
      "core/model": unit(
        "core/model",
        "core",
        "src/core/model",
        `${basis}-model`,
      ),
    },
  };
}

interface ReviewFixture {
  repo: string;
  archDir: string;
  reportPath: string;
  fake: FakeCrit;
  setFake(next: FakeCrit): void;
  run(
    args: Record<string, unknown>,
    ctxOverrides?: Record<string, unknown>,
  ): Promise<any>;
}

function reviewFixture(options: FakeCritOptions = {}): ReviewFixture {
  const repo = tempDir();
  const archDir = join(repo, "docs", "architecture");
  const reportPath = join(repo, "docs", "report.md");
  writeArchitecture(archDir, architecture(archDir));
  writeFileSync(
    reportPath,
    "# Architecture report\n\nNo assumptions.\n",
    "utf-8",
  );
  const fake = fakeCrit({ onPath: "/usr/local/bin/crit", ...options });
  let currentFake = fake;
  const tools = archTools({
    critDeps: (seams: CritHostSeams): CritDeps => ({
      ...currentFake.deps,
      confirm: seams.confirm,
      ...(seams.sendMessage !== undefined
        ? { sendMessage: seams.sendMessage }
        : {}),
      live: seams.live,
    }),
  });
  return {
    repo,
    archDir,
    reportPath,
    get fake() {
      return currentFake;
    },
    setFake(next: FakeCrit) {
      currentFake = next;
    },
    async run(args, ctxOverrides = {}) {
      return tools.arch_review.execute(args, {
        directory: repo,
        ...ctxOverrides,
      } as never);
    },
  };
}

const spawnCalls = (fake: FakeCrit) =>
  fake.calls.filter((call) => call.kind === "spawn");

describe("arch_review request_review: working-tree mode over the whole set", () => {
  test("starts in working-tree mode over every markdown file plus the report and returns at once", async () => {
    const fixture = reviewFixture();

    const result = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });

    expect(result.isError).toBeUndefined();
    expect(result.details.sessionId).toBe(fixture.fake.sessionId);
    expect(result.details.url).toBe(fixture.fake.url);
    expect(result.details.reviewFile).toBe(fixture.fake.reviewFile);
    expect(result.details.status).toBe("review_started");
    expect(result.text).toContain("review_started");
    // The call returned while the round still blocks in the background.
    expect(fixture.fake.running()).toBe(true);

    const spawns = spawnCalls(fixture.fake);
    expect(spawns).toHaveLength(1);
    const spawn = spawns[0];
    expect(spawn.args).not.toContain("--range");
    expect(spawn.args).toEqual([
      "--no-open",
      "-o",
      join(fixture.archDir, ".crit"),
      "docs/architecture/core/index.md",
      "docs/architecture/core/model.md",
      "docs/architecture/index.md",
      "docs/architecture/loop.md",
      "docs/report.md",
    ]);
  });

  test("accepts no file list, so a hidden or partial set is impossible", async () => {
    const fixture = reviewFixture();
    const tool = archTools().arch_review;
    const props = (tool.parameters as { properties?: Record<string, unknown> })
      .properties;
    expect(props).toBeDefined();
    expect(Object.keys(props!)).not.toContain("files");
    expect(Object.keys(props!)).not.toContain("wait");
    expect(Object.keys(props!)).not.toContain("timeout");

    const result = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
      files: ["docs/architecture/index.md"],
    });

    expect(result.isError).toBeUndefined();
    const spawn = spawnCalls(fixture.fake)[0];
    const files = spawn.args.slice(3);
    expect(files).toContain("docs/architecture/core/index.md");
    expect(files).toContain("docs/architecture/core/model.md");
    expect(files).toContain("docs/architecture/loop.md");
    expect(files).toContain("docs/report.md");
  });
});

describe("arch_review request_review: assumption comments", () => {
  test("seeds one comment per assumption at its landing line and at its report entry", async () => {
    const fixture = reviewFixture();
    const report = [
      "# Architecture report",
      "",
      "## Assumptions",
      "",
      "1. The loop owns the git branch. Evidence: `src/loop`. Landed at `docs/architecture/loop.md:2`.",
      "2. Agents stay package-local. Landed at `index.md:3`.",
      "",
    ].join("\n");
    writeFileSync(fixture.reportPath, report, "utf-8");

    const result = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });

    expect(result.isError).toBeUndefined();
    const review = fixture.fake.review();
    const loopComments =
      review.files["docs/architecture/loop.md"]?.comments ?? [];
    const indexComments =
      review.files["docs/architecture/index.md"]?.comments ?? [];
    const reportComments = review.files["docs/report.md"]?.comments ?? [];

    // One landing comment and one report-entry comment per assumption.
    expect(loopComments).toHaveLength(1);
    expect(loopComments[0]).toMatchObject({
      start_line: 2,
      end_line: 2,
      resolved: false,
    });
    expect(loopComments[0].body).toContain("Assumption 1");
    expect(loopComments[0].body).toContain("The loop owns the git branch.");

    expect(indexComments).toHaveLength(1);
    expect(indexComments[0]).toMatchObject({ start_line: 3, end_line: 3 });
    expect(indexComments[0].body).toContain("Assumption 2");
    expect(indexComments[0].body).toContain("Agents stay package-local.");

    expect(reportComments).toHaveLength(2);
    const reportLines = reportComments.map((c) => c.start_line).sort();
    expect(reportLines).toEqual([5, 6]);
    expect(reportComments.some((c) => c.body.includes("Assumption 1"))).toBe(
      true,
    );
    expect(reportComments.some((c) => c.body.includes("Assumption 2"))).toBe(
      true,
    );
  });
});

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path, rel);
      else if (entry.name.endsWith(".md"))
        out[rel] = readFileSync(path, "utf-8");
    }
  };
  walk(dir, "");
  return out;
}

function headGit(files: Record<string, string>) {
  return async (args: string[]): Promise<string> => {
    const op = args[2];
    if (op === "ls-tree") {
      const spec = args[args.length - 1];
      return (
        Object.keys(files)
          .filter((path) => path === spec || path.startsWith(`${spec}/`))
          .sort()
          .join("\n") + (Object.keys(files).length > 0 ? "\n" : "")
      );
    }
    if (op === "show") {
      const spec = args[3] ?? "";
      const path = spec.startsWith("HEAD:") ? spec.slice(5) : spec;
      if (!(path in files)) throw new Error(`no committed file at ${path}`);
      return files[path];
    }
    throw new Error(`unexpected git call: ${args.join(" ")}`);
  };
}

function committedSource(basis: string): Record<string, string> {
  const sourceRoot = tempDir();
  const sourceArch = join(sourceRoot, "architecture");
  writeArchitecture(sourceArch, architecture(sourceArch, basis));
  const tree = readTree(sourceArch);
  const files: Record<string, string> = {};
  for (const [rel, content] of Object.entries(tree)) {
    files[`docs/architecture/${rel}`] = content;
  }
  return files;
}

describe("arch_review request_review: prose basis guard", () => {
  test("refuses a candidate whose prose_basis differs from the committed source before a session starts", async () => {
    const fixture = reviewFixture();
    const git = headGit(committedSource("source-basis"));

    const result = await fixture.run(
      { action: "request_review", architecture_dir: "docs/architecture" },
      { git },
    );

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/prose_basis|prose basis/i);
    expect(result.text).toContain("loop");
    expect(spawnCalls(fixture.fake)).toHaveLength(0);
    expect(existsSync(join(fixture.archDir, "review-state.json"))).toBe(false);
  });

  test("starts when the candidate copies the source prose_basis verbatim", async () => {
    const repo = tempDir();
    const archDir = join(repo, "docs", "architecture");
    writeArchitecture(archDir, architecture(archDir, "source-basis"));
    writeFileSync(
      join(repo, "docs", "report.md"),
      "# Architecture report\n\nNo assumptions.\n",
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

    const result = await tools.arch_review.execute(
      { action: "request_review", architecture_dir: "docs/architecture" },
      {
        directory: repo,
        git: headGit(committedSource("source-basis")),
      } as never,
    );

    expect((result as { isError?: boolean }).isError).toBeUndefined();
    expect(spawnCalls(fake)).toHaveLength(1);
  });
});

async function waitFor(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

function storedState(fixture: ReviewFixture): Record<string, unknown> | null {
  const path = join(fixture.archDir, "review-state.json");
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
}

function reviewWithOneComment(): FakeCritOptions["review"] {
  return {
    review_round: 1,
    files: {
      "docs/architecture/loop.md": {
        comments: [
          {
            id: "c_111111",
            scope: "line",
            path: "docs/architecture/loop.md",
            start_line: 1,
            end_line: 1,
            body: "Existing reviewer note.",
            author: "Operator",
            resolved: false,
            replies: [],
          },
        ],
      },
    },
    review_comments: [],
  };
}

describe("arch_review collect and reply", () => {
  test("collect and reply refuse with the in-progress guidance while a round runs", async () => {
    const fixture = reviewFixture();
    const started = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    expect(started.isError).toBeUndefined();

    const collected = await fixture.run({
      action: "collect",
      architecture_dir: "docs/architecture",
    });
    expect(collected.isError).toBe(true);
    expect(collected.text).toMatch(/in progress/i);
    expect(collected.text).toMatch(/notified/i);
    expect(collected.text).toMatch(/not call|do not call|should not call/i);

    const replied = await fixture.run({
      action: "reply",
      architecture_dir: "docs/architecture",
      replies: [{ comment_id: "c_111111", body: "Working on it." }],
    });
    expect(replied.isError).toBe(true);
    expect(replied.text).toMatch(/in progress/i);
    expect(replied.text).toMatch(/notified/i);
    expect(
      fixture.fake.calls.some(
        (call) => call.kind === "run" && call.args.includes("--reply-to"),
      ),
    ).toBe(false);
  });

  test("collect returns the stored state after the round finishes", async () => {
    const fixture = reviewFixture({ review: reviewWithOneComment() });
    await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    fixture.fake.finishRound({ approved: false, round: 2 });
    await waitFor(() => storedState(fixture)?.status === "finished");

    const collected = await fixture.run({
      action: "collect",
      architecture_dir: "docs/architecture",
    });

    expect(collected.isError).toBeUndefined();
    expect(collected.details.state).toMatchObject({
      sessionId: fixture.fake.sessionId,
      status: "finished",
      approved: false,
      round: 2,
      unresolvedCount: 1,
    });
    expect(collected.details.comments).toHaveLength(1);
    expect(collected.details.comments[0].id).toBe("c_111111");
    expect(collected.text).toMatch(/round 2/);

    await fixture.run({
      action: "collect",
      architecture_dir: "docs/architecture",
      include_resolved: true,
    });
    const commentRuns = fixture.fake.calls.filter(
      (call) => call.kind === "run" && call.args[0] === "comments",
    );
    expect(commentRuns.at(-1)?.args).toContain("--all");
  });

  test("reply posts replies and can never resolve a thread", async () => {
    const fixture = reviewFixture({ review: reviewWithOneComment() });
    await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    fixture.fake.finishRound({ approved: false, round: 1 });
    await waitFor(() => storedState(fixture)?.status === "finished");

    const tool = archTools().arch_review;
    const replyItem = ((tool.parameters as any).properties.replies as any).items
      .properties as Record<string, unknown>;
    expect(Object.keys(replyItem)).not.toContain("resolve");
    expect(Object.keys(replyItem)).not.toContain("resolved");

    const refused = await fixture.run({
      action: "reply",
      architecture_dir: "docs/architecture",
      replies: [
        {
          comment_id: "c_111111",
          body: "Resolve this thread.",
          resolve: true,
        },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/resolve/i);
    expect(refused.text).toMatch(/reviewer/i);
    expect(
      fixture.fake.calls.some(
        (call) => call.kind === "run" && call.args.includes("--reply-to"),
      ),
    ).toBe(false);

    const posted = await fixture.run({
      action: "reply",
      architecture_dir: "docs/architecture",
      replies: [
        { comment_id: "c_111111", body: "Corrected in the candidate." },
      ],
    });
    expect(posted.isError).toBeUndefined();
    expect(posted.details.posted).toBe(1);

    const comment =
      fixture.fake.review().files["docs/architecture/loop.md"].comments[0];
    expect(comment.resolved).toBe(false);
    expect(comment.replies).toHaveLength(1);
    expect(comment.replies?.[0].body).toBe("Corrected in the candidate.");
  });

  test("the finished round posts an asynchronous message carrying approved, round and unresolved", async () => {
    const fixture = reviewFixture({ review: reviewWithOneComment() });
    const messages: Array<{ message: unknown; options?: unknown }> = [];
    await fixture.run(
      {
        action: "request_review",
        architecture_dir: "docs/architecture",
      },
      {
        hasUI: true,
        sendMessage: (message: unknown, options?: unknown) => {
          messages.push({
            message,
            ...(options !== undefined ? { options } : {}),
          });
        },
      },
    );
    fixture.fake.finishRound({ approved: true, round: 3 });
    await waitFor(() => storedState(fixture)?.status === "finished");

    expect(messages).toHaveLength(1);
    const message = messages[0].message as {
      customType: string;
      content: string;
    };
    expect(message.customType).toBe("task-workflow.crit-round");
    expect(message.content).toContain("approved: true");
    expect(message.content).toContain("round 3");
    expect(message.content).toContain("unresolved: 1");
    expect(messages[0].options).toEqual({ triggerTurn: true });
    expect(storedState(fixture)).toMatchObject({
      status: "finished",
      approved: true,
      round: 3,
      unresolvedCount: 1,
    });
  });
});

describe("arch_review collect after approval cleanup", () => {
  test("returns the final resolved comments from the snapshot when crit removed the review file on approval", async () => {
    const review: FakeCritOptions["review"] = {
      review_round: 1,
      files: {
        "docs/architecture/loop.md": {
          comments: [
            {
              id: "c_111111",
              scope: "line",
              path: "docs/architecture/loop.md",
              start_line: 1,
              end_line: 1,
              body: "Assumption 1 (landed here): the loop owns the git branch.",
              anchor: "the loop owns the git branch",
              author: "Pi",
              resolved: true,
              replies: [
                {
                  id: "rp_111111",
                  body: "Agreed, keep it.",
                  author: "Reviewer",
                  created_at: "2026-12-30T10:00:00Z",
                },
              ],
            },
          ],
        },
      },
      review_comments: [],
    };
    const fixture = reviewFixture({ review, cleanupOnApprove: true });
    await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });

    fixture.fake.finishRound({ approved: true, round: 2 });
    await waitFor(() => storedState(fixture)?.status === "finished");
    expect(fixture.fake.disk.has(fixture.fake.reviewFile)).toBe(false);

    const collected = await fixture.run({
      action: "collect",
      architecture_dir: "docs/architecture",
      include_resolved: true,
    });
    expect(collected.isError).toBeUndefined();
    expect(collected.details.commentsError).toBeUndefined();
    expect(collected.details.comments).toHaveLength(1);
    expect(collected.details.comments[0]).toMatchObject({
      id: "c_111111",
      path: "docs/architecture/loop.md",
      startLine: 1,
      resolved: true,
      anchor: "the loop owns the git branch",
    });
    expect(collected.details.comments[0].replies).toEqual([
      {
        id: "rp_111111",
        body: "Agreed, keep it.",
        author: "Reviewer",
        createdAt: "2026-12-30T10:00:00Z",
      },
    ]);

    const unresolvedOnly = await fixture.run({
      action: "collect",
      architecture_dir: "docs/architecture",
    });
    expect(unresolvedOnly.details.commentsError).toBeUndefined();
    expect(unresolvedOnly.details.comments).toEqual([]);
  });
});

describe("arch_review request_review: fresh", () => {
  test("fresh asks once and a declined confirmation fails the call explaining the user declined", async () => {
    const fixture = reviewFixture();
    await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    const before = storedState(fixture);
    expect(before?.sessionId).toBe(fixture.fake.sessionId);
    expect(spawnCalls(fixture.fake)).toHaveLength(1);

    let confirmCalls = 0;
    let prompt = "";
    const result = await fixture.run(
      {
        action: "request_review",
        architecture_dir: "docs/architecture",
        fresh: true,
      },
      {
        confirm: async (_title: string, message: string) => {
          confirmCalls += 1;
          prompt = message;
          return false;
        },
      },
    );

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/declined/i);
    expect(confirmCalls).toBe(1);
    expect(prompt.length).toBeGreaterThan(0);
    expect(spawnCalls(fixture.fake)).toHaveLength(1);
    expect(storedState(fixture)?.sessionId).toBe(before?.sessionId);
  });

  test("a confirmed fresh discards the stored session and starts a new one", async () => {
    const fixture = reviewFixture({ sessionId: "0172a642bbe1" });
    await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    expect(storedState(fixture)?.sessionId).toBe("0172a642bbe1");

    const next = fakeCrit({
      onPath: "/usr/local/bin/crit",
      sessionId: "999999999999",
      reviewFile: "/state/reviews/999999999999/review.json",
    });
    fixture.setFake(next);

    let confirmCalls = 0;
    const result = await fixture.run(
      {
        action: "request_review",
        architecture_dir: "docs/architecture",
        fresh: true,
      },
      {
        confirm: async () => {
          confirmCalls += 1;
          return true;
        },
      },
    );

    expect(result.isError).toBeUndefined();
    expect(confirmCalls).toBe(1);
    expect(spawnCalls(next)).toHaveLength(1);
    expect(spawnCalls(next)[0].args).not.toContain("--session");
    expect(result.details.sessionId).toBe("999999999999");
    expect(storedState(fixture)?.sessionId).toBe("999999999999");
  });

  test("fresh with no stored session asks no confirmation", async () => {
    const fixture = reviewFixture();
    let asked = false;
    const result = await fixture.run(
      {
        action: "request_review",
        architecture_dir: "docs/architecture",
        fresh: true,
      },
      {
        confirm: async () => {
          asked = true;
          return false;
        },
      },
    );
    expect(result.isError).toBeUndefined();
    expect(asked).toBe(false);
  });
});

describe("arch_review stored state and resume", () => {
  test("stores the review state inside the architecture output directory", async () => {
    const fixture = reviewFixture();
    const result = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });

    const stateFile = join(fixture.archDir, "review-state.json");
    expect(result.details.stateFile).toBe(stateFile);
    expect(existsSync(stateFile)).toBe(true);
    const state = JSON.parse(readFileSync(stateFile, "utf-8")) as Record<
      string,
      unknown
    >;
    expect(state).toMatchObject({
      sessionId: fixture.fake.sessionId,
      url: fixture.fake.url,
      reviewFile: fixture.fake.reviewFile,
      status: "in_progress",
    });
    expect(typeof state.round).toBe("number");
    expect(typeof state.updatedAt).toBe("string");

    // The state file is not a unit and does not disturb the description.
    const arch = await import("../src/arch/model.js").then((mod) =>
      mod.readArchitecture(fixture.archDir),
    );
    expect(Object.keys(arch.units).sort()).toEqual([
      "core",
      "core/model",
      "loop",
    ]);
  });

  test("a later session resumes the stored review without new sessions or duplicate comments", async () => {
    const fixture = reviewFixture({ sessionId: "0172a642bbe1" });
    writeFileSync(
      fixture.reportPath,
      [
        "# Architecture report",
        "",
        "## Assumptions",
        "",
        "1. The loop owns the git branch. Landed at `docs/architecture/loop.md:2`.",
        "",
      ].join("\n"),
      "utf-8",
    );
    const first = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });
    expect(first.isError).toBeUndefined();
    expect(
      Object.values(fixture.fake.review().files).reduce(
        (total, file) => total + file.comments.length,
        0,
      ),
    ).toBe(2);

    fixture.fake.finishRound({ approved: false, round: 2 });
    await waitFor(() => storedState(fixture)?.status === "finished");
    const stored = storedState(fixture)!;
    expect(stored.round).toBe(2);

    // A later session: a fresh in-memory crit with the stored review file,
    // as if the review state travelled with the committed repository.
    const later = fakeCrit({
      onPath: "/usr/local/bin/crit",
      sessionId: "0172a642bbe1",
      reviewFile: String(stored.reviewFile),
      review: fixture.fake.review(),
    });
    fixture.setFake(later);

    const resumed = await fixture.run({
      action: "request_review",
      architecture_dir: "docs/architecture",
    });

    expect(resumed.isError).toBeUndefined();
    expect(resumed.details.resumed).toBe(true);
    expect(resumed.details.sessionId).toBe("0172a642bbe1");
    const spawn = spawnCalls(later)[0];
    expect(spawn.args).toEqual(["--no-open", "--session", "0172a642bbe1"]);
    expect(spawn.args).not.toContain("--range");
    // The assumption thread was not seeded a second time.
    const totalComments = Object.values(later.review().files).reduce(
      (total, file) => total + file.comments.length,
      0,
    );
    expect(totalComments).toBe(2);
    expect(storedState(fixture)).toMatchObject({
      sessionId: "0172a642bbe1",
      status: "in_progress",
      round: 2,
    });
  });
});
