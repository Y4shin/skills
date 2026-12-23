/**
 * The loop's local git operations over the injected runner: branch create and
 * checkout, the local rebase refresh of a stale ticket branch, aborting a
 * conflicted rebase or landing merge, push, and local-only tags. The land
 * worker owns the squash landing and the branch deletion in its own child;
 * this surface has neither and never fetches. Every tag command carries
 * `--no-sign` (the operator's git configuration signs tags by default and the
 * signing program hangs), and the push never carries tags.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import {
  LOOP_TAG_PREFIX,
  createLoopGit,
  tagName,
  type LoopGit,
} from "../src/loop/git.js";
import {
  cleanupTempDirs,
  gitRunner,
  makeLoopRepo,
  runGit,
} from "./lib/loop-fixtures.js";

/** A fake runner: records every argument list and answers from a scripted map. */
function fakeRunner(answers: Record<string, string> = {}) {
  const calls: string[][] = [];
  const run = async (args: string[]): Promise<string> => {
    calls.push(args);
    return answers[args[0] ?? ""] ?? "";
  };
  return { calls, run, git: createLoopGit(run) };
}

describe("loop tag names", () => {
  test("carry the ticket slug under the loop prefix", () => {
    expect(LOOP_TAG_PREFIX).toBe("loop/ticket-");
    expect(tagName("started", "one")).toBe("loop/ticket-started/one");
    expect(tagName("complete", "one")).toBe("loop/ticket-complete/one");
    expect(tagName("started", "one").startsWith(LOOP_TAG_PREFIX)).toBe(true);
    expect(tagName("complete", "one").startsWith(LOOP_TAG_PREFIX)).toBe(true);
  });
});

describe("tag creation is always unsigned", () => {
  test("createTag passes --no-sign and returns the tag name", async () => {
    const { calls, git } = fakeRunner();
    const name = await git.createTag("started", "one");
    expect(name).toBe("loop/ticket-started/one");
    expect(calls).toEqual([["tag", "--no-sign", "loop/ticket-started/one"]]);
  });

  test("listTags passes --no-sign and lists by the loop prefix by default", async () => {
    const { calls, git } = fakeRunner({
      tag: "loop/ticket-complete/one\nloop/ticket-started/one\n",
    });
    const tags = await git.listTags();
    expect(tags).toEqual([
      "loop/ticket-complete/one",
      "loop/ticket-started/one",
    ]);
    expect(calls).toEqual([["tag", "--no-sign", "--list", "loop/ticket-*"]]);
  });

  test("listTags accepts an explicit prefix", async () => {
    const { calls, git } = fakeRunner();
    await git.listTags("loop/other-");
    expect(calls).toEqual([["tag", "--no-sign", "--list", "loop/other-*"]]);
  });

  test("deleteTags passes --no-sign and names every tag", async () => {
    const { calls, git } = fakeRunner();
    await git.deleteTags([
      "loop/ticket-started/one",
      "loop/ticket-complete/one",
    ]);
    expect(calls).toEqual([
      [
        "tag",
        "--no-sign",
        "-d",
        "loop/ticket-started/one",
        "loop/ticket-complete/one",
      ],
    ]);
  });

  test("deleteTags with nothing to delete runs nothing", async () => {
    const { calls, git } = fakeRunner();
    await git.deleteTags([]);
    expect(calls).toEqual([]);
  });

  test("no tag command ever runs without --no-sign", async () => {
    const { calls, git } = fakeRunner();
    await git.createTag("started", "one");
    await git.createTag("complete", "one");
    await git.listTags();
    await git.deleteTags(["loop/ticket-started/one"]);
    const tagCalls = calls.filter((args) => args[0] === "tag");
    expect(tagCalls).toHaveLength(4);
    for (const args of tagCalls) {
      expect(args, `git ${args.join(" ")} must pass --no-sign`).toContain(
        "--no-sign",
      );
    }
  });
});

describe("branch and push operations", () => {
  test("createBranch creates the branch off its base and checkout switches to it", async () => {
    const { calls, git } = fakeRunner();
    await git.createBranch("ticket/one", "effort/demo");
    await git.checkout("ticket/one");
    expect(calls).toEqual([
      ["branch", "ticket/one", "effort/demo"],
      ["checkout", "ticket/one"],
    ]);
  });

  test("branchExists asks rev-parse for the local branch ref", async () => {
    const { calls, git } = fakeRunner({ "rev-parse": "abc123\n" });
    expect(await git.branchExists("effort/demo")).toBe(true);
    expect(calls).toEqual([
      ["rev-parse", "--verify", "--quiet", "refs/heads/effort/demo"],
    ]);
  });

  test("branchExists answers false when the branch is not found", async () => {
    const git = createLoopGit(async () => {
      throw new Error("fatal: Needed a single revision");
    });
    expect(await git.branchExists("effort/demo")).toBe(false);
  });

  test("push pushes the named branch and never carries tags", async () => {
    const { calls, git } = fakeRunner();
    await git.push("effort/demo");
    expect(calls).toEqual([["push", "origin", "effort/demo"]]);
    const args = calls[0]!;
    expect(args).not.toContain("--tags");
    expect(args).not.toContain("--follow-tags");
    expect(args.join(" ")).not.toContain("refs/tags");
    expect(args.join(" ")).not.toContain("loop/ticket-");
  });

  test("add stages the named paths and skips an empty list", async () => {
    const { calls, git } = fakeRunner();
    await git.add(["docs/tasks/CHANGELOG.md", "docs/tasks/state.yaml"]);
    await git.add([]);
    expect(calls).toEqual([
      ["add", "--", "docs/tasks/CHANGELOG.md", "docs/tasks/state.yaml"],
    ]);
  });

  test("commit names the message and reports whether anything was committed", async () => {
    const { calls, git } = fakeRunner();
    expect(await git.commit("docs(ticket): note one")).toBe(true);
    expect(calls).toEqual([["commit", "-m", "docs(ticket): note one"]]);

    // A "nothing to commit" refusal is an answer, not a failure: the step
    // before already committed the change.
    const nothing = createLoopGit(async () => {
      throw new Error("nothing to commit, working tree clean");
    });
    expect(await nothing.commit("docs(ticket): note one")).toBe(false);

    const broken = createLoopGit(async () => {
      throw new Error("fatal: not a git repository");
    });
    await expect(broken.commit("docs(ticket): note one")).rejects.toThrow(
      "not a git repository",
    );
  });

  test("diff reads the partial diff for diagnosis", async () => {
    const { calls, run } = fakeRunner({ diff: " file.ts | 2 +-\n" });
    const git = createLoopGit(run);
    expect(await git.diff()).toContain("file.ts");
    expect(calls).toEqual([["diff", "--stat"]]);
  });

  test("changedPaths lists tracked, unmerged, and untracked paths once, sorted", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      if (args[0] === "diff" && args.includes("--diff-filter=U"))
        return "src/d.ts\n";
      if (args[0] === "diff") return "src/b.ts\nsrc/a.ts\n";
      if (args[0] === "ls-files") return "src/c.ts\nsrc/a.ts\n";
      return "";
    });
    expect(await git.changedPaths()).toEqual([
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
      "src/d.ts",
    ]);
    expect(calls).toEqual([
      ["diff", "--name-only", "HEAD"],
      ["diff", "--name-only", "--diff-filter=U"],
      ["ls-files", "--others", "--exclude-standard"],
    ]);
  });

  test("stagedPaths lists the staged paths against HEAD once, sorted", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      return "src/b.ts\nsrc/a.ts\nsrc/a.ts\n";
    });
    expect(await git.stagedPaths()).toEqual(["src/a.ts", "src/b.ts"]);
    expect(calls).toEqual([["diff", "--cached", "--name-only", "HEAD"]]);
  });
});

// The type is exported for dependents; this test fails to typecheck if the
// shape loses a method the contract names.
describe("the LoopGit contract surface", () => {
  test("exposes the operations the loop relies on", () => {
    const git: LoopGit = createLoopGit(async () => "");
    for (const method of [
      "createBranch",
      "branchExists",
      "checkout",
      "push",
      "createTag",
      "listTags",
      "deleteTags",
      "add",
      "commit",
      "diff",
      "changedPaths",
      "stagedPaths",
      "rebaseOnto",
      "rebaseContinue",
      "rebaseAbort",
      "conflictPaths",
      "mergeAbort",
    ] as const) {
      expect(typeof git[method], method).toBe("function");
    }
  });
});

describe("the branch refresh operations", () => {
  test("rebaseOnto answers up-to-date when the base is already an ancestor and runs no rebase", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      return "";
    });

    const outcome = await git.rebaseOnto("effort/demo");

    expect(outcome).toEqual({ status: "up-to-date" });
    expect(calls).toEqual([
      ["merge-base", "--is-ancestor", "effort/demo", "HEAD"],
    ]);
  });

  test("rebaseOnto rebases a stale branch onto the local base and reports rebased", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      if (args[0] === "merge-base")
        throw new Error("fatal: exiting with status 1");
      return "";
    });

    const outcome = await git.rebaseOnto("effort/demo");

    expect(outcome).toEqual({ status: "rebased" });
    expect(calls).toEqual([
      ["merge-base", "--is-ancestor", "effort/demo", "HEAD"],
      ["rebase", "--autostash", "effort/demo"],
    ]);
  });

  test("rebaseOnto leaves a conflicted rebase in progress and reports the conflicted paths", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      if (args[0] === "merge-base")
        throw new Error("fatal: exiting with status 1");
      if (args[0] === "rebase") throw new Error("CONFLICT (content): a.txt");
      if (args[0] === "diff") return "a.txt\nb.txt\n";
      return "";
    });

    const outcome = await git.rebaseOnto("effort/demo");

    expect(outcome).toEqual({ status: "conflict", paths: ["a.txt", "b.txt"] });
    // The rebase is left in progress: no abort or continue runs here.
    expect(calls).toEqual([
      ["merge-base", "--is-ancestor", "effort/demo", "HEAD"],
      ["rebase", "--autostash", "effort/demo"],
      ["diff", "--name-only", "--diff-filter=U"],
    ]);
  });

  test("rebaseOnto rethrows a rebase failure that conflicts on nothing", async () => {
    const git = createLoopGit(async (args) => {
      if (args[0] === "merge-base")
        throw new Error("fatal: exiting with status 1");
      if (args[0] === "rebase") throw new Error("fatal: could not rebase");
      return "";
    });

    await expect(git.rebaseOnto("effort/demo")).rejects.toThrow(
      "could not rebase",
    );
  });

  test("rebaseContinue and rebaseAbort drive the rebase state commands", async () => {
    const { calls, git } = fakeRunner();
    expect(await git.rebaseContinue()).toEqual({ status: "completed" });
    await git.rebaseAbort();
    expect(calls).toEqual([
      ["-c", "core.editor=true", "rebase", "--continue"],
      ["rebase", "--abort"],
    ]);
  });

  test("rebaseContinue reports a further conflict with its conflicted paths", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      if (args[0] === "-c") throw new Error("CONFLICT (content): a.txt");
      if (args[0] === "diff") return "a.txt\nb.txt\n";
      return "";
    });

    expect(await git.rebaseContinue()).toEqual({
      status: "conflict",
      paths: ["a.txt", "b.txt"],
    });
    // The rebase is left in progress for the next repair round.
    expect(calls).toEqual([
      ["-c", "core.editor=true", "rebase", "--continue"],
      ["diff", "--name-only", "--diff-filter=U"],
    ]);
  });

  test("rebaseContinue rethrows a continue failure that conflicts on nothing", async () => {
    const git = createLoopGit(async (args) => {
      if (args[0] === "-c") throw new Error("fatal: no rebase in progress");
      if (args[0] === "diff") return "";
      return "";
    });

    await expect(git.rebaseContinue()).rejects.toThrow("no rebase in progress");
  });

  test("conflictPaths lists the unmerged paths from the index and skips blank lines", async () => {
    const { calls, git } = fakeRunner({
      diff: "a.txt\r\n\r\nb.txt\n",
    });
    expect(await git.conflictPaths()).toEqual(["a.txt", "b.txt"]);
    expect(calls).toEqual([["diff", "--name-only", "--diff-filter=U"]]);
  });

  test("conflictPaths answers an empty list when nothing is unmerged", async () => {
    const { git } = fakeRunner({ diff: "" });
    expect(await git.conflictPaths()).toEqual([]);
  });

  test("mergeAbort aborts a merge directly when git has a merge to abort", async () => {
    const { calls, git } = fakeRunner();
    await git.mergeAbort();
    expect(calls).toEqual([["merge", "--abort"]]);
  });

  test("mergeAbort falls back to reset --merge for a conflicted squash merge", async () => {
    const calls: string[][] = [];
    const git = createLoopGit(async (args) => {
      calls.push(args);
      if (args[0] === "merge")
        throw new Error(
          "fatal: There is no merge to abort (MERGE_HEAD missing)",
        );
      return "";
    });

    await git.mergeAbort();

    expect(calls).toEqual([
      ["merge", "--abort"],
      ["reset", "--merge"],
    ]);
  });
});

describe("rebaseContinue never opens an editor", () => {
  afterAll(cleanupTempDirs);

  /** A git environment with every editor setting unset and no user config. */
  function editorlessEnv(repo: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(repo, ".missing-global-gitconfig"),
      GIT_AUTHOR_NAME: "Loop Test",
      GIT_AUTHOR_EMAIL: "loop@example.com",
      GIT_COMMITTER_NAME: "Loop Test",
      GIT_COMMITTER_EMAIL: "loop@example.com",
    };
    delete env.GIT_EDITOR;
    delete env.EDITOR;
    delete env.VISUAL;
    return env;
  }

  test("returns after a staged conflict resolution and lands the rebased commit", async () => {
    const { repo } = makeLoopRepo({ prefix: "loop-git-rebase" });
    runGit(repo, ["checkout", "-q", "-b", "ticket/one"]);
    writeFileSync(join(repo, "README.md"), "ticket\n", "utf-8");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket change"]);
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    writeFileSync(join(repo, "README.md"), "effort\n", "utf-8");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "effort change"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    expect(() => runGit(repo, ["rebase", "effort/demo"])).toThrow();

    // Stage the resolution without committing, the repairer's shape: git has
    // to create the rebased commit itself when the continue runs.
    writeFileSync(join(repo, "README.md"), "resolved\n", "utf-8");
    runGit(repo, ["add", "README.md"]);

    // Fail fast if the continue opens an editor and blocks on it.
    const git = createLoopGit(async (args) => {
      const result = spawnSync("git", args, {
        cwd: repo,
        encoding: "utf-8",
        timeout: 10_000,
        env: editorlessEnv(repo),
      });
      if (result.error) throw result.error;
      if (result.status !== 0) {
        throw new Error(
          result.stderr.trim() ||
            `git ${args.join(" ")} exited ${result.status}`,
        );
      }
      return result.stdout;
    });

    await git.rebaseContinue();

    expect(runGit(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()).toBe(
      "ticket/one",
    );
    expect(runGit(repo, ["log", "-1", "--pretty=%s", "HEAD"]).trim()).toBe(
      "ticket change",
    );
    expect(
      runGit(repo, ["log", "--pretty=%s", "effort/demo..HEAD"]).trim(),
    ).toBe("ticket change");
    expect(readFileSync(join(repo, "README.md"), "utf-8")).toBe("resolved\n");
    expect(existsSync(join(repo, ".git", "rebase-merge"))).toBe(false);
    expect(existsSync(join(repo, ".git", "rebase-apply"))).toBe(false);
  });
});

describe("changedPaths over a conflicted index", () => {
  afterAll(cleanupTempDirs);

  test("keeps an unmerged path whose worktree content already equals HEAD", async () => {
    const { repo } = makeLoopRepo({ prefix: "loop-git-unmerged" });
    runGit(repo, ["checkout", "-q", "-b", "ticket/one"]);
    writeFileSync(join(repo, "README.md"), "ticket\n", "utf-8");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket change"]);
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    writeFileSync(join(repo, "README.md"), "effort\n", "utf-8");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "effort change"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    expect(() => runGit(repo, ["merge", "--squash", "effort/demo"])).toThrow();

    // Keep the current side: the worktree already matches HEAD while the
    // index keeps the unmerged stages, so `git diff --name-only HEAD` names
    // nothing and the path would be rejected without the unmerged read.
    writeFileSync(join(repo, "README.md"), "ticket\n", "utf-8");
    expect(runGit(repo, ["diff", "--name-only", "HEAD"]).trim()).toBe("");

    const git = createLoopGit(gitRunner(repo));
    expect(await git.changedPaths()).toContain("README.md");
  });
});
