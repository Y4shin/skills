/**
 * The per-ticket chain: the branch step, the mechanical preconditions gate,
 * the state pointer, the step-by-step dispatch (tdd, verify, deviation for
 * features only, land), the uncertainty stop, the verdict gates, the failure
 * toolbelt, and the in-memory chain position.
 *
 * Every fixture is a schema-5 effort tree in a scratch git repository. The
 * delegation peer is replaced by a stub event bus whose responder answers each
 * request with a structured envelope; where the step's outcome must touch the
 * repository (the land worker merges), the responder performs the git commands
 * the child would have run.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { currentChainPosition, createLoopCommandHandler, registerLoopCommand } from "../src/loop/command.js";
import { runTicketChain, ticketBudgetMs } from "../src/loop/chain.js";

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

// A handler invocation resets the node-id sequences; direct chain tests do it here.
beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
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

function gitRunner(cwd: string, calls?: string[][]) {
  return async (args: string[]): Promise<string> => {
    calls?.push([...args]);
    return runGit(cwd, args);
  };
}

interface RepoOptions {
  /** The git profile the project settings name; default is the bundled default profile. */
  profile?: "default" | "flat";
  subtype?: "feature" | "bug";
  size?: string | null;
  /** The ticket's workflow state; default is ready. */
  workflowState?: string;
  /** The ticket body; a short generic body when omitted. */
  ticketBody?: string;
  /** Extra ticket frontmatter fields. */
  ticketExtra?: Record<string, string>;
  /** Omit the architecture document (a bug-only effort needs none). */
  bugOnly?: boolean;
}

/** A scratch git repository holding one schema-5 effort with one ready ticket. */
function makeRepo(options: RepoOptions = {}): string {
  const repo = tempDir("loop-chain-repo");
  const profile = options.profile ?? "default";
  const subtype = options.subtype ?? "feature";
  const size = options.size === undefined ? "m" : options.size;
  const workflowState = options.workflowState ?? "ready";
  const ticketExtra = options.ticketExtra ?? {};

  write(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({ taskWorkflow: { git: { profile } } }),
  );
  write(
    join(repo, "docs", "tasks", "state.yaml"),
    "schema_version: 5\nmap: demo\ntask: null\n",
  );
  const dir = join(repo, "docs", "tasks", "demo");
  write(join(dir, "map.md"), "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n");
  write(join(dir, "spec.md"), "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n");
  if (options.bugOnly !== true) {
    write(
      join(dir, "architecture.md"),
      "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n",
    );
  }
  const sizeLine = size === null ? "" : `size: ${size}\n`;
  const extra = Object.entries(ticketExtra)
    .map(([key, value]) => `${key}: ${value}\n`)
    .join("");
  write(
    join(dir, "tickets", "one", "ticket.md"),
    `---\ntype: ticket\nsubtype: ${subtype}\ntitle: One\nstatus: stable\nworkflow_state: ${workflowState}\nblocked_by: []\n${sizeLine}${extra}---\n\n${
      options.ticketBody ?? "## What to build\n\nOne change.\n\n## Acceptance criteria\n\n- [ ] The one change works.\n"
    }`,
  );
  write(join(repo, "README.md"), "# fixture\n");

  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "loop@example.com"]);
  runGit(repo, ["config", "user.name", "Loop Test"]);
  runGit(repo, ["checkout", "-q", "-b", "effort/demo"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "fixture"]);
  return repo;
}

/** A settings deps object whose global file is absent, so the repo's own settings answer. */
function isolatedSettings(repo: string) {
  return { globalSettingsPath: join(repo, ".missing-global-settings.json") };
}

function currentBranch(repo: string): string {
  return runGit(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
}

function branches(repo: string): string[] {
  return runGit(repo, ["branch", "--format=%(refname:short)"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function tags(repo: string): string[] {
  return runGit(repo, ["tag"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

// ─── The stubbed delegation bus ──────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  cwd: string;
  timeoutMs: number;
  result: { kind: string; schema: Record<string, unknown> };
}

/** What a stub responder answers: a structured value, or a transport response. */
type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

/**
 * A stubbed pi-subagents event bus. The responder answers each request; an
 * answer queued with a microtask so the awaiting delegation has subscribed
 * before the response arrives.
 */
function stubBus(responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>): StubBus {
  const handlers = new Map<string, Set<BusHandler>>();
  const requests: DelegationRequest[] = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    on(event: string, handler: BusHandler): () => void {
      const set = handlers.get(event) ?? new Set<BusHandler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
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

/** The happy-path answers; the land responder performs the real merge in the repo. */
function happyResponder(repo: string, options: { merge?: boolean; deviates?: boolean } = {}) {
  const merge = options.merge !== false;
  return (request: DelegationRequest): FakeAnswer => {
    switch (request.agent) {
      case "loop-tdd-worker":
        return structured({
          changed_paths: ["ticket-one.txt"],
          test_files: ["tests/one.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
      case "loop-slice-verifier":
        return structured({ verdict: "pass", findings: [] });
      case "loop-deviation-reporter":
        return structured({
          divergences: [],
          out_of_scope: options.deviates === true,
          api_surface_changed: false,
        });
      case "loop-land-worker": {
        if (merge) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, ["merge", "--no-ff", "ticket/one", "-m", "ticket(one): One"]);
          runGit(repo, ["branch", "-d", "ticket/one"]);
        }
        return structured({ merged: merge, branch_deleted: merge });
      }
      default:
        return { transport: { status: "failed", error: `unexpected agent ${request.agent}` } };
    }
  };
}

/** A snapshot of every file under a directory, for the tree-untouched assertions. */
function snapshot(dir: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push([relative(dir, path).split("\\").join("/"), readFileSync(path, "utf-8")]);
    }
  };
  walk(dir);
  return out;
}

// ─── Criterion 1: the feature chain lands the ticket ─────────────────────────

describe("the command runs one ready feature ticket through its chain", () => {
  test("dispatches each step in order and lands the ticket on the effort branch, deleting the ticket branch", async () => {
    const repo = makeRepo();
    const gitCalls: string[][] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    // Step by step, one leaf per request, the node ids keyed on the ticket.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(bus.requests.map((r) => r.nodeId)).toEqual([
      "tdd.one",
      "verify.one",
      "deviation.one",
      "land.one",
    ]);
    // The ticket branch was created off the effort branch and checked out
    // before the first dispatch.
    expect(
      gitCalls.some((args) => args[0] === "branch" && args[1] === "ticket/one" && args[2] === "effort/demo"),
    ).toBe(true);
    expect(gitCalls.some((args) => args[0] === "checkout" && args[1] === "ticket/one")).toBe(true);
    // The work landed on the effort branch and the ticket branch is gone.
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(existsSync(join(repo, "ticket-one.txt"))).toBe(true);
    // The start tag is present.
    expect(tags(repo)).toContain("loop/ticket-started/one");
    // The state pointer names the ticket.
    expect(readFileSync(join(repo, "docs", "tasks", "state.yaml"), "utf-8")).toContain("task: one");
    // The report names the landed outcome.
    expect(report.text).toContain("landed");
    expect(report.text).toContain("one");
  });
});

// ─── Criterion 2: a bug ticket runs the lean chain ───────────────────────────

describe("a bug ticket runs the lean chain", () => {
  test("verification runs and no deviation report is dispatched", async () => {
    const repo = makeRepo({ subtype: "bug", bugOnly: true });
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "fixed\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: fix one"]);
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-land-worker",
    ]);
    expect(bus.requests.map((r) => r.nodeId)).toEqual(["tdd.one", "verify.one", "land.one"]);
    expect(report.chain?.refs.deviation).toBeUndefined();
    expect(report.chain?.deviation).toBeUndefined();
    // The tdd step for a bug effort is not handed an architecture document pointer.
    const tddTask = bus.requests[0]!.task;
    expect(tddTask).not.toContain("architecture:");
  });
});

// ─── Criterion 3: the branch step follows the profile brief ──────────────────

describe("the branch step follows the git profile brief", () => {
  test("creates and checks out the ticket branch off the effort branch before the first dispatch", async () => {
    const repo = makeRepo({ profile: "default" });
    const gitCalls: string[][] = [];
    const branchesAtTdd: string[] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        branchesAtTdd.push(currentBranch(repo));
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
    });

    const report = await handler("demo", {});
    expect(report.ok).toBe(true);
    // The profile's brief named ticket/one off effort/demo; the chain created
    // it, checked it out, and the first dispatch ran on it.
    const branchIndex = gitCalls.findIndex(
      (args) => args[0] === "branch" && args[1] === "ticket/one" && args[2] === "effort/demo",
    );
    const checkoutIndex = gitCalls.findIndex(
      (args) => args[0] === "checkout" && args[1] === "ticket/one",
    );
    expect(branchIndex).toBeGreaterThanOrEqual(0);
    expect(checkoutIndex).toBeGreaterThan(branchIndex);
    expect(branchesAtTdd).toEqual(["ticket/one"]);
    // The tdd task carries the resolved branch pointer.
    expect(bus.requests[0]!.task).toContain("branch: ticket/one");
  });

  test("a profile that requires no branch dispatches directly, with no branch operations", async () => {
    const repo = makeRepo({ profile: "flat" });
    const gitCalls: string[][] = [];
    const bus = stubBus((request) =>
      request.agent === "loop-land-worker"
        ? structured({ merged: false, branch_deleted: false })
        : happyResponder(repo)(request),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    // No branch was created, checked out, merged, or deleted.
    for (const args of gitCalls) {
      expect(["branch", "checkout", "merge"]).not.toContain(args[0]);
    }
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(currentBranch(repo)).toBe("effort/demo");
    // The chain dispatched directly: the tdd step ran on the current branch
    // with no branch pointer, and the land step got no branch names.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(bus.requests[0]!.task).not.toContain("branch:");
    const landTask = bus.requests[3]!.task;
    expect(landTask).not.toContain("effort_branch:");
    expect(landTask).not.toContain("merge_flag:");
    // The start tag still records the ticket's beginning.
    expect(tags(repo)).toContain("loop/ticket-started/one");
  });
});

// ─── Resuming an interrupted ticket passes the branch step ───────────────────

describe("resuming an interrupted ticket passes the branch step", () => {
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };
  const INPUT = {
    effort: "demo",
    ticket: "one",
    subtype: "feature" as const,
    size: "m",
    brief: BRIEF,
    budgetMs: ticketBudgetMs("m"),
  };

  test("an in-progress ticket whose branch and start tag already exist checks the branch out and lands", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    // The interrupted run left the ticket branch checked out with the start
    // tag in place and one commit of work on the branch.
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    write(join(repo, "partial.txt"), "partial\n");
    runGit(repo, ["add", "partial.txt"]);
    runGit(repo, ["commit", "-q", "-m", "wip: partial work from the interrupted run"]);

    const branchesAtTdd: string[] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        branchesAtTdd.push(currentBranch(repo));
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    // The chain passed the branch step, checked out the existing branch, and
    // ran every step through landing.
    expect(branchesAtTdd).toEqual(["ticket/one"]);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    // The interrupted run's work and this run's work both landed.
    expect(existsSync(join(repo, "partial.txt"))).toBe(true);
    expect(existsSync(join(repo, "ticket-one.txt"))).toBe(true);
    expect(tags(repo)).toContain("loop/ticket-started/one");
  });

  test("a fresh ticket still creates its branch off the effort branch and its start tag", async () => {
    const repo = makeRepo();
    const gitCalls: string[][] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls) },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(gitCalls).toContainEqual(["branch", "ticket/one", "effort/demo"]);
    expect(gitCalls).toContainEqual(["checkout", "ticket/one"]);
    expect(gitCalls).toContainEqual(["tag", "--no-sign", "loop/ticket-started/one"]);
    expect(tags(repo)).toContain("loop/ticket-started/one");
  });

  test("a git failure other than an already-existing branch still stops the chain as failed at branch", async () => {
    const repo = makeRepo();
    const baseGit = gitRunner(repo);
    const git = async (args: string[]): Promise<string> => {
      if (args[0] === "branch") throw new Error("fatal: could not create branch");
      return baseGit(args);
    };
    const bus = stubBus((request) => happyResponder(repo)(request));

    const result = await runTicketChain({ cwd: repo, events: bus, git }, INPUT);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("branch");
    expect(result.reason).toContain("could not create branch");
    expect(bus.requests).toEqual([]);
  });

  test("a git failure other than an already-existing start tag still stops the chain as failed at branch", async () => {
    const repo = makeRepo();
    const baseGit = gitRunner(repo);
    const git = async (args: string[]): Promise<string> => {
      if (args[0] === "tag") throw new Error("fatal: could not create tag");
      return baseGit(args);
    };
    const bus = stubBus((request) => happyResponder(repo)(request));

    const result = await runTicketChain({ cwd: repo, events: bus, git }, INPUT);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("branch");
    expect(result.reason).toContain("could not create tag");
    expect(bus.requests).toEqual([]);
  });
});

// ─── Criterion 4: the uncertainty stop ───────────────────────────────────────

describe("the uncertainty stop", () => {
  const UNCERTAINTY = "docs/tasks/demo/tickets/one/.work/uncertainty.md";

  test("aborts before verification and hands the effort back with the uncertainty file named", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, UNCERTAINTY), "# Uncertain\n\nTwo options.\n");
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: true,
          planning_work: "",
        });
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.chain?.uncertainty_path).toBe(UNCERTAINTY);
    expect(report.text).toContain(UNCERTAINTY);
    // Nothing ran after the tdd step: verification is aborted.
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
    // The file is left behind for the host check.
    expect(existsSync(join(repo, UNCERTAINTY))).toBe(true);
  });

  test("the uncertainty file alone triggers the stop even when the step reports no flag", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, UNCERTAINTY), "# Uncertain\n");
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.chain?.uncertainty_path).toBe(UNCERTAINTY);
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
  });
});

// ─── The uncertainty ask: the worker's contents reach the operator ───────────

describe("the uncertainty ask", () => {
  const UNCERTAINTY = "docs/tasks/demo/tickets/one/.work/uncertainty.md";
  const RESOLUTION = "docs/tasks/demo/tickets/one/.work/resolution.md";
  const CONTENTS = "# Uncertain\n\nShould the schema live in one file or two?\n";

  /** A bus whose first tdd answer leaves the uncertainty file and then lands. */
  function uncertainBus(repo: string, onResumed?: () => void) {
    let tddCalls = 0;
    return stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          write(join(repo, UNCERTAINTY), CONTENTS);
          return structured({
            changed_paths: [],
            test_files: [],
            uncertainty_stop: true,
            planning_work: "",
          });
        }
        onResumed?.();
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
  }

  /** A fake `pi.exec` that runs git in the scratch repository. */
  function execGit(repo: string) {
    return async (command: string, args: string[]) => {
      if (command !== "git") return { code: 1, stdout: "", stderr: `unexpected command ${command}` };
      try {
        return { code: 0, stdout: runGit(repo, args), stderr: "" };
      } catch (error) {
        return { code: 1, stdout: "", stderr: error instanceof Error ? error.message : String(error) };
      }
    };
  }

  /** Run a callback with a global settings directory of its own. */
  async function withIsolatedAgentDir<T>(fn: () => Promise<T>): Promise<T> {
    const previous = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = tempDir("loop-chain-agent");
    try {
      return await fn();
    } finally {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previous;
    }
  }

  test("reads the uncertainty file and puts its contents and identity to the operator seam", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    const asked: Array<{ effort: string; ticket: string; path: string; contents: string }> = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      operatorResolution: (question) => {
        asked.push(question);
        return null;
      },
    });

    const report = await handler("demo", {});

    expect(asked).toEqual([
      { effort: "demo", ticket: "one", path: UNCERTAINTY, contents: CONTENTS },
    ]);
    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
  });

  test("without a live operator the report channel carries the contents and the stop stands", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.chain?.uncertainty_path).toBe(UNCERTAINTY);
    expect(report.chain?.uncertainty_contents).toBe(CONTENTS);
    expect(report.text).toContain("Should the schema live in one file or two?");
    expect(report.text).toContain(UNCERTAINTY);
    expect(report.text).toContain("not live");
    // Nothing was written past the worker's own file.
    expect(existsSync(join(repo, RESOLUTION))).toBe(false);
    expect(existsSync(join(repo, UNCERTAINTY))).toBe(true);
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
  });

  test("records the resolution through tw_resolve_uncertainty and re-dispatches the worker with its path as extra context", async () => {
    const repo = makeRepo();
    let workerSawResolution: string | null = null;
    let workerSawUncertainty = true;
    const bus = uncertainBus(repo, () => {
      workerSawResolution = readFileSync(join(repo, RESOLUTION), "utf-8");
      workerSawUncertainty = existsSync(join(repo, UNCERTAINTY));
    });
    const RESOLUTION_TEXT = "Keep one schema file; split it later if it grows.";
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      operatorResolution: () => RESOLUTION_TEXT,
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(report.chain?.resolution_path).toBe(RESOLUTION);
    // The writer recorded the resolution and removed the uncertainty file
    // before the worker was re-dispatched, so the worker reads what was decided.
    expect(workerSawResolution).toBe(`${RESOLUTION_TEXT}\n`);
    expect(workerSawUncertainty).toBe(false);
    expect(readFileSync(join(repo, RESOLUTION), "utf-8")).toBe(`${RESOLUTION_TEXT}\n`);
    expect(existsSync(join(repo, UNCERTAINTY))).toBe(false);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    // The re-dispatch is a fresh node id, and its task carries the recorded path.
    expect(bus.requests.map((r) => r.nodeId)).toEqual([
      "tdd.one",
      "tdd-2.one",
      "verify.one",
      "deviation.one",
      "land.one",
    ]);
    expect(bus.requests[0]!.task).not.toContain(RESOLUTION);
    expect(bus.requests[1]!.task).toContain(`context: ${RESOLUTION}`);
    expect(report.text).toContain(RESOLUTION);
  });

  test("the registered command puts the contents to the operator through the session confirmation seam", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    interface CommandOptions {
      handler: (args: string, ctx: unknown) => Promise<void>;
    }
    const commands = new Map<string, CommandOptions>();
    registerLoopCommand({
      registerCommand: (name: string, options: CommandOptions) => commands.set(name, options),
      events: bus,
      exec: execGit(repo),
    } as unknown as Parameters<typeof registerLoopCommand>[0]);
    const confirms: Array<{ title: string; message: string }> = [];
    const notified: string[] = [];

    await withIsolatedAgentDir(async () => {
      await commands.get("effort-loop")!.handler("demo", {
        cwd: repo,
        hasUI: true,
        ui: {
          confirm: async (title: string, message: string) => {
            confirms.push({ title, message });
            return false;
          },
          input: async () => {
            throw new Error("no resolution input expected after a decline");
          },
          notify: (message: string) => notified.push(message),
        },
      });
    });

    expect(confirms).toHaveLength(1);
    expect(confirms[0]!.title).toContain("one");
    expect(confirms[0]!.message).toContain("Should the schema live in one file or two?");
    expect(existsSync(join(repo, RESOLUTION))).toBe(false);
    expect(existsSync(join(repo, UNCERTAINTY))).toBe(true);
    expect(notified.join("\n")).toContain("Should the schema live in one file or two?");
  });
});

// ─── The uncertainty decline: the tree stays re-derivable and the stop is reported ─

describe("a declined or absent uncertainty answer", () => {
  const UNCERTAINTY = "docs/tasks/demo/tickets/one/.work/uncertainty.md";
  const RESOLUTION = "docs/tasks/demo/tickets/one/.work/resolution.md";
  const WORK_DIR = "docs/tasks/demo/tickets/one/.work";
  const CONTENTS = "# Uncertain\n\nShould the schema live in one file or two?\n";

  function uncertainBus(repo: string) {
    return stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, UNCERTAINTY), CONTENTS);
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: true,
          planning_work: "",
        });
      }
      return happyResponder(repo)(request);
    });
  }

  function assertTreeLeftForRerun(repo: string, ticketDoc: string): void {
    // No partial state: the resolution was not written, the uncertainty file
    // kept its exact contents, and the ticket doc is untouched.
    expect(existsSync(join(repo, RESOLUTION))).toBe(false);
    expect(readdirSync(join(repo, WORK_DIR))).toEqual(["uncertainty.md"]);
    expect(readFileSync(join(repo, UNCERTAINTY), "utf-8")).toBe(CONTENTS);
    expect(readFileSync(join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"), "utf-8")).toBe(
      ticketDoc,
    );
  }

  test.each([
    ["null", null],
    ["an empty string", "   "],
    ["undefined", undefined],
  ])("an operator answering %s leaves the tree re-derivable and reports the stop", async (_label, answer) => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    const ticketDoc = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      operatorResolution: () => answer,
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.chain?.resolution_path).toBeUndefined();
    expect(report.chain?.uncertainty_path).toBe(UNCERTAINTY);
    expect(report.state).toBe("open-tickets");
    expect(report.worked).toEqual([]);
    expect(report.refusal).toContain("declined");
    expect(report.refusal).toContain(UNCERTAINTY);
    // No re-dispatch after the declined answer: only the first tdd step ran.
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
    assertTreeLeftForRerun(repo, ticketDoc);
  });

  test("an absent live seam leaves the same re-derivable tree and reports the stop", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    const ticketDoc = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.refusal).toContain("not live");
    expect(report.state).toBe("open-tickets");
    expect(report.worked).toEqual([]);
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
    assertTreeLeftForRerun(repo, ticketDoc);
  });

  test("a worker reporting uncertainty without leaving the file asks nobody and writes nothing", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: true,
          planning_work: "",
        });
      }
      return happyResponder(repo)(request);
    });
    let asked = 0;
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      operatorResolution: () => {
        asked += 1;
        return "unused";
      },
    });

    const report = await handler("demo", {});

    expect(asked).toBe(0);
    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.refusal).toContain("without leaving the file");
    expect(existsSync(join(repo, WORK_DIR))).toBe(false);
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
  });

  test("a failing operator seam leaves the tree re-derivable and reports the stop", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    const ticketDoc = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      operatorResolution: () => {
        throw new Error("confirmation dialog closed");
      },
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("uncertainty");
    expect(report.refusal).toContain("asking the operator failed");
    expect(report.refusal).toContain("confirmation dialog closed");
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
    assertTreeLeftForRerun(repo, ticketDoc);
  });
});

// ─── The scope stop: an out-of-scope or API-surface deviation stops the chain ─

describe("the scope stop", () => {
  const DIVERGENCE = "added src/extra.ts, which the architecture does not name";

  function scopeBus(repo: string, fields: Record<string, unknown>) {
    return stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      if (request.agent === "loop-deviation-reporter") return structured(fields);
      return happyResponder(repo)(request);
    });
  }

  test("an out-of-scope deviation stops before landing as a named scope stop with the finding's detail", async () => {
    const repo = makeRepo();
    const bus = scopeBus(repo, {
      divergences: [DIVERGENCE],
      out_of_scope: true,
      api_surface_changed: false,
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("scope-stop");
    expect(report.chain?.step).toBe("deviation");
    expect(report.chain?.deviation).toEqual({
      divergences: [DIVERGENCE],
      out_of_scope: true,
      api_surface_changed: false,
    });
    // The land step never ran: no merge, the ticket branch is still checked out.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
    ]);
    expect(branches(repo)).toContain("ticket/one");
    expect(currentBranch(repo)).toBe("ticket/one");
    expect(report.worked).toEqual([]);
    expect(report.closeouts).toEqual([]);
  });

  test("an API-surface change alone stops the chain with the boundary named", async () => {
    const repo = makeRepo();
    const bus = scopeBus(repo, {
      divergences: [DIVERGENCE],
      out_of_scope: false,
      api_surface_changed: true,
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("scope-stop");
    expect(report.chain?.step).toBe("deviation");
    expect(report.chain?.reason).toContain("API surface");
    expect(report.chain?.reason).toContain(DIVERGENCE);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
    ]);
  });

  test("hands the effort back with what changed and where, leaving the tree re-derivable", async () => {
    const repo = makeRepo();
    const bus = scopeBus(repo, {
      divergences: [DIVERGENCE],
      out_of_scope: true,
      api_surface_changed: false,
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    const deviationReport = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
    // The report names what changed and where the operator can look.
    expect(report.text).toContain("scope stop");
    expect(report.text).toContain("ticket/one");
    expect(report.text).toContain(DIVERGENCE);
    expect(report.text).toContain(deviationReport);
    expect(report.refusal).toContain(DIVERGENCE);
    expect(report.refusal).toContain("ticket/one");
    expect(report.refusal).toContain(deviationReport);
    // The effort stays open-tickets: the ticket was neither merged nor marked done.
    expect(report.state).toBe("open-tickets");
    const ticketDoc = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    expect(ticketDoc).toContain("workflow_state: ready");
  });
});

// ─── The planning-work stop: a discovery mid-implementation hands back ───────

describe("the planning-work stop", () => {
  const PLANNING = "the config schema needs a research spike before this ticket can be implemented";

  function planningBus(repo: string) {
    return stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: PLANNING,
        });
      }
      return happyResponder(repo)(request);
    });
  }

  test("a tdd worker reporting planning work stops the chain before verification and landing", async () => {
    const repo = makeRepo();
    const bus = planningBus(repo);
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("planning-work");
    expect(report.chain?.step).toBe("tdd");
    // Distinct from the uncertainty stop: no uncertainty file is named.
    expect(report.chain?.uncertainty_path).toBeUndefined();
    // No step past the one that discovered the planning work ran.
    expect(bus.requests.map((r) => r.agent)).toEqual(["loop-tdd-worker"]);
    expect(branches(repo)).toContain("ticket/one");
    expect(currentBranch(repo)).toBe("ticket/one");
    expect(report.worked).toEqual([]);
    expect(report.closeouts).toEqual([]);
  });

  test("the command reports the stop with the Wayfinder pointer so the operator opens the planning phase", async () => {
    const repo = makeRepo();
    const bus = planningBus(repo);
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.text).toContain("chain: planning work one:");
    expect(report.text).toContain(PLANNING);
    expect(report.text).toContain("/skill:wayfinder");
    expect(report.refusal).toContain(PLANNING);
    expect(report.refusal).toContain("/skill:wayfinder");
    expect(report.state).toBe("open-tickets");
  });

  test("nothing is improvised: no ticket is created and no plan is written", async () => {
    // A non-atomic ticket, so the failure toolbelt's split path is available
    // and must not be taken: the report is the worker's answer, not a failure.
    const repo = makeRepo({
      ticketBody:
        "## What to build\n\nOne change.\n\n## Acceptance criteria\n\n" +
        "- [ ] The one change works.\n- [ ] The second change works.\n",
    });
    const ticketsDir = join(repo, "docs", "tasks", "demo", "tickets");
    const before = snapshot(ticketsDir);
    const bus = planningBus(repo);
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.chain?.outcome).toBe("planning-work");
    expect(report.chain?.created).toBeUndefined();
    // No sub-ticket and no plan artifact: the ticket tree is byte-identical.
    expect(snapshot(ticketsDir)).toEqual(before);
    expect(readdirSync(ticketsDir)).toEqual(["one"]);
    expect(readdirSync(join(repo, "docs", "tasks", "demo")).sort()).toEqual([
      "architecture.md",
      "map.md",
      "spec.md",
      "tickets",
    ]);
    const ticketDoc = readFileSync(join(ticketsDir, "one", "ticket.md"), "utf-8");
    expect(ticketDoc).toContain("workflow_state: ready");
  });
});

// ─── Criterion 5: a gate refusal has its own refusal path ────────────────────

describe("a gate refusal", () => {
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };

  test("rebuilds once, then goes to the operator without the failure toolbelt", async () => {
    const repo = makeRepo();
    // A feature effort with no architecture document fails the preflight.
    rmSync(join(repo, "docs", "tasks", "demo", "architecture.md"));
    const bus = stubBus((request) => happyResponder(repo)(request));
    const snapshotBefore = snapshot(join(repo, "docs", "tasks", "demo", "tickets"));

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        ticket: "one",
        subtype: "feature",
        size: "m",
        brief: BRIEF,
        budgetMs: ticketBudgetMs("m"),
      },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("gate-refusal");
    expect(result.holds).toContain("no-architecture");
    // One rebuild: the gate ran, re-resolved the ticket, and ran once more.
    expect(result.attempts).toBe(2);
    // The failure toolbelt never applies: no dispatch, no split, no question.
    expect(bus.requests).toEqual([]);
    expect(result.question).toBeUndefined();
    expect(result.created).toBeUndefined();
    expect(snapshot(join(repo, "docs", "tasks", "demo", "tickets"))).toEqual(snapshotBefore);
  });

  test("the command refuses a refused ticket before any chain runs", async () => {
    const repo = makeRepo({ ticketExtra: { mode: "human" } });
    const bus = stubBus((request) => happyResponder(repo)(request));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain).toBeNull();
    expect(report.preflightHolds).toContain("ticket-human-owned");
    expect(report.text).toContain("human-owned");
    expect(bus.requests).toEqual([]);
  });
});

// ─── The gate resolves the tree as it stands when the gate runs ──────────────

describe("the preconditions gate", () => {
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };

  test("a tree repaired before the gate lets the chain continue", async () => {
    const repo = makeRepo();
    const architecture = join(repo, "docs", "tasks", "demo", "architecture.md");
    const preserved = readFileSync(architecture, "utf-8");
    rmSync(architecture);
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
    let repaired = false;
    const baseGit = gitRunner(repo);
    const git = async (args: string[]): Promise<string> => {
      const out = await baseGit(args);
      // Repair the tree at the end of the branch step, before the gate resolves it.
      if (!repaired && args[0] === "tag") {
        repaired = true;
        write(architecture, preserved);
      }
      return out;
    };

    const result = await runTicketChain(
      { cwd: repo, events: bus, git },
      {
        effort: "demo",
        ticket: "one",
        subtype: "feature",
        size: "m",
        brief: BRIEF,
        budgetMs: ticketBudgetMs("m"),
      },
    );

    expect(repaired).toBe(true);
    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
  });
});

// ─── Criterion 6: the failure toolbelt ───────────────────────────────────────

describe("the failure toolbelt", () => {
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };

  const INPUT = {
    effort: "demo",
    ticket: "one",
    subtype: "feature" as const,
    size: "m",
    brief: BRIEF,
  };

  test("an atomic ticket's failure retries once with the larger timeout and the failed output as context, then escalates", async () => {
    const repo = makeRepo();
    let attempts = 0;
    const bus = stubBus((request) => {
      attempts += 1;
      if (request.agent === "loop-tdd-worker") {
        // Partial work before the failure leaves a diff for the diagnosis.
        write(join(repo, "README.md"), "# fixture\npartial work\n");
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      { ...INPUT, budgetMs: ticketBudgetMs("m") },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const tddRequests = bus.requests.filter((r) => r.agent === "loop-tdd-worker");
    expect(tddRequests).toHaveLength(2);
    expect(tddRequests.map((r) => r.nodeId)).toEqual(["tdd.one", "tdd-2.one"]);
    // The retry raises the timeout by 50 percent.
    expect(tddRequests[0]!.timeoutMs).toBe(ticketBudgetMs("m"));
    expect(tddRequests[1]!.timeoutMs).toBe(Math.round(ticketBudgetMs("m") * 1.5));
    // The retry carries extra context pointing at the failed step's output.
    expect(tddRequests[1]!.task).toContain("context:");
    expect(tddRequests[1]!.task).toContain("failed step tdd.one");
    expect(tddRequests[1]!.task).toContain("worker crashed");
    // The diagnosis names the partial diff.
    expect(result.diagnosis).toContain("README.md");
    // The escalation carries the fixed question naming the ticket.
    expect(result.question).toBe(
      "Two retries for ticket one failed. Should I increase budgets further, relax constraints, or skip this ticket?",
    );
    expect(result.reason).toBe(result.question);
    // Nothing landed and nothing was split.
    expect(result.created).toBeUndefined();
    expect(branches(repo)).toContain("ticket/one");
    expect(attempts).toBeGreaterThanOrEqual(2);
  });

  test("a non-atomic ticket splits through the ticket splitter on its first failure", async () => {
    const repo = makeRepo({
      ticketBody:
        "## What to build\n\nTwo pieces.\n\n## Acceptance criteria\n\n- [ ] First piece works.\n- [ ] Second piece works.\n",
    });
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "too much for one pass" } };
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      { ...INPUT, budgetMs: ticketBudgetMs("m") },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("split");
    // The original was never retried: the diagnosed split supersedes it.
    expect(bus.requests.filter((r) => r.agent === "loop-tdd-worker")).toHaveLength(1);
    expect(result.created).toEqual([
      "docs/tasks/demo/tickets/one-1/ticket.md",
      "docs/tasks/demo/tickets/one-2/ticket.md",
    ]);
    const original = readFileSync(join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"), "utf-8");
    expect(original).toContain("status: deprecated");
    expect(original).toContain("workflow_state: done");
    expect(original).toContain("one-1");
    expect(original).toContain("one-2");
    const first = readFileSync(join(repo, "docs", "tasks", "demo", "tickets", "one-1", "ticket.md"), "utf-8");
    const second = readFileSync(join(repo, "docs", "tasks", "demo", "tickets", "one-2", "ticket.md"), "utf-8");
    expect(first).toContain("subtype: feature");
    expect(first).toContain("First piece works.");
    expect(second).toContain("blocked_by:");
    expect(second).toContain("- one-1");
    expect(result.diagnosis).toContain("too much for one pass");
  });
});

// ─── Verdict-gated steps are fail-closed ─────────────────────────────────────

describe("the verdict gate", () => {
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };
  const INPUT = {
    effort: "demo",
    ticket: "one",
    subtype: "feature" as const,
    size: "m",
    brief: BRIEF,
    budgetMs: ticketBudgetMs("m"),
  };

  test("a stated refusal is never retried and blocks landing", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) =>
      request.agent === "loop-slice-verifier"
        ? structured({ verdict: "refuse", findings: ["tests/one.test.ts failed"] })
        : happyResponder(repo)(request),
    );

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("refused");
    expect(result.step).toBe("verify");
    expect(result.findings).toEqual(["tests/one.test.ts failed"]);
    expect(bus.requests.filter((r) => r.agent === "loop-slice-verifier")).toHaveLength(1);
    expect(bus.requests.map((r) => r.agent)).not.toContain("loop-land-worker");
  });

  test("a missing verdict marker gets one retry", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-slice-verifier") {
        const verifyCount = bus.requests.filter((r) => r.agent === "loop-slice-verifier").length;
        if (verifyCount === 1) {
          // No verdict field at all: the schema refuses it as a missing marker.
          return structured({ findings: [] });
        }
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.outcome).toBe("landed");
    expect(bus.requests.filter((r) => r.agent === "loop-slice-verifier").map((r) => r.nodeId)).toEqual([
      "verify.one",
      "verify-2.one",
    ]);
  });

  test("a second missing verdict fails closed", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) =>
      request.agent === "loop-slice-verifier"
        ? structured({ findings: [] })
        : happyResponder(repo)(request),
    );

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("verify");
    expect(result.reason).toContain("no verdict");
    expect(bus.requests.filter((r) => r.agent === "loop-slice-verifier")).toHaveLength(2);
  });
});

// ─── Criterion 7: local tags are unsigned and never pushed ───────────────────

describe("the chain's local tags", () => {
  test("creates the start tag with --no-sign and runs no push", async () => {
    const repo = makeRepo();
    const gitCalls: string[][] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
    });

    const report = await handler("demo", {});
    expect(report.ok).toBe(true);

    const tagCalls = gitCalls.filter((args) => args[0] === "tag");
    expect(tagCalls).toEqual([["tag", "--no-sign", "loop/ticket-started/one"]]);
    for (const args of tagCalls) expect(args).toContain("--no-sign");
    // The chain never pushes; a push never carries tags (loop-git.test.ts).
    expect(gitCalls.some((args) => args[0] === "push")).toBe(false);
    expect(tags(repo)).toContain("loop/ticket-started/one");
  });
});

// ─── Criterion 8: the chain position lives in memory only ────────────────────

describe("the chain position", () => {
  test("lives in the module, advances per run, and the tree carries no position record", async () => {
    const runOnce = async () => {
      const repo = makeRepo();
      const before = snapshot(join(repo, "docs", "tasks"));
      const bus = stubBus((request) => {
        if (request.agent === "loop-tdd-worker") {
          write(join(repo, "ticket-one.txt"), "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return happyResponder(repo)(request);
      });
      const handler = createLoopCommandHandler({
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
      });
      const report = await handler("demo", {});
      expect(report.ok).toBe(true);
      return {
        repo,
        before,
        after: snapshot(join(repo, "docs", "tasks")),
        position: currentChainPosition(),
      };
    };

    const first = await runOnce();
    expect(first.position).not.toBeNull();
    expect(first.position!.ticket).toBe("one");
    expect(first.position!.step).toBe("land");
    expect(first.position!.refs).toEqual({
      tdd: "tdd.one",
      verify: "verify.one",
      deviation: "deviation.one",
      land: "land.one",
    });
    // The only change under docs/tasks is the state pointer: no position file.
    const before = new Map(first.before);
    const changed = first.after
      .filter(([path, body]) => before.get(path) !== body)
      .map(([path]) => path);
    expect(changed).toEqual(["state.yaml"]);
    expect(first.after.length).toBe(first.before.length);
    for (const [path, body] of first.after) {
      if (path === "state.yaml") continue;
      expect(body, path).not.toContain('"refs"');
    }

    // A second run in the same process continues the module-level run count.
    const second = await runOnce();
    expect(second.position!.run).toBe(first.position!.run + 1);
  });
});
