/**
 * The escalation ladder: rung 1 on the size budget, rung 2 at 1.5x, rung 3 the
 * diagnostic agent with its redeploy, escalate and split outcomes, the split
 * agent replacing the toolbelt's automatic split, the failures that do not
 * climb, the gate evidence reaching the diagnostic agent, the ladder settings,
 * the journal rung rows, and the final hand-back.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";

import {
  LADDER_SETTINGS_DEFAULTS,
  readLoopSettings,
} from "../src/core/repo-gate.js";
import {
  runTicketChain as runChain,
  ticketBudgetMs,
  type TicketChainDeps,
  type TicketChainInput,
} from "../src/loop/chain.js";
import {
  createLoopCommandHandler,
  type LoopCommandDeps,
} from "../src/loop/command.js";
import type { CommandRun } from "../src/loop/command-gate.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import {
  appendJournalRow,
  readJournal,
  startingRung,
  type RungRow,
} from "../src/loop/journal.js";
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
});

// ─── Fixtures ────────────────────────────────────────────────────────────────

const CHAIN_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
  check: "npm run check",
};

const PASSING_COMMAND_RUN: CommandRun = async () => ({
  code: 0,
  output: "",
  durationMs: 0,
});

const BRIEF = {
  ticketBranch: "ticket/one",
  effortBranch: "effort/demo",
  mergeFlag: "--no-ff",
  pushPolicy: "always",
};

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function makeRepo(
  options: {
    ticketBody?: string;
    workflowState?: string;
    ladder?: unknown;
  } = {},
): string {
  const { repo } = makeLoopRepo({
    prefix: "escalation-ladder",
    packageJson: false,
    commands: CHAIN_COMMANDS,
    tickets: [
      {
        slug: "one",
        title: "One",
        size: "m",
        workflow_state: options.workflowState ?? "in-progress",
        ...(options.ticketBody !== undefined
          ? { body: options.ticketBody }
          : {}),
      },
    ],
  });
  if (options.ladder !== undefined) {
    const path = join(repo, ".pi", "settings.json");
    const settings = JSON.parse(readFileSync(path, "utf-8")) as Record<
      string,
      any
    >;
    settings.taskWorkflow = {
      ...settings.taskWorkflow,
      loop: { ...(settings.taskWorkflow.loop ?? {}), ladder: options.ladder },
    };
    writeFileSync(path, JSON.stringify(settings), "utf-8");
  }
  return repo;
}

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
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

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer,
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

function chainInput(
  budgetMs = ticketBudgetMs("m"),
  rung?: number,
): TicketChainInput {
  return {
    effort: "demo",
    ticket: "one",
    subtype: "feature",
    size: "m",
    brief: BRIEF,
    budgetMs,
    ...(rung !== undefined ? { rung } : {}),
  };
}

async function runChainWith(
  repo: string,
  bus: DelegationEventBus,
  options: {
    budgetMs?: number;
    rung?: number;
    runCommand?: CommandRun;
    ladderSettings?: unknown;
  } = {},
) {
  const input = chainInput(options.budgetMs, options.rung);
  if (options.ladderSettings !== undefined) {
    const path = join(repo, ".pi", "settings.json");
    const settings = JSON.parse(readFileSync(path, "utf-8")) as Record<
      string,
      any
    >;
    settings.taskWorkflow = {
      ...settings.taskWorkflow,
      ...(options.ladderSettings as object),
    };
    writeFileSync(path, JSON.stringify(settings), "utf-8");
  }
  const deps: TicketChainDeps = {
    cwd: repo,
    events: bus,
    git: gitRunner(repo),
    runCommand: options.runCommand ?? PASSING_COMMAND_RUN,
    settingsDeps: isolatedSettings(repo),
  };
  return await runChain(deps, input);
}

function rungRows(repo: string): RungRow[] {
  return readJournal("demo", repo).filter(
    (row): row is RungRow => row.kind === "rung",
  );
}

/** Seed one journal rung row for ticket one, as a prior run would have left it. */
function seedRung(
  repo: string,
  rung: number,
  event: "start" | "end",
  extra: Record<string, unknown> = {},
): void {
  appendJournalRow(
    "demo",
    { kind: "rung", event, ticket: "one", rung, ...extra },
    repo,
  );
}

/** Seed rungs 1 and 2 as failed and a rung 3 end row with the diagnostic's answer. */
function seedThroughDiagnostic(
  repo: string,
  diagnostic: Record<string, unknown>,
): void {
  seedRung(repo, 1, "start");
  seedRung(repo, 1, "end", {
    outcome: "failed",
    step: "tdd",
    detail: "rung 1 failed",
  });
  seedRung(repo, 2, "start");
  seedRung(repo, 2, "end", {
    outcome: "failed",
    step: "tdd",
    detail: "rung 2 failed",
  });
  seedRung(repo, 3, "start");
  seedRung(repo, 3, "end", diagnostic);
}

// ─── Criterion 1: rung 1, 1.5x rung 2, and the diagnostic agent at rung 3 ────

describe("the rung budgets and the diagnostic agent", () => {
  test("rung 1 uses the size budget, rung 2 is 1.5 times it, and rung 3 dispatches the diagnostic agent", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "another run would not plausibly help",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(2);
    expect(tdd[0]!.timeoutMs).toBe(ticketBudgetMs("m"));
    expect(tdd[1]!.timeoutMs).toBe(Math.round(ticketBudgetMs("m") * 1.5));
    const diagnostic = bus.requests.filter(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic).toHaveLength(1);
    expect(bus.requests.map((request) => request.agent)).toEqual([
      "loop-tdd-worker",
      "loop-tdd-worker",
      "loop-diagnostic",
    ]);
    expect(diagnostic[0]!.task).toContain("worker crashed");
  });
});

// ─── Criterion 2: the diagnostic outcomes and the clamped redeploy ───────────

describe("the diagnostic agent's three outcomes", () => {
  test("redeploy clamps its budget between 100 and 150 percent and escalates automatically when the run fails", async () => {
    for (const [requested, expected] of [
      [500, 150],
      [10, 100],
      [125, 125],
    ] as const) {
      resetDelegationNodeIds();
      const repo = makeRepo();
      const bus = stubBus((request) => {
        if (request.agent === "loop-tdd-worker") {
          return { transport: { status: "failed", error: "worker crashed" } };
        }
        if (request.agent === "loop-diagnostic") {
          return structured({
            outcome: "redeploy",
            budget_percent: requested,
            proposal: "one more run with a bigger budget",
          });
        }
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
      });

      const result = await runChainWith(repo, bus);

      expect(result.ok, String(requested)).toBe(false);
      expect(result.outcome, String(requested)).toBe("escalated");
      const tdd = bus.requests.filter(
        (request) => request.agent === "loop-tdd-worker",
      );
      expect(tdd, String(requested)).toHaveLength(3);
      expect(tdd[2]!.timeoutMs, String(requested)).toBe(
        Math.round((ticketBudgetMs("m") * expected) / 100),
      );
      // The redeploy failure escalates automatically: no second diagnostic dispatch.
      expect(
        bus.requests.filter((request) => request.agent === "loop-diagnostic"),
        String(requested),
      ).toHaveLength(1);
      // The diagnostic rung and the redeploy attempt each wrote their rows.
      expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual([
        "start:1",
        "end:1",
        "start:2",
        "end:2",
        "start:3",
        "end:3",
        "start:4",
        "end:4",
      ]);
      // The proposal survives into the final hand-back.
      expect(result.escalation?.proposal).toBe(
        "one more run with a bigger budget",
      );
    }
  });

  test("escalate goes straight to the operator with the final hand-back menu", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the ticket needs a plan",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.outcome).toBe("escalated");
    expect(bus.requests.map((request) => request.agent)).not.toContain(
      "loop-split",
    );
    expect(result.escalation?.menu.map((item) => item.id)).toEqual([
      "redeploy",
      "split",
      "planning",
    ]);
    expect(result.escalation?.proposal).toBe("the ticket needs a plan");
  });

  test("split is carried out by its own agent, which replaces the toolbelt's automatic split", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return {
          transport: { status: "failed", error: "too much for one pass" },
        };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "split",
          proposal: "two independent pieces",
        });
      }
      if (request.agent === "loop-split") {
        return structured({
          sub_tickets: [
            {
              slug: "one-1",
              title: "First piece",
              size: "s",
              blocked_by: [],
              content: "## What to build\n\nFirst piece.\n",
            },
            {
              slug: "one-2",
              title: "Second piece",
              size: "s",
              blocked_by: ["one-1"],
              content: "## What to build\n\nSecond piece.\n",
            },
          ],
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("split");
    const split = bus.requests.filter(
      (request) => request.agent === "loop-split",
    );
    expect(split).toHaveLength(1);
    expect(split[0]!.task).toContain("ticket_doc:");
    expect(result.created).toEqual([
      "docs/tasks/demo/tickets/one-1/ticket.md",
      "docs/tasks/demo/tickets/one-2/ticket.md",
    ]);
    const original = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    expect(original).toContain("status: deprecated");
    expect(original).toContain("workflow_state: done");
    expect(
      bus.requests.filter((request) => request.agent === "loop-tdd-worker"),
    ).toHaveLength(2);
  });

  test("a non-atomic ticket no longer splits automatically: the old toolbelt split is gone", async () => {
    const repo = makeRepo({
      ticketBody:
        "## What to build\n\nTwo pieces.\n\n## Acceptance criteria\n\n" +
        "- [ ] First piece works.\n- [ ] Second piece works.\n",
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
      if (request.agent === "loop-split") {
        throw new Error(
          "the split agent must not be dispatched on an escalate outcome",
        );
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.outcome).toBe("escalated");
    expect(result.created).toBeUndefined();
    const ticketsDir = join(repo, "docs", "tasks", "demo", "tickets");
    expect(existsSync(join(ticketsDir, "one-1"))).toBe(false);
    const original = readFileSync(
      join(ticketsDir, "one", "ticket.md"),
      "utf-8",
    );
    expect(original).toContain("status: stable");
    expect(original).toContain("workflow_state: in-progress");
    expect(original).not.toContain("deprecated");
  });
});

// ─── Criterion 4: verifier feedback recovers within the allowance; deviations follow the policy ─

describe("failures that recover or do not climb the ladder", () => {
  function tddOk(): FakeAnswer {
    return structured({
      changed_paths: ["a.txt"],
      test_files: ["tests/a.test.ts"],
      uncertainty_stop: false,
      planning_work: "",
    });
  }

  test("a verifier refusal feeds findings back within the allowance and climbs when the allowance is exhausted", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        return structured({
          verdict: "refuse",
          findings: ["tests/a.test.ts failed"],
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the verifier kept refusing",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const agents = bus.requests.map((request) => request.agent);
    // Two feedbacks then the exhausted refusal, per rung, for rungs 1 and 2.
    expect(agents.filter((agent) => agent === "loop-tdd-worker")).toHaveLength(
      6,
    );
    expect(
      agents.filter((agent) => agent === "loop-slice-verifier"),
    ).toHaveLength(6);
    expect(agents.filter((agent) => agent === "loop-diagnostic")).toHaveLength(
      1,
    );
    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
      "start:3",
      "end:3",
    ]);
    const rungOneEnd = rows.find(
      (row) => row.rung === 1 && row.event === "end",
    );
    expect(rungOneEnd?.outcome).toBe("failed");
    expect(rungOneEnd?.step).toBe("verify");
    expect(String(rungOneEnd?.detail)).toContain("tests/a.test.ts failed");
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain("tests/a.test.ts failed");
  });

  test("the recovery allowance resets when the rung climbs", async () => {
    const repo = makeRepo();
    let verifyCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        // Rung 1 refuses three times: two feedbacks then the exhausted climb.
        // Rung 2 gets a fresh allowance: two feedbacks, then a pass.
        if (verifyCalls <= 5) {
          return structured({
            verdict: "refuse",
            findings: [`verification ${verifyCalls} failed`],
          });
        }
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.outcome).toBe("landed");
    expect(verifyCalls).toBe(6);
    expect(
      bus.requests.filter((request) => request.agent === "loop-tdd-worker"),
    ).toHaveLength(6);
    expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
    ]);
  });

  test("a wall-clock budget exhausted during verifier feedback climbs with the findings", async () => {
    const repo = makeRepo();
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        now += 3_000;
        return tddOk();
      }
      if (request.agent === "loop-slice-verifier") {
        now += 5_000;
        return structured({
          verdict: "refuse",
          findings: ["tests/a.test.ts failed"],
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the budget ran out during verifier feedback",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    try {
      const result = await runChainWith(repo, bus, { budgetMs: 10_000 });

      expect(result.outcome).toBe("escalated");
      const rows = rungRows(repo);
      const rungOneEnd = rows.find(
        (row) => row.rung === 1 && row.event === "end",
      );
      // The feedback cycle spent the rung 1 budget before the gate ran.
      expect(rungOneEnd?.outcome).toBe("failed");
      expect(rungOneEnd?.step).toBe("command-gate");
      expect(String(rungOneEnd?.detail)).toContain("wall-clock budget");
      expect(String(rungOneEnd?.detail)).toContain("tests/a.test.ts failed");
      const rungTwoEnd = rows.find(
        (row) => row.rung === 2 && row.event === "end",
      );
      // Rung 2 spent its budget by the second refusal.
      expect(rungTwoEnd?.outcome).toBe("failed");
      expect(rungTwoEnd?.step).toBe("verify");
      expect(String(rungTwoEnd?.detail)).toContain("tests/a.test.ts failed");
      const diagnostic = bus.requests.find(
        (request) => request.agent === "loop-diagnostic",
      );
      expect(diagnostic?.task).toContain("tests/a.test.ts failed");
    } finally {
      clock.mockRestore();
    }
  });

  test("a tolerable deviation records and lands without climbing or dispatching the diagnostic", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: ["added a file outside the ticket"],
          out_of_scope: true,
          api_surface_changed: false,
          categories: ["scope"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(bus.requests.map((request) => request.agent)).toEqual([
      "loop-tdd-worker",
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]);
    expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
    ]);
    expect(rungRows(repo)[1]!.outcome).toBe("landed");
    expect(startingRung("demo", "one", repo)).toBe(1);
  });

  test("an infeasible spirit divergence climbs to the diagnostic with its justification as evidence", async () => {
    const repo = makeRepo();
    const JUSTIFICATION = "near-complete rework of an out-of-scope module";
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: ["the module must be rewritten"],
          out_of_scope: true,
          api_surface_changed: true,
          categories: ["scope"],
          spirit_divergence: true,
          fix_feasible: false,
          feasibility_reason: JUSTIFICATION,
          send_back: "",
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the deviation is infeasible",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
      "start:3",
      "end:3",
    ]);
    const diagnostic = bus.requests.find(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic?.task).toContain(JUSTIFICATION);
  });

  test("a verify dispatch with no verdict is a stop, not a climb: the next run restarts rung 1", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        return structured({ findings: [] });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("verify");
    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
    ]);
    expect(rows[1]!.outcome).toBe("stopped");
    expect(startingRung("demo", "one", repo)).toBe(1);
  });
});

// ─── Criteria 5 and 6: an exhausted budget climbs and carries the gate output ─

describe("an exhausted budget climbs the ladder", () => {
  test("the spent budget climbs to the next rung and the gate output reaches the diagnostic evidence", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: ["a.txt"],
          test_files: ["tests/a.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the gate never went green",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });
    const run: CommandRun = async () => ({
      code: 1,
      output: "still red",
      durationMs: 20_000,
    });

    const result = await runChainWith(repo, bus, {
      budgetMs: 10_000,
      runCommand: run,
    });

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(2);
    expect(tdd[0]!.timeoutMs).toBe(10_000);
    expect(tdd[1]!.timeoutMs).toBe(15_000);
    const diagnostic = bus.requests.filter(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic).toHaveLength(1);
    expect(diagnostic[0]!.task).toContain("still red");
    expect(diagnostic[0]!.task).toContain("commands ran:");
    // The failing gate's record is the evidence the diagnostic agent sees.
    expect(result.gate?.commands[0]?.ok).toBe(false);
    expect(result.escalation?.last_failure).toContain("still red");
  });

  test("the whole attempt is charged against the rung budget so the later steps cannot outrun it and land", async () => {
    const repo = makeRepo();
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    let tddCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          now += 5_000;
          return structured({
            changed_paths: ["a.txt"],
            test_files: ["tests/a.test.ts"],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        return {
          transport: { status: "failed", error: "worker crashed on rung 2" },
        };
      }
      if (request.agent === "loop-slice-verifier") {
        now += 5_000;
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        now += 5_000;
        return structured({
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        now += 5_000;
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the later steps spent the budget",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });
    const run: CommandRun = async () => ({
      code: 0,
      output: "",
      durationMs: 5_000,
    });

    try {
      const result = await runChainWith(repo, bus, {
        budgetMs: 20_000,
        runCommand: run,
      });

      expect(result.ok).toBe(false);
      expect(result.outcome).toBe("escalated");
      // tdd 5s + gate 5s + verify 5s + deviation 5s spends the 20s rung budget,
      // so the land step climbs instead of landing.
      expect(
        bus.requests
          .filter((request) => request.agent !== "loop-diagnostic")
          .map((request) => request.agent),
      ).toEqual([
        "loop-tdd-worker",
        "loop-slice-verifier",
        "loop-deviation-reporter",
        "loop-tdd-worker",
      ]);
      expect(
        bus.requests.filter((request) => request.agent === "loop-land-worker"),
      ).toHaveLength(0);
      const verify = bus.requests.find(
        (request) => request.agent === "loop-slice-verifier",
      );
      expect(verify?.timeoutMs).toBe(10_000);
      const deviation = bus.requests.find(
        (request) => request.agent === "loop-deviation-reporter",
      );
      expect(deviation?.timeoutMs).toBe(5_000);
      const rungOneEnd = rungRows(repo).find(
        (row) => row.rung === 1 && row.event === "end",
      );
      expect(rungOneEnd?.outcome).toBe("failed");
      expect(rungOneEnd?.step).toBe("land");
      expect(String(rungOneEnd?.detail)).toContain("wall-clock budget");
    } finally {
      clock.mockRestore();
    }
  });

  test("a failing gate record survives a later implementation failure and reaches the diagnostic evidence", async () => {
    const repo = makeRepo();
    let tddCalls = 0;
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        tddCalls += 1;
        if (tddCalls === 1) {
          return structured({
            changed_paths: ["a.txt"],
            test_files: ["tests/a.test.ts"],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        return {
          transport: {
            status: "failed",
            error: "the implementation worker crashed",
          },
        };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the gate never went green",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });
    const run: CommandRun = async () => ({
      code: 1,
      output: "still red",
      durationMs: 20,
    });

    const result = await runChainWith(repo, bus, {
      budgetMs: 10_000,
      runCommand: run,
    });

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const diagnostic = bus.requests.filter(
      (request) => request.agent === "loop-diagnostic",
    );
    expect(diagnostic).toHaveLength(1);
    expect(diagnostic[0]!.task).toContain("still red");
    expect(diagnostic[0]!.task).toContain("commands ran:");
    expect(result.gate?.commands[0]?.ok).toBe(false);
  });
});

// ─── Criterion 7: the ladder settings beside the ticket budget ────────────────

describe("the ladder settings", () => {
  function settingsPair(): {
    globalPath: string;
    projectPath: string;
    cwd: string;
  } {
    const dir = tempDir("ladder-settings");
    return {
      globalPath: join(dir, "global", "settings.json"),
      projectPath: join(dir, "project", ".pi", "settings.json"),
      cwd: tempDir("ladder-settings-cwd"),
    };
  }

  test("an unconfigured repository gets the settled defaults beside the ticket budget", () => {
    const { globalPath, projectPath, cwd } = settingsPair();
    const settings = readLoopSettings(cwd, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ladder).toEqual(LADDER_SETTINGS_DEFAULTS);
    expect(settings.ladder).toEqual({
      rungTwoMultiplier: 1.5,
      redeployMinPercent: 100,
      redeployMaxPercent: 150,
      sizeMinutes: { s: 15, m: 30, l: 45, xl: 60 },
    });
    expect(settings.diagnostics).toEqual([]);
  });

  test("the project ladder override wins over global and a malformed value falls back with a diagnostic", () => {
    const { globalPath, projectPath, cwd } = settingsPair();
    write(
      globalPath,
      JSON.stringify({
        taskWorkflow: {
          loop: { ladder: { rungTwoMultiplier: 2, redeployMaxPercent: 140 } },
        },
      }),
    );
    write(
      projectPath,
      JSON.stringify({
        taskWorkflow: {
          loop: {
            ticketBudget: 3,
            ladder: { rungTwoMultiplier: 3, sizeMinutes: { m: 40 } },
          },
        },
      }),
    );
    const settings = readLoopSettings(cwd, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(3);
    expect(settings.ladder.rungTwoMultiplier).toBe(3);
    expect(settings.ladder.redeployMaxPercent).toBe(140);
    expect(settings.ladder.redeployMinPercent).toBe(100);
    expect(settings.ladder.sizeMinutes).toEqual({
      s: 15,
      m: 40,
      l: 45,
      xl: 60,
    });
    expect(settings.diagnostics).toEqual([]);

    write(
      projectPath,
      JSON.stringify({
        taskWorkflow: { loop: { ladder: { rungTwoMultiplier: "fast" } } },
      }),
    );
    const broken = readLoopSettings(cwd, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(broken.ladder.rungTwoMultiplier).toBe(1.5);
    expect(broken.diagnostics.join("\n")).toContain(
      "taskWorkflow.loop.ladder.rungTwoMultiplier",
    );
  });

  test("the chain reads the ladder multiplier override for rung 2", async () => {
    const repo = makeRepo({ ladder: { rungTwoMultiplier: 2 } });
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "ask the operator",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus);

    expect(result.outcome).toBe("escalated");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(2);
    expect(tdd[1]!.timeoutMs).toBe(Math.round(ticketBudgetMs("m") * 2));
  });
});

// ─── Criterion 8: the journal rung rows ──────────────────────────────────────

describe("the journal rung rows", () => {
  test("each attempt writes its start and end row, with the ticket and rung", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "ask the operator",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    await runChainWith(repo, bus);

    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
      "start:3",
      "end:3",
    ]);
    for (const row of rows) {
      expect(row.ticket).toBe("one");
    }
    expect(rows[1]!.outcome).toBe("failed");
    expect(rows[1]!.reason).toContain("worker crashed");
    expect(rows[3]!.outcome).toBe("failed");
    expect(rows[5]!.outcome).toBe("escalated");
  });

  test("a landed ticket writes its rung 1 start and end rows", async () => {
    const repo = makeRepo();
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-tdd-worker":
          write(join(repo, "ticket-one.txt"), "one\n");
          runGit(repo, ["add", "ticket-one.txt"]);
          runGit(repo, ["commit", "-q", "-m", "wip: one"]);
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
            out_of_scope: false,
            api_surface_changed: false,
            categories: [],
            spirit_divergence: false,
            fix_feasible: false,
            feasibility_reason: "",
            send_back: "",
          });
        case "loop-land-worker":
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, [
            "merge",
            "--no-ff",
            "ticket/one",
            "-m",
            "ticket(one): One",
          ]);
          runGit(repo, ["branch", "-d", "ticket/one"]);
          return structured({
            merged: true,
            branch_deleted: true,
            conflict_paths: [],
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

    const result = await runChainWith(repo, bus);

    expect(result.ok).toBe(true);
    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
    ]);
    expect(rows[1]!.outcome).toBe("landed");
  });
});

// ─── The resume path above the diagnostic rung ───────────────────────────────

describe("the resume path above the diagnostic rung", () => {
  function tddOk(): FakeAnswer {
    return structured({
      changed_paths: ["a.txt"],
      test_files: ["tests/a.test.ts"],
      uncertainty_stop: false,
      planning_work: "",
    });
  }

  function tddFails(): FakeAnswer {
    return { transport: { status: "failed", error: "still stuck" } };
  }

  test("a resumed rung 4 redeploy uses the diagnostic end row's nextBudgetMs", async () => {
    const repo = makeRepo();
    const budget = ticketBudgetMs("m");
    const redeployBudget = Math.round((budget * 125) / 100);
    seedThroughDiagnostic(repo, {
      outcome: "redeploy",
      step: "diagnostic",
      proposal: "one more run with a bigger budget",
      nextBudgetMs: redeployBudget,
    });
    expect(startingRung("demo", "one", repo)).toBe(4);
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddFails();
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus, { rung: 4 });

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(1);
    expect(tdd[0]!.timeoutMs).toBe(redeployBudget);
    expect(
      bus.requests.filter((request) => request.agent === "loop-diagnostic"),
    ).toHaveLength(0);
    const start4 = rungRows(repo).find(
      (row) => row.rung === 4 && row.event === "start",
    );
    expect(start4?.budgetMs).toBe(redeployBudget);
    expect(result.escalation?.menu.map((item) => item.id)).toEqual([
      "redeploy",
      "split",
      "planning",
    ]);
  });

  test("a resumed rung 4 redeploy without nextBudgetMs falls back to the clamped 100 percent budget", async () => {
    const cases: Array<{ ladder: unknown; percent: number }> = [
      { ladder: undefined, percent: 100 },
      {
        ladder: { redeployMinPercent: 120, redeployMaxPercent: 150 },
        percent: 120,
      },
    ];
    for (const { ladder, percent } of cases) {
      resetDelegationNodeIds();
      const repo = makeRepo(ladder === undefined ? {} : { ladder });
      const budget = ticketBudgetMs("m");
      seedThroughDiagnostic(repo, {
        outcome: "redeploy",
        step: "diagnostic",
        proposal: "retry without a recorded budget",
      });
      const bus = stubBus(() => tddFails());

      const result = await runChainWith(repo, bus, { rung: 4 });

      expect(result.outcome, String(percent)).toBe("escalated");
      const tdd = bus.requests.filter(
        (request) => request.agent === "loop-tdd-worker",
      );
      expect(tdd, String(percent)).toHaveLength(1);
      expect(tdd[0]!.timeoutMs, String(percent)).toBe(
        Math.round((budget * percent) / 100),
      );
    }
  });

  test("the hand-back's redeploy option dispatches one more run at rung 4 on re-run and can land", async () => {
    const repo = makeRepo();
    seedThroughDiagnostic(repo, {
      outcome: "escalated",
      step: "diagnostic",
      reason: "the ticket needs a plan",
      proposal: "the ticket needs a plan",
    });
    expect(startingRung("demo", "one", repo)).toBe(4);
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") return tddOk();
      if (request.agent === "loop-slice-verifier") {
        return structured({ verdict: "pass", findings: [] });
      }
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      if (request.agent === "loop-land-worker") {
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });

    const result = await runChainWith(repo, bus, {
      rung: startingRung("demo", "one", repo),
    });

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(1);
    expect(tdd[0]!.timeoutMs).toBe(ticketBudgetMs("m"));
    expect(
      bus.requests.filter((request) => request.agent === "loop-diagnostic"),
    ).toHaveLength(0);
    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
      "start:3",
      "end:3",
      "start:4",
      "end:4",
    ]);
    expect(rows[rows.length - 1]!.outcome).toBe("landed");
  });

  test("the operator's redeploy run escalates on failure and the ladder then ends at the operator", async () => {
    const repo = makeRepo();
    seedThroughDiagnostic(repo, {
      outcome: "escalated",
      step: "diagnostic",
      reason: "the ticket needs a plan",
      proposal: "the ticket needs a plan",
    });
    const bus = stubBus(() => tddFails());

    const first = await runChainWith(repo, bus, { rung: 4 });

    expect(first.outcome).toBe("escalated");
    expect(
      bus.requests.filter((request) => request.agent === "loop-tdd-worker"),
    ).toHaveLength(1);
    expect(first.escalation?.menu.map((item) => item.id)).toEqual([
      "redeploy",
      "split",
      "planning",
    ]);

    resetDelegationNodeIds();
    const secondBus = stubBus(() => tddFails());
    const rowsBeforeSecond = rungRows(repo).map(
      (row) => `${row.event}:${row.rung}`,
    );
    const second = await runChainWith(repo, secondBus, {
      rung: startingRung("demo", "one", repo),
    });

    expect(startingRung("demo", "one", repo)).toBe(5);
    expect(second.outcome).toBe("escalated");
    expect(secondBus.requests).toHaveLength(0);
    expect(second.escalation?.menu.map((item) => item.id)).toEqual([
      "redeploy",
      "split",
      "planning",
    ]);
    expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual(
      rowsBeforeSecond,
    );
  });

  test("each ladder-ended resume escalates with no dispatch and the hand-back menu", async () => {
    const cases: Array<{
      name: string;
      rung: number;
      diagnostic: Record<string, unknown>;
    }> = [
      {
        name: "rung 5 after a diagnostic redeploy",
        rung: 5,
        diagnostic: {
          outcome: "redeploy",
          step: "diagnostic",
          nextBudgetMs: 123,
        },
      },
      {
        name: "rung 4 with no redeploy on the diagnostic end row",
        rung: 4,
        diagnostic: {
          outcome: "split",
          step: "split",
          reason: "split into a and b",
        },
      },
      {
        name: "rung 5 after a hand-back escalation",
        rung: 5,
        diagnostic: {
          outcome: "escalated",
          step: "diagnostic",
          reason: "the ticket needs a plan",
        },
      },
    ];
    for (const { name, rung, diagnostic } of cases) {
      resetDelegationNodeIds();
      const repo = makeRepo();
      seedThroughDiagnostic(repo, diagnostic);
      const bus = stubBus(() => tddFails());
      const rowsBefore = rungRows(repo).map(
        (row) => `${row.event}:${row.rung}:${row.outcome ?? ""}`,
      );

      const result = await runChainWith(repo, bus, { rung });

      expect(result.ok, name).toBe(false);
      expect(result.outcome, name).toBe("escalated");
      expect(bus.requests, name).toHaveLength(0);
      expect(
        result.escalation?.menu.map((item) => item.id),
        name,
      ).toEqual(["redeploy", "split", "planning"]);
      expect(
        rungRows(repo).map(
          (row) => `${row.event}:${row.rung}:${row.outcome ?? ""}`,
        ),
        name,
      ).toEqual(rowsBefore);
    }
  });
});

// ─── Criterion 9: the final hand-back ────────────────────────────────────────

describe("the final hand-back", () => {
  test("offers redeploy, split and return to planning, carries the history, output and proposal, leaves the ticket in progress, and stops the loop", async () => {
    const repo = makeRepo({ workflowState: "in-progress" });
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return {
          transport: {
            status: "failed",
            error: "worker crashed at step three",
          },
        };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the ticket needs a plan",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });
    const messages: Array<{ message: unknown; options: unknown }> = [];
    const notifications: Array<{ message: string; level: string | undefined }> =
      [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      runCommand: PASSING_COMMAND_RUN,
      hasUI: true,
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    } satisfies LoopCommandDeps);

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.chain?.outcome).toBe("escalated");
    expect(report.worked).toEqual([]);
    expect(report.closeouts).toEqual([]);
    expect(report.stopped).toBe(false);

    // The hand-back names the three moves, the attempt history, the last
    // failure's output, and the diagnostic proposal.
    const text = report.text;
    expect(text).toContain("redeploy");
    expect(text).toContain("split");
    expect(text).toContain("return to planning");
    expect(text).toContain("new planning task");
    expect(text).toContain("rung 1");
    expect(text).toContain("rung 2");
    expect(text).toContain("rung 3");
    expect(text).toContain("worker crashed at step three");
    expect(text).toContain("the ticket needs a plan");
    expect(text).toContain("docs/tasks/<effort>/.work/journal.jsonl");
    expect(text).toContain("absent-safe");
    expect(text).toContain("clearing this ticket's rung rows");
    expect(text).toContain("re-run /effort-loop");

    // The ticket is left in progress, not marked done, and the loop stopped.
    const ticketDoc = readFileSync(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
      "utf-8",
    );
    expect(ticketDoc).toContain("workflow_state: in-progress");
    expect(ticketDoc).not.toContain("workflow_state: done");
    expect(ticketDoc).not.toContain("status: deprecated");

    // The stop hand-off carried the same escalation hand-back to the model.
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    const sent = messages[0]!.message as {
      content: string;
      customType: string;
    };
    expect(sent.customType).toBe("task-workflow.effort-loop-stop");
    expect(sent.content).toContain("redeploy");
    expect(sent.content).toContain("the ticket needs a plan");
    expect(sent.content).toContain("docs/tasks/<effort>/.work/journal.jsonl");
    expect(notifications.length).toBeGreaterThan(0);
  });
});
