/**
 * The hand-back module: the seam that returns control to the main-thread agent
 * once the loop accepts an effort. In a live session it adds the close tools to
 * the active set, appends the timeline entry, and sends the triggered summary;
 * in print mode it activates and sends nothing and the summary is the report's
 * own text.
 */

import { describe, expect, test } from "vitest";

import { HAND_BACK_CLOSE_TOOLS } from "../src/disclosure.js";
import {
  EFFORT_LOOP_ENTRY,
  EFFORT_LOOP_STOP_MESSAGE,
  EFFORT_LOOP_SUMMARY_MESSAGE,
  STOP_HAND_OFF_INSTRUCTION,
  activateCloseTools,
  handBack,
  stopHandOff,
  type EffortLoopEntryData,
} from "../src/loop/handback.js";
import type { DeviationRow } from "../src/loop/journal.js";
import {
  emptyReport,
  refuseReport,
  type LoopReport,
} from "../src/loop/report.js";
import type { ReviewLoopResult } from "../src/loop/review-loop.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

/** A report for an effort the review loop accepted, with two tickets worked. */
function acceptedReport(): LoopReport {
  const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
  report.ok = true;
  report.effort = "demo";
  report.state = "accepted-for-archival";
  report.stateHolds = [];
  report.worked = ["one", "two"];
  return report;
}

/** A report for a verification refusal: the refusal reason and the verifier's findings. */
function refusedReport(): LoopReport {
  const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
  report.effort = "demo";
  report.state = "open-tickets";
  report.stateHolds = ["tickets-unfinished"];
  report.chain = {
    ok: false,
    outcome: "refused",
    ticket: "one",
    step: "verify",
    refs: {},
    reason: "verification refused",
    findings: ["tests/one.test.ts failed"],
  };
  return refuseReport(report, "verification refused");
}

/** The ran, worked, created, and needs-the-operator lines the summary carries. */
function summaryText(lines: {
  ran: string;
  worked: string;
  created: string;
  deviations?: string[];
  needsOperator: string;
}): string {
  const deviations =
    lines.deviations === undefined || lines.deviations.length === 0
      ? ["deviations: none"]
      : ["deviations:", ...lines.deviations.map((line) => `- ${line}`)];
  return [
    "effort-loop: demo reached accepted-for-archival.",
    `ran: ${lines.ran}.`,
    `worked: ${lines.worked}.`,
    `created: ${lines.created}.`,
    ...deviations,
    `needs the operator: ${lines.needsOperator}`,
  ].join("\n");
}

const NEEDS_YES =
  "your yes: write the changesets, archive the effort with tw_archive_effort, and land the " +
  "effort branch (archival, changesets, and landing stay with your yes)";

const NEEDS_YES_WITH_DEVIATIONS =
  "your yes: write the changesets, archive the effort with tw_archive_effort, land the " +
  "effort branch, and reconcile the recorded deviations (archival, changesets, landing, and " +
  "deviations stay with your yes)";

// ─── Print mode ──────────────────────────────────────────────────────────────

describe("the hand-back in print mode", () => {
  test("returns the summary and leaves the session alone", async () => {
    const activations: string[][] = [];
    const entries: unknown[] = [];
    const messages: unknown[] = [];
    const text = await handBack(
      {
        getActiveTools: () => ["read"],
        setActiveTools: (names) => activations.push(names),
        appendEntry: (_customType, data) => entries.push(data),
        sendMessage: (message) => {
          messages.push(message);
        },
      },
      acceptedReport(),
      false,
    );

    expect(text).toBe(
      summaryText({
        ran: "worked 2 ticket(s): one, two",
        worked: "one, two",
        created: "nothing",
        needsOperator: NEEDS_YES,
      }),
    );
    expect(activations).toEqual([]);
    expect(entries).toEqual([]);
    expect(messages).toEqual([]);
  });
});

// ─── Live session ────────────────────────────────────────────────────────────

describe("the hand-back in a live session", () => {
  test("adds the close tools, appends the timeline entry, and sends the triggered summary", async () => {
    const activations: string[][] = [];
    const entries: Array<{ customType: string; data: unknown }> = [];
    const messages: Array<{ message: unknown; options: unknown }> = [];
    const text = await handBack(
      {
        getActiveTools: () => ["read", "tw_open"],
        setActiveTools: (names) => activations.push(names),
        appendEntry: (customType, data) => entries.push({ customType, data }),
        sendMessage: (message, options) => {
          messages.push({ message, options });
        },
      },
      acceptedReport(),
      true,
    );

    // The close tools are unioned onto what was already active.
    expect(activations).toHaveLength(1);
    expect(activations[0]).toContain("read");
    expect(activations[0]).toContain("tw_open");
    for (const tool of HAND_BACK_CLOSE_TOOLS) {
      expect(activations[0], tool).toContain(tool);
    }

    expect(entries).toHaveLength(1);
    expect(entries[0]!.customType).toBe(EFFORT_LOOP_ENTRY);
    expect(entries[0]!.customType).toBe("task-workflow.effort-loop");
    expect(entries[0]!.data).toEqual({
      effort: "demo",
      state: "accepted-for-archival",
      ran: ["worked 2 ticket(s): one, two"],
      worked: ["one", "two"],
      created: [],
      deviations: [],
      needsOperator: NEEDS_YES,
      accepted: true,
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toEqual({
      customType: EFFORT_LOOP_SUMMARY_MESSAGE,
      content: text,
      display: true,
    });
    expect(messages[0]!.message).toMatchObject({
      customType: "task-workflow.effort-loop-summary",
    });
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
  });

  test("names the tickets the review rounds created, once each, and how many rounds ran", async () => {
    const report = acceptedReport();
    report.reviewLoops = [
      {
        outcome: "loopback",
        ticketsCreated: ["fix-a", "fix-b"],
      } as unknown as ReviewLoopResult,
      {
        outcome: "loopback",
        ticketsCreated: ["fix-b"],
      } as unknown as ReviewLoopResult,
    ];
    const entries: EffortLoopEntryData[] = [];
    const text = await handBack(
      {
        appendEntry: (_customType, data) =>
          entries.push(data as EffortLoopEntryData),
      },
      report,
      true,
    );

    expect(entries[0]!.created).toEqual(["fix-a", "fix-b"]);
    expect(entries[0]!.ran).toEqual([
      "worked 2 ticket(s): one, two",
      "2 effort review round(s)",
    ]);
    expect(text).toContain("created: fix-a, fix-b.");
  });

  test("renders the deviations section in the text and timeline entry and names the deviations decision in the operator list", async () => {
    const report = acceptedReport();
    const row: DeviationRow = {
      kind: "deviation",
      timestamp: "2024-01-01T00:00:00.000Z",
      effort: "demo",
      ticket: "one",
      level: 0,
      rung: 1,
      report_path: "docs/tasks/demo/tickets/one/deviation-reports/one.md",
      categories: ["scope"],
      divergences: ["added src/extra.ts"],
      out_of_scope: true,
      api_surface_changed: false,
      disposition: "recorded",
    };
    report.deviations = [row];
    const entries: EffortLoopEntryData[] = [];

    const text = await handBack(
      {
        appendEntry: (_customType, data) =>
          entries.push(data as EffortLoopEntryData),
      },
      report,
      true,
    );

    const line =
      "ticket one: recorded; [scope]; added src/extra.ts; report: docs/tasks/demo/tickets/one/deviation-reports/one.md";
    expect(text).toBe(
      summaryText({
        ran: "worked 2 ticket(s): one, two",
        worked: "one, two",
        created: "nothing",
        deviations: [line],
        needsOperator: NEEDS_YES_WITH_DEVIATIONS,
      }),
    );
    expect(text).toContain(`- ${line}`);
    expect(entries[0]!.deviations).toEqual([line]);
    expect(entries[0]!.needsOperator).toContain("deviation");
    expect(NEEDS_YES_WITH_DEVIATIONS).toContain("deviations");
    expect(NEEDS_YES).not.toContain("deviation");
  });
});

// ─── The stop hand-off ───────────────────────────────────────────────────────

describe("the stop hand-off in print mode", () => {
  test("returns the report text with the instruction and leaves the session alone", async () => {
    const report = refusedReport();
    const entries: unknown[] = [];
    const messages: unknown[] = [];
    const text = await stopHandOff(
      {
        appendEntry: (_customType, data) => entries.push(data),
        sendMessage: (message) => {
          messages.push(message);
        },
      },
      report,
      false,
    );

    expect(text).toContain(report.text);
    expect(text).toContain(STOP_HAND_OFF_INSTRUCTION);
    expect(text).toContain("docs/tasks/<effort>/.work/journal.jsonl");
    expect(text).toContain("absent-safe");
    expect(entries).toEqual([]);
    expect(messages).toEqual([]);
  });
});

describe("the stop hand-off in a live session", () => {
  test("sends a triggered message with the report text, the refusal reason, the findings, and the instruction", async () => {
    const report = refusedReport();
    const entries: Array<{ customType: string; data: unknown }> = [];
    const messages: Array<{ message: unknown; options: unknown }> = [];
    const text = await stopHandOff(
      {
        appendEntry: (customType, data) => entries.push({ customType, data }),
        sendMessage: (message, options) => {
          messages.push({ message, options });
        },
      },
      report,
      true,
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    expect(messages[0]!.message).toEqual({
      customType: EFFORT_LOOP_STOP_MESSAGE,
      content: text,
      display: true,
    });
    expect(messages[0]!.message).toMatchObject({
      customType: "task-workflow.effort-loop-stop",
    });
    expect(text).toContain(report.text);
    expect(text).toContain("verification refused");
    expect(text).toContain("tests/one.test.ts failed");
    expect(text).toContain("Investigate the cause and propose a fix");
    expect(text).toContain("Change nothing");
    expect(text).toContain("no code, no branch, no loop rerun");
    expect(text).toContain("explicit permission");
    expect(text).toContain("docs/tasks/<effort>/.work/journal.jsonl");

    expect(entries).toHaveLength(1);
    expect(entries[0]!.customType).toBe(EFFORT_LOOP_ENTRY);
    expect((entries[0]!.data as EffortLoopEntryData).accepted).toBe(false);
    expect((entries[0]!.data as EffortLoopEntryData).needsOperator).toContain(
      "verification refused",
    );
  });
});

// ─── The close-tool activation ───────────────────────────────────────────────

describe("the close-tool activation", () => {
  test("unions the close tools onto the active set without dropping anything", () => {
    const activations: string[][] = [];
    const after = activateCloseTools({
      getActiveTools: () => ["read", "tw_write_changesets"],
      setActiveTools: (names) => activations.push(names),
    });

    expect(after).toContain("read");
    expect(after).toContain("tw_write_changesets");
    for (const tool of HAND_BACK_CLOSE_TOOLS) {
      expect(after).toContain(tool);
    }
    // No duplicates: the changeset writer was already active.
    expect(after.filter((name) => name === "tw_write_changesets")).toHaveLength(
      1,
    );
    expect(activations).toEqual([after]);
  });

  test("activates the close tools when the session reports none active", () => {
    const after = activateCloseTools({});
    expect(after).toEqual([...HAND_BACK_CLOSE_TOOLS]);
  });
});
