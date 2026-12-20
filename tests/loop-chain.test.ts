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
import { afterAll, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { currentChainPosition, createLoopCommandHandler } from "../src/loop/command.js";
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
    `---\ntype: ticket\nsubtype: ${subtype}\ntitle: One\nstatus: stable\nworkflow_state: ready\nblocked_by: []\n${sizeLine}${extra}---\n\n${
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
