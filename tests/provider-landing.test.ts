/**
 * Provider-aware landing in handoff mode: the `tw_land_effort` tool opens a
 * pull request on a github.com origin with an authenticated `gh` and a push
 * command, falls back to today's printed instruction for every other case,
 * leaves local mode untouched, and never merges or deletes the effort branch.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { createTools } from "../src/pi.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

function writeText(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

interface RepoOptions {
  settings?: Record<string, unknown>;
  origin?: string | null;
  archived?: boolean;
  profilesDir?: string;
}

/**
 * A scratch repository holding one archived effort with a map and a landed
 * ticket, plus a `.git/config` naming the origin remote. No real git
 * repository is needed: the tool reads the origin through the shared reader
 * and pushes through the injected git seam.
 */
function landingRepo(options: RepoOptions = {}): string {
  const repo = tempDir("landing-repo");
  writeText(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({ taskWorkflow: options.settings ?? {} }),
  );
  if (options.origin !== null) {
    const origin = options.origin ?? "https://github.com/acme/demo.git";
    writeText(join(repo, ".git", "config"), `[remote "origin"]\n\turl = ${origin}\n`);
  }
  const base =
    options.archived === false
      ? join(repo, "docs", "tasks", "demo")
      : join(repo, "docs", "tasks", "archive", "demo");
  writeText(
    join(base, "map.md"),
    "---\ntype: map\ntitle: Demo effort\nstatus: deprecated\n---\n",
  );
  writeText(
    join(base, "tickets", "one", "ticket.md"),
    "---\ntype: ticket\nsubtype: feature\ntitle: First ticket\nstatus: stable\nworkflow_state: done\nblocked_by: []\n---\n",
  );
  return repo;
}

interface ExecCall {
  command: string;
  args: string[];
  cwd?: string;
}

interface ExecAnswer {
  code: number;
  stdout: string;
  stderr: string;
}

type ExecRun = (
  command: string,
  args: string[],
  options?: { cwd?: string },
) => Promise<ExecAnswer>;

/** An exec seam over a canned responder, recording every call. */
function fakeExec(
  responder: (command: string, args: string[]) => ExecAnswer | "throw",
): { exec: ExecRun; calls: ExecCall[] } {
  const calls: ExecCall[] = [];
  const exec: ExecRun = async (command, args, options) => {
    calls.push({ command, args: [...args], cwd: options?.cwd });
    const answer = responder(command, args);
    if (answer === "throw") throw new Error(`${command} is not installed`);
    return answer;
  };
  return { exec, calls };
}

/** The gh responses of a healthy GitHub CLI opening one pull request. */
function ghOpens(url = "https://github.com/acme/demo/pull/7") {
  return (command: string, args: string[]): ExecAnswer | "throw" => {
    if (command !== "gh") return { code: 127, stdout: "", stderr: `unexpected command: ${command}` };
    if (args[0] === "--version") {
      return { code: 0, stdout: "gh version 2.106.1\n", stderr: "" };
    }
    if (args[0] === "auth" && args[1] === "status") {
      return { code: 0, stdout: "", stderr: "Logged in to github.com as acme\n" };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: `${url}\n`, stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unexpected gh call: ${args.join(" ")}` };
  };
}

/** A git seam over a canned behaviour, recording every argument list. */
function fakeGit(
  behaviour: (args: string[]) => Promise<string> = async () => "",
): { git: (args: string[]) => Promise<string>; calls: string[][] } {
  const calls: string[][] = [];
  const git = async (args: string[]): Promise<string> => {
    calls.push([...args]);
    return behaviour(args);
  };
  return { git, calls };
}

/** Drive the registered tool with the given context. */
async function land(
  args: Record<string, unknown>,
  ctx: Record<string, unknown>,
): Promise<{ text: string; details: Record<string, any> }> {
  const tools = createTools() as unknown as Record<string, { execute: Function }>;
  return (await tools.tw_land_effort.execute(args, ctx)) as {
    text: string;
    details: Record<string, any>;
  };
}

let previousAgentDir: string | undefined;

beforeAll(() => {
  previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  // An empty agent dir: the machine's own global settings never answer.
  process.env.PI_CODING_AGENT_DIR = tempDir("landing-agent");
});

afterAll(() => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ─── Criterion 1: the GitHub handoff opens a pull request ────────────────────

describe("handoff on GitHub opens a pull request", () => {
  test("a github.com origin with an authenticated gh and a push command opens a pull request and reports its URL", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec(ghOpens());
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain("https://github.com/acme/demo/pull/7");
    expect(result.details).toMatchObject({
      effort: "demo",
      mode: "handoff",
      opened: true,
      url: "https://github.com/acme/demo/pull/7",
      provider: "github",
      branch: "effort/demo",
      trunk: "main",
      merged: false,
      deleted: false,
    });

    // The branch is pushed once, then gh pr create runs with the branch, the
    // trunk, the archived map's title, and a body naming the landed ticket.
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
    const prCall = exec.calls.find((call) => call.command === "gh" && call.args[0] === "pr");
    expect(prCall).toBeDefined();
    expect(prCall!.args).toEqual(
      expect.arrayContaining(["pr", "create", "--base", "main", "--head", "effort/demo"]),
    );
    expect(prCall!.args[prCall!.args.indexOf("--title") + 1]).toBe("Demo effort");
    expect(prCall!.args[prCall!.args.indexOf("--body") + 1]).toContain("First ticket");
  });

  test("handoff never merges or deletes the effort branch", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec(ghOpens());
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.details.merged).toBe(false);
    expect(result.details.deleted).toBe(false);
    for (const call of gitRun.calls) {
      expect(call[0]).not.toBe("merge");
      expect(call[0]).not.toBe("checkout");
      expect(call[0] === "branch" && (call[1] === "-d" || call[1] === "-D")).toBe(false);
    }
    // The only git operation is the push: approval and merge stay the
    // operator's acts.
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });
});
