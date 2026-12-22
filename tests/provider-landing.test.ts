/**
 * Provider-aware landing in handoff mode: the `tw_land_effort` tool opens a
 * pull request on a github.com origin with an authenticated `gh` and a push
 * command, falls back to today's printed instruction for every other case,
 * leaves local mode untouched, and never merges or deletes the effort branch.
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { SKILL_REGISTRY } from "../src/disclosure.js";
import {
  detectProvider,
  pullRequestInstruction,
  pushNamesCommand,
  remoteHost,
} from "../src/loop/provider.js";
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
    writeText(
      join(repo, ".git", "config"),
      `[remote "origin"]\n\turl = ${origin}\n`,
    );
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
    if (command !== "gh")
      return {
        code: 127,
        stdout: "",
        stderr: `unexpected command: ${command}`,
      };
    if (args[0] === "--version") {
      return { code: 0, stdout: "gh version 2.106.1\n", stderr: "" };
    }
    if (args[0] === "auth" && args[1] === "status") {
      return {
        code: 0,
        stdout: "",
        stderr: "Logged in to github.com as acme\n",
      };
    }
    if (args[0] === "pr" && args[1] === "create") {
      return { code: 0, stdout: `${url}\n`, stderr: "" };
    }
    return {
      code: 1,
      stdout: "",
      stderr: `unexpected gh call: ${args.join(" ")}`,
    };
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

/** Write one custom git profile into a temp profiles directory, and return the directory. */
function profilesWith(profile: Record<string, unknown>): string {
  const dir = tempDir("landing-profiles");
  writeText(join(dir, `${String(profile.name)}.json`), JSON.stringify(profile));
  return dir;
}

/** A handoff profile whose push policy names no push command. */
const NO_PUSH_PROFILE = {
  name: "handoff-nopush",
  merge: "--no-ff",
  push: "never",
  phases: { "finalize-effort": { branch: "effort/{effort}" } },
  agents: {},
};

/** Drive the registered tool with the given context. */
async function land(
  args: Record<string, unknown>,
  ctx: Record<string, unknown>,
): Promise<{ text: string; details: Record<string, any> }> {
  const tools = createTools() as unknown as Record<
    string,
    { execute: Function }
  >;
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
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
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
    // One landing runs the gh readiness check once, not once per layer.
    expect(
      exec.calls.filter(
        (call) => call.command === "gh" && call.args[0] === "--version",
      ),
    ).toHaveLength(1);
    expect(
      exec.calls.filter(
        (call) => call.command === "gh" && call.args[0] === "auth",
      ),
    ).toHaveLength(1);
    const prCall = exec.calls.find(
      (call) => call.command === "gh" && call.args[0] === "pr",
    );
    expect(prCall).toBeDefined();
    expect(prCall!.args).toEqual(
      expect.arrayContaining([
        "pr",
        "create",
        "--base",
        "main",
        "--head",
        "effort/demo",
      ]),
    );
    expect(prCall!.args[prCall!.args.indexOf("--title") + 1]).toBe(
      "Demo effort",
    );
    expect(prCall!.args[prCall!.args.indexOf("--body") + 1]).toContain(
      "First ticket",
    );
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
      expect(
        call[0] === "branch" && (call[1] === "-d" || call[1] === "-D"),
      ).toBe(false);
    }
    // The only git operation is the push: approval and merge stay the
    // operator's acts.
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });
});

// ─── Criterion 2: every other case ends at the printed instruction ──────────

describe("provider detection and the push-policy gate", () => {
  test("the host comes from the normalised origin and only exactly github.com is recognised", () => {
    expect(remoteHost("https://github.com/acme/demo.git")).toBe("github.com");
    expect(remoteHost("git@github.com:acme/demo.git")).toBe("github.com");
    expect(remoteHost("ssh://git@GitHub.com:22/acme/demo.git")).toBe(
      "github.com",
    );
    expect(detectProvider("https://github.com/acme/demo.git")).toBe("github");
    expect(detectProvider("git@github.com:acme/demo.git")).toBe("github");
    // Another host, a self-hosted instance, and a look-alike host are all
    // unrecognised: the host must be exactly github.com.
    expect(detectProvider("https://codeberg.org/acme/demo.git")).toBeNull();
    expect(
      detectProvider("ssh://git@github.example.com:22/acme/demo.git"),
    ).toBeNull();
    expect(
      detectProvider("https://github.com.example.com/acme/demo.git"),
    ).toBeNull();
    expect(detectProvider(null)).toBeNull();
    expect(remoteHost(null)).toBeNull();
  });

  test("only a push policy that names a push command passes the gate", () => {
    expect(pushNamesCommand("always")).toBe(true);
    expect(pushNamesCommand("never")).toBe(false);
    expect(pushNamesCommand(null)).toBe(false);
  });

  test("the printed instruction is today's pull-request instruction with both names filled in", () => {
    expect(pullRequestInstruction("effort/demo", "main")).toBe(
      "Open a pull request from `effort/demo` into `main`: the effort's tickets are landed, reviewed, and archived.",
    );
  });
});

describe("every fallback ends at the printed instruction", () => {
  const INSTRUCTION = pullRequestInstruction("effort/demo", "main");

  test("an unrecognised host ends at the instruction and calls no gh", async () => {
    const repo = landingRepo({
      settings: { git: { trunkMerge: "handoff" } },
      origin: "https://codeberg.org/acme/demo.git",
    });
    const exec = fakeExec(ghOpens());
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details).toMatchObject({
      opened: false,
      url: null,
      provider: null,
      merged: false,
      deleted: false,
    });
    expect(result.details.reason).toContain("codeberg.org");
    expect(exec.calls).toEqual([]);
    // Today's handoff still pushes when the push policy names a command.
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });

  test("a missing gh ends at the instruction", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec((command, args) => {
      if (command === "gh" && args[0] === "--version") return "throw";
      return ghOpens()(command, args);
    });
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details.opened).toBe(false);
    expect(result.details.reason).toContain("not installed");
    expect(
      exec.calls.filter(
        (call) => call.command === "gh" && call.args[0] === "--version",
      ),
    ).toHaveLength(1);
    expect(
      exec.calls.some((call) => call.command === "gh" && call.args[0] === "pr"),
    ).toBe(false);
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });

  test("an unauthenticated gh ends at the instruction", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec((command, args) => {
      if (command === "gh" && args[0] === "--version") {
        return { code: 0, stdout: "gh version 2.106.1\n", stderr: "" };
      }
      if (command === "gh" && args[0] === "auth") {
        return {
          code: 1,
          stdout: "",
          stderr: "You are not logged into any GitHub hosts.\n",
        };
      }
      return ghOpens()(command, args);
    });
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details.opened).toBe(false);
    expect(result.details.reason).toContain("not authenticated");
    expect(
      exec.calls.some((call) => call.command === "gh" && call.args[0] === "pr"),
    ).toBe(false);
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });

  test("a failed gh pr create call ends at the instruction", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec((command, args) => {
      if (command === "gh" && args[0] === "pr") {
        return {
          code: 1,
          stdout: "",
          stderr: "GraphQL: Resource not accessible by integration\n",
        };
      }
      return ghOpens()(command, args);
    });
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details.opened).toBe(false);
    expect(result.details.reason).toContain("gh pr create failed");
    expect(gitRun.calls).toEqual([["push", "origin", "effort/demo"]]);
  });

  test("a gh pr create call that throws ends at the instruction", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "handoff" } } });
    const exec = fakeExec((command, args) => {
      if (command === "gh" && args[0] === "pr") return "throw";
      return ghOpens()(command, args);
    });
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details.opened).toBe(false);
    expect(result.details.reason).toContain("gh pr create could not run");
  });

  test("a push policy that names no push command ends at the instruction with no push and no gh", async () => {
    const profilesDir = profilesWith(NO_PUSH_PROFILE);
    const repo = landingRepo({
      settings: { git: { profile: "handoff-nopush", trunkMerge: "handoff" } },
    });
    const exec = fakeExec(ghOpens());
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec, profilesDir },
    );

    expect(result.text).toContain(INSTRUCTION);
    expect(result.details.opened).toBe(false);
    expect(result.details.reason).toContain("no push command");
    expect(gitRun.calls).toEqual([]);
    expect(exec.calls).toEqual([]);
  });
});

// ─── Criterion 3: local mode is untouched ────────────────────────────────────

describe("local mode behaves exactly as today", () => {
  test("the tool opens nothing, touches no branch, and leaves the local landing to the phase", async () => {
    const repo = landingRepo({ settings: { git: { trunkMerge: "local" } } });
    const exec = fakeExec(ghOpens());
    const gitRun = fakeGit();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec },
    );

    expect(result.details).toMatchObject({
      effort: "demo",
      mode: "local",
      opened: false,
      url: null,
      instruction: null,
      merged: false,
      deleted: false,
    });
    expect(result.text).toMatch(/local/i);
    expect(result.text).not.toContain("Open a pull request");
    expect(gitRun.calls).toEqual([]);
    expect(exec.calls).toEqual([]);
  });
});

// ─── Criterion 5: the phase discloses the tool and the skill calls it ────────

describe("the finalize-effort phase discloses the landing tool and calls it", () => {
  test("tw_land_effort is disclosed by finalize-effort and sits behind the opener", () => {
    const entry = SKILL_REGISTRY.find(
      (skill) => skill.name === "finalize-effort",
    )!;
    expect(entry.toolset).toContain("tw_land_effort");
    const tools = createTools() as unknown as Record<
      string,
      { activeByDefault?: boolean }
    >;
    expect(tools.tw_land_effort).toBeDefined();
    // It is not declared in every state: only the open finalize-effort phase
    // discloses it, as the close's landing tool.
    expect(tools.tw_land_effort.activeByDefault ?? false).toBe(false);
  });

  test("the skill's landing step calls tw_land_effort", () => {
    const skill = readFileSync(
      join(
        process.cwd(),
        "skills",
        "engineering",
        "finalize-effort",
        "SKILL.md",
      ),
      "utf-8",
    );
    expect(skill).toContain("tw_land_effort");
    const landing = skill.slice(skill.indexOf("## Land the effort branch"));
    expect(landing).toContain("tw_land_effort");
    // The call names the effort and nothing else: the brief already carries
    // the branch, the trunk, the merge mode, and the push policy.
    expect(landing).toMatch(/effort: "<effort-slug>"/);
  });
});

// ─── Criterion 6: approval and merge remain the operator's acts ──────────────

describe("approval and merge remain the operator's acts", () => {
  test("the landing tool reports no merge and no deletion in every mode", async () => {
    const handoff = landingRepo({
      settings: { git: { trunkMerge: "handoff" } },
    });
    const opened = await land(
      { effort: "demo" },
      {
        directory: handoff,
        git: fakeGit().git,
        exec: fakeExec(ghOpens()).exec,
      },
    );
    expect(opened.details).toMatchObject({ merged: false, deleted: false });

    const fallbackRepo = landingRepo({
      settings: { git: { trunkMerge: "handoff" } },
      origin: "https://codeberg.org/acme/demo.git",
    });
    const fallback = await land(
      { effort: "demo" },
      {
        directory: fallbackRepo,
        git: fakeGit().git,
        exec: fakeExec(ghOpens()).exec,
      },
    );
    expect(fallback.details).toMatchObject({ merged: false, deleted: false });

    const localRepo = landingRepo({
      settings: { git: { trunkMerge: "local" } },
    });
    const local = await land(
      { effort: "demo" },
      {
        directory: localRepo,
        git: fakeGit().git,
        exec: fakeExec(ghOpens()).exec,
      },
    );
    expect(local.details).toMatchObject({ merged: false, deleted: false });
  });

  test("the skill states that approval and merge stay the operator's in handoff", () => {
    const skill = readFileSync(
      join(
        process.cwd(),
        "skills",
        "engineering",
        "finalize-effort",
        "SKILL.md",
      ),
      "utf-8",
    );
    const landing = skill.slice(skill.indexOf("## Land the effort branch"));
    expect(landing).toMatch(/approval and\s+merge stay the operator's/i);
    expect(landing).toMatch(/never merge and never delete/i);
  });
});
