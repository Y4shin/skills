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

import { createLoopCommandHandler } from "../src/loop/command.js";
import type { DelegationEventBus } from "../src/loop/delegation.js";
import { emptyReport, refuseReport } from "../src/loop/report.js";
import { stopFeedbackRow } from "../src/loop/stop-feedback.js";
import { cleanupTempDirs, isolatedSettings, makeLoopRepo } from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

/** An events bus that records every event emitted on it. */
function recordingBus(): DelegationEventBus & { emitted: Array<{ event: string; data: unknown }> } {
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
    refuseReport(refused, "the architecture document (architecture.md) is missing");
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
    expect(bus.emitted[0]!.data).toMatchObject({ source: "workflow", kind: "expected" });
  });
});
