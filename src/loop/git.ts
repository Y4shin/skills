/**
 * The loop's local git operations over an injected runner.
 *
 * One module owns every git command the loop's code runs: branch create and
 * checkout, the local refresh of a stale ticket branch onto the local effort
 * branch, aborting a conflicted rebase or squash landing merge, reading the
 * working tree's changed paths for repair validation and the staged paths a
 * repair commit will carry, push, and the local-only
 * tags that record a ticket's start and completion. The land worker
 * owns the squash landing and the branch deletion itself, in its own child
 * process, so this surface carries no merge or deleteBranch; it only aborts the
 * conflicted landing merge the worker left in progress. The refresh never
 * fetches from origin: the base is the local effort branch and nothing else.
 * Every tag command carries `--no-sign`: the operator's git configuration signs
 * tags by default and the signing program hangs. Tags are never pushed; the
 * push names one branch and nothing else.
 *
 * The runner is the seam the tool context already exposes (`pi.exec("git",
 * ...)`), so tests pass a fake runner and assert the exact argument lists and
 * the resulting repository state.
 */

import type { GitRun } from "../core/git-profile.js";
import { messageOf } from "../core/err.js";

/** The prefix every loop tag shares, so a later run can list them by prefix. */
export const LOOP_TAG_PREFIX = "loop/ticket-";

/** The two lifecycle tags a ticket carries: one when it starts, one when it completes. */
export type LoopTagKind = "started" | "complete";

/** One ticket's tag name: `loop/ticket-started/<slug>` or `loop/ticket-complete/<slug>`. */
export function tagName(kind: LoopTagKind, slug: string): string {
  return `${LOOP_TAG_PREFIX}${kind}/${slug}`;
}

/** What rebasing the ticket branch onto the local effort branch found. */
export type RebaseOutcome =
  | { status: "up-to-date" }
  | { status: "rebased" }
  | { status: "conflict"; paths: string[] };

/** What continuing an in-progress rebase found: the end, or a further conflict. */
export type RebaseContinueOutcome =
  { status: "completed" } | { status: "conflict"; paths: string[] };

/** The loop's local git operations. */
export interface LoopGit {
  /** Create `branch` at `base` without switching to it. */
  createBranch(branch: string, base: string): Promise<void>;
  /** Whether the local branch exists; a runner failure answers false. */
  branchExists(branch: string): Promise<boolean>;
  /** Check out an existing branch. */
  checkout(branch: string): Promise<void>;
  /** Push one branch to origin; tags are never pushed. */
  push(branch: string): Promise<void>;
  /** Stage the named paths (nothing when the list is empty). */
  add(paths: readonly string[]): Promise<void>;
  /** Commit the staged changes; false when there was nothing to commit. */
  commit(message: string): Promise<boolean>;
  /** Create a local tag with `--no-sign` and return its name. */
  createTag(kind: LoopTagKind, slug: string): Promise<string>;
  /** List local tags carrying `prefix` (both lifecycle tags by default). */
  listTags(prefix?: string): Promise<string[]>;
  /** Delete the named local tags. */
  deleteTags(names: string[]): Promise<void>;
  /** Read the partial diff (a stat summary) for the escalation ladder's evidence. */
  diff(): Promise<string>;
  /**
   * List the paths the working tree changed against HEAD, including untracked
   * files and the index's unmerged paths, so the repair gateway can validate
   * reported changed paths. A conflict the repairer resolved by keeping the
   * current side leaves the path unmerged with worktree content equal to HEAD,
   * so `git diff --name-only HEAD` alone would not name it.
   */
  changedPaths(): Promise<string[]>;
  /**
   * List the paths staged in the index against HEAD, deduplicated and sorted,
   * so a commit's carried path set can be recorded accurately.
   */
  stagedPaths(): Promise<string[]>;
  /**
   * Rebase the checked-out ticket branch onto the local `base` branch.
   *
   * An up-to-date branch runs no rebase; a stale branch is rebased with
   * autostash so an uncommitted local change survives. A conflict leaves the
   * rebase in progress and reports the conflicted paths, so the repair flow
   * can resolve it; no fetch ever runs here.
   */
  rebaseOnto(base: string): Promise<RebaseOutcome>;
  /**
   * Continue an in-progress rebase after its conflicts were staged, with a
   * no-op editor so git never blocks when it has to create the commit itself.
   * A later commit in the rebase can conflict as well: that leaves the rebase
   * in progress and reports the conflicted paths, while any other failure
   * rejects with its error.
   */
  rebaseContinue(): Promise<RebaseContinueOutcome>;
  /** Abort an in-progress rebase, restoring the branch's prior tip. */
  rebaseAbort(): Promise<void>;
  /** List the unmerged paths in the index. */
  conflictPaths(): Promise<string[]>;
  /**
   * Abort a conflicted landing merge, restoring the index and working tree.
   * A squash merge conflict carries no MERGE_HEAD, so `merge --abort` refuses
   * there and `reset --merge` restores the same clean state.
   */
  mergeAbort(): Promise<void>;
}

/** Build the git operations over one injected runner. */
export function createLoopGit(run: GitRun): LoopGit {
  return {
    async createBranch(branch, base) {
      await run(["branch", branch, base]);
    },
    async branchExists(branch) {
      try {
        await run(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
        return true;
      } catch {
        return false;
      }
    },
    async checkout(branch) {
      await run(["checkout", branch]);
    },
    async push(branch) {
      // The branch ref alone: no --tags, no --follow-tags, no tag refspec. The
      // loop's local tags stay local.
      await run(["push", "origin", branch]);
    },
    async add(paths) {
      if (paths.length === 0) return;
      // The explicit separator keeps a path that starts with a dash a path.
      await run(["add", "--", ...paths]);
    },
    async commit(message) {
      try {
        await run(["commit", "-m", message]);
        return true;
      } catch (error) {
        const detail = messageOf(error);
        // A path list that changed nothing new is not a failure of the step:
        // the repair or the note was already committed by the step before.
        if (
          /nothing (?:to commit|added to commit)|no changes added to commit/i.test(
            detail,
          )
        ) {
          return false;
        }
        throw error;
      }
    },
    async createTag(kind, slug) {
      const name = tagName(kind, slug);
      await run(["tag", "--no-sign", name]);
      return name;
    },
    async listTags(prefix = LOOP_TAG_PREFIX) {
      const args = ["tag", "--no-sign", "--list"];
      if (prefix !== "") args.push(`${prefix}*`);
      const out = await run(args);
      return out
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "");
    },
    async deleteTags(names) {
      if (names.length === 0) return;
      await run(["tag", "--no-sign", "-d", ...names]);
    },
    async diff() {
      return await run(["diff", "--stat"]);
    },
    async changedPaths() {
      const tracked = await run(["diff", "--name-only", "HEAD"]);
      // An unmerged path whose conflict was resolved by keeping the current
      // side matches HEAD, so `git diff --name-only HEAD` drops it while the
      // index still holds all three stages; the unmerged entry stays changed
      // until `git add` clears it.
      const unmerged = await run(["diff", "--name-only", "--diff-filter=U"]);
      const untracked = await run([
        "ls-files",
        "--others",
        "--exclude-standard",
      ]);
      const paths = new Set<string>();
      for (const output of [tracked, unmerged, untracked]) {
        for (const line of output.split(/\r?\n/)) {
          const path = line.trim();
          if (path !== "") paths.add(path);
        }
      }
      return [...paths].sort();
    },
    async stagedPaths() {
      const out = await run(["diff", "--cached", "--name-only", "HEAD"]);
      const paths = new Set<string>();
      for (const line of out.split(/\r?\n/)) {
        const path = line.trim();
        if (path !== "") paths.add(path);
      }
      return [...paths].sort();
    },
    async rebaseOnto(base) {
      try {
        await run(["merge-base", "--is-ancestor", base, "HEAD"]);
        return { status: "up-to-date" };
      } catch {
        // Not an ancestor of HEAD: the branch is stale (or the base is bad),
        // so a rebase is the operation that settles which.
      }
      try {
        // Autostash keeps the chain's own uncommitted state pointer (and any
        // other local edit) intact across the rebase without a commit.
        await run(["rebase", "--autostash", base]);
        return { status: "rebased" };
      } catch (error) {
        const paths = await listConflictPaths(run);
        if (paths.length > 0) return { status: "conflict", paths };
        throw error;
      }
    },
    async rebaseContinue() {
      // When the resolution is staged but not committed, the continue creates
      // the commit itself and opens an editor unless one that succeeds is
      // configured. `core.editor=true` is that editor, passed in argv because
      // the runner seam carries no environment.
      try {
        await run(["-c", "core.editor=true", "rebase", "--continue"]);
        return { status: "completed" };
      } catch (error) {
        // A multi-commit rebase can conflict again on the next commit; the
        // unmerged paths are the answer, any other failure is the error.
        const paths = await listConflictPaths(run);
        if (paths.length > 0) return { status: "conflict", paths };
        throw error;
      }
    },
    async rebaseAbort() {
      await run(["rebase", "--abort"]);
    },
    async conflictPaths() {
      return await listConflictPaths(run);
    },
    async mergeAbort() {
      try {
        await run(["merge", "--abort"]);
      } catch {
        // A squash merge conflict writes no MERGE_HEAD, so `merge --abort`
        // refuses; `reset --merge` restores the index and working tree.
        await run(["reset", "--merge"]);
      }
    },
  };
}

/** The unmerged paths the index holds, one line each from the diff command. */
async function listConflictPaths(run: GitRun): Promise<string[]> {
  const out = await run(["diff", "--name-only", "--diff-filter=U"]);
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
