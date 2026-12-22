/**
 * The release finisher: `scripts/release.sh`.
 *
 * The script is the second half of a release and never versions anything. The
 * first half is `tw_release_apply`, which bumps the manifest, writes the root
 * `CHANGELOG.md` section, and consumes the entries; the script then moves the
 * lockfile and the migration target, checks the tree, commits, tags, and
 * pushes. These tests drive the real apply over a fixture repository, then run
 * the script, so the contract between the two halves is what is asserted
 * rather than a hand-written imitation of it.
 */

import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

import { applyRelease } from "../src/core/changesets.js";

const SCRIPT = fileURLToPath(new URL("../scripts/release.sh", import.meta.url));
const HAS_GIT =
  spawnSync("git", ["--version"], { encoding: "utf-8" }).status === 0;

const roots: string[] = [];

/** A temp directory, removed when the file's tests finish. */
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

/** git, with an identity, over a fixture directory. */
function git(dir: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.email=test@example.com", "-c", "user.name=Test", ...args],
    {
      cwd: dir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}

function write(dir: string, path: string, content: string): void {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), content);
}

/**
 * A repository the release script can finish, committed on `main` with an
 * origin that already has it. The manifest, the changelog, the migration
 * target, and one pending changeset are the whole tree a release needs.
 */
function fixture(): string {
  const root = tempDir("release-script");
  const repo = join(root, "repo");
  const origin = join(root, "origin.git");
  mkdirSync(repo, { recursive: true });

  git(root, "init", "-q", "--bare", origin);
  git(repo, "init", "-q");
  git(repo, "symbolic-ref", "HEAD", "refs/heads/main");
  // The finisher commits and tags with the environment's identity, which a
  // clean CI runner does not have. Pin one in the fixture repository, and pin
  // signing off there too: the operator's git config may sign tags, and a
  // signing program that prompts or hangs blocks the fixture forever.
  git(repo, "config", "user.email", "test@example.com");
  git(repo, "config", "user.name", "Test");
  git(repo, "config", "commit.gpgsign", "false");
  git(repo, "config", "tag.gpgsign", "false");

  write(
    repo,
    "package.json",
    `${JSON.stringify({ name: "@scope/fixture-pkg", version: "1.0.0" }, null, 2)}\n`,
  );
  write(repo, "README.md", "# Fixture\n\nThe npm page.\n");
  write(
    repo,
    "CHANGELOG.md",
    "# @scope/fixture-pkg\n\n## 1.0.0\n\n### Minor Changes\n\n- Something older landed.\n",
  );
  write(repo, "docs/migration-target.yaml", 'package_version: "1.0.0"\n');
  write(
    repo,
    ".changeset/config.json",
    `${JSON.stringify({ changelog: "@changesets/cli/changelog", commit: false, access: "restricted", baseBranch: "main" }, null, 2)}\n`,
  );
  write(
    repo,
    ".changeset/add-a-thing.md",
    '---\n"@scope/fixture-pkg": minor\n---\n\nAdd the thing.\n',
  );
  mkdirSync(join(repo, "scripts"), { recursive: true });
  writeFileSync(
    join(repo, "scripts/release.sh"),
    readFileSync(SCRIPT, "utf-8"),
    { mode: 0o755 },
  );

  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "initial");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "-q", "origin", "main");
  return repo;
}

/** Run the finisher the way an operator does, and return what it said. */
function runScript(repo: string): { status: number | null; output: string } {
  const result = spawnSync(
    "bash",
    [join(repo, "scripts/release.sh"), "--yes"],
    {
      cwd: repo,
      encoding: "utf-8",
    },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe.skipIf(!HAS_GIT)("the release finisher", () => {
  test("refuses a worktree with no applied bump, and writes nothing", () => {
    const repo = fixture();
    const { status, output } = runScript(repo);

    expect(status).toBe(1);
    expect(output).toContain("no release bump is applied");
    expect(output).toContain("/skill:release");
    // Nothing moved: not the manifest, not the tag, not the history.
    expect(git(repo, "status", "--porcelain")).toBe("");
    expect(git(repo, "tag").trim()).toBe("");
    expect(git(repo, "log", "--oneline").trim().split("\n")).toHaveLength(1);
  });

  test("refuses an entry staged after the bump", async () => {
    const repo = fixture();
    await applyRelease(repo);
    write(
      repo,
      ".changeset/for-later.md",
      '---\n"@scope/fixture-pkg": patch\n---\n\nFix something later.\n',
    );

    const { status, output } = runScript(repo);

    expect(status).toBe(1);
    expect(output).toContain("still has unconsumed changeset entries");
    expect(output).toContain("for-later.md");
    expect(git(repo, "tag").trim()).toBe("");
  });

  test("refuses a change outside the release", async () => {
    const repo = fixture();
    await applyRelease(repo);
    write(
      repo,
      "README.md",
      "# Fixture\n\nThe npm page, edited mid-release.\n",
    );

    const { status, output } = runScript(repo);

    expect(status).toBe(1);
    expect(output).toContain("changes outside the release");
    expect(output).toContain("README.md");
    expect(git(repo, "tag").trim()).toBe("");
  });

  // The script shells out to `npm pack --dry-run`, and npm's first run in a
  // fresh temp directory can outlast the 5s default on a cold cache, so this
  // case gets room rather than a flaky red.
  test("finishes the applied bump: commit, tag, push, and the migration target", async () => {
    const repo = fixture();
    const applied = await applyRelease(repo);
    expect(applied.written.length).toBeGreaterThan(0);

    const { status, output } = runScript(repo);
    expect(output, output).toContain("Ready to commit v1.1.0");
    expect(status).toBe(0);

    // The commit carries the bump, the changelog, the migration target, and the
    // consumed entry's removal, and nothing else.
    const committed = git(repo, "show", "--name-only", "--format=%s", "HEAD")
      .trim()
      .split("\n")
      .filter((line) => line !== "");
    expect(committed[0]).toBe("chore(release): releasing v1.1.0");
    expect(committed.slice(1).sort()).toEqual(
      [
        ".changeset/add-a-thing.md",
        "CHANGELOG.md",
        "docs/migration-target.yaml",
        "package.json",
      ].sort(),
    );
    expect(git(repo, "tag").trim()).toBe("v1.1.0");
    expect(git(repo, "status", "--porcelain")).toBe("");

    // The tag is what CI reads, so it points at the release commit and origin
    // has both the commit and the tag.
    expect(git(repo, "rev-parse", "v1.1.0^{commit}").trim()).toBe(
      git(repo, "rev-parse", "HEAD").trim(),
    );
    expect(git(repo, "ls-remote", "--tags", "origin").trim()).toContain(
      "refs/tags/v1.1.0",
    );

    const manifest = JSON.parse(
      readFileSync(join(repo, "package.json"), "utf-8"),
    ) as { version: string };
    expect(manifest.version).toBe("1.1.0");
    expect(
      readFileSync(join(repo, "docs/migration-target.yaml"), "utf-8"),
    ).toContain('package_version: "1.1.0"');
    expect(readFileSync(join(repo, "CHANGELOG.md"), "utf-8")).toContain(
      "## 1.1.0",
    );
    expect(existsSync(join(repo, ".changeset/add-a-thing.md"))).toBe(false);

    // Running it again has nothing to finish and says so.
    const again = runScript(repo);
    expect(again.status).toBe(1);
    expect(again.output).toContain("no release bump is applied");
  }, 30_000);
});
