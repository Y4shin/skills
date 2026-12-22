/**
 * The loop report module: the one place the report literal is built, the
 * refusal helper every stop path goes through, the preflight refusal prose,
 * and the report text. It is the report-rendering seam split out of
 * `src/loop/command.ts`, so the command's report shape and text are pinned
 * here rather than through a whole run.
 */

import { describe, expect, test } from "vitest";

import type { DeviationRow } from "../src/loop/journal.js";
import { repairRow } from "../src/loop/repair.js";
import {
  emptyReport,
  preflightLine,
  refuseReport,
  renderReport,
} from "../src/loop/report.js";

// ─── The report literal ──────────────────────────────────────────────────────

describe("the loop report literal", () => {
  test("builds every field with its default, carrying the derivation's budget and diagnostics", () => {
    const report = emptyReport({
      ticketBudget: 5,
      budgetDiagnostics: [
        "taskWorkflow.loop.ticketBudget is not an integer; using 5",
      ],
    });
    expect(report).toEqual({
      ok: false,
      effort: null,
      state: null,
      stateHolds: [],
      preflightHolds: [],
      eligible: null,
      resume: null,
      ticketBudget: 5,
      budgetDiagnostics: [
        "taskWorkflow.loop.ticketBudget is not an integer; using 5",
      ],
      refusal: null,
      chain: null,
      worked: [],
      closeouts: [],
      reconciles: [],
      effortPass: null,
      reviewLoops: [],
      deviations: [],
      repairs: [],
      stopped: false,
      summary: "",
      text: "",
    });
  });

  test("starts with nothing worked, closed out, reconciled, or reviewed", () => {
    const report = emptyReport({ ticketBudget: 2, budgetDiagnostics: [] });
    expect(report.worked).toEqual([]);
    expect(report.deviations).toEqual([]);
    expect(report.repairs).toEqual([]);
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
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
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

  test("renders the deviations section before the budget line", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "accepted-for-archival";
    report.worked = ["one"];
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
      disposition: "sent-back",
      decision: "add the exported method",
    };
    report.deviations = [row];
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: accepted-for-archival (holds: none)",
        "  next: none",
        "  preflight: ok",
        "  worked: one",
        "  deviations:",
        "    - ticket one: sent-back; [scope]; added src/extra.ts; report: docs/tasks/demo/tickets/one/deviation-reports/one.md; decision: add the exported method",
        "  budget: 5",
      ].join("\n"),
    );
  });

  test("renders the repair summary counts before the budget line", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "accepted-for-archival";
    report.worked = ["one"];
    report.repairs = [
      repairRow({
        effort: "demo",
        ticket: "one",
        trigger: "ci",
        outcome: "repaired",
        changed_paths: ["ci-fix.txt"],
        reason: "the CI fix-forward repaired the gate",
      }),
      repairRow({
        effort: "demo",
        ticket: "two",
        trigger: "gate",
        outcome: "unrepairable",
        reason: "needs a design decision",
      }),
    ];
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: accepted-for-archival (holds: none)",
        "  next: none",
        "  preflight: ok",
        "  worked: one",
        "  repairs: 2 (repaired: 1, unrepairable: 1, contract-change: 0)",
        "  budget: 5",
      ].join("\n"),
    );
  });

  test("names the preflight holds and the refusal when the derivation refused", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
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

  test("names the ticket and the rung a resumed run took from the journal", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.eligible = "one";
    report.resume = { ticket: "one", rung: 2 };
    expect(renderReport(report)).toBe(
      [
        "effort-loop: effort demo",
        "  state: open-tickets (holds: tickets-unfinished)",
        "  next: one",
        "  resume: one at rung 2",
        "  preflight: ok",
        "  budget: 5",
      ].join("\n"),
    );
  });

  test("names an unresolvable effort when no effort resolved", () => {
    const report = refuseReport(
      emptyReport({ ticketBudget: 5, budgetDiagnostics: [] }),
      "no effort named 'nope'",
    );
    expect(report.text).toBe(
      "effort-loop: refused: no effort named 'nope'\n  budget: 5",
    );
  });

  test("carries the budget diagnostics and the hand-back summary after the budget", () => {
    const report = emptyReport({
      ticketBudget: 5,
      budgetDiagnostics: [
        "taskWorkflow.loop.ticketBudget is not an integer; using 5",
      ],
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
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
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

// ─── The coherence scope stop still renders ──────────────────────────────────

describe("the coherence scope stop in the report", () => {
  test("renders its outcome label and its reason after a colon", () => {
    const passReport = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    passReport.effort = "demo";
    passReport.state = "ready-for-review";
    passReport.stateHolds = ["no-review"];
    passReport.effortPass = {
      ok: false,
      outcome: "coherence-stopped",
      effort: "demo",
      step: "coherence",
      reason: "the fix would change the public API",
      reviewOk: true,
      reviewReason: "",
      reviewPath: null,
      findings: [],
      reconcile: {
        outcome: "skipped",
        sections: [],
        wholeBody: false,
        specSections: [],
        attempts: 0,
        reason: "",
      },
      coherence: {
        outcome: "scope-stop",
        attempts: 1,
        reason: "the fix would change the public API",
        inconsistencies: ["api surface"],
      },
      suite: { outcome: "failed", attempts: 0, failingTests: [], reason: "" },
      steps: ["coherence"],
      commits: [],
    };
    const passLine = renderReport(passReport)
      .split("\n")
      .find((line) =>
        line.trimStart().startsWith("effort-pass: coherence-stopped"),
      );
    expect(passLine).toBe(
      "  effort-pass: coherence-stopped (coherence): the fix would change the public API",
    );
    // The stop label, then the reason after a colon.
    expect(passLine ?? "").toMatch(/^ {2}effort-pass: [^:]+: /);
  });
});

// ─── The absent command config stop ──────────────────────────────────────────

describe("the absent command config stop in the report", () => {
  test("the chain line renders the structured recommended commands", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.chain = {
      ok: false,
      outcome: "command-config",
      ticket: "one",
      step: "command-gate",
      refs: {},
      reason: "no taskWorkflow.commands config in the project settings",
      recommended_commands: ["typecheck: npm run typecheck", "test: npm test"],
    };
    const chainLine = renderReport(report)
      .split("\n")
      .find((line) => line.trimStart().startsWith("chain: command config"));
    expect(chainLine).toBe(
      "  chain: command config one: recommended commands: typecheck: npm run typecheck, test: npm test",
    );
  });
});

// ─── The planning-work stop names Wayfinder ─────────────────────────────────

describe("the planning-work stop in the report", () => {
  test("renders the stop with the reason that points the operator at Wayfinder", () => {
    const reason =
      "ticket one needs planning work: the config schema needs a research spike; " +
      "open the planning phase with /wayfinder";
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.chain = {
      ok: false,
      outcome: "planning-work",
      ticket: "one",
      step: "tdd",
      refs: {},
      reason,
    };

    const line = renderReport(report)
      .split("\n")
      .find((rendered) =>
        rendered.trimStart().startsWith("chain: planning work"),
      );
    expect(line).toBe(`  chain: planning work one: ${reason}`);
    expect(line).toContain("/wayfinder");
  });
});

// ─── The uncertainty stop describes the ask-and-resume ───────────────────────

describe("the uncertainty stop in the report", () => {
  test("describes the ask-and-resume and expands the contents rather than a bare file path", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.chain = {
      ok: false,
      outcome: "uncertainty",
      ticket: "one",
      step: "tdd",
      refs: {},
      reason:
        "docs/tasks/demo/tickets/one/.work/uncertainty.md; the operator declined to resolve it, " +
        "so no resolution was recorded and the chain stopped without resuming",
      uncertainty_path: "docs/tasks/demo/tickets/one/.work/uncertainty.md",
      uncertainty_contents: "# Uncertain\n\nTwo options.\n",
    };

    const text = renderReport(report);

    expect(text).toContain(
      "  chain: uncertainty stop one: docs/tasks/demo/tickets/one/.work/uncertainty.md; " +
        "the operator declined to resolve it, so no resolution was recorded and the chain stopped without resuming",
    );
    expect(text).toContain(
      "  uncertainty contents (docs/tasks/demo/tickets/one/.work/uncertainty.md):",
    );
    expect(text).toContain("    # Uncertain");
    expect(text).toContain("    Two options.");
    // Not the bare file path line the old stop reported.
    expect(text).not.toContain("uncertainty file: ");
  });

  test("a chain resumed with a recorded resolution names the resolution on the landed line", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.stateHolds = ["tickets-unfinished"];
    report.chain = {
      ok: true,
      outcome: "landed",
      ticket: "one",
      step: "land",
      refs: {
        tdd: "tdd-2.one",
        verify: "verify.one",
        deviation: "deviation.one",
        land: "land.one",
      },
      reason: "",
      resolution_path: "docs/tasks/demo/tickets/one/.work/resolution.md",
    };

    const line = renderReport(report)
      .split("\n")
      .find((rendered) => rendered.trimStart().startsWith("chain: landed"));
    expect(line).toBe(
      "  chain: landed one (resumed with resolution docs/tasks/demo/tickets/one/.work/resolution.md)",
    );
  });
});

// ─── A verification refusal names the verifier's findings ────────────────────

describe("a verification refusal in the report", () => {
  test("renders the verifier's findings under the refused chain line", () => {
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
      findings: [
        "tests/one.test.ts failed",
        "the README does not document the flag",
      ],
    };

    const text = renderReport(report);

    expect(text).toContain("  chain: refused one: verification refused");
    expect(text).toContain("  verifier findings:");
    expect(text).toContain("    - tests/one.test.ts failed");
    expect(text).toContain("    - the README does not document the flag");
  });

  test("a refusal with no findings keeps the bare refused line", () => {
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
      findings: [],
    };

    const text = renderReport(report);

    expect(text).toContain("  chain: refused one: verification refused");
    expect(text).not.toContain("verifier findings");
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
    expect(preflightLine("architecture-unstable")).toBe(
      "the architecture document is not stable",
    );
    expect(preflightLine("ticket-blocked")).toBe("the named ticket is blocked");
    expect(preflightLine("ticket-human-owned")).toBe(
      "the named ticket is human-owned (mode: human)",
    );
    expect(preflightLine("subtype-mismatch")).toBe(
      "the named ticket's subtype is not feature or bug",
    );
  });
});
