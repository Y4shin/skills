/**
 * The run journal and the per-dispatch spend rows: the append-only NDJSON file
 * under the effort's `.work/`, the settled dispatch row fields, the price-lookup
 * fallback, the absent-safe reader, and the journal's place in the archive.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { effortTools } from "../src/tools/effort.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  dispatchStep,
  envelopeSchema,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import {
  JOURNAL_FILE_NAME,
  appendJournalRow,
  dispatchRow,
  journalPath,
  readJournal,
  resetSpendTotals,
  spendTotals,
  startingRung,
  unfinishedTicket,
  type DispatchRow,
} from "../src/loop/journal.js";
import { runTicketChain, type TicketChainInput } from "../src/loop/chain.js";
import { TDD_FIELDS_SCHEMA, tddRequest } from "../src/loop/steps.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  tempDir,
} from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

const TDD_FIELDS = {
  changed_paths: ["a.txt"],
  test_files: ["tests/a.test.ts"],
  uncertainty_stop: false,
  planning_work: "",
};

function tddAnswer(
  transport: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    status: "completed",
    result: { kind: "structured", value: { status: "ok", fields: TDD_FIELDS } },
    ...transport,
  };
}

beforeEach(() => {
  resetDelegationNodeIds();
  resetSpendTotals();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

// ─── A stubbed event bus ─────────────────────────────────────────────────────

type Handler = (data: unknown) => void;

interface Emitted {
  event: string;
  data: unknown;
}

interface StubBus extends DelegationEventBus {
  emitted: Emitted[];
  requests: Array<Record<string, unknown>>;
}

type Responder = (request: Record<string, unknown>) => Record<string, unknown>;

function stubBus(responder?: Responder): StubBus {
  const handlers = new Map<string, Set<Handler>>();
  const bus: StubBus = {
    emitted: [],
    requests: [],
    on(event: string, handler: Handler): () => void {
      const set = handlers.get(event) ?? new Set<Handler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      bus.emitted.push({ event, data });
      if (event === DELEGATION_REQUEST_EVENT) {
        const request = data as Record<string, unknown>;
        bus.requests.push(request);
        const answer = responder?.(request) ?? {
          status: "completed",
          result: {
            kind: "structured",
            value: { status: "ok", fields: { answer: "ok" } },
          },
        };
        for (const handler of [
          ...(handlers.get(DELEGATION_RESPONSE_EVENT) ?? []),
        ]) {
          handler({
            requestId: request.requestId,
            ownerRunId: request.ownerRunId,
            nodeId: request.nodeId,
            ...answer,
          });
        }
        return;
      }
      for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
    },
  };
  return bus;
}

function depsOf(
  bus: StubBus,
  cwd: string,
  extra: Record<string, unknown> = {},
) {
  return {
    events: bus,
    cwd,
    settingsDeps: {
      globalSettingsPath: join(cwd, ".missing-global.json"),
      projectSettingsPath: join(cwd, ".missing-project.json"),
    },
    ...extra,
  };
}

// ─── AC1: a row for every finished dispatch, one per line ────────────────────

describe("the journal row for every finished dispatch", () => {
  test("the ticket chain appends one line per finished dispatch under the effort's .work/", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-journal-chain",
      packageJson: false,
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-tdd-worker":
          return {
            status: "completed",
            result: {
              kind: "structured",
              value: {
                status: "ok",
                fields: {
                  changed_paths: ["ticket-note.txt"],
                  test_files: ["tests/one.test.ts"],
                  uncertainty_stop: false,
                  planning_work: "",
                },
              },
            },
          };
        case "loop-slice-verifier":
          return {
            status: "completed",
            result: {
              kind: "structured",
              value: {
                status: "ok",
                fields: { verdict: "pass", findings: [] },
              },
            },
          };
        case "loop-deviation-reporter":
          return {
            status: "completed",
            result: {
              kind: "structured",
              value: {
                status: "ok",
                fields: {
                  divergences: [],
                  out_of_scope: false,
                  api_surface_changed: false,
                  categories: [],
                  spirit_divergence: false,
                  fix_feasible: false,
                  feasibility_reason: "",
                  send_back: "",
                },
              },
            },
          };
        case "loop-land-worker":
          return {
            status: "completed",
            result: {
              kind: "structured",
              value: {
                status: "ok",
                fields: {
                  merged: false,
                  branch_deleted: false,
                  conflict_paths: [],
                },
              },
            },
          };
        default:
          throw new Error(`unexpected agent ${String(request.agent)}`);
      }
    });

    const input: TicketChainInput = {
      effort: "demo",
      ticket: "one",
      subtype: "feature",
      size: "m",
      brief: {
        ticketBranch: null,
        effortBranch: null,
        mergeFlag: null,
        pushPolicy: null,
      },
      budgetMs: 60_000,
      level: 1,
    };
    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: async () => ({ code: 0, output: "", durationMs: 0 }),
        settingsDeps: isolatedSettings(repo),
      },
      input,
    );
    expect(result.ok).toBe(true);

    const path = journalPath(repo, "demo");
    expect(path).toBe(
      join(repo, "docs", "tasks", "demo", ".work", JOURNAL_FILE_NAME),
    );
    expect(existsSync(path)).toBe(true);
    const lines = readFileSync(path, "utf-8")
      .split("\n")
      .filter((line) => line !== "");
    const rows = lines.map(
      (line) =>
        JSON.parse(line) as {
          kind: string;
          step?: string;
          event?: string;
          rung?: number;
        },
    );
    // The landed attempt writes its rung 1 start and end row beside the dispatches.
    const rungRows = rows.filter((row) => row.kind === "rung");
    expect(rungRows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
    ]);
    const dispatchRows = rows.filter((row) => row.kind === "dispatch");
    expect(dispatchRows).toHaveLength(4);
    expect(dispatchRows.map((row) => row.step)).toEqual([
      "tdd",
      "verify",
      "deviation",
      "land",
    ]);
    for (const row of dispatchRows as unknown as DispatchRow[]) {
      expect(row.effort).toBe("demo");
      expect(row.ticket).toBe("one");
      expect(row.level).toBe(1);
      expect(row.rung).toBe(1);
      expect(row.role).toMatch(/^loop-/);
      expect(row.provider).toBeNull();
      expect(row.model).toBeNull();
      expect(row.runId).toBeNull();
      expect(row.priced).toBe(false);
      expect(row.cost).toBe(0);
    }
  });

  test("a direct dispatchStep appends one JSON line when the request names an effort", async () => {
    const repo = tempDir("loop-journal-direct");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const bus = stubBus(() => ({
      status: "completed",
      result: {
        kind: "structured",
        value: {
          status: "ok",
          fields: {
            changed_paths: ["a.txt"],
            test_files: ["tests/a.test.ts"],
            uncertainty_stop: false,
            planning_work: "",
          },
        },
      },
    }));
    const result = await dispatchStep(
      depsOf(bus, repo),
      tddRequest({ effort: "demo", ticket: "one" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);
    const content = readFileSync(journalPath(repo, "demo"), "utf-8");
    const rows = content.split("\n").filter((line) => line !== "");
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!).kind).toBe("dispatch");
  });
});

// ─── AC2: every settled field, null rung outside the ladder ──────────────────

describe("the settled dispatch row fields", () => {
  test("the row carries every settled field, with provider cost and a null rung outside the ladder", async () => {
    const repo = tempDir("loop-journal-fields");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const bus = stubBus(() => ({
      status: "completed",
      runId: "child-run-7",
      model: "deepseek/deepseek-chat",
      usage: {
        input: 120,
        output: 45,
        cacheRead: 30,
        cacheWrite: 15,
        cost: 0.0123,
        turns: 2,
        toolCalls: 1,
        durationMs: 420,
      },
      result: {
        kind: "structured",
        value: {
          status: "ok",
          fields: {
            changed_paths: [],
            test_files: [],
            uncertainty_stop: false,
            planning_work: "",
          },
        },
      },
    }));

    const composed = tddRequest({ effort: "demo", ticket: "one", level: 2 });
    const result = await dispatchStep(
      depsOf(bus, repo),
      composed,
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);

    const rows = readJournal("demo", repo);
    expect(rows).toHaveLength(1);
    const row = rows[0] as DispatchRow;
    const request = bus.requests[0]!;
    expect(row.kind).toBe("dispatch");
    expect(Number.isNaN(Date.parse(row.timestamp))).toBe(false);
    expect(row.effort).toBe("demo");
    expect(row.ticket).toBe("one");
    expect(row.step).toBe("tdd");
    expect(row.nodeId).toBe("tdd.one");
    expect(row.role).toBe("loop-tdd-worker");
    expect(row.provider).toBe("deepseek");
    expect(row.model).toBe("deepseek-chat");
    expect(row.inputTokens).toBe(120);
    expect(row.outputTokens).toBe(45);
    expect(row.cacheReadTokens).toBe(30);
    expect(row.cacheWriteTokens).toBe(15);
    expect(row.cost).toBe(0.0123);
    expect(row.priced).toBe(true);
    expect(row.requestId).toBe(request.requestId);
    expect(row.level).toBe(2);
    expect(row.rung).toBeNull();
    expect(row.runId).toBe("child-run-7");
  });
});

// ─── AC3: provider cost, then the price-lookup fallback ───────────────────────

describe("the cost and priced flag", () => {
  function modelsStore(cost: Record<string, number>): string {
    const path = join(tempDir("loop-journal-store"), "models-store.json");
    write(
      path,
      JSON.stringify({
        deepseek: {
          models: [{ id: "deepseek-chat", cost }],
        },
      }),
    );
    return path;
  }

  test("a token-only response falls back to the model store price and marks the row priced: false", async () => {
    const repo = tempDir("loop-journal-fallback");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const storePath = modelsStore({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 1,
    });
    const bus = stubBus(() =>
      tddAnswer({
        model: "deepseek/deepseek-chat",
        usage: { input: 1000, output: 500, cacheRead: 200, cacheWrite: 100 },
      }),
    );
    const result = await dispatchStep(
      depsOf(bus, repo, { modelsStorePath: storePath }),
      tddRequest({ effort: "demo", ticket: "one" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);
    const row = readJournal("demo", repo)[0] as DispatchRow;
    expect(row.priced).toBe(false);
    // (1000*2 + 500*8 + 200*0.5 + 100*1) / 1e6 = 0.0062
    expect(row.cost).toBeCloseTo(0.0062, 10);
  });

  test("a provider-reported cost is used even when the model store has a price", async () => {
    const repo = tempDir("loop-journal-provider-cost");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const storePath = modelsStore({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 1,
    });
    const bus = stubBus(() =>
      tddAnswer({
        model: "deepseek/deepseek-chat",
        usage: {
          input: 1000,
          output: 500,
          cacheRead: 0,
          cacheWrite: 0,
          cost: 0.75,
        },
      }),
    );
    const result = await dispatchStep(
      depsOf(bus, repo, { modelsStorePath: storePath }),
      tddRequest({ effort: "demo", ticket: "one" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);
    const row = readJournal("demo", repo)[0] as DispatchRow;
    expect(row.priced).toBe(true);
    expect(row.cost).toBe(0.75);
  });

  test("a token-only response with no price entry is priced false at zero cost", async () => {
    const repo = tempDir("loop-journal-unpriced");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const storePath = modelsStore({
      input: 2,
      output: 8,
      cacheRead: 0.5,
      cacheWrite: 1,
    });
    const bus = stubBus(() =>
      tddAnswer({
        model: "deepseek/unknown-model",
        usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 },
      }),
    );
    const result = await dispatchStep(
      depsOf(bus, repo, { modelsStorePath: storePath }),
      tddRequest({ effort: "demo", ticket: "one" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);
    const row = readJournal("demo", repo)[0] as DispatchRow;
    expect(row.priced).toBe(false);
    expect(row.cost).toBe(0);
  });
});

// ─── AC4: nothing is written to telemetry ─────────────────────────────────────

describe("no telemetry write", () => {
  test("a dispatch emits no telemetry event, only the delegation request", async () => {
    const repo = tempDir("loop-journal-telemetry");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const bus = stubBus(() =>
      tddAnswer({
        model: "deepseek/deepseek-chat",
        usage: {
          input: 10,
          output: 5,
          cacheRead: 0,
          cacheWrite: 0,
          cost: 0.01,
        },
      }),
    );
    const result = await dispatchStep(
      depsOf(bus, repo),
      tddRequest({ effort: "demo", ticket: "one" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);
    expect(bus.emitted.map((entry) => entry.event)).toEqual([
      DELEGATION_REQUEST_EVENT,
    ]);
    expect(bus.emitted.some((entry) => entry.event.includes("telemetry"))).toBe(
      false,
    );
    expect(bus.emitted.some((entry) => entry.event.includes("feedback"))).toBe(
      false,
    );
  });
});

// ─── AC5: a truncated final line leaves the earlier rows readable ────────────

describe("reading the journal", () => {
  test("a truncated final line does not break reading the earlier rows", () => {
    const repo = tempDir("loop-journal-truncated");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    appendJournalRow(
      "demo",
      dispatchRow({
        effort: "demo",
        ticket: "one",
        step: "tdd",
        nodeId: "tdd.one",
        role: "loop-tdd-worker",
        model: "deepseek/deepseek-chat",
        inputTokens: 10,
        outputTokens: 5,
        cost: 0.01,
        priced: true,
        requestId: "req-1",
      }),
      repo,
    );
    appendJournalRow(
      "demo",
      dispatchRow({
        effort: "demo",
        ticket: "one",
        step: "verify",
        nodeId: "verify.one",
        role: "loop-slice-verifier",
        model: "deepseek/deepseek-chat",
        inputTokens: 8,
        outputTokens: 4,
        cost: 0.005,
        priced: true,
        requestId: "req-2",
      }),
      repo,
    );
    const path = journalPath(repo, "demo");
    const partial = '{"kind":"dispatch","step":"devia';
    writeFileSync(path, `${readFileSync(path, "utf-8")}${partial}`, "utf-8");

    const rows = readJournal("demo", repo);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => (row as DispatchRow).step)).toEqual([
      "tdd",
      "verify",
    ]);

    // A later append starts a fresh line instead of gluing onto the partial one.
    appendJournalRow(
      "demo",
      dispatchRow({
        effort: "demo",
        ticket: "one",
        step: "land",
        nodeId: "land.one",
        role: "loop-land-worker",
        inputTokens: 1,
        outputTokens: 1,
        cost: 0,
        priced: true,
      }),
      repo,
    );
    expect(
      readJournal("demo", repo).map((row) => (row as DispatchRow).step),
    ).toEqual(["tdd", "verify", "land"]);
  });

  test("a missing journal reads as an empty journal, never an error", () => {
    const repo = tempDir("loop-journal-missing");
    expect(readJournal("nothing-here", repo)).toEqual([]);
    expect(unfinishedTicket("nothing-here", repo)).toBeNull();
    expect(startingRung("nothing-here", "one", repo)).toBe(1);
  });
});

// ─── AC6: gitignored and carried into the archive ────────────────────────────

describe("the journal's place in the repository", () => {
  test("the repository ignores the .work/ directory the journal lives in", () => {
    const ignore = readFileSync(
      fileURLToPath(new URL("../.gitignore", import.meta.url)),
      "utf-8",
    );
    const lines = ignore.split(/\r?\n/).map((line) => line.trim());
    expect(lines).toContain(".work/");
  });

  test("the journal travels into the archive with the effort", async () => {
    const repo = tempDir("loop-journal-archive");
    const base = join(repo, "docs", "tasks");
    write(
      join(base, "state.yaml"),
      "schema_version: 5\nmap: demo\ntask: null\n",
    );
    write(
      join(base, "demo", "map.md"),
      "---\ntype: map\ntitle: Demo\nstatus: stable\n---\n",
    );
    write(
      join(base, "demo", "spec.md"),
      "---\ntype: spec\ntitle: Demo spec\nstatus: stable\n---\n",
    );
    write(
      join(base, "demo", "tickets", "one", "ticket.md"),
      "---\ntype: ticket\nsubtype: feature\ntitle: One\nstatus: stable\nworkflow_state: done\nblocked_by: []\n---\n",
    );
    const journal = journalPath(repo, "demo");
    appendJournalRow(
      "demo",
      dispatchRow({
        effort: "demo",
        ticket: "one",
        step: "tdd",
        nodeId: "tdd.one",
        role: "loop-tdd-worker",
        inputTokens: 1,
        outputTokens: 1,
        cost: 0.01,
        priced: true,
      }),
      repo,
    );
    const content = readFileSync(journal, "utf-8");

    await effortTools().tw_archive_effort.execute(
      { selector: "demo" },
      { directory: repo },
    );
    const archivedJournal = join(
      base,
      "archive",
      "demo",
      ".work",
      JOURNAL_FILE_NAME,
    );
    expect(existsSync(archivedJournal)).toBe(true);
    expect(readFileSync(archivedJournal, "utf-8")).toBe(content);
  });
});

// ─── The resume seam later tickets consume ───────────────────────────────────

describe("the resume state the journal derives", () => {
  function rung(
    repo: string,
    ticket: string,
    rungNumber: number,
    event: "start" | "end",
    outcome?: string,
  ): void {
    appendJournalRow(
      "demo",
      {
        kind: "rung",
        event,
        ticket,
        rung: rungNumber,
        ...(outcome !== undefined ? { outcome } : {}),
      },
      repo,
    );
  }

  test("an unterminated rung leaves the ticket unfinished and restarts that rung", () => {
    const repo = tempDir("loop-journal-resume-start");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    rung(repo, "one", 1, "start");
    expect(unfinishedTicket("demo", repo)).toBe("one");
    expect(startingRung("demo", "one", repo)).toBe(1);
  });

  test("a rung row that names no event reads as closed, as the ladder's readers treat it", () => {
    const repo = tempDir("loop-journal-resume-no-event");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    appendJournalRow("demo", { kind: "rung", ticket: "one", rung: 2 }, repo);
    expect(unfinishedTicket("demo", repo)).toBeNull();
    expect(startingRung("demo", "one", repo)).toBe(2);
  });

  test("an ended rung advances to the next rung and is not an unfinished ticket", () => {
    const repo = tempDir("loop-journal-resume-end");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    rung(repo, "one", 1, "start");
    rung(repo, "one", 1, "end", "failed");
    expect(unfinishedTicket("demo", repo)).toBeNull();
    expect(startingRung("demo", "one", repo)).toBe(2);
  });

  test("a started second rung restarts at rung 2, notes do not hide the last rung row", () => {
    const repo = tempDir("loop-journal-resume-second");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    rung(repo, "one", 1, "start");
    rung(repo, "one", 1, "end", "failed");
    rung(repo, "one", 2, "start");
    appendJournalRow(
      "demo",
      { kind: "note", note: "a note after the start" },
      repo,
    );
    expect(unfinishedTicket("demo", repo)).toBe("one");
    expect(startingRung("demo", "one", repo)).toBe(2);
  });

  test("a non-climbing stop restarts the same rung instead of advancing", () => {
    for (const outcome of [
      "refused",
      "uncertainty",
      "command-config",
      "stopped",
    ]) {
      const repo = tempDir(`loop-journal-resume-stop-${outcome}`);
      mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
      rung(repo, "one", 1, "start");
      rung(repo, "one", 1, "end", outcome);
      expect(unfinishedTicket("demo", repo), outcome).toBeNull();
      expect(startingRung("demo", "one", repo), outcome).toBe(1);
    }
  });

  test("a diagnostic redeploy advances to rung 4 and an escalation advances past it", () => {
    const redeploy = tempDir("loop-journal-resume-redeploy");
    mkdirSync(join(redeploy, "docs", "tasks", "demo"), { recursive: true });
    rung(redeploy, "one", 1, "start");
    rung(redeploy, "one", 1, "end", "failed");
    rung(redeploy, "one", 2, "start");
    rung(redeploy, "one", 2, "end", "failed");
    rung(redeploy, "one", 3, "start");
    rung(redeploy, "one", 3, "end", "redeploy");
    expect(startingRung("demo", "one", redeploy)).toBe(4);

    const escalated = tempDir("loop-journal-resume-escalated");
    mkdirSync(join(escalated, "docs", "tasks", "demo"), { recursive: true });
    rung(escalated, "one", 1, "start");
    rung(escalated, "one", 1, "end", "failed");
    rung(escalated, "one", 2, "start");
    rung(escalated, "one", 2, "end", "failed");
    rung(escalated, "one", 3, "start");
    rung(escalated, "one", 3, "end", "escalated");
    expect(startingRung("demo", "one", escalated)).toBe(4);
  });
});

// ─── The in-memory totals the live-line segment reads ────────────────────────

describe("the in-memory spend totals", () => {
  test("a dispatch append updates the effort total and the current ticket total", () => {
    const repo = tempDir("loop-journal-totals");
    mkdirSync(join(repo, "docs", "tasks", "demo"), { recursive: true });
    const add = (ticket: string, cost: number): void => {
      appendJournalRow(
        "demo",
        dispatchRow({
          effort: "demo",
          ticket,
          step: "tdd",
          nodeId: `tdd.${ticket}`,
          role: "loop-tdd-worker",
          inputTokens: 1,
          outputTokens: 1,
          cost,
          priced: true,
        }),
        repo,
      );
    };
    add("one", 0.1);
    add("two", 0.2);
    add("one", 0.3);
    expect(spendTotals("demo", repo)).toEqual({
      effortCost: expect.closeTo(0.6, 10),
      ticketCost: expect.closeTo(0.4, 10),
      currentTicket: "one",
    });
  });
});
