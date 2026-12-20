/**
 * The loop's local git operations over an injected runner.
 *
 * One module owns every git command the loop's code runs: branch create and
 * checkout, merge and delete, push, and the local-only tags that record a
 * ticket's start and completion. Every tag command carries `--no-sign`: the
 * operator's git configuration signs tags by default and the signing program
 * hangs. Tags are never pushed; the push names one branch and nothing else.
 *
 * The runner is the seam the tool context already exposes (`pi.exec("git",
 * ...)`), so tests pass a fake runner and assert the exact argument lists and
 * the resulting repository state.
 */

import type { GitRun } from "../core/git-profile.js";

/** The prefix every loop tag shares, so a later run can list them by prefix. */
export const LOOP_TAG_PREFIX = "loop/ticket-";

/** The two lifecycle tags a ticket carries: one when it starts, one when it completes. */
export type LoopTagKind = "started" | "complete";

/** One ticket's tag name: `loop/ticket-started/<slug>` or `loop/ticket-complete/<slug>`. */
export function tagName(kind: LoopTagKind, slug: string): string {
  return `${LOOP_TAG_PREFIX}${kind}/${slug}`;
}

/** The options one merge carries: the profile's merge flag and the commit message. */
export interface MergeOptions {
  /** The profile's merge flag (for example `--no-ff`), or null when none is named. */
  flag?: string | null;
  /** The merge commit message; omitted when empty. */
  message?: string;
}

/** The loop's local git operations. */
export interface LoopGit {
  /** Create `branch` at `base` without switching to it. */
  createBranch(branch: string, base: string): Promise<void>;
  /** Check out an existing branch. */
  checkout(branch: string): Promise<void>;
  /** Merge `branch` into the currently checked-out branch. */
  merge(branch: string, options?: MergeOptions): Promise<void>;
  /** Delete a merged branch. */
  deleteBranch(branch: string): Promise<void>;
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
  /** Read the partial diff (a stat summary) for the failure toolbelt's diagnosis. */
  diff(): Promise<string>;
}

/** Build the git operations over one injected runner. */
export function createLoopGit(run: GitRun): LoopGit {
  return {
    async createBranch(branch, base) {
      await run(["branch", branch, base]);
    },
    async checkout(branch) {
      await run(["checkout", branch]);
    },
    async merge(branch, options = {}) {
      const args = ["merge"];
      const flag = typeof options.flag === "string" ? options.flag.trim() : "";
      if (flag !== "") args.push(flag);
      args.push(branch);
      const message = typeof options.message === "string" ? options.message.trim() : "";
      if (message !== "") args.push("-m", message);
      await run(args);
    },
    async deleteBranch(branch) {
      await run(["branch", "-d", branch]);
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
        const detail = error instanceof Error ? error.message : String(error);
        // A path list that changed nothing new is not a failure of the step:
        // the repair or the note was already committed by the step before.
        if (/nothing (?:to commit|added to commit)|no changes added to commit/i.test(detail)) {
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
  };
}
