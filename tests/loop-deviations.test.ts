/**
 * The deviation ledger: the deviation journal row kind, its writer, reader,
 * brief and summary renderer, and its exclusion from spend totals and resume
 * selection. Also the feasibility policy that turns a structured deviation
 * judgment into continue, send-back, or climb.
 */

import { mkdirSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  appendDeviationRow,
  deviationAction,
  deviationBrief,
  deviationRows,
  deviationSummaryLines,
  type DeviationJudgment,
} from "../src/loop/deviations.js";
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
  type DeviationRow,
} from "../src/loop/journal.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

beforeEach(() => {
  resetSpendTotals();
});

const REPORT = "docs/tasks/demo/tickets/one/deviation-reports/one.md";

function deviationInput(overrides: Record<string, unknown> = {}) {
  return {
    ticket: "one",
    level: 1,
    rung: 1,
    report_path: REPORT,
    categories: ["scope"] as const,
    divergences: ["added src/extra.ts"],
    out_of_scope: true,
    api_surface_changed: false,
    disposition: "recorded" as const,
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

// ─── AC1: the deviation journal row kind ────────────────────────────────────

describe("the deviation journal row", () => {
  test("is a journal row kind the reader accepts alongside dispatch, rung, and note rows", () => {
    expect(JOURNAL_KINDS).toContain("deviation");
    const repo = tempDir("loop-deviations-kind");
    appendJournalRow(
      "demo",
      dispatch("one", 0.1),
      repo,
    );
    appendDeviationRow("demo", deviationInput(), repo);
    appendJournalRow(
      "demo",
      { kind: "rung", event: "start", ticket: "one", rung: 1 },
      repo,
    );
    appendJournalRow("demo", { kind: "note", note: "a note" }, repo);

    const rows = readJournal("demo", repo);
    expect(rows.map((row) => row.kind)).toEqual([
      "dispatch",
      "deviation",
      "rung",
      "note",
    ]);
  });

  test("writes every structured field, with a null report path and optional reason when omitted", () => {
    const repo = tempDir("loop-deviations-fields");
    appendDeviationRow(
      "demo",
      deviationInput({
        disposition: "sent-back",
        decision: "add the exported method",
      }),
      repo,
    );
    appendDeviationRow(
      "demo",
      deviationInput({
        ticket: "two",
        level: null,
        rung: 2,
        report_path: undefined,
        categories: ["architecture", "spec"],
        divergences: [],
        out_of_scope: false,
        api_surface_changed: true,
        disposition: "escalated",
        reason: "no feasible in-scope fix",
      }),
      repo,
    );

    const rows = deviationRows("demo", repo);
    expect(rows).toHaveLength(2);
    const first = rows[0]!;
    expect(first.kind).toBe("deviation");
    expect(first.effort).toBe("demo");
    expect(typeof first.timestamp).toBe("string");
    expect(first.ticket).toBe("one");
    expect(first.level).toBe(1);
    expect(first.rung).toBe(1);
    expect(first.report_path).toBe(REPORT);
    expect(first.categories).toEqual(["scope"]);
    expect(first.divergences).toEqual(["added src/extra.ts"]);
    expect(first.out_of_scope).toBe(true);
    expect(first.api_surface_changed).toBe(false);
    expect(first.disposition).toBe("sent-back");
    expect(first.decision).toBe("add the exported method");
    expect(first.reason).toBeUndefined();

    const second = rows[1]!;
    expect(second.ticket).toBe("two");
    expect(second.level).toBeNull();
    expect(second.rung).toBe(2);
    expect(second.report_path).toBeNull();
    expect(second.categories).toEqual(["architecture", "spec"]);
    expect(second.api_surface_changed).toBe(true);
    expect(second.disposition).toBe("escalated");
    expect(second.reason).toBe("no feasible in-scope fix");
    expect(second.decision).toBeUndefined();
  });

  test("deviationRows returns only deviation rows, in file order", () => {
    const repo = tempDir("loop-deviations-reader");
    appendDeviationRow("demo", deviationInput({ ticket: "one" }), repo);
    appendJournalRow("demo", dispatch("one", 0.1), repo);
    appendDeviationRow(
      "demo",
      deviationInput({ ticket: "two", divergences: ["second"] }),
      repo,
    );

    const rows = deviationRows("demo", repo);
    expect(rows.map((row: DeviationRow) => row.ticket)).toEqual(["one", "two"]);
    expect(rows.map((row) => row.divergences)).toEqual([
      ["added src/extra.ts"],
      ["second"],
    ]);
  });

  test("deviationBrief renders one line per row with ticket, disposition, categories, and report path", () => {
    const repo = tempDir("loop-deviations-brief");
    expect(deviationBrief("demo", repo)).toBe("");
    appendDeviationRow(
      "demo",
      deviationInput({ disposition: "sent-back", categories: ["scope"] }),
      repo,
    );
    appendDeviationRow(
      "demo",
      deviationInput({
        ticket: "two",
        report_path: null,
        categories: ["architecture", "spec"],
        disposition: "escalated",
      }),
      repo,
    );

    const lines = deviationBrief("demo", repo).split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("one");
    expect(lines[0]).toContain("sent-back");
    expect(lines[0]).toContain("scope");
    expect(lines[0]).toContain(REPORT);
    expect(lines[1]).toContain("two");
    expect(lines[1]).toContain("escalated");
    expect(lines[1]).toContain("architecture, spec");
  });

  test("deviationSummaryLines renders one operator line per row", () => {
    expect(deviationSummaryLines([])).toEqual([]);
    const rows: DeviationRow[] = [
      {
        kind: "deviation",
        timestamp: "2024-01-01T00:00:00.000Z",
        effort: "demo",
        ticket: "one",
        level: 1,
        rung: 1,
        report_path: REPORT,
        categories: ["scope"],
        divergences: ["added src/extra.ts"],
        out_of_scope: true,
        api_surface_changed: false,
        disposition: "sent-back",
        decision: "add the exported method",
      },
    ];

    const lines = deviationSummaryLines(rows);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("one");
    expect(lines[0]).toContain("sent-back");
    expect(lines[0]).toContain("scope");
    expect(lines[0]).toContain("added src/extra.ts");
    expect(lines[0]).toContain(REPORT);
    expect(lines[0]).toContain("add the exported method");
  });

  test("appendDeviationRow swallows a journal write failure", () => {
    const repo = tempDir("loop-deviations-failure");
    // A directory where the journal file belongs makes the append throw.
    mkdirSync(journalPath(repo, "demo"), { recursive: true });
    expect(() =>
      appendDeviationRow("demo", deviationInput(), repo),
    ).not.toThrow();
  });
});

// ─── AC1: spend totals and resume selection ignore the ledger ────────────────

describe("the ledger's exclusion from spend and resume", () => {
  test("deviation rows do not count toward spend totals or the current ticket", () => {
    const repo = tempDir("loop-deviations-spend");
    appendJournalRow("demo", dispatch("one", 0.5), repo);
    appendDeviationRow(
      "demo",
      deviationInput({ ticket: "two", disposition: "escalated" }),
      repo,
    );

    expect(spendTotals("demo", repo)).toEqual({
      effortCost: expect.closeTo(0.5, 10),
      ticketCost: expect.closeTo(0.5, 10),
      currentTicket: "one",
    });

    resetSpendTotals();
    // Seeding the in-memory totals from disk also ignores the deviation row.
    expect(spendTotals("demo", repo)).toEqual({
      effortCost: expect.closeTo(0.5, 10),
      ticketCost: expect.closeTo(0.5, 10),
      currentTicket: "one",
    });
  });

  test("deviation rows do not become an unfinished ticket or shift the starting rung", () => {
    const repo = tempDir("loop-deviations-resume");
    const rung = (ticket: string, value: number, event: "start" | "end") =>
      appendJournalRow(
        "demo",
        { kind: "rung", event, ticket, rung: value, ...(event === "end" ? { outcome: "failed" } : {}) },
        repo,
      );
    rung("one", 1, "start");
    appendDeviationRow("demo", deviationInput({ ticket: "two" }), repo);
    expect(unfinishedTicket("demo", repo)).toBe("one");
    expect(startingRung("demo", "one", repo)).toBe(1);

    rung("one", 1, "end");
    appendDeviationRow(
      "demo",
      deviationInput({ ticket: "two", disposition: "sent-back" }),
      repo,
    );
    expect(unfinishedTicket("demo", repo)).toBeNull();
    expect(startingRung("demo", "one", repo)).toBe(2);
  });
});

// ─── AC2: the feasibility policy ─────────────────────────────────────────────

function judgment(overrides: Partial<DeviationJudgment> = {}): DeviationJudgment {
  return {
    spirit_divergence: false,
    fix_feasible: false,
    feasibility_reason: "",
    send_back: "",
    ...overrides,
  };
}

describe("deviationAction", () => {
  test("continues when there is no spirit divergence", () => {
    expect(deviationAction(judgment())).toBe("continue");
    expect(
      deviationAction(
        judgment({
          fix_feasible: true,
          feasibility_reason: "bounded",
          send_back: "add the method",
        }),
      ),
    ).toBe("continue");
  });

  test("sends back a spirit divergence with a feasible, justified in-scope fix", () => {
    expect(
      deviationAction(
        judgment({
          spirit_divergence: true,
          fix_feasible: true,
          send_back: "add the method to the exported API",
        }),
      ),
    ).toBe("send-back");
    expect(
      deviationAction(
        judgment({
          spirit_divergence: true,
          fix_feasible: true,
          feasibility_reason: "bounded rework without behaviour change",
        }),
      ),
    ).toBe("send-back");
  });

  test("climbs a spirit divergence whose fix is infeasible or unjustified", () => {
    expect(
      deviationAction(
        judgment({
          spirit_divergence: true,
          fix_feasible: false,
          feasibility_reason: "near-complete rework of an out-of-scope module",
          send_back: "rewrite the module",
        }),
      ),
    ).toBe("climb");
    expect(
      deviationAction(
        judgment({ spirit_divergence: true, fix_feasible: true }),
      ),
    ).toBe("climb");
    expect(
      deviationAction(
        judgment({
          spirit_divergence: true,
          fix_feasible: true,
          feasibility_reason: "   ",
          send_back: "  ",
        }),
      ),
    ).toBe("climb");
  });
});
