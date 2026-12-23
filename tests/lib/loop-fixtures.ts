/**
 * Shared fixtures for the loop's test files: scratch directories, a git
 * runner, an isolated settings deps object, and a schema-5 effort tree in a
 * scratch git repository.
 *
 * The five loop module test files drive the same fixture shape, and three more
 * need the same scratch directories, so the helper lives once here rather than
 * pasted near-verbatim in each file.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const roots: string[] = [];

/** One scratch directory under the OS temp directory, removed by cleanupTempDirs. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

/** Remove every scratch directory created through tempDir in this module instance. */
export function cleanupTempDirs(): void {
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

/** Run git in a fixture repository with fixed identity and no system config. */
export function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf-8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Loop Test",
      GIT_AUTHOR_EMAIL: "loop@example.com",
      GIT_COMMITTER_NAME: "Loop Test",
      GIT_COMMITTER_EMAIL: "loop@example.com",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

/** A loop git-runner seam over runGit, recording the argument lists when asked. */
export function gitRunner(cwd: string, calls?: string[][]) {
  return async (args: string[]): Promise<string> => {
    calls?.push([...args]);
    return runGit(cwd, args);
  };
}

/** A settings deps object whose global file is absent, so the repo's own settings answer. */
export function isolatedSettings(repo: string) {
  return { globalSettingsPath: join(repo, ".missing-global-settings.json") };
}

/** One ticket the fixture tree seeds. */
export interface LoopTicketSeed {
  slug: string;
  title?: string;
  subtype?: "feature" | "bug";
  blocked_by?: string[];
  body?: string;
  /** The ticket's workflow_state; ready unless the seed names another. */
  workflow_state?: string;
  /** The ticket size; m unless named, and omitted from frontmatter when null. */
  size?: string | null;
  /** Extra frontmatter lines, appended after the standard fields. */
  extra?: Record<string, string>;
}

/** The fixture repository options the loop test files seed. */
export interface LoopRepoOptions {
  /** Scratch directory prefix; default loop-fixture. */
  prefix?: string;
  /** The git profile the project settings name; default is the bundled default profile. */
  profile?: "default" | "flat";
  /** The tickets to seed; default one ready ticket named one. */
  tickets?: LoopTicketSeed[];
  /** False omits architecture.md (the bug-only effort shape). */
  architecture?: boolean;
  /** False omits spec.md (an effort holding an architecture without a specification). */
  spec?: boolean;
  /** False omits package.json (no CI command is detected). */
  packageJson?: boolean;
  /** An existing review artifact written before the loop runs. */
  review?: { frontmatter: string; body: string } | null;
  /** The project ticket budget setting, when named. */
  budget?: number;
  /** The project `taskWorkflow.commands` map, when named. */
  commands?: Record<string, unknown>;
  /** Create a bare origin and push the effort branch to it. */
  origin?: boolean;
}

const DEFAULT_TICKET: LoopTicketSeed = { slug: "one", workflow_state: "ready" };

const ARCHITECTURE_BODY =
  "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n\n# Architecture\n\n## Layout\n\nThe first shape.\n\n## Contracts\n\nUntouched contract.\n";

const TICKET_BODY =
  "## What to build\n\nOne change.\n\n## Acceptance criteria\n\n- [ ] The one change works.\n";

/** A scratch git repository holding one schema-5 effort tree on effort/demo. */
export function makeLoopRepo(options: LoopRepoOptions = {}): {
  repo: string;
  origin: string | null;
} {
  const prefix = options.prefix ?? "loop-fixture";
  const repo = tempDir(`${prefix}-repo`);
  const profile = options.profile ?? "default";
  const tickets = options.tickets ?? [DEFAULT_TICKET];

  write(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({
      taskWorkflow: {
        git: { profile },
        ...(options.budget !== undefined
          ? { loop: { ticketBudget: options.budget } }
          : {}),
        ...(options.commands !== undefined
          ? { commands: options.commands }
          : {}),
      },
    }),
  );
  write(
    join(repo, "docs", "tasks", "state.yaml"),
    "schema_version: 5\nmap: demo\ntask: null\n",
  );
  const dir = join(repo, "docs", "tasks", "demo");
  write(
    join(dir, "map.md"),
    "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n",
  );
  if (options.spec !== false) {
    write(
      join(dir, "spec.md"),
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n",
    );
  }
  if (options.architecture !== false) {
    write(join(dir, "architecture.md"), ARCHITECTURE_BODY);
  }
  for (const ticket of tickets) {
    const blocked = ticket.blocked_by ?? [];
    const blockedYaml =
      blocked.length === 0
        ? "[]"
        : `\n${blocked.map((b) => `  - ${b}`).join("\n")}`;
    const size = ticket.size === undefined ? "m" : ticket.size;
    const sizeLine = size === null ? "" : `size: ${size}\n`;
    const extra = Object.entries(ticket.extra ?? {})
      .map(([key, value]) => `${key}: ${value}\n`)
      .join("");
    write(
      join(dir, "tickets", ticket.slug, "ticket.md"),
      `---\ntype: ticket\nsubtype: ${ticket.subtype ?? "feature"}\ntitle: ${ticket.title ?? `Ticket ${ticket.slug}`}\n` +
        `status: stable\nworkflow_state: ${ticket.workflow_state ?? "ready"}\n` +
        `blocked_by: ${blockedYaml}\n${sizeLine}${extra}---\n\n` +
        `${ticket.body ?? TICKET_BODY}`,
    );
  }
  if (options.review !== null && options.review !== undefined) {
    write(
      join(dir, "review.md"),
      `---\n${options.review.frontmatter}\n---\n\n${options.review.body}`,
    );
  }
  if (options.packageJson !== false) {
    write(
      join(repo, "package.json"),
      JSON.stringify({
        name: "fixture",
        version: "1.0.0",
        scripts: { test: "node ci.js" },
      }),
    );
  }
  write(join(repo, "README.md"), "# fixture\n");
  // Mirror the repository's own ignore rule: `.work/` holds the loop's local
  // scratch (the journal, uncertainty files), never committed with the tree.
  write(join(repo, ".gitignore"), ".work/\n");

  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "loop@example.com"]);
  runGit(repo, ["config", "user.name", "Loop Test"]);
  runGit(repo, ["checkout", "-q", "-b", "effort/demo"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "fixture"]);

  if (options.origin !== true) return { repo, origin: null };
  const origin = tempDir(`${prefix}-origin`);
  runGit(origin, ["init", "--bare", "-q"]);
  runGit(repo, ["remote", "add", "origin", origin]);
  runGit(repo, ["push", "-q", "origin", "effort/demo"]);
  return { repo, origin };
}
