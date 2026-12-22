/**
 * The loop's local git operations over the injected runner: branch create and
 * checkout, push, and local-only tags. The land worker owns the merge and the
 * branch deletion in its own child; this surface has neither. Every tag
 * command carries `--no-sign` (the operator's git configuration signs tags by
 * default and the signing program hangs), and the push never carries tags.
 */

import { describe, expect, test } from "vitest";

import {
  LOOP_TAG_PREFIX,
  createLoopGit,
  tagName,
  type LoopGit,
} from "../src/loop/git.js";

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
    ] as const) {
      expect(typeof git[method], method).toBe("function");
    }
  });
});
