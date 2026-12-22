/**
 * The loop's stop feedback row: every `/effort-loop` ending that is not the
 * accepted hand-back records one workflow-feedback row on the command's
 * events bus before the stop hand-off. An operator stop is kind `expected`,
 * every other stop is kind `bad`. Accepted and `ok` runs record nothing, and an
 * absent or uncooperative bus is skipped without changing the stop.
 *
 * The command fixtures are schema-5 effort trees; where a test needs the
 * module itself, it calls `stopFeedbackRow` and `recordStopFeedback` over a
 * plain report literal.
 */

import { afterAll, describe, expect, test } from "vitest";

import {
  createLoopCommandHandler,
  runLoopCommand,
} from "../src/loop/command.js";
import type { DelegationEventBus } from "../src/loop/delegation.js";
import {
  emptyReport,
  refuseReport,
  type LoopReport,
} from "../src/loop/report.js";
import {
  recordStopFeedback,
  stopFeedbackRow,
} from "../src/loop/stop-feedback.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
} from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

/** An events bus that records every event emitted on it. */
function recordingBus(): DelegationEventBus & {
  emitted: Array<{ event: string; data: unknown }>;
} {
  const emitted: Array<{ event: string; data: unknown }> = [];
  return {
    emitted,
    on: () => () => {},
    emit: (event, data) => {
      emitted.push({ event, data });
    },
  };
}

// ─── Criterion 1: every `ok === false` report emits exactly one row ──────────

describe("the stop feedback row on the events bus", () => {
  test("a refused report emits exactly one row before the stop hand-off", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const bus = recordingBus();
    const order: string[] = [];
    const emit = bus.emit;
    bus.emit = (event, data) => {
      order.push("emit");
      emit(event, data);
    };
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      hasUI: true,
      appendEntry: () => {},
      sendMessage: () => {
        order.push("hand-off");
      },
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(bus.emitted).toHaveLength(1);
    expect(bus.emitted[0]!.event).toBe("pi-telemetry:submit-feedback");
    expect(bus.emitted[0]!.data).toMatchObject({
      source: "workflow",
      kind: "bad",
      data: { event: "effort-loop-stop" },
    });
    expect(order).toEqual(["emit", "hand-off"]);
  });
});

// ─── Criterion 2: an operator stop is expected, every other stop is bad ──────

describe("the feedback kind", () => {
  test("an operator stop is expected and every other stop is bad", () => {
    const stopped = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    stopped.effort = "demo";
    stopped.stopped = true;
    refuseReport(stopped, "operator stop: the run was cancelled");
    expect(stopFeedbackRow(stopped).kind).toBe("expected");

    const refused = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    refused.effort = "demo";
    refuseReport(
      refused,
      "the architecture document (architecture.md) is missing",
    );
    expect(stopFeedbackRow(refused).kind).toBe("bad");

    const chainStop = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    chainStop.effort = "demo";
    chainStop.chain = {
      ok: false,
      outcome: "refused",
      ticket: "one",
      step: "verify",
      refs: {},
      reason: "verification refused",
    };
    refuseReport(chainStop, "verification refused");
    expect(stopFeedbackRow(chainStop).kind).toBe("bad");
  });

  test("an operator stop through the command emits kind expected", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const bus = recordingBus();
    const controller = new AbortController();
    controller.abort();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      hasUI: false,
      stop: controller.signal,
    });

    const report = await handler("demo", {});

    expect(report.stopped).toBe(true);
    expect(report.ok).toBe(false);
    expect(bus.emitted).toHaveLength(1);
    expect(bus.emitted[0]!.data).toMatchObject({
      source: "workflow",
      kind: "expected",
    });
  });
});

// ─── Criterion 3: the data carries the settled fields ────────────────────────

describe("the stop feedback data", () => {
  test("carries the settled fields, taking the last close-out and review round", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.ok = false;
    report.effort = "demo";
    report.state = "open-tickets";
    report.eligible = "two";
    report.refusal = "the chain failed";
    report.stopped = false;
    report.chain = {
      ok: false,
      outcome: "refused",
      ticket: "one",
      step: "verify",
      refs: {},
      reason: "verification refused",
      findings: ["tests/one.test.ts failed"],
    };
    report.closeouts = [
      {
        ok: true,
        outcome: "closed",
        ticket: "one",
        step: "done",
        reason: "",
        ciCommand: "npm test",
        ciSource: "package-json",
        ciAttempts: 1,
        fixForward: false,
        documentationUpdates: [],
        anomalies: [],
        commits: [],
        pushed: true,
        tag: "ticket-one",
      },
      {
        ok: false,
        outcome: "ci-red",
        ticket: "two",
        step: "ci",
        reason: "the CI gate stayed red",
        ciCommand: "npm test",
        ciSource: "package-json",
        ciAttempts: 2,
        fixForward: true,
        documentationUpdates: [],
        anomalies: ["one anomaly"],
        commits: [],
        pushed: false,
        tag: null,
      },
    ] as unknown as LoopReport["closeouts"];
    report.effortPass = {
      ok: false,
      outcome: "coherence-stopped",
      effort: "demo",
      step: "coherence",
      reason: "the refactoring drifted",
    } as unknown as LoopReport["effortPass"];
    report.reviewLoops = [
      {
        outcome: "loopback",
        reason: "",
      } as unknown as LoopReport["reviewLoops"][number],
      {
        outcome: "stop",
        reason: "the triage waived a major finding",
      } as unknown as LoopReport["reviewLoops"][number],
    ];
    report.worked = ["one", "two"];

    expect(stopFeedbackRow(report).data).toEqual({
      event: "effort-loop-stop",
      effort: "demo",
      state: "open-tickets",
      eligible: "two",
      stopped: false,
      refusal: "the chain failed",
      chain: {
        ticket: "one",
        step: "verify",
        outcome: "refused",
        reason: "verification refused",
      },
      closeout: {
        ticket: "two",
        step: "ci",
        outcome: "ci-red",
        reason: "the CI gate stayed red",
      },
      effortPass: {
        step: "coherence",
        outcome: "coherence-stopped",
        reason: "the refactoring drifted",
      },
      reviewLoop: {
        outcome: "stop",
        reason: "the triage waived a major finding",
      },
      worked: ["one", "two"],
    });
  });

  test("nulls the outcome slots the report never filled", () => {
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.effort = "demo";
    report.state = "open-tickets";
    report.eligible = "one";
    refuseReport(
      report,
      "the architecture document (architecture.md) is missing",
    );

    expect(stopFeedbackRow(report).data).toEqual({
      event: "effort-loop-stop",
      effort: "demo",
      state: "open-tickets",
      eligible: "one",
      stopped: false,
      refusal: "the architecture document (architecture.md) is missing",
      chain: null,
      closeout: null,
      effortPass: null,
      reviewLoop: null,
      worked: [],
    });
  });
});

// ─── Criterion 4: accepted and `ok` runs emit no feedback row ────────────────

describe("runs that record nothing", () => {
  test("an ok report records nothing even when a bus is present", () => {
    const bus = recordingBus();
    const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
    report.ok = true;
    report.effort = "demo";
    report.state = "accepted-for-archival";

    expect(recordStopFeedback(bus, report)).toBe(false);
    expect(bus.emitted).toEqual([]);
  });

  test("an accepted effort through the command emits no feedback row", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      tickets: [{ slug: "one", workflow_state: "done" }],
      review: {
        frontmatter:
          "type: review\ntitle: Review\naccepted_for_archival: true\ndispositioned: true",
        body: "",
      },
    });
    const bus = recordingBus();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      hasUI: false,
      sendMessage: () => {},
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(bus.emitted).toEqual([]);
  });

  test("an ok run that reaches the stop branch emits no feedback row", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const bus = recordingBus();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      hasUI: true,
      appendEntry: () => {},
      sendMessage: () => {},
    });

    const report = await handler("demo", { hasUI: true });

    // No git seam, so the drive never ran and the report stayed ok.
    expect(report.ok).toBe(true);
    expect(report.state).toBe("open-tickets");
    expect(bus.emitted).toEqual([]);
  });
});

// ─── Criterion 5: an absent bus is skipped and nothing else changes ──────────

function refusedReport(): LoopReport {
  const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
  report.effort = "demo";
  report.state = "open-tickets";
  report.eligible = "one";
  return refuseReport(
    report,
    "the architecture document (architecture.md) is missing",
  );
}

describe("an absent or uncooperative bus", () => {
  test("an absent bus skips the emit and returns false", () => {
    const report = refusedReport();
    expect(() => recordStopFeedback(undefined, report)).not.toThrow();
    expect(recordStopFeedback(undefined, report)).toBe(false);
  });

  test("a bus that throws on emit is swallowed and returns false", () => {
    const report = refusedReport();
    const bus: DelegationEventBus = {
      on: () => () => {},
      emit: () => {
        throw new Error("no telemetry store is listening");
      },
    };

    expect(() => recordStopFeedback(bus, report)).not.toThrow();
    expect(recordStopFeedback(bus, report)).toBe(false);
    // The report itself was not touched by the failed record.
    expect(report.ok).toBe(false);
    expect(report.refusal).toBe(
      "the architecture document (architecture.md) is missing",
    );
  });

  test("the stop report and notification are unchanged when no bus is present", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications: Array<{ message: string; level: string | undefined }> =
      [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      appendEntry: () => {},
      sendMessage: () => {},
      notify: (message, level) => notifications.push({ message, level }),
    });

    const report = await handler("demo", { hasUI: true });
    const expected = runLoopCommand(
      { cwd: repo, settingsDeps: isolatedSettings(repo), hasUI: true },
      "demo",
    );

    expect(report.ok).toBe(false);
    expect(report.text).toBe(expected.text);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
  });

  test("a throwing bus leaves the stop hand-off and the notification intact", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-stop-feedback",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const bus: DelegationEventBus = {
      on: () => () => {},
      emit: () => {
        throw new Error("the telemetry store rejected the event");
      },
    };
    const messages: unknown[] = [];
    const notifications: Array<{ message: string; level: string | undefined }> =
      [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      hasUI: true,
      appendEntry: () => {},
      sendMessage: (message) => {
        messages.push(message);
      },
      notify: (message, level) => notifications.push({ message, level }),
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(messages).toHaveLength(1);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
  });
});
