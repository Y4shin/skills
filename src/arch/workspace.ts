/**
 * The clean-HEAD analysis workspace: analysis always reads the committed tree
 * at HEAD, and a dirty checkout is analyzed through a temporary detached
 * worktree so the original tree and index are never touched.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitRun } from "../core/git-profile.js";

/** The clean tree one analysis reads: the repository itself or a detached worktree. */
export interface Workspace {
  /** Absolute path of the clean directory to analyze. */
  root: string;
  /** The clean commit the directory holds. */
  commit: string;
  /** True when analysis runs in a temporary detached worktree. */
  detached: boolean;
  /** The languages selected for this extraction, when the caller knows them. */
  languages?: string[];
}

/** Resolve HEAD of the repository to its full commit id, or throw. */
export async function resolveHead(
  repoRoot: string,
  git: GitRun,
): Promise<string> {
  const commit = (await git(["-C", repoRoot, "rev-parse", "HEAD"])).trim();
  if (commit === "") {
    throw new Error(`cannot resolve HEAD for '${repoRoot}'`);
  }
  return commit;
}

/** Resolve a commit-ish ref to its full commit id, or throw. */
export async function resolveCommit(
  repoRoot: string,
  git: GitRun,
  ref: string,
): Promise<string> {
  const commit = (
    await git(["-C", repoRoot, "rev-parse", "--verify", `${ref}^{commit}`])
  ).trim();
  if (commit === "") {
    throw new Error(`cannot resolve commit '${ref}' for '${repoRoot}'`);
  }
  return commit;
}

async function workingTreeDirty(
  repoRoot: string,
  git: GitRun,
): Promise<boolean> {
  const status = await git(["-C", repoRoot, "status", "--porcelain"]);
  return status.trim() !== "";
}

/**
 * Run `fn` over a clean workspace at HEAD.
 *
 * A clean checkout is analyzed in place. A dirty one is analyzed through a
 * detached worktree at HEAD, removed again when `fn` finishes, so uncommitted
 * work neither influences the result nor is touched.
 */
export async function withCleanHead<T>(
  repoRoot: string,
  git: GitRun,
  fn: (workspace: Workspace) => Promise<T> | T,
): Promise<T> {
  return withCleanCommit(repoRoot, git, undefined, fn);
}

/**
 * Run `fn` over a clean workspace at a named commit.
 *
 * A named commit equal to HEAD analyzes a clean checkout in place and
 * isolates a dirty one through a detached worktree. Any other commit always
 * analyzes through a temporary detached worktree at that commit, so the
 * original tree and index are never touched.
 */
export async function withCleanCommit<T>(
  repoRoot: string,
  git: GitRun,
  ref: string | undefined,
  fn: (workspace: Workspace) => Promise<T> | T,
): Promise<T> {
  const head = await resolveHead(repoRoot, git);
  const commit =
    ref === undefined ? head : await resolveCommit(repoRoot, git, ref);
  const sameAsHead = commit === head;
  if (sameAsHead && !(await workingTreeDirty(repoRoot, git))) {
    return fn({ root: repoRoot, commit, detached: false });
  }

  const parent = mkdtempSync(join(tmpdir(), "arch-head-"));
  const tree = join(parent, "tree");
  try {
    await git([
      "-C",
      repoRoot,
      "worktree",
      "add",
      "--detach",
      "--quiet",
      tree,
      commit,
    ]);
  } catch (error) {
    rmSync(parent, { recursive: true, force: true });
    throw error;
  }
  try {
    return await fn({ root: tree, commit, detached: true });
  } finally {
    try {
      await git(["-C", repoRoot, "worktree", "remove", "--force", tree]);
    } catch {
      rmSync(tree, { recursive: true, force: true });
      try {
        await git(["-C", repoRoot, "worktree", "prune"]);
      } catch {
        // Best effort: the temporary directory is removed below either way.
      }
    }
    rmSync(parent, { recursive: true, force: true });
  }
}
