/**
 * `/effort-loop`'s hand-back and operator stop: when the loop accepts an
 * effort for archival it activates the close tools, records a timeline entry,
 * and sends a triggered summary in a live session; in print mode the summary
 * is the command's output and no turn starts. An operator stop cancels the
 * in-flight delegation at the next step boundary and reports, leaving the tree
 * re-derivable.
 *
 * Every fixture is a schema-5 effort tree in a scratch git repository. The
 * delegation peer is replaced by a stub event bus, and the session's own
 * seams (active tool set, message sender, timeline entry appender, live flag,
 * stop signal) are injected through the command deps.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { createLoopCommandHandler, registerLoopCommand, runLoopCommand } from "../src/loop/command.js";
import {
  DELEGATION_CANCEL_EVENT,
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";

// ─── Scratch repositories ────────────────────────────────────────────────────

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function read(path: string): string {
  return readFileSync(path, "utf-8");
}

function runGit(cwd: string, args: string[]): string {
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

function gitRunner(cwd: string) {
  return async (args: string[]): Promise<string> => runGit(cwd, args);
}

interface TicketSeed {
  slug: string;
  workflow_state?: string;
}

/** A scratch git repository holding one schema-5 effort. */
function makeRepo(tickets: TicketSeed[] = [{ slug: "one", workflow_state: "done" }]): string {
  const repo = tempDir("loop-handback-repo");
  write(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({ taskWorkflow: { git: { profile: "default" } } }),
  );
  write(join(repo, "docs", "tasks", "state.yaml"), "schema_version: 5\nmap: demo\ntask: null\n");
  const dir = join(repo, "docs", "tasks", "demo");
  write(join(dir, "map.md"), "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n");
  write(join(dir, "spec.md"), "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n");
  write(
    join(dir, "architecture.md"),
    "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n\n# Architecture\n\n## Layout\n\nThe shape.\n",
  );
  for (const ticket of tickets) {
    write(
      join(dir, "tickets", ticket.slug, "ticket.md"),
      `---\ntype: ticket\nsubtype: feature\ntitle: Ticket ${ticket.slug}\nstatus: stable\n` +
        `workflow_state: ${ticket.workflow_state ?? "ready"}\nblocked_by: []\nsize: m\n---\n\n` +
        "## What to build\n\nOne change.\n\n## Acceptance criteria\n\n- [ ] The one change works.\n",
    );
  }
  write(
    join(repo, "package.json"),
    JSON.stringify({ name: "fixture", version: "1.0.0", scripts: { test: "node ci.js" } }),
  );
  write(join(repo, "README.md"), "# fixture\n");
  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "loop@example.com"]);
  runGit(repo, ["config", "user.name", "Loop Test"]);
  runGit(repo, ["checkout", "-q", "-b", "effort/demo"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "fixture"]);
  const origin = tempDir("loop-handback-origin");
  runGit(origin, ["init", "--bare", "-q"]);
  runGit(repo, ["remote", "add", "origin", origin]);
  runGit(repo, ["push", "-q", "origin", "effort/demo"]);
  return repo;
}

function isolatedSettings(repo: string) {
  return { globalSettingsPath: join(repo, ".missing-global-settings.json") };
}

// ─── Stubbed delegation peer ─────────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
  cancels: Array<Record<string, unknown>>;
}

function ticketOf(request: DelegationRequest): string {
  return /^ticket: (.+)$/m.exec(request.task)?.[1]?.trim() ?? "";
}

function stubBus(responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>): StubBus {
  const handlers = new Map<string, Set<BusHandler>>();
  const requests: DelegationRequest[] = [];
  const cancels: Array<Record<string, unknown>> = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    cancels,
    on(event: string, handler: BusHandler): () => void {
      const set = handlers.get(event) ?? new Set<BusHandler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      if (event === DELEGATION_CANCEL_EVENT) {
        cancels.push(data as Record<string, unknown>);
        deliver(event, data);
        return;
      }
      if (event !== DELEGATION_REQUEST_EVENT) {
        deliver(event, data);
        return;
      }
      const request = data as DelegationRequest;
      requests.push(request);
      void Promise.resolve(responder(request)).then((answer) => {
        const base = {
          requestId: request.requestId,
          ownerRunId: request.ownerRunId,
          nodeId: request.nodeId,
        };
        const response =
          "transport" in answer
            ? { ...base, ...answer.transport }
            : { ...base, status: "completed", result: { kind: "structured", value: answer.value } };
        queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
      });
    },
  };
}

/** The effort-pass and review-loop answers that carry a done-ticket effort to accepted. */
function acceptedResponder(request: DelegationRequest): FakeAnswer {
  switch (request.agent) {
    case "loop-advisory-reviewer":
      return structured({ findings: [] });
    case "loop-architecture-reconciler":
      return structured({ sections: [] });
    case "loop-coherence-refactorer":
      return structured({ verdict: "refactored" });
    case "loop-test-runner":
      return structured({ verdict: "green" });
    case "loop-effort-reviewer":
      return structured({
        findings: [],
        effort_claim: { verdict: "holds", evidence: "The map and the code agree." },
      });
    case "loop-triage":
      return structured({ ticket_proposals: [], dispositions: [] });
    default:
      return { transport: { status: "failed", error: `unexpected agent ${request.agent}` } };
  }
}

/** A responder that walks one ready ticket through its chain and close-out, then accepts. */
function workedTicketResponder(repo: string) {
  const arrive = acceptedResponder;
  return (request: DelegationRequest): FakeAnswer => {
    switch (request.agent) {
      case "loop-tdd-worker": {
        const ticket = ticketOf(request);
        write(join(repo, `ticket-${ticket}.txt`), `${ticket}\n`);
        runGit(repo, ["add", "-A"]);
        runGit(repo, ["commit", "-q", "-m", `wip: ${ticket}`]);
        return structured({
          changed_paths: [`ticket-${ticket}.txt`],
          test_files: [`tests/${ticket}.test.ts`],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      case "loop-slice-verifier":
        return structured({ verdict: "pass", findings: [] });
      case "loop-deviation-reporter":
        return structured({ divergences: [], out_of_scope: false, api_surface_changed: false });
      case "loop-land-worker": {
        const ticket = ticketOf(request);
        const branch = `ticket/${ticket}`;
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--no-ff", branch, "-m", `ticket(${ticket}): landed`]);
        runGit(repo, ["branch", "-d", branch]);
        return structured({ merged: true, branch_deleted: true });
      }
      case "loop-harvest-worker":
        return structured({
          documentation_updates: [],
          ticket_note: `Closed out ${ticketOf(request)}.`,
        });
      default:
        return arrive(request);
    }
  };
}

function commandRun() {
  return async () => ({ code: 0, stdout: "", stderr: "" });
}

// ─── Criterion 1: the close tools are activated without dropping the rest ────

describe("the hand-back close tools", () => {
  test("activates the close tools after the loop accepts and keeps the rest of the active set", async () => {
    const repo = makeRepo();
    const bus = stubBus(acceptedResponder);
    const active = ["read", "bash", "tw_open", "tw_write_changesets"];
    let setCalls = 0;
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandRun(),
      hasUI: true,
      getActiveTools: () => [...active],
      setActiveTools: (names) => {
        setCalls += 1;
        active.splice(0, active.length, ...names);
      },
      appendEntry: () => {},
      sendMessage: () => {},
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(setCalls).toBe(1);
    expect(active).toEqual(
      expect.arrayContaining([
        "read",
        "bash",
        "tw_open",
        "tw_write_changesets",
        "tw_archive_effort",
        "tw_release_plan",
        "tw_release_apply",
      ]),
    );
    expect(new Set(active).size).toBe(active.length);
    // What was already active is still there.
    for (const tool of ["read", "bash", "tw_open"]) expect(active).toContain(tool);
  });
});

// ─── Criterion 2: a live session gets a timeline entry and a triggered summary ──

describe("the live-session hand-back", () => {
  test("appends a timeline entry and sends a triggered summary naming state, what ran, what was created, and what needs the operator", async () => {
    const repo = makeRepo([{ slug: "one", workflow_state: "ready" }]);
    const bus = stubBus(workedTicketResponder(repo));
    const entries: Array<{ customType: string; data: Record<string, unknown> }> = [];
    const messages: Array<{
      message: { customType?: string; content?: string; display?: boolean };
      options?: { triggerTurn?: boolean };
    }> = [];
    const active = ["read", "bash"];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandRun(),
      hasUI: true,
      getActiveTools: () => [...active],
      setActiveTools: (names) => active.splice(0, active.length, ...names),
      appendEntry: (customType, data) => {
        entries.push({ customType, data: data as Record<string, unknown> });
      },
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.worked).toEqual(["one"]);

    expect(entries).toHaveLength(1);
    expect(entries[0]!.customType).toBe("task-workflow.effort-loop");
    const entry = entries[0]!.data;
    expect(entry.effort).toBe("demo");
    expect(entry.state).toBe("accepted-for-archival");
    expect(entry.worked).toEqual(["one"]);
    expect(Array.isArray(entry.created)).toBe(true);
    expect(entry.created).toEqual([]);
    expect(Array.isArray(entry.ran)).toBe(true);
    expect((entry.ran as string[]).join(" ")).toContain("worked");
    expect(String(entry.needsOperator)).toContain("changesets");
    expect(String(entry.needsOperator)).toContain("archive");
    expect(String(entry.needsOperator)).toContain("land");

    expect(messages).toHaveLength(1);
    expect(messages[0]!.options?.triggerTurn).toBe(true);
    expect(messages[0]!.message.customType).toBe("task-workflow.effort-loop-summary");
    expect(messages[0]!.message.display).toBe(true);
    const summary = messages[0]!.message.content ?? "";
    expect(summary).toContain("accepted-for-archival");
    expect(summary).toContain("ran:");
    expect(summary).toContain("one");
    expect(summary).toContain("created:");
    expect(summary).toContain("needs the operator:");
    expect(summary).toContain("changesets");
    expect(summary).toContain("archive");
    expect(summary).toContain("land");
  });
});

// ─── Criterion 3: print mode returns the summary and triggers no turn ────────

describe("the print-mode hand-back", () => {
  test("returns the summary as the command's output, activates nothing, and triggers no turn", async () => {
    const repo = makeRepo();
    const bus = stubBus(acceptedResponder);
    let setCalls = 0;
    const entries: unknown[] = [];
    const messages: unknown[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandRun(),
      hasUI: false,
      getActiveTools: () => ["read"],
      setActiveTools: () => {
        setCalls += 1;
      },
      appendEntry: (_customType, data) => entries.push(data),
      sendMessage: (message) => {
        messages.push(message);
      },
    });

    const report = await handler("demo", { hasUI: false });

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.summary).toContain("accepted-for-archival");
    expect(report.summary).toContain("ran:");
    expect(report.summary).toContain("created:");
    expect(report.summary).toContain("needs the operator:");
    expect(report.summary).toContain("changesets");
    expect(report.summary).toContain("archive");
    expect(report.summary).toContain("land");
    expect(report.text).toContain(report.summary);
    expect(setCalls).toBe(0);
    expect(entries).toHaveLength(0);
    expect(messages).toHaveLength(0);
  });
});

// ─── Criterion 4: an operator stop cancels the in-flight delegation ──────────

describe("the operator stop", () => {
  test("cancels the in-flight delegation at the next step boundary, reports the stop, and leaves the tree re-derivable", async () => {
    const repo = makeRepo([{ slug: "one", workflow_state: "ready" }]);
    const controller = new AbortController();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        controller.abort();
        return structured({ changed_paths: [], test_files: [], uncertainty_stop: false, planning_work: "" });
      }
      return acceptedResponder(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandRun(),
      hasUI: false,
      stop: controller.signal,
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.stopped).toBe(true);
    expect(report.refusal ?? "").toContain("stop");
    // Only the in-flight step was dispatched; no later step started after the stop.
    expect(bus.requests.map((request) => request.agent)).toEqual(["loop-tdd-worker"]);
    expect(bus.cancels).toHaveLength(1);
    expect(bus.cancels[0]).toMatchObject({ nodeId: "tdd.one" });
    expect(typeof bus.cancels[0]!.requestId).toBe("string");

    // The tree stays derivable: the ticket is still open and eligible, and no
    // partial review artifact was written.
    const derived = runLoopCommand({ cwd: repo, settingsDeps: isolatedSettings(repo) }, "demo");
    expect(derived.state).toBe("open-tickets");
    expect(derived.eligible).toBe("one");
    expect(derived.preflightHolds).toEqual([]);
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(false);
  });
});

// ─── Criterion 2, created work: the summary names the tickets the loop made ──

describe("the hand-back after a review loopback", () => {
  test("names the tickets the loop created and worked in the entry and summary", async () => {
    const repo = makeRepo([]);
    let reviewRound = 0;
    let triageRound = 0;
    const major = {
      finding: "The gate accepts a broken tree",
      severity: "major",
      evidence: "src/gate.ts:12",
    };
    const nitpick = {
      finding: "Wording could be shorter",
      severity: "nitpick",
      evidence: "README.md:2",
    };
    const worked = workedTicketResponder(repo);
    const bus = stubBus((request) => {
      if (request.agent === "loop-effort-reviewer") {
        reviewRound += 1;
        return reviewRound === 1
          ? structured({
              findings: [major, nitpick],
              effort_claim: { verdict: "holds", evidence: "The map and the code agree." },
            })
          : structured({
              findings: [],
              effort_claim: { verdict: "holds", evidence: "The map and the code agree." },
            });
      }
      if (request.agent === "loop-triage") {
        triageRound += 1;
        return triageRound === 1
          ? structured({
              ticket_proposals: [
                {
                  title: "Close the gate hole",
                  subtype: "feature",
                  size: "s",
                  body: "Fix the gap in the gate.",
                  findings: [major.finding],
                },
              ],
              dispositions: [
                { finding: major.finding, disposition: "ticket" },
                { finding: nitpick.finding, disposition: "informational" },
              ],
            })
          : structured({ ticket_proposals: [], dispositions: [] });
      }
      return worked(request);
    });
    const entries: Array<Record<string, unknown>> = [];
    const messages: Array<{ content?: string }> = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandRun(),
      hasUI: true,
      getActiveTools: () => ["read"],
      setActiveTools: () => {},
      appendEntry: (_customType, data) => entries.push(data as Record<string, unknown>),
      sendMessage: (message) => {
        messages.push(message);
      },
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.worked).toContain("close-the-gate-hole");
    expect(entries).toHaveLength(1);
    expect(entries[0]!.created).toEqual(["close-the-gate-hole"]);
    expect(entries[0]!.worked).toContain("close-the-gate-hole");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.content ?? "").toContain("created: close-the-gate-hole");
    expect(messages[0]!.content ?? "").toContain("close-the-gate-hole");
  });
});

// ─── The registered command wires the session seams ──────────────────────────

describe("the registered command's hand-back wiring", () => {
  test("forwards the active tool set, message sender, entry appender, and live flag from the session", async () => {
    const repo = makeRepo();
    write(
      join(repo, "docs", "tasks", "demo", "review.md"),
      "---\ntype: review\ntitle: Review\naccepted_for_archival: true\ndispositioned: true\n---\n",
    );
    interface CommandOptions {
      handler: (args: string, ctx: unknown) => Promise<void>;
    }
    const commands = new Map<string, CommandOptions>();
    const active = ["read", "tw_open"];
    const entries: unknown[] = [];
    const messages: unknown[] = [];
    registerLoopCommand({
      registerCommand: (name: string, options: CommandOptions) => commands.set(name, options),
      getActiveTools: () => [...active],
      setActiveTools: (names: string[]) => active.splice(0, active.length, ...names),
      appendEntry: (_customType: string, data?: unknown) => entries.push(data),
      sendMessage: (message: unknown) => {
        messages.push(message);
      },
    } as unknown as Parameters<typeof registerLoopCommand>[0]);

    await commands.get("effort-loop")!.handler("demo", {
      cwd: repo,
      hasUI: true,
      ui: { notify: () => {} },
    });

    expect(active).toContain("read");
    expect(active).toContain("tw_open");
    expect(active).toContain("tw_write_changesets");
    expect(active).toContain("tw_archive_effort");
    expect(active).toContain("tw_release_plan");
    expect(active).toContain("tw_release_apply");
    expect(entries).toHaveLength(1);
    expect(messages).toHaveLength(1);
  });
});
