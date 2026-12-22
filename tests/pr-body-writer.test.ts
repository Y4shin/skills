/**
 * The pull-request body writer: the `loop-pr-writer` preset and its composer,
 * and the `tw_land_effort` landing that dispatches it with the `pr` skill
 * attached, writes `pr-body.md` under the archived effort's `.work/`, reuses a
 * written file on rerun, and falls back to the short composed body when the
 * dispatch fails.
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
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  renderAgentFile,
  LOOP_AGENTS,
} from "../src/agents/loop-agent-sources.js";
import { parse } from "../src/core/frontmatter.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  envelopeSchema,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import {
  PR_TITLE_FILE_NAME,
  renderPullRequestBody,
  renderPullRequestTitle,
} from "../src/loop/provider.js";
import {
  PR_WRITER_FIELDS_SCHEMA,
  prWriterRequest,
  tddRequest,
} from "../src/loop/steps.js";
import { createTools } from "../src/pi.js";

const CANONICAL_SENTENCE =
  "If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.";

function readAgent(name: string): string {
  return readFileSync(join(process.cwd(), "agents", `${name}.md`), "utf-8");
}

// ─── Criterion 1: the preset, its schema, and the pr skill ──────────────────

describe("the loop-pr-writer preset", () => {
  const content = readAgent("loop-pr-writer");
  const doc = parse(content);

  test("declares structured output matching its title-and-body schema", () => {
    const raw = doc.data.outputSchema;
    expect(typeof raw).toBe("string");
    expect(JSON.parse(String(raw))).toEqual(
      envelopeSchema(PR_WRITER_FIELDS_SCHEMA),
    );
  });

  test("holds no tw_* tool, runs fresh, and carries the canonical ladder sentence", () => {
    expect(doc.data.name).toBe("loop-pr-writer");
    expect(doc.data.defaultContext).toBe("fresh");
    expect(doc.data.inheritProjectContext).toBe(true);
    expect(String(doc.data.description ?? "").length).toBeGreaterThan(10);
    const tools = String(doc.data.tools ?? "")
      .split(",")
      .map((tool) => tool.trim())
      .filter((tool) => tool !== "");
    expect(tools.filter((tool) => tool.startsWith("tw_"))).toEqual([]);
    expect(content).toContain(CANONICAL_SENTENCE);
  });

  test("is exactly what the one schema source renders for its step", () => {
    expect(renderAgentFile(content)).toBe(content);
  });

  test("is registered in the loop agent registry", () => {
    expect(LOOP_AGENTS.map((agent) => agent.name)).toContain("loop-pr-writer");
  });
});

describe("the pr-body request composer", () => {
  test("dispatches loop-pr-writer with the pr skill attached and the title-and-body schema", () => {
    const composed = prWriterRequest({
      effort: "demo",
      pointers: {
        changesets: "pkg-one patch: added a thing",
        diff: "docs/tasks/archive/demo/.work/pr-diff.patch",
      },
    });
    expect(composed.step).toBe("pr-body");
    expect(composed.agent).toBe("loop-pr-writer");
    expect(composed.skill).toBe("pr");
    expect(composed.schema).toEqual(envelopeSchema(PR_WRITER_FIELDS_SCHEMA));
    expect(composed.task).toContain("changesets: pkg-one patch: added a thing");
    expect(composed.task).toContain(
      "diff: docs/tasks/archive/demo/.work/pr-diff.patch",
    );
  });

  test("the other step composers carry no skill", () => {
    const composed = tddRequest({ effort: "demo", ticket: "one" });
    expect(composed.skill).toBeUndefined();
    expect("skill" in composed).toBe(false);
  });
});

// ─── The landing fixtures ────────────────────────────────────────────────────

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

/** The diff the git seam reports for the effort branch against the trunk. */
const EFFORT_DIFF = [
  "diff --git a/src/widget.ts b/src/widget.ts",
  "--- a/src/widget.ts",
  "+++ b/src/widget.ts",
  "@@ -0,0 +1 @@",
  "+export const widget = true;",
  "",
].join("\n");

interface RepoOptions {
  settings?: Record<string, unknown>;
  origin?: string;
}

/**
 * A scratch repository holding one archived effort with a map and a landed
 * ticket, a origin remote, and a written changeset entry.
 */
function landingRepo(options: RepoOptions = {}): string {
  const repo = tempDir("pr-writer-repo");
  const settings = options.settings ?? { git: { trunkMerge: "handoff" } };
  writeText(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({ taskWorkflow: settings }),
  );
  writeText(
    join(repo, ".git", "config"),
    `[remote "origin"]\n\turl = ${options.origin ?? "https://github.com/acme/demo.git"}\n`,
  );
  writeText(
    join(repo, "package.json"),
    `${JSON.stringify({ name: "@scope/demo", version: "1.0.0" }, null, 2)}\n`,
  );
  writeText(
    join(repo, ".changeset", "config.json"),
    `${JSON.stringify({ changelog: false, commit: false, access: "restricted", baseBranch: "main" }, null, 2)}\n`,
  );
  writeText(
    join(repo, ".changeset", "widget-toggle.md"),
    '---\n"@scope/demo": minor\n---\n\nAdded the widget toggle.\n',
  );
  const base = join(repo, "docs", "tasks", "archive", "demo");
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

interface SentRequest {
  requestId: string;
  nodeId: string;
  agent: string;
  task: string;
  skill?: unknown;
  result: { kind: string; schema: Record<string, unknown> };
}

interface StubBus extends DelegationEventBus {
  requests: SentRequest[];
}

/** An event bus that records every delegation request and answers through `answer`. */
function stubBus(answer?: (request: SentRequest) => unknown): StubBus {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const bus: StubBus = {
    requests: [],
    on(event: string, handler: (data: unknown) => void): () => void {
      const set = handlers.get(event) ?? new Set<(data: unknown) => void>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      if (event === DELEGATION_REQUEST_EVENT) {
        const request = data as SentRequest;
        bus.requests.push(request);
        const value = answer?.(request);
        if (value !== undefined) {
          for (const handler of [
            ...(handlers.get(DELEGATION_RESPONSE_EVENT) ?? []),
          ]) {
            handler({
              requestId: request.requestId,
              nodeId: request.nodeId,
              status: "completed",
              result: { kind: "structured", value },
            });
          }
        }
      }
      for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
    },
  };
  return bus;
}

interface ExecCall {
  command: string;
  args: string[];
}

/** An exec seam over a healthy gh that opens a pull request, recording every call. */
function ghExec(url = "https://github.com/acme/demo/pull/7"): {
  exec: (
    command: string,
    args: string[],
    options?: { cwd?: string },
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
  calls: ExecCall[];
} {
  const calls: ExecCall[] = [];
  const exec = async (command: string, args: string[]) => {
    calls.push({ command, args: [...args] });
    if (command !== "gh")
      return {
        code: 127,
        stdout: "",
        stderr: `unexpected command: ${command}`,
      };
    if (args[0] === "--version")
      return { code: 0, stdout: "gh version 2.106.1\n", stderr: "" };
    if (args[0] === "auth")
      return { code: 0, stdout: "", stderr: "Logged in\n" };
    if (args[0] === "pr" && args[1] === "create")
      return { code: 0, stdout: `${url}\n`, stderr: "" };
    return {
      code: 1,
      stdout: "",
      stderr: `unexpected gh call: ${args.join(" ")}`,
    };
  };
  return { exec, calls };
}

/** A git seam that answers the diff and records every argument list. */
function gitSeam(diff = EFFORT_DIFF): {
  git: (args: string[]) => Promise<string>;
  calls: string[][];
} {
  const calls: string[][] = [];
  const git = async (args: string[]): Promise<string> => {
    calls.push([...args]);
    if (args[0] === "diff") return diff;
    return "";
  };
  return { git, calls };
}

/** Drive the registered landing tool with the given context. */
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

/** The `gh pr create` call's argument following a flag, or undefined. */
function flagValue(calls: ExecCall[], flag: string): string | undefined {
  const pr = calls.find(
    (call) => call.command === "gh" && call.args[0] === "pr",
  );
  if (pr === undefined) return undefined;
  const at = pr.args.indexOf(flag);
  return at === -1 ? undefined : pr.args[at + 1];
}

let previousAgentDir: string | undefined;

beforeAll(() => {
  previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir("pr-writer-agent");
});

afterAll(() => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

// ─── Criterion 2: the request carries the diff and the changeset entries ────

describe("the body writer's request", () => {
  test("carries the effort branch's diff against the trunk and the changeset entries", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bus = stubBus(() => ({
      status: "ok",
      fields: {
        title: "Add the widget toggle",
        body: "## Summary\n\nThe widget toggles.",
      },
    }));
    const gitRun = gitSeam();
    const exec = ghExec();

    await land(
      { effort: "demo" },
      { directory: repo, git: gitRun.git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toHaveLength(1);
    const request = bus.requests[0];
    expect(request.agent).toBe("loop-pr-writer");
    expect(request.skill).toBe("pr");
    expect(request.nodeId).toBe("pr-body");
    expect(request.result.schema).toEqual(
      envelopeSchema(PR_WRITER_FIELDS_SCHEMA),
    );

    // The diff is the effort branch's diff against the trunk, read through
    // the git seam, and the request points at the file that carries it.
    expect(gitRun.calls).toContainEqual(["diff", "main...effort/demo"]);
    const diffPath = join(
      repo,
      "docs",
      "tasks",
      "archive",
      "demo",
      ".work",
      "pr-diff.patch",
    );
    expect(readFileSync(diffPath, "utf-8")).toBe(EFFORT_DIFF);
    expect(request.task).toContain("effort: demo");
    expect(request.task).toContain(
      "diff: docs/tasks/archive/demo/.work/pr-diff.patch",
    );

    // The changeset entries are the ones the close wrote under `.changeset/`.
    expect(request.task).toContain(
      "changesets: @scope/demo minor: Added the widget toggle.",
    );
  });
});

// ─── The body and title file helpers ─────────────────────────────────────────

describe("the body and title file renderers", () => {
  test("the body file holds the trimmed body plus a trailing newline, with no title heading", () => {
    expect(
      renderPullRequestBody("\n## Summary\n\nThe widget toggles.\n\n"),
    ).toBe("## Summary\n\nThe widget toggles.\n");
    expect(
      renderPullRequestBody("## Summary\n\nThe widget toggles."),
    ).not.toContain("# Add");
  });

  test("the title file holds the one-line title plus a trailing newline", () => {
    expect(renderPullRequestTitle("Add the widget toggle")).toBe(
      "Add the widget toggle\n",
    );
    expect(renderPullRequestTitle("  Add\nthe widget  ")).toBe(
      "Add the widget\n",
    );
    expect(PR_TITLE_FILE_NAME).toBe("pr-title.txt");
  });
});

// ─── Criterion 3: pr-body.md under the archived effort's .work/ ──────────────

describe("the written pull-request body file", () => {
  test("the landing writes pr-body.md under the archived effort's .work/ and passes the title and the file to gh pr create", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bus = stubBus(() => ({
      status: "ok",
      fields: {
        title: "Add the widget toggle",
        body: "## Summary\n\nThe widget toggles.\n",
      },
    }));
    const exec = ghExec();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    const workDir = join(repo, "docs", "tasks", "archive", "demo", ".work");
    const bodyPath = join(workDir, "pr-body.md");
    // The posted body file starts with the body alone: the title heading is
    // not repeated as the first line of the pull-request body.
    expect(readFileSync(bodyPath, "utf-8")).toBe(
      "## Summary\n\nThe widget toggles.\n",
    );
    expect(readFileSync(bodyPath, "utf-8").startsWith("## Summary")).toBe(true);
    expect(readFileSync(join(workDir, "pr-title.txt"), "utf-8")).toBe(
      "Add the widget toggle\n",
    );
    expect(flagValue(exec.calls, "--title")).toBe("Add the widget toggle");
    expect(flagValue(exec.calls, "--body-file")).toBe(
      "docs/tasks/archive/demo/.work/pr-body.md",
    );
    // The file wins over the inline body: gh is never given both.
    expect(flagValue(exec.calls, "--body")).toBeUndefined();
    expect(result.details).toMatchObject({
      opened: true,
      url: "https://github.com/acme/demo/pull/7",
    });
  });

  test("a whitespace-only writer body falls back to the short body and writes no file", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "Add the widget toggle", body: "  \n\t  " },
    }));
    const exec = ghExec();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(flagValue(exec.calls, "--title")).toBe("Demo effort");
    expect(flagValue(exec.calls, "--body-file")).toBeUndefined();
    expect(flagValue(exec.calls, "--body") ?? "").toContain("First ticket");
    const workDir = join(repo, "docs", "tasks", "archive", "demo", ".work");
    expect(existsSync(join(workDir, "pr-body.md"))).toBe(false);
    expect(existsSync(join(workDir, "pr-title.txt"))).toBe(false);
    expect(result.text).toContain("returned an empty body");
  });

  test("no body is dispatched or written when the landing opens no pull request", async () => {
    const localRepo = landingRepo({
      settings: { git: { trunkMerge: "local" } },
    });
    const localBus = stubBus(() => ({
      status: "ok",
      fields: { title: "T", body: "B" },
    }));
    const localGit = gitSeam();
    await land(
      { effort: "demo" },
      {
        directory: localRepo,
        git: localGit.git,
        exec: ghExec().exec,
        events: localBus,
      },
    );
    expect(localBus.requests).toEqual([]);
    expect(localGit.calls).toEqual([]);
    expect(
      existsSync(
        join(
          localRepo,
          "docs",
          "tasks",
          "archive",
          "demo",
          ".work",
          "pr-body.md",
        ),
      ),
    ).toBe(false);
    expect(
      existsSync(
        join(
          localRepo,
          "docs",
          "tasks",
          "archive",
          "demo",
          ".work",
          "pr-title.txt",
        ),
      ),
    ).toBe(false);

    const otherHost = landingRepo({
      settings: { git: { trunkMerge: "handoff" } },
      origin: "https://codeberg.org/acme/demo.git",
    });
    const otherBus = stubBus(() => ({
      status: "ok",
      fields: { title: "T", body: "B" },
    }));
    await land(
      { effort: "demo" },
      {
        directory: otherHost,
        git: gitSeam().git,
        exec: ghExec().exec,
        events: otherBus,
      },
    );
    expect(otherBus.requests).toEqual([]);
    expect(
      existsSync(
        join(
          otherHost,
          "docs",
          "tasks",
          "archive",
          "demo",
          ".work",
          "pr-body.md",
        ),
      ),
    ).toBe(false);
    expect(
      existsSync(
        join(
          otherHost,
          "docs",
          "tasks",
          "archive",
          "demo",
          ".work",
          "pr-title.txt",
        ),
      ),
    ).toBe(false);
  });
});

// ─── Criterion 4: a rerun reuses the written body file ──────────────────────

describe("a rerun", () => {
  const WRITTEN_BODY = "## Summary\n\nWritten on the first run.\n";
  const WRITTEN_TITLE = "First run title\n";

  test("reuses both the written body and title files without dispatching the body writer again", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const workDir = join(repo, "docs", "tasks", "archive", "demo", ".work");
    const bodyPath = join(workDir, "pr-body.md");
    const titlePath = join(workDir, "pr-title.txt");
    writeText(bodyPath, WRITTEN_BODY);
    writeText(titlePath, WRITTEN_TITLE);
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "Second title", body: "Second body" },
    }));
    const exec = ghExec();

    await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toEqual([]);
    expect(readFileSync(bodyPath, "utf-8")).toBe(WRITTEN_BODY);
    expect(readFileSync(titlePath, "utf-8")).toBe(WRITTEN_TITLE);
    expect(flagValue(exec.calls, "--title")).toBe("First run title");
    expect(flagValue(exec.calls, "--body-file")).toBe(
      "docs/tasks/archive/demo/.work/pr-body.md",
    );
  });

  test("a missing title file falls back to the effort title and still reuses the written body", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bodyPath = join(
      repo,
      "docs",
      "tasks",
      "archive",
      "demo",
      ".work",
      "pr-body.md",
    );
    writeText(bodyPath, "## Summary\n\nA hand-written body.\n");
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "T", body: "B" },
    }));
    const exec = ghExec();

    await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toEqual([]);
    expect(readFileSync(bodyPath, "utf-8")).toBe(
      "## Summary\n\nA hand-written body.\n",
    );
    expect(flagValue(exec.calls, "--title")).toBe("Demo effort");
    expect(flagValue(exec.calls, "--body-file")).toBe(
      "docs/tasks/archive/demo/.work/pr-body.md",
    );
  });

  test("an empty title file falls back to the effort title and still reuses the written body", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const workDir = join(repo, "docs", "tasks", "archive", "demo", ".work");
    const bodyPath = join(workDir, "pr-body.md");
    writeText(bodyPath, "## Summary\n\nA hand-written body.\n");
    writeText(join(workDir, "pr-title.txt"), "\n\n");
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "T", body: "B" },
    }));
    const exec = ghExec();

    await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toEqual([]);
    expect(readFileSync(bodyPath, "utf-8")).toBe(
      "## Summary\n\nA hand-written body.\n",
    );
    expect(flagValue(exec.calls, "--title")).toBe("Demo effort");
    expect(flagValue(exec.calls, "--body-file")).toBe(
      "docs/tasks/archive/demo/.work/pr-body.md",
    );
  });

  test("an empty written body file falls back to the short body instead of posting an empty body", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bodyPath = join(
      repo,
      "docs",
      "tasks",
      "archive",
      "demo",
      ".work",
      "pr-body.md",
    );
    writeText(bodyPath, "\n  \n");
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "T", body: "B" },
    }));
    const exec = ghExec();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toEqual([]);
    expect(flagValue(exec.calls, "--body-file")).toBeUndefined();
    expect(flagValue(exec.calls, "--body") ?? "").toContain("First ticket");
    expect(result.text).toContain("file is empty");
  });
});

// ─── Criterion 5: a failed dispatch falls back to the short body ────────────

describe("a failed body dispatch", () => {
  test("falls back to the short body made from the effort title and the landed ticket list", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bus = stubBus(() => ({
      status: "failed",
      fields: { reason: "the diff was unreadable" },
    }));
    const exec = ghExec();

    const result = await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec, events: bus },
    );

    expect(bus.requests).toHaveLength(1);
    expect(flagValue(exec.calls, "--title")).toBe("Demo effort");
    const body = flagValue(exec.calls, "--body") ?? "";
    expect(body).toContain("# Demo effort");
    expect(body).toContain("First ticket");
    expect(flagValue(exec.calls, "--body-file")).toBeUndefined();
    expect(
      existsSync(
        join(repo, "docs", "tasks", "archive", "demo", ".work", "pr-body.md"),
      ),
    ).toBe(false);
    expect(
      existsSync(
        join(repo, "docs", "tasks", "archive", "demo", ".work", "pr-title.txt"),
      ),
    ).toBe(false);
    expect(result.text).toContain("fell back to the short body");
  });

  test("a session with no delegation bus falls back to the short body", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const exec = ghExec();

    await land(
      { effort: "demo" },
      { directory: repo, git: gitSeam().git, exec: exec.exec },
    );

    expect(flagValue(exec.calls, "--title")).toBe("Demo effort");
    expect(flagValue(exec.calls, "--body") ?? "").toContain("First ticket");
    expect(flagValue(exec.calls, "--body-file")).toBeUndefined();
  });
});
