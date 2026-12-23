/**
 * The repair ledger and the bounded repairer: the repair journal row kind, its
 * writer, reader, and summary renderer, its exclusion from spend totals and
 * resume selection, the repair step schema and composer, and the chain's
 * bounded repair gateway for mechanical failures.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { runTicketChain } from "../src/loop/chain.js";
import type { CommandRun } from "../src/loop/command-gate.js";
import { deviationRows } from "../src/loop/deviations.js";

import {
  JOURNAL_KINDS,
  appendJournalRow,
  dispatchRow,
  journalPath,
  readJournal,
  resetSpendTotals,
  spendTotals,
  startingRung,
  unfinishedTicket,
  type RepairRow,
} from "../src/loop/journal.js";
import {
  LOOP_AGENTS,
  renderAgentFile,
} from "../src/agents/loop-agent-sources.js";
import {
  appendRepairRow,
  repairRow,
  repairRows,
  repairSummaryLines,
} from "../src/loop/repair.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  tempDir,
} from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

beforeEach(() => {
  resetDelegationNodeIds();
  resetSpendTotals();
});

function repairInput(overrides: Record<string, unknown> = {}) {
  return {
    ticket: "one",
    rung: 1,
    trigger: "gate" as const,
    outcome: "repaired" as const,
    changed_paths: ["src/a.ts"],
    reason: "fixed the failing check",
    ...overrides,
  };
}

function dispatch(ticket: string, cost: number) {
  return dispatchRow({
    effort: "demo",
    ticket,
    step: "tdd",
    nodeId: `tdd.${ticket}`,
    role: "loop-tdd-worker",
    inputTokens: 1,
    outputTokens: 1,
    cost,
    priced: true,
  });
}

// ─── AC1: the repair journal row kind ────────────────────────────────────────

describe("the repair journal row", () => {
  test("is a journal row kind the reader accepts alongside dispatch, rung, note, and deviation rows", () => {
    expect(JOURNAL_KINDS).toContain("repair");
    const repo = tempDir("loop-repair-kind");
    appendJournalRow("demo", dispatch("one", 0.1), repo);
    appendRepairRow("demo", repairInput(), repo);
    appendJournalRow(
      "demo",
      { kind: "rung", event: "start", ticket: "one", rung: 1 },
      repo,
    );
    appendJournalRow("demo", { kind: "note", note: "a note" }, repo);

    const rows = readJournal("demo", repo);
    expect(rows.map((row) => row.kind)).toEqual([
      "dispatch",
      "repair",
      "rung",
      "note",
    ]);
  });

  test("writes every structured field, with optional detail and deviation omitted when absent", () => {
    const repo = tempDir("loop-repair-fields");
    appendRepairRow(
      "demo",
      repairInput({
        detail: "command gate: check exited 1",
        deviation: "the spec needs another section",
      }),
      repo,
    );
    appendRepairRow(
      "demo",
      repairInput({
        ticket: "two",
        rung: null,
        trigger: "ci",
        outcome: "unrepairable",
        changed_paths: [],
        reason: "the gate stays red",
      }),
      repo,
    );

    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(2);
    const first = rows[0]!;
    expect(first.kind).toBe("repair");
    expect(first.effort).toBe("demo");
    expect(typeof first.timestamp).toBe("string");
    expect(first.ticket).toBe("one");
    expect(first.rung).toBe(1);
    expect(first.trigger).toBe("gate");
    expect(first.outcome).toBe("repaired");
    expect(first.changed_paths).toEqual(["src/a.ts"]);
    expect(first.reason).toBe("fixed the failing check");
    expect(first.detail).toBe("command gate: check exited 1");
    expect(first.deviation).toBe("the spec needs another section");

    const second = rows[1]!;
    expect(second.ticket).toBe("two");
    expect(second.rung).toBeNull();
    expect(second.trigger).toBe("ci");
    expect(second.outcome).toBe("unrepairable");
    expect(second.changed_paths).toEqual([]);
    expect(second.reason).toBe("the gate stays red");
    expect(second.detail).toBeUndefined();
    expect(second.deviation).toBeUndefined();
  });

  test("repairRow builds one normalized row without writing", () => {
    const row: RepairRow = repairRow({
      effort: "demo",
      ...repairInput({
        changed_paths: [" src/a.ts ", "", "tests/a.test.ts"],
      }),
      timestamp: "2024-01-01T00:00:00.000Z",
    });
    expect(row).toMatchObject({
      kind: "repair",
      timestamp: "2024-01-01T00:00:00.000Z",
      effort: "demo",
      ticket: "one",
      rung: 1,
      trigger: "gate",
      outcome: "repaired",
      changed_paths: ["src/a.ts", "tests/a.test.ts"],
      reason: "fixed the failing check",
    });
  });

  test("repairRows returns only repair rows, in file order", () => {
    const repo = tempDir("loop-repair-reader");
    appendRepairRow("demo", repairInput({ ticket: "one" }), repo);
    appendJournalRow("demo", dispatch("one", 0.1), repo);
    appendRepairRow(
      "demo",
      repairInput({ ticket: "two", reason: "second repair" }),
      repo,
    );

    const rows = repairRows("demo", repo);
    expect(rows.map((row) => row.ticket)).toEqual(["one", "two"]);
    expect(rows.map((row) => row.reason)).toEqual([
      "fixed the failing check",
      "second repair",
    ]);
  });

  test("repairSummaryLines renders the count and outcome breakdown", () => {
    expect(repairSummaryLines([])).toEqual([]);
    const rows: RepairRow[] = [
      repairRow({ effort: "demo", ...repairInput() }),
      repairRow({
        effort: "demo",
        ...repairInput({ ticket: "two", outcome: "unrepairable" }),
      }),
      repairRow({
        effort: "demo",
        ...repairInput({ ticket: "three", outcome: "contract-change" }),
      }),
    ];

    const lines = repairSummaryLines(rows);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe(
      "repairs: 3 (repaired: 1, unrepairable: 1, contract-change: 1)",
    );
  });

  test("appendRepairRow swallows a journal write failure", () => {
    const repo = tempDir("loop-repair-failure");
    mkdirSync(journalPath(repo, "demo"), { recursive: true });
    expect(() => appendRepairRow("demo", repairInput(), repo)).not.toThrow();
  });
});

// ─── AC1: spend totals and resume selection ignore repair rows ───────────────

describe("the repair row's exclusion from spend and resume", () => {
  test("repair rows do not count toward spend totals or the current ticket", () => {
    const repo = tempDir("loop-repair-spend");
    appendJournalRow("demo", dispatch("one", 0.5), repo);
    appendRepairRow("demo", repairInput({ ticket: "two" }), repo);

    expect(spendTotals("demo", repo)).toEqual({
      effortCost: expect.closeTo(0.5, 10),
      ticketCost: expect.closeTo(0.5, 10),
      currentTicket: "one",
    });

    resetSpendTotals();
    // Seeding the in-memory totals from disk also ignores the repair row.
    expect(spendTotals("demo", repo)).toEqual({
      effortCost: expect.closeTo(0.5, 10),
      ticketCost: expect.closeTo(0.5, 10),
      currentTicket: "one",
    });
  });

  test("repair rows do not become an unfinished ticket or shift the starting rung", () => {
    const repo = tempDir("loop-repair-resume");
    const rung = (ticket: string, value: number, event: "start" | "end") =>
      appendJournalRow(
        "demo",
        {
          kind: "rung",
          event,
          ticket,
          rung: value,
          ...(event === "end" ? { outcome: "failed" } : {}),
        },
        repo,
      );
    rung("one", 1, "start");
    appendRepairRow("demo", repairInput({ ticket: "two" }), repo);
    expect(unfinishedTicket("demo", repo)).toBe("one");
    expect(startingRung("demo", "one", repo)).toBe(1);

    rung("one", 1, "end");
    appendRepairRow("demo", repairInput({ ticket: "two" }), repo);
    expect(unfinishedTicket("demo", repo)).toBeNull();
    expect(startingRung("demo", "one", repo)).toBe(2);
  });
});

// ─── AC2: the loop repairer agent and sixteenth role ─────────────────────────

describe("the loop repairer agent", () => {
  function readAgent(name: string): string {
    return readFileSync(join(process.cwd(), "agents", `${name}.md`), "utf-8");
  }

  test("is the sixteenth registered loop role and renders from its schema source", () => {
    expect(LOOP_AGENTS.map((agent) => agent.name)).toHaveLength(16);
    expect(LOOP_AGENTS.map((agent) => agent.name)).toContain("loop-repairer");
    const content = readAgent("loop-repairer");
    expect(renderAgentFile(content)).toBe(content);
  });

  test("states the mechanical-only contract, the outcome vocabulary, and the boundaries", () => {
    const content = readAgent("loop-repairer");
    for (const token of [
      "repaired",
      "unrepairable",
      "contract-change",
      "changed_paths",
      "contract_change",
      "never commit",
      "docs/tasks/",
      "mechanical",
    ]) {
      expect(content, token).toContain(token);
    }
  });
});

// ─── Chain fixtures for the repair gateway ────────────────────────────────────

const CHAIN_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
  check: "npm run check",
};

const CHAIN_BRIEF = {
  ticketBranch: "ticket/one",
  effortBranch: "effort/demo",
  mergeFlag: "--no-ff",
  pushPolicy: "always",
};

const CLEAN_DEVIATION = {
  divergences: [],
  out_of_scope: false,
  api_surface_changed: false,
  categories: [],
  spirit_divergence: false,
  fix_feasible: false,
  feasibility_reason: "",
  send_back: "",
};

interface ChainRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  timeoutMs: number;
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface RepairBus extends DelegationEventBus {
  requests: ChainRequest[];
}

function repairBus(
  responder: (request: ChainRequest) => FakeAnswer,
): RepairBus {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const requests: ChainRequest[] = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    on(event: string, handler: (data: unknown) => void): () => void {
      const set = handlers.get(event) ?? new Set();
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
      const request = data as ChainRequest;
      requests.push(request);
      const answer = responder(request);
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
    },
  };
}

function repairRepo(prefix: string) {
  return makeLoopRepo({
    prefix,
    packageJson: false,
    commands: CHAIN_COMMANDS,
    tickets: [
      { slug: "one", title: "One", size: "m" },
      { slug: "two", title: "Two", size: "m" },
    ],
  }).repo;
}

function fileAt(repo: string, rel: string): string {
  return readFileSync(join(repo, rel), "utf-8");
}

function ticketLog(repo: string): string[] {
  return runGit(repo, ["log", "--format=%s", "ticket/one"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function gitSubjects(repo: string, ref = "HEAD"): string[] {
  return runGit(repo, ["log", "--format=%s", ref])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function chainInput(budgetMs = 60_000) {
  return {
    effort: "demo",
    ticket: "one",
    subtype: "feature" as const,
    size: "m",
    brief: CHAIN_BRIEF,
    budgetMs,
    level: 1,
  };
}

/**
 * A chain responder whose implementation worker commits one tracked file, whose
 * verifier and deviation reporter answer cleanly, and whose land worker
 * squash-lands the ticket. The repairer answer is the test's own.
 */
function repairChainResponder(
  repo: string,
  repair: (request: ChainRequest) => FakeAnswer,
  options: { landLog?: string[][] } = {},
) {
  let tddCalls = 0;
  return (request: ChainRequest): FakeAnswer => {
    switch (request.agent) {
      case "loop-tdd-worker": {
        tddCalls += 1;
        if (tddCalls > 1) {
          return {
            transport: {
              status: "failed",
              error: "the chain redispatched the implementation worker",
            },
          };
        }
        writeFileSync(join(repo, "work.txt"), "original\n", "utf-8");
        runGit(repo, ["add", "work.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: work"]);
        return structured({
          changed_paths: ["work.txt"],
          test_files: ["tests/work.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      case "loop-repairer":
        return repair(request);
      case "loop-slice-verifier":
        return structured({ verdict: "pass", findings: [] });
      case "loop-deviation-reporter":
        return structured(CLEAN_DEVIATION);
      case "loop-land-worker": {
        options.landLog?.push(ticketLog(repo));
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--squash", "ticket/one"]);
        runGit(repo, ["commit", "-q", "-m", "ticket(one): One"]);
        runGit(repo, ["branch", "-D", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      case "loop-diagnostic":
        return structured({
          outcome: "escalate",
          proposal: "the chain stopped after the failed repair",
        });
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

function failingGateRun(
  outputs: Array<{ code: number; output?: string; durationMs?: number }>,
): { run: CommandRun; calls: Array<{ command: string; timeoutMs: number }> } {
  const calls: Array<{ command: string; timeoutMs: number }> = [];
  const run: CommandRun = async (command, timeoutMs) => {
    const index = calls.length;
    calls.push({ command, timeoutMs });
    const answer = outputs[Math.min(index, outputs.length - 1)] ?? {
      code: 0,
    };
    return {
      code: answer.code,
      output: answer.output ?? "",
      durationMs: answer.durationMs ?? 0,
    };
  };
  return { run, calls };
}

// ─── AC3: the repair gateway commits accepted paths within the allowance ──────

describe("the chain's repair gateway", () => {
  test("a repaired gate failure commits the accepted paths, re-runs the gate and verification, and writes a repair row", async () => {
    const repo = repairRepo("loop-repair-gate");
    const landLog: string[][] = [];
    const { run, calls } = failingGateRun([
      { code: 1, output: "check broke: work.txt is wrong" },
      { code: 0 },
    ]);
    const bus = repairBus(
      repairChainResponder(
        repo,
        () => {
          writeFileSync(join(repo, "work.txt"), "fixed\n", "utf-8");
          return structured({
            outcome: "repaired",
            changed_paths: ["work.txt"],
            reason: "fixed the broken check",
            contract_change: "",
          });
        },
        { landLog },
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(calls).toHaveLength(2);
    expect(bus.requests.map((request) => request.agent)).toEqual([
      "loop-tdd-worker",
      "loop-repairer",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    const repair = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    )!;
    expect(repair.task).toContain("last_failure: commands ran: check failed");
    expect(repair.task).toContain("check broke: work.txt is wrong");
    expect(repair.task).toContain("check: failed");
    expect(repair.task).toContain("branch: ticket/one");
    // The repairer never commits; the chain commits the accepted path with a
    // repair message before the gate and verification run again.
    expect(landLog[0]).toContain(
      "fix(repair): repair the gate failure for one",
    );
    expect(landLog[0]).toContain("wip: work");
    expect(fileAt(repo, "work.txt")).toBe("fixed\n");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticket: "one",
      rung: 1,
      trigger: "gate",
      outcome: "repaired",
      changed_paths: ["work.txt"],
      reason: "fixed the broken check",
    });
    expect(rows[0]!.detail).toContain("check broke: work.txt is wrong");
  });

  test("uses the attempt's remaining budget as the repair timeout and caps repairs at the shared allowance", async () => {
    const repo = repairRepo("loop-repair-allowance");
    let repairCalls = 0;
    const { run, calls } = failingGateRun([
      { code: 1, output: "still red", durationMs: 10_000 },
      { code: 1, output: "still red", durationMs: 1 },
      { code: 1, output: "still red", durationMs: 1 },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () => {
        repairCalls += 1;
        return structured({
          outcome: "repaired",
          changed_paths: [],
          reason: "re-ran the check",
          contract_change: "",
        });
      }),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(100_000),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // Two repair actions consume the rung's allowance; the third failing gate
    // climbs without dispatching a third repair.
    expect(repairCalls).toBe(2);
    expect(calls).toHaveLength(3);
    const repairs = bus.requests.filter(
      (request) => request.agent === "loop-repairer",
    );
    expect(repairs).toHaveLength(2);
    expect(repairs[0]!.timeoutMs).toBeGreaterThan(80_000);
    expect(repairs[0]!.timeoutMs).toBeLessThanOrEqual(90_000);
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.outcome === "repaired")).toBe(true);
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string; reason?: string } | undefined;
    expect(String(rungOneEnd?.detail)).toContain("recovery allowance");
  });

  test("rejects a reported path under the task tree without committing it", async () => {
    const repo = repairRepo("loop-repair-task-tree");
    const otherTicketBefore = fileAt(
      repo,
      "docs/tasks/demo/tickets/two/ticket.md",
    );
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () =>
        structured({
          outcome: "repaired",
          changed_paths: ["docs/tasks/demo/tickets/two/ticket.md"],
          reason: "edited another ticket's contract",
          contract_change: "",
        }),
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    expect(fileAt(repo, "docs/tasks/demo/tickets/two/ticket.md")).toBe(
      otherTicketBefore,
    );
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.changed_paths).toEqual([]);
    expect(rows[0]!.reason).toContain("task tree");
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string } | undefined;
    expect(String(rungOneEnd?.detail)).toContain("task tree");
  });

  test("rejects a reported path the working tree did not change", async () => {
    const repo = repairRepo("loop-repair-missing-change");
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () =>
        structured({
          outcome: "repaired",
          changed_paths: ["README.md"],
          reason: "claimed a change to the README",
          contract_change: "",
        }),
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.reason).toContain("working tree");
  });

  test("records a contract-change result as a deviation and climbs without applying it", async () => {
    const repo = repairRepo("loop-repair-contract");
    const otherTicketBefore = fileAt(
      repo,
      "docs/tasks/demo/tickets/two/ticket.md",
    );
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () =>
        structured({
          outcome: "contract-change",
          changed_paths: [],
          reason: "the fix needs another ticket's contract",
          contract_change: "add an exported field to ticket two's API",
        }),
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    expect(fileAt(repo, "docs/tasks/demo/tickets/two/ticket.md")).toBe(
      otherTicketBefore,
    );
    const deviations = deviationRows("demo", repo);
    expect(deviations).toHaveLength(1);
    expect(deviations[0]).toMatchObject({
      ticket: "one",
      report_path: null,
      categories: ["spec"],
      divergences: ["add an exported field to ticket two's API"],
      disposition: "recorded",
      out_of_scope: false,
      api_surface_changed: false,
    });
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("contract-change");
    expect(rows[0]!.changed_paths).toEqual([]);
    expect(rows[0]!.deviation).toBe(
      "add an exported field to ticket two's API",
    );
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string } | undefined;
    expect(String(rungOneEnd?.detail)).toContain(
      "add an exported field to ticket two's API",
    );
  });

  test("rejects an absolute or escaping path without committing it", async () => {
    for (const bad of ["/etc/passwd", "../escape.ts"]) {
      const repo = repairRepo("loop-repair-bad-path");
      const { run } = failingGateRun([
        { code: 1, output: "still red" },
        { code: 1, output: "still red" },
      ]);
      const bus = repairBus(
        repairChainResponder(repo, () =>
          structured({
            outcome: "repaired",
            changed_paths: [bad],
            reason: "claimed a change outside the repository",
            contract_change: "",
          }),
        ),
      );

      const result = await runTicketChain(
        {
          cwd: repo,
          events: bus,
          git: gitRunner(repo),
          runCommand: run,
          settingsDeps: isolatedSettings(repo),
        },
        chainInput(),
      );

      expect(result.ok).toBe(false);
      expect(result.outcome).toBe("escalated");
      expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
      const rows = repairRows("demo", repo);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.outcome).toBe("unrepairable");
      expect(rows[0]!.changed_paths).toEqual([]);
      expect(rows[0]!.reason).toContain("not a repository-relative path");
    }
  });

  test("rejects an outcome outside the three-name vocabulary", async () => {
    const repo = repairRepo("loop-repair-bad-outcome");
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () =>
        structured({
          outcome: "magic",
          changed_paths: [],
          reason: "did something unexpected",
          contract_change: "",
        }),
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string; step?: string } | undefined;
    expect(rungOneEnd?.step).toBe("repair");
    expect(String(rungOneEnd?.detail)).toContain("outcome");
  });

  test("writes an unrepairable row and stops as refused when the repair is blocked", async () => {
    const repo = repairRepo("loop-repair-blocked");
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () => ({
        value: {
          status: "blocked",
          fields: { reason: "the operator must decide" },
        },
      })),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("refused");
    expect(result.step).toBe("repair");
    expect(result.reason).toBe("the operator must decide");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.reason).toContain("blocked");
  });

  test("writes an unrepairable row and stops as refused when the repair is cancelled", async () => {
    const repo = repairRepo("loop-repair-cancelled");
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () => ({
        transport: { status: "cancelled" },
      })),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("refused");
    expect(result.step).toBe("repair");
    expect(result.reason).toContain("cancelled");
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.reason).toContain("cancelled");
  });

  test("climbs rather than committing blind when the working tree cannot be read", async () => {
    const repo = repairRepo("loop-repair-read-failure");
    const baseGit = gitRunner(repo);
    const failingGit = async (args: string[]): Promise<string> => {
      if (
        args.length === 3 &&
        args[0] === "diff" &&
        args[1] === "--name-only" &&
        args[2] === "HEAD"
      ) {
        throw new Error("the working tree read broke");
      }
      return baseGit(args);
    };
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () => {
        writeFileSync(join(repo, "work.txt"), "fixed\n", "utf-8");
        return structured({
          outcome: "repaired",
          changed_paths: ["work.txt"],
          reason: "fixed the broken check",
          contract_change: "",
        });
      }),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: failingGit,
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.reason).toContain("the working tree read broke");
  });

  test("a repair-gateway climb carries the verifier findings after a fed-back refusal", async () => {
    const repo = repairRepo("loop-repair-findings-suffix");
    const { run } = failingGateRun([
      { code: 0 },
      { code: 1, output: "still red" },
    ]);
    let tddCalls = 0;
    let verifyCalls = 0;
    const bus = repairBus((request) => {
      switch (request.agent) {
        case "loop-tdd-worker": {
          tddCalls += 1;
          if (tddCalls === 1) {
            writeFileSync(join(repo, "work.txt"), "original\n", "utf-8");
            runGit(repo, ["add", "work.txt"]);
            runGit(repo, ["commit", "-q", "-m", "wip: work"]);
          }
          return structured({
            changed_paths: ["work.txt"],
            test_files: ["tests/work.test.ts"],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        case "loop-slice-verifier": {
          verifyCalls += 1;
          return verifyCalls === 1
            ? structured({
                verdict: "refuse",
                findings: ["tests/one.test.ts failed"],
              })
            : structured({ verdict: "pass", findings: [] });
        }
        case "loop-repairer":
          return structured({
            outcome: "unrepairable",
            changed_paths: [],
            reason: "needs a design decision",
            contract_change: "",
          });
        case "loop-deviation-reporter":
          return structured(CLEAN_DEVIATION);
        case "loop-diagnostic":
          return structured({
            outcome: "escalate",
            proposal: "stopped after the failed repair",
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string; step?: string } | undefined;
    expect(rungOneEnd?.step).toBe("repair");
    expect(String(rungOneEnd?.detail)).toContain(
      "needs a design decision; verifier findings: tests/one.test.ts failed",
    );
  });

  test("an unrepairable result climbs with its reason in the failure detail", async () => {
    const repo = repairRepo("loop-repair-unrepairable");
    const { run } = failingGateRun([
      { code: 1, output: "still red" },
      { code: 1, output: "still red" },
    ]);
    const bus = repairBus(
      repairChainResponder(repo, () =>
        structured({
          outcome: "unrepairable",
          changed_paths: [],
          reason: "the failure needs a design decision",
          contract_change: "",
        }),
      ),
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(ticketLog(repo)).toEqual(["wip: work", "fixture"]);
    const rows = repairRows("demo", repo);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe("unrepairable");
    expect(rows[0]!.reason).toBe("the failure needs a design decision");
    const rungOneEnd = readJournal("demo", repo).find(
      (row) => row.kind === "rung" && row.rung === 1 && row.event === "end",
    ) as { detail?: string; step?: string } | undefined;
    expect(rungOneEnd?.step).toBe("repair");
    expect(String(rungOneEnd?.detail)).toContain(
      "the failure needs a design decision",
    );
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain("the failure needs a design decision");
  });
});
