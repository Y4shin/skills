/**
 * The pull-request body writer: the `loop-pr-writer` preset and its composer,
 * and the `tw_land_effort` landing that dispatches it with the `pr` skill
 * attached, writes `pr-body.md` under the archived effort's `.work/`, reuses a
 * written file on rerun, and falls back to the short composed body when the
 * dispatch fails.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { renderAgentFile, LOOP_AGENTS } from "../src/agents/loop-agent-sources.js";
import { parse } from "../src/core/frontmatter.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  envelopeSchema,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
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
    expect(JSON.parse(String(raw))).toEqual(envelopeSchema(PR_WRITER_FIELDS_SCHEMA));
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
    expect(composed.task).toContain("diff: docs/tasks/archive/demo/.work/pr-diff.patch");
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

/**
 * A scratch repository holding one archived effort with a map and a landed
 * ticket, a github.com origin, and a written changeset entry.
 */
function landingRepo(settings: Record<string, unknown> = { git: { trunkMerge: "handoff" } }): string {
  const repo = tempDir("pr-writer-repo");
  writeText(join(repo, ".pi", "settings.json"), JSON.stringify({ taskWorkflow: settings }));
  writeText(
    join(repo, ".git", "config"),
    '[remote "origin"]\n\turl = https://github.com/acme/demo.git\n',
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
  writeText(join(base, "map.md"), "---\ntype: map\ntitle: Demo effort\nstatus: deprecated\n---\n");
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
          for (const handler of [...(handlers.get(DELEGATION_RESPONSE_EVENT) ?? [])]) {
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
  exec: (command: string, args: string[], options?: { cwd?: string }) => Promise<{ code: number; stdout: string; stderr: string }>;
  calls: ExecCall[];
} {
  const calls: ExecCall[] = [];
  const exec = async (command: string, args: string[]) => {
    calls.push({ command, args: [...args] });
    if (command !== "gh") return { code: 127, stdout: "", stderr: `unexpected command: ${command}` };
    if (args[0] === "--version") return { code: 0, stdout: "gh version 2.106.1\n", stderr: "" };
    if (args[0] === "auth") return { code: 0, stdout: "", stderr: "Logged in\n" };
    if (args[0] === "pr" && args[1] === "create") return { code: 0, stdout: `${url}\n`, stderr: "" };
    return { code: 1, stdout: "", stderr: `unexpected gh call: ${args.join(" ")}` };
  };
  return { exec, calls };
}

/** A git seam that answers the diff and records every argument list. */
function gitSeam(diff = EFFORT_DIFF): { git: (args: string[]) => Promise<string>; calls: string[][] } {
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
  const tools = createTools() as unknown as Record<string, { execute: Function }>;
  return (await tools.tw_land_effort.execute(args, ctx)) as {
    text: string;
    details: Record<string, any>;
  };
}

/** The `gh pr create` call's argument following a flag, or undefined. */
function flagValue(calls: ExecCall[], flag: string): string | undefined {
  const pr = calls.find((call) => call.command === "gh" && call.args[0] === "pr");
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
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ─── Criterion 2: the request carries the diff and the changeset entries ────

describe("the body writer's request", () => {
  test("carries the effort branch's diff against the trunk and the changeset entries", async () => {
    resetDelegationNodeIds();
    const repo = landingRepo();
    const bus = stubBus(() => ({
      status: "ok",
      fields: { title: "Add the widget toggle", body: "## Summary\n\nThe widget toggles." },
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
    expect(request.result.schema).toEqual(envelopeSchema(PR_WRITER_FIELDS_SCHEMA));

    // The diff is the effort branch's diff against the trunk, read through
    // the git seam, and the request points at the file that carries it.
    expect(gitRun.calls).toContainEqual(["diff", "main...effort/demo"]);
    const diffPath = join(repo, "docs", "tasks", "archive", "demo", ".work", "pr-diff.patch");
    expect(readFileSync(diffPath, "utf-8")).toBe(EFFORT_DIFF);
    expect(request.task).toContain("effort: demo");
    expect(request.task).toContain("diff: docs/tasks/archive/demo/.work/pr-diff.patch");

    // The changeset entries are the ones the close wrote under `.changeset/`.
    expect(request.task).toContain("changesets: @scope/demo minor: Added the widget toggle.");
  });
});
