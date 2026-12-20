/**
 * The loop report module: the one place the report literal is built, the
 * refusal helper every stop path goes through, the preflight refusal prose,
 * and the report text. It is the report-rendering seam split out of
 * `src/loop/command.ts`, so the command's report shape and text are pinned
 * here rather than through a whole run.
 */

import { describe, expect, test } from "vitest";

import { emptyReport, preflightLine, refuseReport, renderReport } from "../src/loop/report.js";

// ─── The report literal ──────────────────────────────────────────────────────

describe("the loop report literal", () => {
  test("builds every field with its default, carrying the derivation's refusal, budget, and diagnostics", () => {
    const report = emptyReport({
      ticketBudget: 5,
      budgetDiagnostics: ["taskWorkflow.loop.ticketBudget is not an integer; using 5"],
      refusal: "no effort resolved",
    });
    expect(report).toEqual({
      ok: false,
      effort: null,
      state: null,
      stateHolds: [],
      preflightHolds: [],
      eligible: null,
      ticketBudget: 5,
      budgetDiagnostics: ["taskWorkflow.loop.ticketBudget is not an integer; using 5"],
      refusal: "no effort resolved",
      chain: null,
      worked: [],
      closeouts: [],
      reconciles: [],
      effortPass: null,
      reviewLoops: [],
      stopped: false,
      summary: "",
      text: "",
    });
  });

  test("starts with nothing worked, closed out, reconciled, or reviewed", () => {
    const report = emptyReport({ ticketBudget: 2, budgetDiagnostics: [], refusal: null });
    expect(report.worked).toEqual([]);
    expect(report.closeouts).toEqual([]);
    expect(report.reconciles).toEqual([]);
    expect(report.reviewLoops).toEqual([]);
    expect(report.effortPass).toBeNull();
    expect(report.chain).toBeNull();
    expect(report.stopped).toBe(false);
  });
});

// ─── The report text ─────────────────────────────────────────────────────────

describe("the loop report text", () => {
  test("names the effort, its state and reason codes, the eligible ticket, the preflight, and the budget", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [], refusal: null });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.eligible = "one";
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: open-tickets (holds: tickets-unfinished)",
        "  next: one",
        "  preflight: ok",
        "  budget: 5",
      ].join("\n"),
    );
  });

  test("names the preflight holds and the refusal when the derivation refused", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [], refusal: null });
    report.effort = "demo";
    report.state = "ready-for-review";
    report.stateHolds = ["no-review"];
    report.preflightHolds = ["no-architecture"];
    report.refusal = "the architecture document (architecture.md) is missing";
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: ready-for-review (holds: no-review)",
        "  next: none",
        "  preflight: no-architecture",
        "  refusal: the architecture document (architecture.md) is missing",
        "  budget: 5",
      ].join("\n"),
    );
  });

  test("names an unresolvable effort when no effort resolved", () => {
    const report = emptyReport({
      ticketBudget: 5,
      budgetDiagnostics: [],
      refusal: "no effort named 'nope'",
    });
    expect(renderReport(report)).toBe("effort-loop: refused: no effort named 'nope'\n  budget: 5");
  });

  test("carries the budget diagnostics and the hand-back summary after the budget", () => {
    const report = emptyReport({
      ticketBudget: 5,
      budgetDiagnostics: ["taskWorkflow.loop.ticketBudget is not an integer; using 5"],
      refusal: null,
    });
    report.effort = "demo";
    report.state = "accepted-for-archival";
    report.worked = ["one", "two"];
    report.summary = "effort-loop: demo reached accepted-for-archival.";
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: accepted-for-archival (holds: none)",
        "  next: none",
        "  preflight: ok",
        "  worked: one, two",
        "  budget: 5",
        "  diagnostic: taskWorkflow.loop.ticketBudget is not an integer; using 5",
        "effort-loop: demo reached accepted-for-archival.",
      ].join("\n"),
    );
  });
});

// ─── The refusal helper ──────────────────────────────────────────────────────

describe("refusing a report", () => {
  test("flips the report to refused, re-renders its text, and returns the same object", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [], refusal: null });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];

    const refused = refuseReport(report, "the chain failed at verify");

    expect(refused).toBe(report);
    expect(report.ok).toBe(false);
    expect(report.refusal).toBe("the chain failed at verify");
    expect(report.text).toBe(renderReport(report));
    expect(report.text).toContain("refusal: the chain failed at verify");
  });
});

// ─── The preflight refusal prose ─────────────────────────────────────────────

describe("the preflight refusal prose", () => {
  test("names each hold in the words the operator reads", () => {
    expect(preflightLine("tree-not-schema-5")).toBe(
      "the tree is not schema_version 5 (run the schema-5 migration first)",
    );
    expect(preflightLine("no-architecture")).toBe(
      "the architecture document (architecture.md) is missing",
    );
    expect(preflightLine("architecture-unstable")).toBe("the architecture document is not stable");
    expect(preflightLine("ticket-blocked")).toBe("the named ticket is blocked");
    expect(preflightLine("ticket-human-owned")).toBe("the named ticket is human-owned (mode: human)");
    expect(preflightLine("subtype-mismatch")).toBe("the named ticket's subtype is not feature or bug");
  });
});
