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

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { phaseBrief } from "../src/core/git-profile.js";
import { appendDeviationRow, deviationRows } from "../src/loop/deviations.js";
import { readJournal } from "../src/loop/journal.js";
import { repairRows } from "../src/loop/repair.js";
import {
  currentChainPosition,
  createLoopCommandHandler as createHandler,
  registerLoopCommand,
  type LoopCommandDeps,
} from "../src/loop/command.js";
import {
  runTicketChain as runChain,
  ticketBudgetMs,
  type TicketChainDeps,
  type TicketChainInput,
} from "../src/loop/chain.js";
import type { CommandRun } from "../src/loop/command-gate.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  tempDir,
} from "./lib/loop-fixtures.js";

// ─── Scratch repositories ────────────────────────────────────────────────────

/** A command runner that lets every declared gate command pass. */
const PASSING_COMMAND_RUN: CommandRun = async () => ({
  code: 0,
  output: "",
  durationMs: 0,
});

/** The test command config every chain fixture declares: silent conventional names, one check. */
const CHAIN_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
  check: "npm run check",
};

/** The handler over the loop deps, defaulting the gate runner and the isolated settings. */
function createLoopCommandHandler(deps: LoopCommandDeps) {
  return createHandler({
    runCommand: PASSING_COMMAND_RUN,
    settingsDeps: isolatedSettings(deps.cwd),
    ...deps,
  });
}

/** The chain over its deps, defaulting the gate runner and the isolated settings. */
function runTicketChain(deps: TicketChainDeps, input: TicketChainInput) {
  return runChain(
    {
      runCommand: PASSING_COMMAND_RUN,
      settingsDeps: isolatedSettings(deps.cwd),
      ...deps,
    },
    input,
  );
}

afterAll(cleanupTempDirs);

// A handler invocation resets the node-id sequences; direct chain tests do it here.
beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

interface ChainRepoOptions {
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
function makeRepo(options: ChainRepoOptions = {}): string {
  return makeLoopRepo({
    prefix: "loop-chain",
    packageJson: false,
    commands: CHAIN_COMMANDS,
    architecture: options.bugOnly !== true,
    ...(options.profile !== undefined ? { profile: options.profile } : {}),
    tickets: [
      {
        slug: "one",
        title: "One",
        ...(options.subtype !== undefined ? { subtype: options.subtype } : {}),
        size: options.size === undefined ? "m" : options.size,
        workflow_state: options.workflowState ?? "ready",
        ...(options.ticketBody !== undefined
          ? { body: options.ticketBody }
          : {}),
        ...(options.ticketExtra !== undefined
          ? { extra: options.ticketExtra }
          : {}),
      },
    ],
  }).repo;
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

function logSubjects(repo: string, ref = "HEAD"): string[] {
  return runGit(repo, ["log", "--format=%s", ref])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function commitCount(repo: string, ref = "HEAD"): number {
  return Number(runGit(repo, ["rev-list", "--count", ref]).trim());
}

function parentCount(repo: string, ref = "HEAD"): number {
  const line = runGit(repo, ["rev-list", "--parents", "-n", "1", ref]).trim();
  return line.split(/\s+/).length - 1;
}

function statusPorcelain(repo: string): string {
  return runGit(repo, ["status", "--porcelain"]).trim();
}

function unmergedPaths(repo: string): string[] {
  return runGit(repo, ["diff", "--name-only", "--diff-filter=U"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function isAncestor(
  repo: string,
  ancestor: string,
  descendant: string,
): boolean {
  try {
    runGit(repo, ["merge-base", "--is-ancestor", ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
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
function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>,
): StubBus {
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
            : {
                ...base,
                status: "completed",
                result: { kind: "structured", value: answer.value },
              };
        queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
      });
    },
  };
}

/** The happy-path answers; the land responder performs the real merge in the repo. */
function happyResponder(
  repo: string,
  options: { merge?: boolean; deviates?: boolean } = {},
) {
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
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      case "loop-land-worker": {
        if (merge) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, ["merge", "--squash", "ticket/one"]);
          runGit(repo, ["commit", "-q", "-m", "ticket(one): One"]);
          runGit(repo, ["branch", "-D", "ticket/one"]);
        }
        return structured({
          merged: merge,
          branch_deleted: merge,
          conflict_paths: [],
        });
      }
      default:
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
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
      else
        out.push([
          relative(dir, path).split("\\").join("/"),
          readFileSync(path, "utf-8"),
        ]);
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
      gitCalls.some(
        (args) =>
          args[0] === "branch" &&
          args[1] === "ticket/one" &&
          args[2] === "effort/demo",
      ),
    ).toBe(true);
    expect(
      gitCalls.some(
        (args) => args[0] === "checkout" && args[1] === "ticket/one",
      ),
    ).toBe(true);
    // The work landed on the effort branch and the ticket branch is gone.
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(existsSync(join(repo, "ticket-one.txt"))).toBe(true);
    // The start tag is present.
    expect(tags(repo)).toContain("loop/ticket-started/one");
    // The state pointer names the ticket.
    expect(
      readFileSync(join(repo, "docs", "tasks", "state.yaml"), "utf-8"),
    ).toContain("task: one");
    // The report names the landed outcome.
    expect(report.text).toContain("landed");
    expect(report.text).toContain("one");
  });
});

// ─── Criterion 2: a bug ticket runs the lean chain ───────────────────────────

describe("a bug ticket runs the lean chain", () => {
  test("verification and the deviation report both run", async () => {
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
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(bus.requests.map((r) => r.nodeId)).toEqual([
      "tdd.one",
      "verify.one",
      "deviation.one",
      "land.one",
    ]);
    expect(report.chain?.refs.deviation).toBe("deviation.one");
    expect(report.chain?.deviation).toBeDefined();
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
      (args) =>
        args[0] === "branch" &&
        args[1] === "ticket/one" &&
        args[2] === "effort/demo",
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
        ? structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: [],
          })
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

// ─── Linear ticket landing and stale branch refresh ──────────────────────────

describe("linear ticket landing and stale branch refresh", () => {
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

  test("a current ticket branch is not rebased, no origin fetch runs, and landing is one semantic squash commit", async () => {
    const repo = makeRepo();
    const gitCalls: string[][] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one passing"]);
        write(join(repo, "ticket-one.txt"), "one\ntwo\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one more"]);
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
    // The two WIP commits collapsed into one semantic squash commit, with no
    // merge commit and no WIP noise on the effort branch.
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual(["ticket(one): One", "fixture"]);
    expect(parentCount(repo)).toBe(1);
    expect(
      logSubjects(repo).some((subject) => subject.startsWith("wip:")),
    ).toBe(false);
    expect(commitCount(repo)).toBe(2);
    expect(existsSync(join(repo, "ticket-one.txt"))).toBe(true);
    // The refresh checked ancestry before verification and before landing, ran
    // no rebase because the branch was current, and never fetched.
    expect(
      gitCalls.filter(
        (args) =>
          args[0] === "merge-base" &&
          args[1] === "--is-ancestor" &&
          args[2] === "effort/demo",
      ),
    ).toHaveLength(2);
    expect(gitCalls.some((args) => args[0] === "rebase")).toBe(false);
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
  });

  test("a stale ticket branch is rebased onto the local effort branch and re-gated before verification", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    // The ticket branch was created off the effort branch and committed to.
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    write(join(repo, "ticket-one.txt"), "one\n");
    runGit(repo, ["add", "ticket-one.txt"]);
    runGit(repo, ["commit", "-q", "-m", "wip: one"]);
    // Another ticket then landed on the effort branch, leaving it stale.
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    write(join(repo, "blocker.txt"), "blocker\n");
    runGit(repo, ["add", "blocker.txt"]);
    runGit(repo, ["commit", "-q", "-m", "ticket(zero): Zero"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);

    const gitCalls: string[][] = [];
    let rebasedBeforeVerify = false;
    let blockerVisibleAtVerify = false;
    let gateRuns = 0;
    let gateRunsAtVerify = -1;
    const runCommand: CommandRun = async () => {
      gateRuns += 1;
      return { code: 0, output: "", durationMs: 0 };
    };
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        rebasedBeforeVerify = isAncestor(repo, "effort/demo", "HEAD");
        blockerVisibleAtVerify = existsSync(join(repo, "blocker.txt"));
        gateRunsAtVerify = gateRuns;
        return structured({ verdict: "pass", findings: [] });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls), runCommand },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    // The rebase ran before verification, so the verifier saw the blocker's code.
    expect(rebasedBeforeVerify).toBe(true);
    expect(blockerVisibleAtVerify).toBe(true);
    // The clean stale rebase re-ran the command gate before verification.
    expect(gateRunsAtVerify).toBe(2);
    expect(gateRuns).toBe(2);
    // Exactly one rebase ran; the pre-land refresh found the branch current.
    expect(gitCalls.filter((args) => args[0] === "rebase")).toEqual([
      ["rebase", "--autostash", "effort/demo"],
    ]);
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
    // The effort branch carries the blocker commit and one squash commit.
    expect(logSubjects(repo)).toEqual([
      "ticket(one): One",
      "ticket(zero): Zero",
      "fixture",
    ]);
    expect(commitCount(repo)).toBe(3);
    expect(
      logSubjects(repo).some((subject) => subject.startsWith("wip:")),
    ).toBe(false);
  });

  test("recovers the ticket branch checkout at the top of the implementation cycle after a failed landing left the effort branch checked out", async () => {
    const repo = makeRepo();
    const branchesAtTdd: string[] = [];
    const ticketBranchPresentAtTdd: boolean[] = [];
    let landAttempts = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        branchesAtTdd.push(currentBranch(repo));
        ticketBranchPresentAtTdd.push(branches(repo).includes("ticket/one"));
        if (!existsSync(join(repo, "ticket-one.txt"))) {
          write(join(repo, "ticket-one.txt"), "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["ticket-one.txt"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        landAttempts += 1;
        if (landAttempts === 1) {
          // A failed landing that switched to the effort branch and left it checked out.
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          return structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: [],
          });
        }
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    // Rung 2's attempt began on the ticket branch again, back from the failed landing.
    expect(branchesAtTdd).toEqual(["ticket/one", "ticket/one"]);
    expect(ticketBranchPresentAtTdd).toEqual([true, true]);
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual(["ticket(one): One", "fixture"]);
  });

  test("a conflicted squash landing is repaired, re-verified, and retried as already applied, deleting the ticket branch", async () => {
    const repo = makeRepo();
    const gitCalls: string[][] = [];
    const agents: string[] = [];
    let gateCalls = 0;
    let verifyCalls = 0;
    let landCalls = 0;
    let stagedAtRetry = "unset";
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "README.md"), "ticket\n");
        runGit(repo, ["add", "README.md"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        return structured({
          changed_paths: ["README.md"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-repairer") {
        write(join(repo, "README.md"), "ticket\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: "kept the ticket's README",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        landCalls += 1;
        if (landCalls === 1) {
          // The effort branch moved after the refresh, so the squash merge conflicts.
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          write(join(repo, "README.md"), "concurrent effort change\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
          try {
            runGit(repo, ["merge", "--squash", "ticket/one"]);
          } catch {
            // The conflicted squash merge is left in progress for the repairer.
          }
          return structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: unmergedPaths(repo),
          });
        }
        // The conflict repair already committed the ticket's diff onto the
        // effort branch, so the retry finds nothing left to stage and treats
        // the landing as merged, deleting the ticket branch.
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--squash", "ticket/one"]);
        stagedAtRetry = runGit(repo, [
          "diff",
          "--cached",
          "--name-only",
        ]).trim();
        runGit(repo, ["branch", "-D", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the operator must decide",
        });
      }
      return happyResponder(repo)(request);
    });
    const runCommand: CommandRun = async () => {
      gateCalls += 1;
      return { code: 0, output: "", durationMs: 0 };
    };

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls), runCommand },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(result.merged).toBe(true);
    expect(result.branch_deleted).toBe(true);
    expect(agents).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-land-worker",
    ]);
    expect(gateCalls).toBe(2);
    expect(verifyCalls).toBe(2);
    expect(stagedAtRetry).toBe("");
    const repairer = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    )!;
    expect(repairer.task).toContain("conflict_paths: README.md");
    expect(repairer.task).toContain(
      "last_failure: landing conflict: README.md",
    );
    expect(repairer.task).toContain("branch: ticket/one");
    // The repairer never commits; the chain commits the resolved squash as
    // the ticket's semantic landing commit, the retry deletes the ticket
    // branch, and the effort branch carries a ticket commit for the repair.
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual([
      "ticket(one): One",
      "ticket(zero): concurrent",
      "fixture",
    ]);
    expect(readFileSync(join(repo, "README.md"), "utf-8")).toBe("ticket\n");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticket: "one",
      rung: 1,
      trigger: "landing",
      outcome: "repaired",
      changed_paths: ["README.md"],
      reason: "kept the ticket's README",
    });
    expect(rows[0]!.detail).toContain("landing conflict: README.md");
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
  });

  test("a repaired landing conflict records every path the landing commit carried in the repair row", async () => {
    const repo = makeRepo();
    let landCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "README.md"), "ticket\n");
        write(join(repo, "notes.txt"), "ticket notes\n");
        runGit(repo, ["add", "README.md", "notes.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        return structured({
          changed_paths: ["README.md", "notes.txt"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        write(join(repo, "README.md"), "ticket\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: "resolved the README conflict",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        landCalls += 1;
        if (landCalls === 1) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          write(join(repo, "README.md"), "concurrent effort change\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
          try {
            runGit(repo, ["merge", "--squash", "ticket/one"]);
          } catch {
            // The conflicted squash merge is left in progress for the repairer.
          }
          return structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: unmergedPaths(repo),
          });
        }
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--squash", "ticket/one"]);
        runGit(repo, ["branch", "-D", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    // The squash merge staged the ticket's whole diff; the repairer resolved
    // only the conflicted README. The commit carried both paths, so the repair
    // row names both rather than only the repaired conflict path.
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.trigger).toBe("landing");
    expect(rows[0]!.changed_paths).toEqual(["README.md", "notes.txt"]);
    expect(readFileSync(join(repo, "notes.txt"), "utf-8")).toBe(
      "ticket notes\n",
    );
  });

  test("an unrepairable landing conflict aborts the merge cleanly and climbs with the repairer's reason", async () => {
    const repo = makeRepo();
    let diagnosticState: {
      status: string;
      unmerged: string[];
      branches: string[];
      squashMessage: boolean;
      log: string[];
    } | null = null;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const readme = join(repo, "README.md");
        if (!readFileSync(readme, "utf-8").startsWith("ticket")) {
          write(readme, "ticket\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["README.md"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        return structured({
          outcome: "unrepairable",
          changed_paths: [],
          reason: "the conflict needs a design decision",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        write(join(repo, "README.md"), "concurrent effort change\n");
        runGit(repo, ["add", "README.md"]);
        runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
        try {
          runGit(repo, ["merge", "--squash", "ticket/one"]);
        } catch {
          // The conflicted squash merge is left in progress for the repairer.
        }
        return structured({
          merged: false,
          branch_deleted: false,
          conflict_paths: unmergedPaths(repo),
        });
      }
      if (request.agent === "loop-diagnostic") {
        diagnosticState = {
          status: statusPorcelain(repo),
          unmerged: unmergedPaths(repo),
          branches: branches(repo),
          squashMessage: existsSync(join(repo, ".git", "SQUASH_MSG")),
          log: logSubjects(repo, "effort/demo"),
        };
        return structured({
          outcome: "escalate",
          proposal: "the operator must decide",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const rows = readJournal("demo", repo).filter((row) => row.kind === "rung");
    const firstEnd = rows.find(
      (row: any) =>
        row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as any;
    expect(firstEnd?.outcome).toBe("failed");
    expect(firstEnd?.step).toBe("repair");
    expect(String(firstEnd?.detail)).toContain(
      "landing repair unrepairable: the conflict needs a design decision",
    );
    expect(
      repairRows("demo", repo).every((row) => row.outcome === "unrepairable"),
    ).toBe(true);
    // The conflicted squash merge was aborted before the next attempt: no
    // conflict entries, no merge message, and the ticket branch is intact.
    expect(diagnosticState).not.toBeNull();
    expect(diagnosticState!.unmerged).toEqual([]);
    expect(diagnosticState!.squashMessage).toBe(false);
    // The loop's own dirty state pointer survives the merge abort.
    expect(diagnosticState!.status).toBe("M docs/tasks/state.yaml");
    expect(diagnosticState!.branches).toContain("effort/demo");
    expect(diagnosticState!.branches).toContain("ticket/one");
    expect(diagnosticState!.log).toContain("ticket(zero): concurrent");
    expect(diagnosticState!.log).not.toContain("ticket(one): One");
  });

  test("a verifier refusal after a landing conflict repair feeds the findings to the repairer instead of re-entering implementation", async () => {
    const repo = makeRepo();
    const agents: string[] = [];
    let tddCalls = 0;
    let verifyCalls = 0;
    let landCalls = 0;
    let repairCalls = 0;
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["README.md"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        if (verifyCalls === 2) {
          return structured({
            verdict: "refuse",
            findings: ["tests/one.test.ts failed"],
          });
        }
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-repairer") {
        repairCalls += 1;
        if (repairCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          return structured({
            outcome: "repaired",
            changed_paths: ["README.md"],
            reason: "kept the ticket's README",
            contract_change: "",
          });
        }
        write(join(repo, "tests-fix.txt"), "answered the refusal\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["tests-fix.txt"],
          reason: "answered the verifier findings",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        landCalls += 1;
        if (landCalls === 1) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          write(join(repo, "README.md"), "concurrent effort change\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
          try {
            runGit(repo, ["merge", "--squash", "ticket/one"]);
          } catch {
            // The conflicted squash merge is left in progress for the repairer.
          }
          return structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: unmergedPaths(repo),
          });
        }
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--squash", "ticket/one"]);
        runGit(repo, ["branch", "-D", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the refusal could not be repaired",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    // No second implementation dispatch and no duplicate squash: the refusal
    // was answered by the repairer on the effort branch and the landing retry
    // deleted the ticket branch.
    expect(tddCalls).toBe(1);
    expect(verifyCalls).toBe(3);
    expect(landCalls).toBe(2);
    expect(repairCalls).toBe(2);
    expect(agents).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-land-worker",
    ]);
    const repairer = bus.requests.filter(
      (request) => request.agent === "loop-repairer",
    )[1]!;
    expect(repairer.task).toContain(
      "verification refused: tests/one.test.ts failed",
    );
    expect(repairer.task).toContain("effort_branch: effort/demo");
    expect(repairer.task).not.toContain("conflict_paths:");
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual([
      "fix(repair): repair the landing failure for one",
      "ticket(one): One",
      "ticket(zero): concurrent",
      "fixture",
    ]);
    expect(readFileSync(join(repo, "tests-fix.txt"), "utf-8")).toBe(
      "answered the refusal\n",
    );
    const rows = repairRows("demo", repo).filter((row) => row.rung === 1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.changed_paths).toEqual(["README.md"]);
    expect(rows[1]!.changed_paths).toEqual(["tests-fix.txt"]);
    expect(rows[1]!.detail).toContain(
      "verification refused: tests/one.test.ts failed",
    );
  });

  test("a spirit divergence on a landed refusal records the deviation without sending anyone back and still repairs the landing", async () => {
    const repo = makeRepo();
    let tddCalls = 0;
    let verifyCalls = 0;
    let landCalls = 0;
    let repairCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["README.md"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        if (verifyCalls === 2) {
          return structured({
            verdict: "refuse",
            findings: ["the mission wording was dropped"],
            spirit_divergence: true,
            fix_feasible: true,
            feasibility_reason: "bounded rework without behaviour change",
            send_back: "restore the mission wording",
          });
        }
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-repairer") {
        repairCalls += 1;
        if (repairCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          return structured({
            outcome: "repaired",
            changed_paths: ["README.md"],
            reason: "kept the ticket's README",
            contract_change: "",
          });
        }
        write(join(repo, "tests-fix.txt"), "answered the refusal\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["tests-fix.txt"],
          reason: "answered the verifier findings",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        landCalls += 1;
        if (landCalls === 1) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          write(join(repo, "README.md"), "concurrent effort change\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
          try {
            runGit(repo, ["merge", "--squash", "ticket/one"]);
          } catch {
            // The conflicted squash merge is left in progress for the repairer.
          }
          return structured({
            merged: false,
            branch_deleted: false,
            conflict_paths: unmergedPaths(repo),
          });
        }
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--squash", "ticket/one"]);
        runGit(repo, ["branch", "-D", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(tddCalls).toBe(1);
    // The conflict repair and the refusal's repair spend the rung's two units:
    // the send-back branch takes no third unit, so the landing completes.
    expect(repairCalls).toBe(2);
    // The send-back guidance reached no worker: the repairer reads its failure
    // detail only, and no implementation dispatch runs again.
    const repairer = bus.requests.filter(
      (request) => request.agent === "loop-repairer",
    )[1]!;
    expect(repairer.task).not.toContain("restore the mission wording");
    expect(repairer.task).toContain(
      "verification refused: the mission wording was dropped",
    );
    // The divergence is recorded once, with no send-back decision attached.
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual(["recorded"]);
    expect(rows[0]).toMatchObject({
      categories: ["spec"],
      disposition: "recorded",
    });
    expect(rows[0]!.divergences).toEqual(["the mission wording was dropped"]);
    expect(rows[0]!.decision).toBeUndefined();
  });

  test("a verifier refusal that outlasts the allowance after a landing conflict repair climbs with the findings", async () => {
    const repo = makeRepo();
    const agents: string[] = [];
    let tddCalls = 0;
    let verifyCalls = 0;
    let repairCalls = 0;
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          runGit(repo, ["add", "README.md"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
          return structured({
            changed_paths: ["README.md"],
            test_files: [],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        // Rung 2 starts a fresh attempt after the climb; stop it so the test
        // ends on rung 1's failure evidence.
        return {
          transport: { status: "failed", error: "the worker stopped" },
        };
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        return verifyCalls === 1
          ? structured({ verdict: "pass", findings: [] })
          : structured({
              verdict: "refuse",
              findings: ["tests/one.test.ts failed"],
            });
      }
      if (request.agent === "loop-repairer") {
        repairCalls += 1;
        if (repairCalls === 1) {
          write(join(repo, "README.md"), "ticket\n");
          return structured({
            outcome: "repaired",
            changed_paths: ["README.md"],
            reason: "kept the ticket's README",
            contract_change: "",
          });
        }
        write(join(repo, "tests-fix.txt"), "answered the refusal\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["tests-fix.txt"],
          reason: "answered the verifier findings",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        write(join(repo, "README.md"), "concurrent effort change\n");
        runGit(repo, ["add", "README.md"]);
        runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
        try {
          runGit(repo, ["merge", "--squash", "ticket/one"]);
        } catch {
          // The conflicted squash merge is left in progress for the repairer.
        }
        return structured({
          merged: false,
          branch_deleted: false,
          conflict_paths: unmergedPaths(repo),
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the allowance is spent",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // Rung 1 fed the refusal to the repairer on the effort branch, then climbed
    // with the findings once the shared allowance was spent; it never re-entered
    // the implementation cycle before the climb.
    expect(agents.slice(0, 8)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-repairer",
      "loop-slice-verifier",
    ]);
    const firstEnd = readJournal("demo", repo).find(
      (row: any) =>
        row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as any;
    expect(firstEnd?.outcome).toBe("failed");
    expect(firstEnd?.step).toBe("verify");
    expect(String(firstEnd?.detail)).toContain(
      "verification refused: tests/one.test.ts failed (the rung's recovery allowance was spent)",
    );
    expect(
      repairRows("demo", repo).filter((row) => row.rung === 1),
    ).toHaveLength(2);
  });

  test("a landing conflict that keeps returning exhausts the recovery allowance and climbs with its failure detail", async () => {
    const repo = makeRepo();
    let tddCalls = 0;
    let repairCalls = 0;
    let diagnosticRuns = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          write(join(repo, "work.txt"), "one\n");
          runGit(repo, ["add", "work.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["work.txt"],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        repairCalls += 1;
        write(join(repo, "work.txt"), `repaired ${repairCalls}\n`);
        return structured({
          outcome: "repaired",
          changed_paths: ["work.txt"],
          reason: "resolved the conflict",
          contract_change: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        return structured({
          merged: false,
          branch_deleted: false,
          conflict_paths: ["work.txt"],
        });
      }
      if (request.agent === "loop-diagnostic") {
        diagnosticRuns += 1;
        return structured({
          outcome: "escalate",
          proposal: "the operator must decide",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(diagnosticRuns).toBe(1);
    // Two repairs consume the rung's allowance; the third conflicting landing
    // climbs without dispatching a third repair.
    expect(repairCalls).toBe(4);
    const firstEnd = readJournal("demo", repo).find(
      (row: any) =>
        row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as any;
    expect(firstEnd?.outcome).toBe("failed");
    expect(firstEnd?.step).toBe("repair");
    expect(String(firstEnd?.detail)).toContain(
      "landing repair unavailable: the rung's recovery allowance was spent",
    );
    const repairs = repairRows("demo", repo).filter((row) => row.rung === 1);
    expect(repairs).toHaveLength(2);
    expect(repairs.every((row) => row.trigger === "landing")).toBe(true);
    expect(repairs.every((row) => row.outcome === "repaired")).toBe(true);
  });

  test("a refresh conflict is repaired, the rebase continues, and the gate and verification run again", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    write(join(repo, "README.md"), "ticket\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "wip: one"]);
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    write(join(repo, "README.md"), "concurrent effort change\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);

    const gitCalls: string[][] = [];
    const agents: string[] = [];
    let gateCalls = 0;
    let verifyCalls = 0;
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        write(join(repo, "README.md"), "resolved\n");
        return structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: "resolved the conflict",
          contract_change: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        return structured({ verdict: "pass", findings: [] });
      }
      return happyResponder(repo)(request);
    });
    const runCommand: CommandRun = async () => {
      gateCalls += 1;
      return { code: 0, output: "", durationMs: 0 };
    };

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls), runCommand },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(agents).toEqual([
      "loop-tdd-worker",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(gateCalls).toBe(2);
    expect(verifyCalls).toBe(1);
    const repairer = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    )!;
    expect(repairer.task).toContain("conflict_paths: README.md");
    expect(repairer.task).toContain(
      "last_failure: branch refresh conflict: README.md",
    );
    expect(gitCalls).toContainEqual(["rebase", "--autostash", "effort/demo"]);
    expect(gitCalls).toContainEqual([
      "-c",
      "core.editor=true",
      "rebase",
      "--continue",
    ]);
    expect(gitCalls).not.toContainEqual(["rebase", "--abort"]);
    expect(
      gitCalls.some((args) =>
        args.some((arg) => arg.includes("fix(repair): repair the refresh")),
      ),
    ).toBe(true);
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual([
      "ticket(one): One",
      "ticket(zero): concurrent",
      "fixture",
    ]);
    expect(readFileSync(join(repo, "README.md"), "utf-8")).toBe("resolved\n");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticket: "one",
      rung: 1,
      trigger: "refresh",
      outcome: "repaired",
      changed_paths: ["README.md"],
      reason: "resolved the conflict",
    });
    expect(rows[0]!.detail).toContain("branch refresh conflict: README.md");
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
  });

  test("an exhausted refresh conflict repair aborts the rebase cleanly and climbs with its failure detail", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    write(join(repo, "README.md"), "ticket\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "wip: one"]);
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    write(join(repo, "README.md"), "concurrent effort change\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);

    const gitCalls: string[][] = [];
    const agents: string[] = [];
    let diagnosticState: {
      branch: string;
      status: string;
      unmerged: string[];
      rebaseInProgress: boolean;
      branches: string[];
      log: string[];
      readme: string;
    } | null = null;
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        return structured({
          outcome: "unrepairable",
          changed_paths: [],
          reason: "the conflict needs a design decision",
          contract_change: "",
        });
      }
      if (request.agent === "loop-diagnostic") {
        diagnosticState = {
          branch: currentBranch(repo),
          status: statusPorcelain(repo),
          unmerged: unmergedPaths(repo),
          rebaseInProgress:
            existsSync(join(repo, ".git", "rebase-merge")) ||
            existsSync(join(repo, ".git", "rebase-apply")),
          branches: branches(repo),
          log: logSubjects(repo, "effort/demo"),
          readme: readFileSync(join(repo, "README.md"), "utf-8"),
        };
        return structured({
          outcome: "escalate",
          proposal: "the operator must decide",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // Verification, deviation and landing never ran because the refresh conflicted first.
    expect(agents).not.toContain("loop-slice-verifier");
    expect(agents).not.toContain("loop-deviation-reporter");
    expect(agents).not.toContain("loop-land-worker");
    expect(gitCalls).toContainEqual(["rebase", "--autostash", "effort/demo"]);
    expect(gitCalls).toContainEqual(["rebase", "--abort"]);
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
    const rows = readJournal("demo", repo).filter((row) => row.kind === "rung");
    const firstEnd = rows.find(
      (row: any) =>
        row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as any;
    expect(firstEnd?.outcome).toBe("failed");
    expect(firstEnd?.step).toBe("repair");
    expect(String(firstEnd?.detail)).toContain(
      "refresh repair unrepairable: the conflict needs a design decision",
    );
    expect(repairRows("demo", repo)).toHaveLength(2);
    // The rebase was aborted cleanly: the ticket branch is restored with the
    // conflict gone and the chain's dirty state pointer reapplied by the
    // autostash.
    expect(diagnosticState).not.toBeNull();
    expect(diagnosticState!.branch).toBe("ticket/one");
    expect(diagnosticState!.status).toBe("M docs/tasks/state.yaml");
    expect(diagnosticState!.unmerged).toEqual([]);
    expect(diagnosticState!.rebaseInProgress).toBe(false);
    expect(diagnosticState!.branches).toContain("ticket/one");
    expect(diagnosticState!.readme).toBe("ticket\n");
    expect(diagnosticState!.log).not.toContain("ticket(one): One");
  });

  test("a refresh conflict on two commits is repaired round by round, rebased, and landed while the allowance lasts", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    write(join(repo, "README.md"), "ticket one\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "wip: one"]);
    write(join(repo, "README.md"), "ticket two\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "wip: two"]);
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    write(join(repo, "README.md"), "concurrent effort change\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);

    const gitCalls: string[][] = [];
    const agents: string[] = [];
    let repairs = 0;
    const repairTasks: string[] = [];
    let gateCalls = 0;
    let verifyCalls = 0;
    const bus = stubBus((request) => {
      agents.push(request.agent);
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        repairs += 1;
        repairTasks.push(request.task);
        write(join(repo, "README.md"), `resolved ${repairs}\n`);
        return structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: `resolved conflict ${repairs}`,
          contract_change: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        return structured({ verdict: "pass", findings: [] });
      }
      return happyResponder(repo)(request);
    });
    const runCommand: CommandRun = async () => {
      gateCalls += 1;
      return { code: 0, output: "", durationMs: 0 };
    };

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls), runCommand },
      INPUT,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(agents).toEqual([
      "loop-tdd-worker",
      "loop-repairer",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(gateCalls).toBe(2);
    expect(verifyCalls).toBe(1);
    for (const task of repairTasks) {
      expect(task).toContain("conflict_paths: README.md");
      expect(task).toContain(
        "last_failure: branch refresh conflict: README.md",
      );
    }
    expect(
      gitCalls.filter(
        (args) =>
          args[0] === "-c" &&
          args[1] === "core.editor=true" &&
          args[2] === "rebase" &&
          args[3] === "--continue",
      ),
    ).toHaveLength(2);
    expect(gitCalls).not.toContainEqual(["rebase", "--abort"]);
    expect(currentBranch(repo)).toBe("effort/demo");
    expect(branches(repo)).toEqual(["effort/demo"]);
    expect(logSubjects(repo)).toEqual([
      "ticket(one): One",
      "ticket(zero): concurrent",
      "fixture",
    ]);
    expect(readFileSync(join(repo, "README.md"), "utf-8")).toBe("resolved 2\n");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        ticket: "one",
        rung: 1,
        trigger: "refresh",
        outcome: "repaired",
        changed_paths: ["README.md"],
      });
      expect(row.detail).toContain("branch refresh conflict: README.md");
    }
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
  });

  test("a further refresh conflict past the recovery allowance aborts the rebase and climbs with its failure detail", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    runGit(repo, ["branch", "ticket/one", "effort/demo"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    for (const content of ["ticket one", "ticket two", "ticket three"]) {
      write(join(repo, "README.md"), `${content}\n`);
      runGit(repo, ["add", "README.md"]);
      runGit(repo, ["commit", "-q", "-m", `wip: ${content}`]);
    }
    runGit(repo, ["checkout", "-q", "effort/demo"]);
    write(join(repo, "README.md"), "concurrent effort change\n");
    runGit(repo, ["add", "README.md"]);
    runGit(repo, ["commit", "-q", "-m", "ticket(zero): concurrent"]);
    runGit(repo, ["checkout", "-q", "ticket/one"]);

    const gitCalls: string[][] = [];
    let repairs = 0;
    let diagnosticState: {
      branch: string;
      status: string;
      unmerged: string[];
      rebaseInProgress: boolean;
      branches: string[];
      readme: string;
    } | null = null;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-repairer") {
        repairs += 1;
        write(join(repo, "README.md"), `resolved ${repairs}\n`);
        return structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: `resolved conflict ${repairs}`,
          contract_change: "",
        });
      }
      if (request.agent === "loop-diagnostic") {
        diagnosticState = {
          branch: currentBranch(repo),
          status: statusPorcelain(repo),
          unmerged: unmergedPaths(repo),
          rebaseInProgress:
            existsSync(join(repo, ".git", "rebase-merge")) ||
            existsSync(join(repo, ".git", "rebase-apply")),
          branches: branches(repo),
          readme: readFileSync(join(repo, "README.md"), "utf-8"),
        };
        return structured({
          outcome: "escalate",
          proposal: "the operator must decide",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo, gitCalls) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // Each rung's two repairs exhausted the allowance; the third conflict in
    // the rebase climbed instead of dispatching another repair.
    expect(repairs).toBe(4);
    const rows = repairRows("demo", repo);
    expect(rows.filter((row) => row.rung === 1)).toHaveLength(2);
    const rungRows = readJournal("demo", repo).filter(
      (row) => row.kind === "rung",
    );
    const firstEnd = rungRows.find(
      (row: any) =>
        row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as any;
    expect(firstEnd?.outcome).toBe("failed");
    expect(firstEnd?.step).toBe("repair");
    expect(String(firstEnd?.detail)).toContain(
      "refresh repair unavailable: the rung's recovery allowance was spent",
    );
    expect(gitCalls).toContainEqual(["rebase", "--autostash", "effort/demo"]);
    expect(gitCalls).toContainEqual(["rebase", "--abort"]);
    expect(
      gitCalls.some(
        (args) =>
          args[0] === "fetch" || args[0] === "pull" || args.includes("origin"),
      ),
    ).toBe(false);
    // The rebase was aborted cleanly and the autostashed state pointer restored.
    expect(diagnosticState).not.toBeNull();
    expect(diagnosticState!.branch).toBe("ticket/one");
    expect(diagnosticState!.status).toBe("M docs/tasks/state.yaml");
    expect(diagnosticState!.unmerged).toEqual([]);
    expect(diagnosticState!.rebaseInProgress).toBe(false);
    expect(diagnosticState!.branches).toContain("ticket/one");
    expect(diagnosticState!.readme).toBe("ticket three\n");
  });

  test("the final effort landing keeps the profile merge mode and flag while ticket landing squashes", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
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

    expect(result.ok).toBe(true);
    // The profile's merge mode and flag still resolve for the effort close.
    const close = phaseBrief(
      repo,
      { name: "finalize-effort", effort: "demo" },
      isolatedSettings(repo),
    );
    expect(close.branch).toBe("effort/demo");
    expect(close.trunkMerge).toBe("local");
    expect(close.merge).toBe("--no-ff");
    // The ticket land task still carries the profile flag, yet the landing
    // itself is one squash commit with a single parent and no merge commit.
    const landTask = bus.requests.find(
      (request) => request.agent === "loop-land-worker",
    )!.task;
    expect(landTask).toContain("merge_flag: --no-ff");
    expect(landTask).toContain("effort_branch: effort/demo");
    expect(logSubjects(repo)[0]).toBe("ticket(one): One");
    expect(parentCount(repo)).toBe(1);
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
    runGit(repo, [
      "commit",
      "-q",
      "-m",
      "wip: partial work from the interrupted run",
    ]);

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
    expect(gitCalls).toContainEqual([
      "tag",
      "--no-sign",
      "loop/ticket-started/one",
    ]);
    expect(tags(repo)).toContain("loop/ticket-started/one");
  });

  test("a git failure other than an already-existing branch still stops the chain as failed at branch", async () => {
    const repo = makeRepo();
    const baseGit = gitRunner(repo);
    const git = async (args: string[]): Promise<string> => {
      if (args[0] === "branch")
        throw new Error("fatal: could not create branch");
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
  const CONTENTS =
    "# Uncertain\n\nShould the schema live in one file or two?\n";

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
      if (command !== "git")
        return { code: 1, stdout: "", stderr: `unexpected command ${command}` };
      try {
        return { code: 0, stdout: runGit(repo, args), stderr: "" };
      } catch (error) {
        return {
          code: 1,
          stdout: "",
          stderr: error instanceof Error ? error.message : String(error),
        };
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
    const asked: Array<{
      effort: string;
      ticket: string;
      path: string;
      contents: string;
    }> = [];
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
    expect(readFileSync(join(repo, RESOLUTION), "utf-8")).toBe(
      `${RESOLUTION_TEXT}\n`,
    );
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

  test("a recorded resolution stays in the worker's context when the attempt climbs to the next rung", async () => {
    const repo = makeRepo();
    let tddCalls = 0;
    const bus = stubBus((request) => {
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
        if (tddCalls === 2) {
          // The resumed worker's own failure climbs from rung 1 to rung 2.
          return { transport: { status: "failed", error: "worker crashed" } };
        }
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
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
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(3);
    // The rung 1 retry after the resolution carries it, and the rung 2 dispatch
    // carries it again: the ladder's fresh attempt does not drop the decision.
    expect(tdd[1]!.task).toContain(`context: ${RESOLUTION}`);
    expect(tdd[2]!.task).toContain(`context: ${RESOLUTION}`);
    expect(report.chain?.resolution_path).toBe(RESOLUTION);
  });

  test("the registered command puts the contents to the operator through the session confirmation seam", async () => {
    const repo = makeRepo();
    const bus = uncertainBus(repo);
    interface CommandOptions {
      handler: (args: string, ctx: unknown) => Promise<void>;
    }
    const commands = new Map<string, CommandOptions>();
    registerLoopCommand({
      registerCommand: (name: string, options: CommandOptions) =>
        commands.set(name, options),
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
    expect(confirms[0]!.message).toContain(
      "Should the schema live in one file or two?",
    );
    expect(existsSync(join(repo, RESOLUTION))).toBe(false);
    expect(existsSync(join(repo, UNCERTAINTY))).toBe(true);
    expect(notified.join("\n")).toContain(
      "Should the schema live in one file or two?",
    );
  });
});

// ─── The uncertainty decline: the tree stays re-derivable and the stop is reported ─

describe("a declined or absent uncertainty answer", () => {
  const UNCERTAINTY = "docs/tasks/demo/tickets/one/.work/uncertainty.md";
  const RESOLUTION = "docs/tasks/demo/tickets/one/.work/resolution.md";
  const WORK_DIR = "docs/tasks/demo/tickets/one/.work";
  const CONTENTS =
    "# Uncertain\n\nShould the schema live in one file or two?\n";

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
    expect(
      readFileSync(
        join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
        "utf-8",
      ),
    ).toBe(ticketDoc);
  }

  test.each([
    ["null", null],
    ["an empty string", "   "],
    ["undefined", undefined],
  ])(
    "an operator answering %s leaves the tree re-derivable and reports the stop",
    async (_label, answer) => {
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
    },
  );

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

// ─── The deviation policy: record-and-continue replaces the hard scope stop ──

describe("the deviation policy", () => {
  const DIVERGENCE = "added src/extra.ts, which the architecture does not name";
  const REPORT = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
  const BRIEF = {
    ticketBranch: "ticket/one",
    effortBranch: "effort/demo",
    mergeFlag: "--no-ff",
    pushPolicy: "always",
  };
  const TDD_FIELDS = {
    changed_paths: [],
    test_files: [],
    uncertainty_stop: false,
    planning_work: "",
  };
  const CLEAN = {
    divergences: [],
    out_of_scope: false,
    api_surface_changed: false,
    categories: [],
    spirit_divergence: false,
    fix_feasible: false,
    feasibility_reason: "",
    send_back: "",
  };

  function handlerFor(repo: string, bus: StubBus) {
    return createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });
  }

  test("a clean deviation report lands with no ledger row while the chain result still carries the report", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      if (request.agent === "loop-deviation-reporter") return structured(CLEAN);
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    // The clean judgment names no divergence, so no ledger row is written.
    expect(deviationRows("demo", repo)).toEqual([]);
    // The per-ticket report result still rides the chain result unchanged.
    expect(report.chain?.deviation).toMatchObject({
      divergences: [],
      out_of_scope: false,
      api_surface_changed: false,
      categories: [],
      spirit_divergence: false,
      fix_feasible: false,
      feasibility_reason: "",
      send_back: "",
      disposition: "recorded",
    });
    expect(report.deviations).toEqual([]);
    expect(report.text).not.toContain("  deviations:");
  });

  test("records an out-of-scope or API-surface deviation and lands instead of stopping", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      if (request.agent === "loop-deviation-reporter")
        return structured({
          divergences: [DIVERGENCE],
          out_of_scope: true,
          api_surface_changed: true,
          categories: ["architecture", "scope"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(report.chain?.deviation).toEqual({
      divergences: [DIVERGENCE],
      out_of_scope: true,
      api_surface_changed: true,
      categories: ["architecture", "scope"],
      spirit_divergence: false,
      fix_feasible: false,
      feasibility_reason: "",
      send_back: "",
      disposition: "recorded",
    });
    const rows = deviationRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticket: "one",
      rung: 1,
      report_path: REPORT,
      categories: ["architecture", "scope"],
      divergences: [DIVERGENCE],
      out_of_scope: true,
      api_surface_changed: true,
      disposition: "recorded",
    });
    expect(report.text).not.toMatch(/scope stop/i);
    expect(report.worked).toEqual(["one"]);
  });

  test("a feasible spirit divergence is recorded, sent back with guidance through the allowance, and lands after the fix", async () => {
    const repo = makeRepo();
    let deviationCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const path = join(repo, "ticket-one.txt");
        if (!existsSync(path)) {
          write(path, "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
      }
      if (request.agent === "loop-slice-verifier") {
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        deviationCalls += 1;
        if (deviationCalls === 1) {
          return structured({
            divergences: ["the exported API lacks the planned method"],
            out_of_scope: false,
            api_surface_changed: true,
            categories: ["architecture"],
            spirit_divergence: true,
            fix_feasible: true,
            feasibility_reason: "bounded rework without behaviour change",
            send_back: "add the exported method",
          });
        }
        return structured(CLEAN);
      }
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    const tdd = bus.requests.filter((r) => r.agent === "loop-tdd-worker");
    expect(tdd[0]!.task).not.toContain("add the exported method");
    expect(tdd[1]!.task).toContain("add the exported method");
    // The second report was clean: only the sent-back row is written, while
    // the chain result still carries the clean report's judgment fields.
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual(["sent-back"]);
    expect(rows[0]!.decision).toContain("add the exported method");
    expect(report.chain?.deviation).toMatchObject({
      divergences: [],
      out_of_scope: false,
      api_surface_changed: false,
      categories: [],
      disposition: "recorded",
    });
  });

  test("a refusal's findings leave the findings pointer once a later verification passes", async () => {
    const repo = makeRepo();
    let verifyCalls = 0;
    let deviationCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const path = join(repo, "ticket-one.txt");
        if (!existsSync(path)) {
          write(path, "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
        return structured({
          changed_paths: ["ticket-one.txt"],
          test_files: ["tests/one.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        return verifyCalls === 1
          ? structured({
              verdict: "refuse",
              findings: ["tests/one.test.ts failed"],
            })
          : structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        deviationCalls += 1;
        if (deviationCalls === 1) {
          return structured({
            divergences: ["the exported API lacks the planned method"],
            out_of_scope: false,
            api_surface_changed: true,
            categories: ["architecture"],
            spirit_divergence: true,
            fix_feasible: true,
            feasibility_reason: "bounded rework without behaviour change",
            send_back: "add the exported method",
          });
        }
        return structured(CLEAN);
      }
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    const tdd = bus.requests.filter((r) => r.agent === "loop-tdd-worker");
    expect(tdd).toHaveLength(3);
    // The feedback cycle carries the refusal's findings, and the send-back
    // that re-enters the implementation cycle after the green verification
    // does not: the stale refusal is not handed to the worker again.
    expect(tdd[1]!.task).toContain("findings: tests/one.test.ts failed");
    expect(tdd[2]!.task).toContain("add the exported method");
    expect(tdd[2]!.task).not.toContain("findings:");
  });

  test("an infeasible spirit divergence records the deviation and climbs with the justification as evidence", async () => {
    const repo = makeRepo();
    const JUSTIFICATION =
      "near-complete rework of an initially out-of-scope module";
    const DIVERGENCE_TEXT = "the implementation must be rewritten";
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return structured(TDD_FIELDS);
      if (request.agent === "loop-slice-verifier")
        return structured({ verdict: "pass", findings: [] });
      if (request.agent === "loop-deviation-reporter")
        return structured({
          divergences: [DIVERGENCE_TEXT],
          out_of_scope: true,
          api_surface_changed: true,
          categories: ["scope"],
          spirit_divergence: true,
          fix_feasible: false,
          feasibility_reason: JUSTIFICATION,
          send_back: "",
        });
      if (request.agent === "loop-diagnostic")
        return structured({
          outcome: "escalate",
          proposal: "the deviation is infeasible",
        });
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("escalated");
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual([
      "escalated",
      "escalated",
    ]);
    expect(rows[0]!.reason).toContain(DIVERGENCE_TEXT);
    expect(rows[0]!.reason).toContain(JUSTIFICATION);
    expect(rows[0]!.reason).toContain("no feasible fix");
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain(JUSTIFICATION);
    expect(diagnostic?.task).toContain(DIVERGENCE_TEXT);
    expect(report.text).toContain(JUSTIFICATION);
  });

  test("a spirit divergence with no feasible-fix justification climbs with deviation evidence", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return structured(TDD_FIELDS);
      if (request.agent === "loop-slice-verifier")
        return structured({ verdict: "pass", findings: [] });
      if (request.agent === "loop-deviation-reporter")
        return structured({
          divergences: ["the work contradicts the ticket mission"],
          out_of_scope: false,
          api_surface_changed: false,
          categories: ["product"],
          spirit_divergence: true,
          fix_feasible: true,
          feasibility_reason: "",
          send_back: "",
        });
      if (request.agent === "loop-diagnostic")
        return structured({
          outcome: "escalate",
          proposal: "the agent could not justify a feasible fix",
        });
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("escalated");
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual([
      "escalated",
      "escalated",
    ]);
    expect(rows[0]!.reason).toContain("no feasibility justification");
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain("no feasibility justification");
  });

  test("an exhausted send-back allowance climbs with the deviation and justification", async () => {
    const repo = makeRepo();
    const JUSTIFICATION = "bounded rework without behaviour change";
    let deviationCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return structured(TDD_FIELDS);
      if (request.agent === "loop-slice-verifier")
        return structured({ verdict: "pass", findings: [] });
      if (request.agent === "loop-deviation-reporter") {
        deviationCalls += 1;
        return structured({
          divergences: ["the exported API lacks the planned method"],
          out_of_scope: false,
          api_surface_changed: true,
          categories: ["architecture"],
          spirit_divergence: true,
          fix_feasible: true,
          feasibility_reason: JUSTIFICATION,
          send_back: "add the exported method",
        });
      }
      if (request.agent === "loop-diagnostic")
        return structured({
          outcome: "escalate",
          proposal: "the send-backs kept repeating",
        });
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("escalated");
    expect(deviationCalls).toBe(6);
    expect(
      bus.requests.filter((r) => r.agent === "loop-tdd-worker"),
    ).toHaveLength(6);
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual([
      "sent-back",
      "sent-back",
      "escalated",
      "sent-back",
      "sent-back",
      "escalated",
    ]);
    expect(rows[2]!.reason).toContain("recovery allowance was spent");
    expect(rows[2]!.reason).toContain(JUSTIFICATION);
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain("recovery allowance was spent");
  });

  test("a deviation send-back with no remaining wall-clock budget climbs with deviation evidence", async () => {
    const repo = makeRepo();
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        now += 400;
        return structured(TDD_FIELDS);
      }
      if (request.agent === "loop-slice-verifier") {
        now += 100;
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        now += 5_000;
        return structured({
          divergences: ["the exported API lacks the planned method"],
          out_of_scope: false,
          api_surface_changed: true,
          categories: ["architecture"],
          spirit_divergence: true,
          fix_feasible: true,
          feasibility_reason: "bounded rework without behaviour change",
          send_back: "add the exported method",
        });
      }
      if (request.agent === "loop-diagnostic")
        return structured({
          outcome: "escalate",
          proposal: "the budget ran out before the send-back",
        });
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    try {
      const result = await runTicketChain(
        { cwd: repo, events: bus, git: gitRunner(repo) },
        {
          effort: "demo",
          ticket: "one",
          subtype: "feature",
          size: "m",
          brief: BRIEF,
          budgetMs: 1_000,
        },
      );

      expect(result.ok).toBe(false);
      expect(result.outcome).toBe("escalated");
      const rows = deviationRows("demo", repo);
      expect(rows.map((row) => row.disposition)).toEqual([
        "escalated",
        "escalated",
      ]);
      expect(rows[0]!.reason).toContain("wall-clock budget was spent");
      expect(rows[0]!.reason).toContain(
        "bounded rework without behaviour change",
      );
    } finally {
      clock.mockRestore();
    }
  });

  test("a bug ticket's deviation is recorded in the ledger and lands", async () => {
    const repo = makeRepo({ subtype: "bug", bugOnly: true });
    const DIVERGENCE_TEXT = "the fix changes behaviour the ticket did not name";
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "fixed\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: fix one"]);
      }
      if (request.agent === "loop-deviation-reporter")
        return structured({
          divergences: [DIVERGENCE_TEXT],
          out_of_scope: false,
          api_surface_changed: false,
          categories: ["product"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    const rows = deviationRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticket: "one",
      categories: ["product"],
      divergences: [DIVERGENCE_TEXT],
      disposition: "recorded",
    });
  });

  test("a verifier refusal carrying an infeasible spirit divergence records the deviation and climbs", async () => {
    const repo = makeRepo();
    const JUSTIFICATION = "heavy rework beyond the architecture intent";
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return structured(TDD_FIELDS);
      if (request.agent === "loop-slice-verifier")
        return structured({
          verdict: "refuse",
          findings: ["the design contradicts the ticket mission"],
          spirit_divergence: true,
          fix_feasible: false,
          feasibility_reason: JUSTIFICATION,
          send_back: "",
        });
      if (request.agent === "loop-diagnostic")
        return structured({
          outcome: "escalate",
          proposal: "the design diverges from the mission",
        });
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("escalated");
    expect(
      bus.requests.filter((r) => r.agent === "loop-tdd-worker"),
    ).toHaveLength(2);
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual([
      "escalated",
      "escalated",
    ]);
    expect(rows[0]).toMatchObject({
      categories: ["spec"],
      disposition: "escalated",
    });
    expect(rows[0]!.divergences).toContain(
      "the design contradicts the ticket mission",
    );
    expect(rows[0]!.reason).toContain(JUSTIFICATION);
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain(JUSTIFICATION);
  });

  test("a verifier refusal carrying a feasible spirit divergence sends guidance back to the worker", async () => {
    const repo = makeRepo();
    let verifyCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const path = join(repo, "ticket-one.txt");
        if (!existsSync(path)) {
          write(path, "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        if (verifyCalls === 1) {
          return structured({
            verdict: "refuse",
            findings: ["the mission wording was dropped"],
            spirit_divergence: true,
            fix_feasible: true,
            feasibility_reason: "bounded rework without behaviour change",
            send_back: "restore the mission wording",
          });
        }
        return structured({ verdict: "pass", findings: [] });
      }
      return happyResponder(repo)(request);
    });

    const report = await handlerFor(repo, bus)("demo", {});

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    const tdd = bus.requests.filter((r) => r.agent === "loop-tdd-worker");
    expect(tdd[1]!.task).toContain("restore the mission wording");
    const rows = deviationRows("demo", repo);
    expect(rows.map((row) => row.disposition)).toEqual(["sent-back"]);
  });
});

// ─── Deviation propagation: the ledger reaches later steps and tickets ────────

describe("deviation propagation through the chain", () => {
  const PRIOR_REPORT = "docs/tasks/demo/tickets/zero/deviation-reports/zero.md";
  const PRIOR_LINE = `deviations: ticket zero: recorded; categories: scope; report: ${PRIOR_REPORT}`;
  const CLEAN = {
    divergences: [],
    out_of_scope: false,
    api_surface_changed: false,
    categories: [],
    spirit_divergence: false,
    fix_feasible: false,
    feasibility_reason: "",
    send_back: "",
  };

  test("a prior ledger row reaches the implementation, verification, and deviation briefs", async () => {
    const repo = makeRepo();
    appendDeviationRow(
      "demo",
      {
        ticket: "zero",
        level: 0,
        rung: 1,
        report_path: PRIOR_REPORT,
        categories: ["scope"],
        divergences: ["ticket zero added an unplanned helper"],
        out_of_scope: true,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      }
      return happyResponder(repo)(request);
    });

    const report = await createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    })("demo", {});

    expect(report.ok).toBe(true);
    for (const agent of [
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
    ]) {
      const request = bus.requests.find((r) => r.agent === agent);
      expect(request, agent).toBeDefined();
      expect(request!.task, agent).toContain(PRIOR_LINE);
    }
    // The land worker does not allowlist the pointer.
    const land = bus.requests.find((r) => r.agent === "loop-land-worker");
    expect(land!.task).not.toContain("deviations:");
  });

  test("a deviation recorded in this chain reaches the next dispatch in the same chain", async () => {
    const repo = makeRepo();
    let deviationCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const path = join(repo, "ticket-one.txt");
        if (!existsSync(path)) {
          write(path, "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
      }
      if (request.agent === "loop-deviation-reporter") {
        deviationCalls += 1;
        if (deviationCalls === 1) {
          return structured({
            divergences: ["added a helper the ticket did not name"],
            out_of_scope: true,
            api_surface_changed: false,
            categories: ["scope"],
            spirit_divergence: true,
            fix_feasible: true,
            feasibility_reason: "bounded rework in scope",
            send_back: "add the exported method",
          });
        }
        return structured(CLEAN);
      }
      return happyResponder(repo)(request);
    });

    const report = await createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    })("demo", {});

    expect(report.ok).toBe(true);
    const sentBackLine =
      "deviations: ticket one: sent-back; categories: scope; report: " +
      "docs/tasks/demo/tickets/one/deviation-reports/one.md";
    for (const agent of ["loop-tdd-worker", "loop-slice-verifier"]) {
      const requests = bus.requests.filter((r) => r.agent === agent);
      expect(requests, agent).toHaveLength(2);
      expect(requests[0]!.task, agent).not.toContain("deviations:");
      expect(requests[1]!.task, agent).toContain(sentBackLine);
    }
  });

  test("a clean first ticket leaves no deviations pointer for the second ticket's steps", async () => {
    const repo = makeLoopRepo({
      prefix: "loop-chain",
      packageJson: false,
      commands: CHAIN_COMMANDS,
      tickets: [
        { slug: "one", title: "One", size: "m" },
        { slug: "two", title: "Two", size: "m" },
      ],
    }).repo;
    const ticketOf = (task: string): string =>
      /^ticket: (.+)$/m.exec(task)?.[1]?.trim() ?? "";
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-tdd-worker": {
          const slug = ticketOf(request.task);
          write(join(repo, `ticket-${slug}.txt`), `${slug}\n`);
          runGit(repo, ["add", `ticket-${slug}.txt`]);
          runGit(repo, ["commit", "-q", "-m", `wip: ${slug}`]);
          return structured({
            changed_paths: [`ticket-${slug}.txt`],
            test_files: [],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        case "loop-slice-verifier":
          return structured({ verdict: "pass", findings: [] });
        case "loop-deviation-reporter":
          return structured(CLEAN);
        case "loop-land-worker": {
          const slug = ticketOf(request.task);
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, ["merge", "--squash", `ticket/${slug}`]);
          runGit(repo, ["commit", "-q", "-m", `ticket(${slug}): ${slug}`]);
          runGit(repo, ["branch", "-D", `ticket/${slug}`]);
          return structured({
            merged: true,
            branch_deleted: true,
            conflict_paths: [],
          });
        }
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const brief = {
      ticketBranch: "ticket/one",
      effortBranch: "effort/demo",
      mergeFlag: "--no-ff",
      pushPolicy: "always",
    };
    const first = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        ticket: "one",
        subtype: "feature",
        size: "m",
        brief,
        budgetMs: 600000,
        level: 0,
        rung: 1,
      },
    );
    expect(first.outcome).toBe("landed");
    expect(deviationRows("demo", repo)).toEqual([]);
    const second = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        ticket: "two",
        subtype: "feature",
        size: "m",
        brief: { ...brief, ticketBranch: "ticket/two" },
        budgetMs: 600000,
        level: 0,
        rung: 1,
      },
    );
    expect(second.outcome).toBe("landed");

    for (const slug of ["one", "two"]) {
      for (const agent of [
        "loop-tdd-worker",
        "loop-slice-verifier",
        "loop-deviation-reporter",
      ]) {
        const request = bus.requests.find(
          (r) => r.agent === agent && ticketOf(r.task) === slug,
        );
        expect(request, `${agent} ${slug}`).toBeDefined();
        expect(request!.task, `${agent} ${slug}`).not.toContain("deviations:");
      }
    }
  });

  test("a later ticket's chain receives the deviation recorded by an earlier ticket", async () => {
    const repo = makeLoopRepo({
      prefix: "loop-chain",
      packageJson: false,
      commands: CHAIN_COMMANDS,
      tickets: [
        { slug: "one", title: "One", size: "m" },
        { slug: "two", title: "Two", size: "m" },
      ],
    }).repo;
    const ticketOf = (task: string): string =>
      /^ticket: (.+)$/m.exec(task)?.[1]?.trim() ?? "";
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-tdd-worker": {
          const slug = ticketOf(request.task);
          write(join(repo, `ticket-${slug}.txt`), `${slug}\n`);
          runGit(repo, ["add", `ticket-${slug}.txt`]);
          runGit(repo, ["commit", "-q", "-m", `wip: ${slug}`]);
          return structured({
            changed_paths: [`ticket-${slug}.txt`],
            test_files: [],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        case "loop-slice-verifier":
          return structured({ verdict: "pass", findings: [] });
        case "loop-deviation-reporter":
          return structured(
            ticketOf(request.task) === "one"
              ? {
                  divergences: ["out of scope bit"],
                  out_of_scope: true,
                  api_surface_changed: false,
                  categories: ["scope"],
                  spirit_divergence: false,
                  fix_feasible: false,
                  feasibility_reason: "",
                  send_back: "",
                }
              : CLEAN,
          );
        case "loop-land-worker": {
          const slug = ticketOf(request.task);
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, ["merge", "--squash", `ticket/${slug}`]);
          runGit(repo, ["commit", "-q", "-m", `ticket(${slug}): ${slug}`]);
          runGit(repo, ["branch", "-D", `ticket/${slug}`]);
          return structured({
            merged: true,
            branch_deleted: true,
            conflict_paths: [],
          });
        }
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const brief = {
      ticketBranch: "ticket/one",
      effortBranch: "effort/demo",
      mergeFlag: "--no-ff",
      pushPolicy: "always",
    };
    const first = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        ticket: "one",
        subtype: "feature",
        size: "m",
        brief,
        budgetMs: 600000,
        level: 0,
        rung: 1,
      },
    );
    expect(first.outcome).toBe("landed");
    const second = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        ticket: "two",
        subtype: "feature",
        size: "m",
        brief: { ...brief, ticketBranch: "ticket/two" },
        budgetMs: 600000,
        level: 0,
        rung: 1,
      },
    );
    expect(second.outcome).toBe("landed");

    const tddOne = bus.requests.filter(
      (r) => r.agent === "loop-tdd-worker" && ticketOf(r.task) === "one",
    );
    expect(tddOne[0]!.task).not.toContain("deviations:");
    const reportOne = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
    const tddTwo = bus.requests.filter(
      (r) => r.agent === "loop-tdd-worker" && ticketOf(r.task) === "two",
    );
    expect(tddTwo).toHaveLength(1);
    expect(tddTwo[0]!.task).toContain(
      `deviations: ticket one: recorded; categories: scope; report: ${reportOne}`,
    );
  });
});

// ─── The planning-work stop: a discovery mid-implementation hands back ───────

describe("the planning-work stop", () => {
  const PLANNING =
    "the config schema needs a research spike before this ticket can be implemented";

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
    expect(report.text).toContain("/wayfinder");
    expect(report.refusal).toContain(PLANNING);
    expect(report.refusal).toContain("/wayfinder");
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
      ".work",
      "architecture.md",
      "map.md",
      "spec.md",
      "tickets",
    ]);
    const ticketDoc = readFileSync(
      join(ticketsDir, "one", "ticket.md"),
      "utf-8",
    );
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
    const snapshotBefore = snapshot(
      join(repo, "docs", "tasks", "demo", "tickets"),
    );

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
    expect(snapshot(join(repo, "docs", "tasks", "demo", "tickets"))).toEqual(
      snapshotBefore,
    );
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

// ─── Criterion 6: the escalation ladder replaces the failure toolbelt ─────────

describe("the escalation ladder", () => {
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

  test("an atomic ticket's failure climbs rung 1 to rung 2 at 1.5x, then dispatches the diagnostic agent and escalates", async () => {
    const repo = makeRepo();
    let attempts = 0;
    const bus = stubBus((request) => {
      attempts += 1;
      if (request.agent === "loop-tdd-worker") {
        // Partial work before the failure leaves a diff for the diagnosis.
        write(join(repo, "README.md"), "# fixture\npartial work\n");
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "another run would not plausibly help",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      { ...INPUT, budgetMs: ticketBudgetMs("m") },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const tddRequests = bus.requests.filter(
      (r) => r.agent === "loop-tdd-worker",
    );
    expect(tddRequests).toHaveLength(2);
    expect(tddRequests.map((r) => r.nodeId)).toEqual(["tdd.one", "tdd-2.one"]);
    // Rung 1 uses the size budget and rung 2 raises it by 50 percent.
    expect(tddRequests[0]!.timeoutMs).toBe(ticketBudgetMs("m"));
    expect(tddRequests[1]!.timeoutMs).toBe(
      Math.round(ticketBudgetMs("m") * 1.5),
    );
    // The partial diff is carried into the diagnostic evidence.
    expect(result.escalation?.last_failure).toContain("README.md");
    expect(result.escalation?.proposal).toBe(
      "another run would not plausibly help",
    );
    // The final hand-back question names the three moves.
    expect(result.question).toContain("redeploy");
    expect(result.question).toContain("split");
    expect(result.question).toContain("return to planning");
    expect(result.reason).toBe(result.question);
    // Nothing landed and nothing was split.
    expect(result.created).toBeUndefined();
    expect(branches(repo)).toContain("ticket/one");
    expect(attempts).toBeGreaterThanOrEqual(3);
  });

  test("a non-atomic ticket no longer splits automatically; the ladder's diagnostic decides", async () => {
    const repo = makeRepo({
      ticketBody:
        "## What to build\n\nTwo pieces.\n\n## Acceptance criteria\n\n- [ ] First piece works.\n- [ ] Second piece works.\n",
    });
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return {
          transport: { status: "failed", error: "too much for one pass" },
        };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "ask the operator",
        });
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      { ...INPUT, budgetMs: ticketBudgetMs("m") },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(result.created).toBeUndefined();
    expect(
      bus.requests.filter((r) => r.agent === "loop-tdd-worker"),
    ).toHaveLength(2);
    expect(bus.requests.filter((r) => r.agent === "loop-split")).toHaveLength(
      0,
    );
    const original = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    expect(original).toContain("status: stable");
    expect(original).not.toContain("status: deprecated");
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

  test("a stated refusal sends its findings to the implementation worker and repeats implementation, gate, and verification", async () => {
    const repo = makeRepo();
    let verifyCalls = 0;
    let gateCalls = 0;
    const run: CommandRun = async () => {
      gateCalls += 1;
      return { code: 0, output: "", durationMs: 0 };
    };
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        if (!existsSync(join(repo, "ticket-one.txt"))) {
          write(join(repo, "ticket-one.txt"), "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        }
      }
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        if (verifyCalls === 1) {
          return structured({
            verdict: "refuse",
            findings: ["tests/one.test.ts failed"],
          });
        }
      }
      return happyResponder(repo)(request);
    });

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo), runCommand: run },
      INPUT,
    );

    expect(result.outcome).toBe("landed");
    expect(gateCalls).toBe(2);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    const tdd = bus.requests.filter((r) => r.agent === "loop-tdd-worker");
    expect(tdd).toHaveLength(2);
    expect(tdd[0]!.task).not.toContain("findings:");
    expect(tdd[1]!.task).toContain("findings: tests/one.test.ts failed");
  });

  test("a blocked verification remains a refused stop without feedback", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) =>
      request.agent === "loop-slice-verifier"
        ? {
            value: {
              status: "blocked",
              fields: { reason: "the operator must decide" },
            },
          }
        : happyResponder(repo)(request),
    );

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("refused");
    expect(result.step).toBe("verify");
    expect(result.reason).toBe("the operator must decide");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
    ]);
  });

  test("a cancelled verification remains a refused stop without feedback", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) =>
      request.agent === "loop-slice-verifier"
        ? { transport: { status: "cancelled" } }
        : happyResponder(repo)(request),
    );

    const result = await runTicketChain(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      INPUT,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("refused");
    expect(result.step).toBe("verify");
    expect(result.reason).toContain("cancelled");
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
    ]);
  });

  test("a missing verdict marker gets one retry", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-slice-verifier") {
        const verifyCount = bus.requests.filter(
          (r) => r.agent === "loop-slice-verifier",
        ).length;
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
    expect(
      bus.requests
        .filter((r) => r.agent === "loop-slice-verifier")
        .map((r) => r.nodeId),
    ).toEqual(["verify.one", "verify-2.one"]);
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
    expect(
      bus.requests.filter((r) => r.agent === "loop-slice-verifier"),
    ).toHaveLength(2);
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
    // The only change outside the gitignored `.work/` journal is the state
    // pointer: no position file.
    const scratch = ([path]: [string, string]): boolean =>
      !path.startsWith(".work/") && !path.includes("/.work/");
    const before = new Map(first.before.filter(scratch));
    const after = first.after.filter(scratch);
    const changed = after
      .filter(([path, body]) => before.get(path) !== body)
      .map(([path]) => path);
    expect(changed).toEqual(["state.yaml"]);
    expect(after.length).toBe(first.before.filter(scratch).length);
    for (const [path, body] of first.after) {
      if (path === "state.yaml") continue;
      expect(body, path).not.toContain('"refs"');
    }

    // A second run in the same process continues the module-level run count.
    const second = await runOnce();
    expect(second.position!.run).toBe(first.position!.run + 1);
  });
});
