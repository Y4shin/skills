/**
 * Clean-HEAD isolation: analysis reads the committed tree at HEAD. A clean
 * checkout is analyzed in place; a dirty one is analyzed through a detached
 * worktree at HEAD yielding the same result as the clean run, while the
 * original tree and index stay untouched.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { GitRun } from "../src/core/git-profile.js";
import { extractFacts } from "../src/arch/providers/index.js";
import { withCleanHead, type Workspace } from "../src/arch/workspace.js";
import {
  cleanupTempDirs,
  gitRunner,
  runGit,
  tempDir,
} from "./lib/loop-fixtures.js";
import { workspaceReadingAdapter } from "./lib/fact-fakes.js";

const dirs: string[] = [];

function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-workspace-"));
  dirs.push(dir);
  return dir;
}

function put(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function makeRepo(): { repo: string; head: string } {
  const repo = tempDir("arch-workspace-repo");
  put(join(repo, "src", "a.ts"), "export const a = 1;\n");
  put(join(repo, "src", "staged.ts"), "export const staged = 1;\n");
  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "arch@example.com"]);
  runGit(repo, ["config", "user.name", "Arch Test"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "initial"]);
  return { repo, head: runGit(repo, ["rev-parse", "HEAD"]).trim() };
}

function makeDirty(repo: string): void {
  put(join(repo, "src", "a.ts"), "export const a = 2;\n");
  put(join(repo, "src", "staged.ts"), "export const staged = 2;\n");
  runGit(repo, ["add", "src/staged.ts"]);
  put(join(repo, "src", "untracked.ts"), "export const untracked = 1;\n");
}

function worktreePaths(repo: string): string[] {
  return runGit(repo, ["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
  cleanupTempDirs();
});

describe("withCleanHead", () => {
  test("analyzes a clean checkout in place", async () => {
    const { repo, head } = makeRepo();
    const seen = await withCleanHead(
      repo,
      gitRunner(repo),
      async (workspace) => {
        expect(workspace.detached).toBe(false);
        expect(workspace.root).toBe(repo);
        expect(workspace.commit).toBe(head);
        return readFileSync(join(workspace.root, "src", "a.ts"), "utf-8");
      },
    );
    expect(seen).toBe("export const a = 1;\n");
  });

  test("a clean checkout runs no worktree command", async () => {
    const calls: string[][] = [];
    const fakeGit: GitRun = async (args) => {
      calls.push(args);
      if (args.includes("rev-parse")) return "abc123\n";
      if (args.includes("status")) return "";
      return "";
    };
    const result = await withCleanHead(
      "/repo",
      fakeGit,
      (workspace) => workspace.commit,
    );
    expect(result).toBe("abc123");
    expect(calls.some((args) => args.includes("worktree"))).toBe(false);
  });

  test("analyzes a dirty checkout through a detached worktree at HEAD and leaves the original tree and index untouched", async () => {
    const { repo, head } = makeRepo();
    makeDirty(repo);

    const statusBefore = runGit(repo, ["status", "--porcelain"]);
    const stagedBefore = runGit(repo, ["diff", "--cached"]);
    const indexBefore = runGit(repo, ["ls-files", "--stage"]);
    const aBefore = readFileSync(join(repo, "src", "a.ts"), "utf-8");

    let seen: Workspace | null = null;
    const result = await withCleanHead(
      repo,
      gitRunner(repo),
      async (workspace) => {
        seen = workspace;
        expect(workspace.detached).toBe(true);
        expect(workspace.root).not.toBe(repo);
        expect(workspace.commit).toBe(head);
        expect(readFileSync(join(workspace.root, "src", "a.ts"), "utf-8")).toBe(
          "export const a = 1;\n",
        );
        expect(
          readFileSync(join(workspace.root, "src", "staged.ts"), "utf-8"),
        ).toBe("export const staged = 1;\n");
        expect(existsSync(join(workspace.root, "src", "untracked.ts"))).toBe(
          false,
        );
        return "analyzed";
      },
    );

    expect(result).toBe("analyzed");
    expect(seen!.root).not.toBe(repo);
    expect(existsSync(seen!.root)).toBe(false);
    expect(worktreePaths(repo)).not.toContain(seen!.root);

    expect(runGit(repo, ["status", "--porcelain"])).toBe(statusBefore);
    expect(runGit(repo, ["diff", "--cached"])).toBe(stagedBefore);
    expect(runGit(repo, ["ls-files", "--stage"])).toBe(indexBefore);
    expect(readFileSync(join(repo, "src", "a.ts"), "utf-8")).toBe(aBefore);
    expect(existsSync(join(repo, "src", "untracked.ts"))).toBe(true);
  });

  test("removes the detached worktree when the analysis throws", async () => {
    const { repo } = makeRepo();
    makeDirty(repo);

    let detachedRoot = "";
    await expect(
      withCleanHead(repo, gitRunner(repo), (workspace) => {
        detachedRoot = workspace.root;
        throw new Error("analysis failed");
      }),
    ).rejects.toThrow("analysis failed");

    expect(detachedRoot).not.toBe("");
    expect(existsSync(detachedRoot)).toBe(false);
    expect(worktreePaths(repo)).not.toContain(detachedRoot);
  });
});

describe("extractFacts on a dirty working tree", () => {
  test("yields the same fact set as the clean run at the same commit and leaves the tree and index unchanged", async () => {
    const { repo, head } = makeRepo();
    const adapter = workspaceReadingAdapter("typescript", [".ts"]);
    const git = gitRunner(repo);

    const cleanFacts = await extractFacts(repo, {
      git,
      languages: ["typescript"],
      natives: [adapter],
    });
    expect(cleanFacts.commit).toBe(head);

    makeDirty(repo);
    const statusBefore = runGit(repo, ["status", "--porcelain"]);
    const indexBefore = runGit(repo, ["ls-files", "--stage"]);

    const dirtyFacts = await extractFacts(repo, {
      git,
      languages: ["typescript"],
      natives: [adapter],
    });

    expect(dirtyFacts.commit).toBe(head);
    expect(JSON.stringify(dirtyFacts)).toBe(JSON.stringify(cleanFacts));
    expect(dirtyFacts.files.map((file) => file.path)).toEqual([
      "src/a.ts",
      "src/staged.ts",
    ]);

    expect(runGit(repo, ["status", "--porcelain"])).toBe(statusBefore);
    expect(runGit(repo, ["ls-files", "--stage"])).toBe(indexBefore);
    expect(readFileSync(join(repo, "src", "a.ts"), "utf-8")).toBe(
      "export const a = 2;\n",
    );
  });
});
