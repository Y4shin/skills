/**
 * The loop's structured dispatch client: one delegation per leaf agent over
 * the pi-subagents structured delegation events, the node-id builder, the
 * shared envelope check, and cancellation.
 *
 * Every test drives the public functions with a stubbed event bus; no real
 * child runs and the peer's channel strings are pinned as literals.
 */

import { describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  delegate,
  type DelegateDeps,
} from "../src/loop/delegation.js";

// ─── A stubbed event bus ─────────────────────────────────────────────────────

type Handler = (data: unknown) => void;

interface EmittedEvent {
  event: string;
  data: unknown;
}

function stubBus() {
  const handlers = new Map<string, Set<Handler>>();
  const emitted: EmittedEvent[] = [];
  return {
    emitted,
    on(event: string, handler: Handler): () => void {
      const set = handlers.get(event) ?? new Set<Handler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      emitted.push({ event, data });
      for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
    },
  };
}

function depsOf(bus: ReturnType<typeof stubBus>, ownerRunId = "run-1"): DelegateDeps {
  return { events: bus, cwd: "/repo", ownerRunId };
}

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer"],
  properties: { answer: { type: "string" } },
};

// ─── Channel constants ───────────────────────────────────────────────────────

describe("the structured delegation channel constants", () => {
  test("mirror the peer's literal event names", () => {
    expect(DELEGATION_REQUEST_EVENT).toBe("prompt-template:subagent:request");
    expect(DELEGATION_RESPONSE_EVENT).toBe("prompt-template:subagent:response");
  });
});

// ─── Round-trip ──────────────────────────────────────────────────────────────

describe("a structured delegation round-trip", () => {
  test("emits one leaf request and lets the handler's code read the validated value", async () => {
    const bus = stubBus();
    bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
      const request = payload as Record<string, unknown>;
      bus.emit(DELEGATION_RESPONSE_EVENT, {
        requestId: request.requestId,
        ownerRunId: request.ownerRunId,
        nodeId: request.nodeId,
        status: "completed",
        result: { kind: "structured", value: { answer: "alpha" } },
      });
    });

    const result = await delegate<{ answer: string }>(depsOf(bus), {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo\nticket: demo-ticket",
      schema: ANSWER_SCHEMA,
      timeoutMs: 1000,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.detail);
    expect(result.value.answer).toBe("alpha");

    const requests = bus.emitted.filter((event) => event.event === DELEGATION_REQUEST_EVENT);
    expect(requests).toHaveLength(1);
    expect(bus.emitted.filter((event) => event.event === DELEGATION_RESPONSE_EVENT)).toHaveLength(1);
    const request = requests[0]!.data as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual([
      "agent",
      "context",
      "cwd",
      "nodeId",
      "ownerRunId",
      "requestId",
      "result",
      "task",
      "timeoutMs",
    ]);
    expect(request.agent).toBe("loop-tdd-worker");
    expect(request.nodeId).toBe("tdd.demo-ticket");
    expect(request.ownerRunId).toBe("run-1");
    expect(typeof request.requestId).toBe("string");
    expect(request.task).toBe("effort: demo\nticket: demo-ticket");
    expect(request.context).toBe("fresh");
    expect(request.cwd).toBe("/repo");
    expect(request.timeoutMs).toBe(1000);
    expect(request.result).toEqual({ kind: "structured", schema: ANSWER_SCHEMA });
  });

  test("ignores a response addressed to another request", async () => {
    const bus = stubBus();
    bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
      const request = payload as Record<string, unknown>;
      bus.emit(DELEGATION_RESPONSE_EVENT, {
        requestId: "someone-else",
        nodeId: request.nodeId,
        status: "completed",
        result: { kind: "structured", value: { answer: "wrong" } },
      });
      bus.emit(DELEGATION_RESPONSE_EVENT, {
        requestId: request.requestId,
        nodeId: request.nodeId,
        status: "completed",
        result: { kind: "structured", value: { answer: "right" } },
      });
    });

    const result = await delegate<{ answer: string }>(depsOf(bus), {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo",
      schema: ANSWER_SCHEMA,
      timeoutMs: 1000,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.detail);
    expect(result.value.answer).toBe("right");
  });
});
