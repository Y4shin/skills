/**
 * The loop's structured dispatch client: one delegation per leaf agent over
 * the pi-subagents structured delegation events, the node-id builder, the
 * shared envelope check, the shared dispatch wrapper, and cancellation.
 *
 * Every test drives the public functions with a stubbed event bus; no real
 * child runs and the peer's channel strings are pinned as literals.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

import {
  DELEGATION_CANCEL_EVENT,
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  checkEnvelope,
  delegate,
  delegationNodeId,
  dispatchStep,
  envelopeSchema,
  resetDelegationNodeIds,
  roleModelFor,
  type DelegateDeps,
  type DelegateRequest,
  type JsonSchema,
} from "../src/loop/delegation.js";
import { ticketFromKey } from "../src/core/spawn-guard.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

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

function depsOf(
  bus: ReturnType<typeof stubBus>,
  ownerRunId = "run-1",
): DelegateDeps {
  return {
    events: bus,
    cwd: "/repo",
    ownerRunId,
    settingsDeps: {
      globalSettingsPath: "/nonexistent-global-settings.json",
      projectSettingsPath: "/nonexistent-project-settings.json",
    },
  };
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
    expect(DELEGATION_CANCEL_EVENT).toBe("prompt-template:subagent:cancel");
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

    const requests = bus.emitted.filter(
      (event) => event.event === DELEGATION_REQUEST_EVENT,
    );
    expect(requests).toHaveLength(1);
    expect(
      bus.emitted.filter((event) => event.event === DELEGATION_RESPONSE_EVENT),
    ).toHaveLength(1);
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
    expect(request.result).toEqual({
      kind: "structured",
      schema: ANSWER_SCHEMA,
    });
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

// ─── Optional model and skill passthrough ────────────────────────────────────

describe("the optional model and skill passthrough", () => {
  async function wireRequestFor(
    extra: Partial<DelegateRequest>,
  ): Promise<Record<string, unknown>> {
    const bus = stubBus();
    bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
      const request = payload as Record<string, unknown>;
      bus.emit(DELEGATION_RESPONSE_EVENT, {
        requestId: request.requestId,
        ownerRunId: request.ownerRunId,
        nodeId: request.nodeId,
        status: "completed",
        result: { kind: "structured", value: { answer: "ok" } },
      });
    });
    await delegate<{ answer: string }>(depsOf(bus), {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo",
      schema: ANSWER_SCHEMA,
      timeoutMs: 1000,
      ...extra,
    });
    return bus.emitted.find(
      (event) => event.event === DELEGATION_REQUEST_EVENT,
    )!.data as Record<string, unknown>;
  }

  test("forwards model and skill on the wire request when both are set", async () => {
    const request = await wireRequestFor({
      model: "provider/model-x",
      skill: "pr",
    });
    expect(request.model).toBe("provider/model-x");
    expect(request.skill).toBe("pr");
  });

  test("omits model and skill from the wire request when neither is set", async () => {
    const request = await wireRequestFor({});
    expect("model" in request).toBe(false);
    expect("skill" in request).toBe(false);
  });

  test("dispatchStep carries model and skill from the composed request and omits them when absent", async () => {
    const bus = stubBus();
    bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
      const request = payload as Record<string, unknown>;
      bus.emit(DELEGATION_RESPONSE_EVENT, {
        requestId: request.requestId,
        ownerRunId: request.ownerRunId,
        nodeId: request.nodeId,
        status: "completed",
        result: {
          kind: "structured",
          value: { status: "ok", fields: { answer: "ok" } },
        },
      });
    });
    const deps = depsOf(bus);
    const composed = {
      step: "pr-body",
      agent: "loop-pr-writer",
      task: "effort: demo",
      schema: envelopeSchema(ANSWER_SCHEMA),
    };

    const carried = await dispatchStep<{ answer: string }>(
      deps,
      { ...composed, model: "provider/model-y", skill: "pr" },
      ANSWER_SCHEMA,
      1000,
    );
    expect(carried.ok).toBe(true);
    const withFields = bus.emitted.find(
      (event) => event.event === DELEGATION_REQUEST_EVENT,
    )!.data as Record<string, unknown>;
    expect(withFields.model).toBe("provider/model-y");
    expect(withFields.skill).toBe("pr");

    bus.emitted.length = 0;
    const plain = await dispatchStep<{ answer: string }>(
      deps,
      composed,
      ANSWER_SCHEMA,
      1000,
    );
    expect(plain.ok).toBe(true);
    const withoutFields = bus.emitted.find(
      (event) => event.event === DELEGATION_REQUEST_EVENT,
    )!.data as Record<string, unknown>;
    expect("model" in withoutFields).toBe(false);
    expect("skill" in withoutFields).toBe(false);
  });
});

// ─── The per-role model map ──────────────────────────────────────────────────

/** Write a global and a project settings file and return deps naming both. */
function modelSettings(global: unknown, project: unknown) {
  const dir = tempDir("loop-model-map");
  const globalSettingsPath = join(dir, "global-settings.json");
  const projectSettingsPath = join(dir, "project-settings.json");
  writeFileSync(globalSettingsPath, JSON.stringify(global ?? {}), "utf-8");
  writeFileSync(projectSettingsPath, JSON.stringify(project ?? {}), "utf-8");
  return { globalSettingsPath, projectSettingsPath };
}

/** Dispatch one role through dispatchStep and return the captured wire request. */
async function dispatchedRequest(
  settingsDeps: ReturnType<typeof modelSettings>,
  agent: string,
  model?: string,
): Promise<Record<string, unknown>> {
  const bus = stubBus();
  bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
    const request = payload as Record<string, unknown>;
    bus.emit(DELEGATION_RESPONSE_EVENT, {
      requestId: request.requestId,
      ownerRunId: request.ownerRunId,
      nodeId: request.nodeId,
      status: "completed",
      result: {
        kind: "structured",
        value: { status: "ok", fields: { answer: "ok" } },
      },
    });
  });
  const result = await dispatchStep<{ answer: string }>(
    { ...depsOf(bus), settingsDeps },
    {
      step: "pr-body",
      agent,
      task: "effort: demo",
      schema: envelopeSchema(ANSWER_SCHEMA),
      ...(model !== undefined ? { model } : {}),
    },
    ANSWER_SCHEMA,
    1000,
  );
  expect(result.ok).toBe(true);
  return bus.emitted.find((event) => event.event === DELEGATION_REQUEST_EVENT)!
    .data as Record<string, unknown>;
}

/** The sixteen loop roles the workflow dispatches itself, by agent name. */
const LOOP_ROLE_NAMES = [
  "loop-tdd-worker",
  "loop-slice-verifier",
  "loop-deviation-reporter",
  "loop-land-worker",
  "loop-ci-fixer",
  "loop-harvest-worker",
  "loop-architecture-reconciler",
  "loop-advisory-reviewer",
  "loop-coherence-refactorer",
  "loop-test-runner",
  "loop-effort-reviewer",
  "loop-triage",
  "loop-pr-writer",
  "loop-diagnostic",
  "loop-split",
  "loop-repairer",
] as const;

describe("the per-role model map", () => {
  test("a configured role's dispatch carries its model on the request", async () => {
    const settings = modelSettings(
      {},
      { taskWorkflow: { models: { "loop-tdd-worker": "requesty/sonnet@eu" } } },
    );
    const request = await dispatchedRequest(settings, "loop-tdd-worker");
    expect(request.model).toBe("requesty/sonnet@eu");
    expect(roleModelFor("/repo", "loop-tdd-worker", settings)).toBe(
      "requesty/sonnet@eu",
    );
  });

  test("a role with no entry dispatches exactly as today", async () => {
    const settings = modelSettings(
      {},
      { taskWorkflow: { models: { "loop-tdd-worker": "requesty/sonnet@eu" } } },
    );
    const request = await dispatchedRequest(settings, "loop-slice-verifier");
    expect("model" in request).toBe(false);
    expect(
      roleModelFor("/repo", "loop-slice-verifier", settings),
    ).toBeUndefined();
  });

  test("a map entry wins over the operator's per-agent override for that role", async () => {
    const settings = modelSettings(
      {},
      {
        subagents: {
          agentOverrides: { "loop-tdd-worker": { model: "override/cheap" } },
        },
        taskWorkflow: { models: { "loop-tdd-worker": "requesty/sonnet@eu" } },
      },
    );
    const request = await dispatchedRequest(settings, "loop-tdd-worker");
    expect(request.model).toBe("requesty/sonnet@eu");
  });

  test("a project settings entry wins over a global one", async () => {
    const settings = modelSettings(
      { taskWorkflow: { models: { "loop-tdd-worker": "global/model" } } },
      { taskWorkflow: { models: { "loop-tdd-worker": "project/model" } } },
    );
    const request = await dispatchedRequest(settings, "loop-tdd-worker");
    expect(request.model).toBe("project/model");
  });

  test("a global-only entry applies when the project names none", async () => {
    const settings = modelSettings(
      { taskWorkflow: { models: { "loop-tdd-worker": "global/model" } } },
      {},
    );
    const request = await dispatchedRequest(settings, "loop-tdd-worker");
    expect(request.model).toBe("global/model");
  });

  test("reads through the shared settings map reader: a malformed project entry shadows the global entry of the same name", async () => {
    const settings = modelSettings(
      { taskWorkflow: { models: { "loop-tdd-worker": "global/model" } } },
      { taskWorkflow: { models: { "loop-tdd-worker": 42 } } },
    );
    const request = await dispatchedRequest(settings, "loop-tdd-worker");
    expect("model" in request).toBe(false);
    expect(roleModelFor("/repo", "loop-tdd-worker", settings)).toBeUndefined();
  });

  test("a null, blank, or non-string entry resolves as no entry", () => {
    const settings = modelSettings(
      {},
      {
        taskWorkflow: {
          models: {
            "loop-tdd-worker": null,
            "loop-slice-verifier": "   ",
            "loop-land-worker": { model: "object/entry" },
          },
        },
      },
    );
    expect(roleModelFor("/repo", "loop-tdd-worker", settings)).toBeUndefined();
    expect(
      roleModelFor("/repo", "loop-slice-verifier", settings),
    ).toBeUndefined();
    expect(roleModelFor("/repo", "loop-land-worker", settings)).toBeUndefined();
  });

  test("an explicit model on the composed request wins over the map entry", async () => {
    const settings = modelSettings(
      {},
      { taskWorkflow: { models: { "loop-tdd-worker": "map/model" } } },
    );
    const request = await dispatchedRequest(
      settings,
      "loop-tdd-worker",
      "explicit/model",
    );
    expect(request.model).toBe("explicit/model");
  });

  test("no default model ids ship: every loop role dispatches with no model when the map is empty", async () => {
    const settings = modelSettings({}, {});
    for (const role of LOOP_ROLE_NAMES) {
      const request = await dispatchedRequest(settings, role);
      expect("model" in request, role).toBe(false);
    }
  });

  test("no agent preset ships a default model", () => {
    const dir = fileURLToPath(new URL("../agents", import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith(".md"));
    expect(files.length).toBeGreaterThanOrEqual(LOOP_ROLE_NAMES.length);
    for (const file of files) {
      const text = readFileSync(join(dir, file), "utf-8");
      const frontmatter = text.split(/^---$/m)[1] ?? "";
      expect(/^model:/m.test(frontmatter), file).toBe(false);
    }
  });
});

// ─── Named failures ──────────────────────────────────────────────────────────

/** Start one delegation whose responder answers with the given response fields. */
async function runWithResponse(
  response: Record<string, unknown>,
  schema: JsonSchema = ANSWER_SCHEMA,
  timeoutMs = 1000,
): Promise<Awaited<ReturnType<typeof delegate<{ answer: string }>>>> {
  const bus = stubBus();
  bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
    const request = payload as Record<string, unknown>;
    bus.emit(DELEGATION_RESPONSE_EVENT, {
      requestId: request.requestId,
      ownerRunId: request.ownerRunId,
      nodeId: request.nodeId,
      ...response,
    });
  });
  return await delegate<{ answer: string }>(depsOf(bus), {
    nodeId: "tdd.demo-ticket",
    agent: "loop-tdd-worker",
    task: "effort: demo",
    schema,
    timeoutMs,
  });
}

describe("a delegation that cannot be read", () => {
  test("a value that fails the schema resolves to a named error failure", async () => {
    const result = await runWithResponse({
      status: "completed",
      result: { kind: "structured", value: { answer: 42 } },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.nodeId).toBe("tdd.demo-ticket");
    expect(result.detail).toContain("answer");
    expect(result.detail).toContain("string");
  });

  test("a value missing a required field resolves to a named error failure", async () => {
    const result = await runWithResponse({
      status: "completed",
      result: { kind: "structured", value: {} },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("answer");
    expect(result.detail).toContain("required");
  });

  test("a response without a structured result resolves to a named failure", async () => {
    const result = await runWithResponse({ status: "completed" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("no structured result");
  });

  test("a structured result with no value resolves to a named failure", async () => {
    const result = await runWithResponse({
      status: "completed",
      result: { kind: "structured" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("no structured value");
  });

  test("a text result where a structured result was requested resolves to a named failure", async () => {
    const result = await runWithResponse({
      status: "completed",
      result: { kind: "text", text: "hello" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
  });

  test("a failed transport status resolves to a named error failure carrying the peer message", async () => {
    const result = await runWithResponse({
      status: "failed",
      error: "child crashed",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("failed");
    expect(result.detail).toContain("child crashed");
  });

  test("a timed-out transport status resolves to the timeout failure", async () => {
    const result = await runWithResponse({ status: "timed_out" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("timeout");
  });

  test("a cancelled transport status resolves to the cancelled failure", async () => {
    const result = await runWithResponse({ status: "cancelled" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("cancelled");
  });

  test("a duplicate-node refusal resolves to a named error failure", async () => {
    const result = await runWithResponse({ status: "duplicate_node" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("duplicate_node");
  });

  test("a malformed response without a status resolves to a named error failure", async () => {
    const result = await runWithResponse({});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("unknown");
  });

  test("a peer that never answers resolves to the timeout failure", async () => {
    const bus = stubBus();
    const result = await delegate<{ answer: string }>(depsOf(bus), {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo",
      schema: ANSWER_SCHEMA,
      timeoutMs: 5,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("timeout");
    expect(result.detail).toContain("tdd.demo-ticket");
  });

  test("a request that cannot be emitted resolves to a named error failure instead of throwing", async () => {
    const bus = stubBus();
    bus.emit = () => {
      throw new Error("bus offline");
    };
    const result = await delegate<{ answer: string }>(depsOf(bus), {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo",
      schema: ANSWER_SCHEMA,
      timeoutMs: 1000,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("error");
    expect(result.detail).toContain("bus offline");
  });
});

// ─── The shared envelope ─────────────────────────────────────────────────────

const FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["changed_paths", "uncertainty_stop"],
  properties: {
    changed_paths: { type: "array", items: { type: "string" } },
    uncertainty_stop: { type: "boolean" },
  },
};

describe("the shared envelope check", () => {
  test("an ok envelope returns the typed fields", () => {
    const checked = checkEnvelope<{
      changed_paths: string[];
      uncertainty_stop: boolean;
    }>(
      {
        status: "ok",
        fields: {
          changed_paths: ["src/loop/delegation.ts"],
          uncertainty_stop: false,
        },
      },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.fields.changed_paths).toEqual(["src/loop/delegation.ts"]);
    expect(checked.fields.uncertainty_stop).toBe(false);
  });

  test("an ok envelope whose fields fail the schema refuses, naming the failing field", () => {
    const checked = checkEnvelope(
      {
        status: "ok",
        fields: { changed_paths: [42], uncertainty_stop: false },
      },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.status).toBe("failed");
    expect(checked.field).toBe("fields.changed_paths[0]");
    expect(checked.reason).toContain("fields.changed_paths[0]");
  });

  test("an ok envelope missing a required field refuses, naming the field", () => {
    const checked = checkEnvelope(
      { status: "ok", fields: { changed_paths: [] } },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.field).toBe("fields.uncertainty_stop");
    expect(checked.reason).toContain("is required");
  });

  test("an ok envelope with an extra field refuses, naming the field", () => {
    const checked = checkEnvelope(
      {
        status: "ok",
        fields: { changed_paths: [], uncertainty_stop: false, prose: "x" },
      },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.field).toBe("fields.prose");
  });

  test("a blocked envelope carries the human stop reason without throwing", () => {
    const checked = checkEnvelope(
      {
        status: "blocked",
        fields: { reason: "the operator must choose a branch" },
      },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.status).toBe("blocked");
    expect(checked.reason).toBe("the operator must choose a branch");
  });

  test("a blocked envelope without a reason is refused as a malformed failure", () => {
    const checked = checkEnvelope(
      { status: "blocked", fields: {} },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.status).toBe("failed");
    expect(checked.field).toBe("fields.reason");
  });

  test("a failed envelope is a failure carrying its reason", () => {
    const checked = checkEnvelope(
      { status: "failed", fields: { reason: "the slice does not build" } },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.status).toBe("failed");
    expect(checked.reason).toBe("the slice does not build");
  });

  test("a failed envelope without a reason is still a named failure", () => {
    const checked = checkEnvelope(
      { status: "failed", fields: {} },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.status).toBe("failed");
    expect(checked.reason).toContain("failed");
  });

  test("a malformed envelope refuses by field instead of throwing", () => {
    const cases: unknown[] = [
      null,
      42,
      [],
      "ok",
      {},
      { status: "maybe", fields: {} },
      { status: "ok" },
      { status: "ok", fields: [] },
    ];
    for (const value of cases) {
      const checked = checkEnvelope(value, FIELDS_SCHEMA);
      expect(checked.ok, JSON.stringify(value)).toBe(false);
      if (checked.ok) continue;
      expect(checked.status, JSON.stringify(value)).toBe("failed");
      expect(checked.reason.length, JSON.stringify(value)).toBeGreaterThan(0);
      if (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        expect(checked.field, JSON.stringify(value)).not.toBeNull();
      }
    }
  });

  test("an envelope with an extra top-level key refuses, naming the key", () => {
    const checked = checkEnvelope(
      {
        status: "ok",
        fields: { changed_paths: [], uncertainty_stop: false },
        extra: true,
      },
      FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.field).toBe("extra");
  });
});

// ─── The node-id builder ─────────────────────────────────────────────────────

describe("the node-id builder", () => {
  test("an effort-level step is the step name and repeats get an attempt suffix", () => {
    resetDelegationNodeIds();
    expect(delegationNodeId("reconcile")).toBe("reconcile");
    expect(delegationNodeId("reconcile")).toBe("reconcile-2");
    expect(delegationNodeId("reconcile")).toBe("reconcile-3");
  });

  test("a ticket step carries the ticket slug as its last dot segment", () => {
    resetDelegationNodeIds();
    const first = delegationNodeId("tdd", "one");
    expect(first).toBe("tdd.one");
    expect(ticketFromKey(first)).toBe("one");
  });

  test("repeated dispatches of one step for one ticket are unique and keep the slug readable", () => {
    resetDelegationNodeIds();
    const ids = [
      delegationNodeId("tdd", "one"),
      delegationNodeId("tdd", "one"),
      delegationNodeId("tdd", "one"),
    ];
    expect(ids).toEqual(["tdd.one", "tdd-2.one", "tdd-3.one"]);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(ticketFromKey(id)).toBe("one");
  });

  test("different tickets and different steps have independent sequences", () => {
    resetDelegationNodeIds();
    expect(delegationNodeId("tdd", "one")).toBe("tdd.one");
    expect(delegationNodeId("verify", "one")).toBe("verify.one");
    expect(delegationNodeId("tdd", "two")).toBe("tdd.two");
    expect(delegationNodeId("tdd", "one")).toBe("tdd-2.one");
  });

  test("a new run resets the attempt sequence", () => {
    resetDelegationNodeIds();
    expect(delegationNodeId("tdd", "one")).toBe("tdd.one");
    resetDelegationNodeIds();
    expect(delegationNodeId("tdd", "one")).toBe("tdd.one");
  });

  test("the attempt sequences are keyed by owner run, so one run's reset leaves another's alone", () => {
    resetDelegationNodeIds();
    resetDelegationNodeIds("wayfinder");
    expect(delegationNodeId("tdd", "one")).toBe("tdd.one");
    resetDelegationNodeIds("wayfinder");
    expect(delegationNodeId("tdd", "one")).toBe("tdd-2.one");
    expect(delegationNodeId("research", "ask-docs", "wayfinder")).toBe(
      "research.ask-docs",
    );
    expect(delegationNodeId("research", "ask-docs", "wayfinder")).toBe(
      "research-2.ask-docs",
    );
  });

  test("every node id uses only letters, digits, dot, underscore, and hyphen", () => {
    resetDelegationNodeIds();
    const ids = [
      delegationNodeId("tdd:worker", "one"),
      delegationNodeId("tdd:worker", "one"),
      delegationNodeId("verify slice", "two"),
      delegationNodeId("reconcile/level", "three"),
    ];
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    }
    expect(ids[0]).toBe("tdd-worker.one");
    expect(ids[1]).toBe("tdd-worker-2.one");
  });
});

// ─── Cancellation ────────────────────────────────────────────────────────────

describe("cancellation through the delegation AbortSignal", () => {
  test("the operator stop emits the cancel event for the in-flight node and settles the delegation cancelled", async () => {
    const bus = stubBus();
    const controller = new AbortController();
    const deps = { ...depsOf(bus), signal: controller.signal };
    const pending = delegate<{ answer: string }>(deps, {
      nodeId: "tdd.demo-ticket",
      agent: "loop-tdd-worker",
      task: "effort: demo",
      schema: ANSWER_SCHEMA,
      timeoutMs: 1000,
    });

    const request = bus.emitted.find(
      (event) => event.event === DELEGATION_REQUEST_EVENT,
    )!.data as Record<string, unknown>;
    controller.abort();

    const cancels = bus.emitted.filter(
      (event) => event.event === DELEGATION_CANCEL_EVENT,
    );
    expect(cancels).toHaveLength(1);
    expect(cancels[0]!.data).toEqual({
      requestId: request.requestId,
      ownerRunId: "run-1",
      nodeId: "tdd.demo-ticket",
    });

    const result = await pending;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("cancelled");
    expect(result.nodeId).toBe("tdd.demo-ticket");
  });

  test("an already-stopped run dispatches nothing and settles cancelled", async () => {
    const bus = stubBus();
    const controller = new AbortController();
    controller.abort();
    const result = await delegate<{ answer: string }>(
      { ...depsOf(bus), signal: controller.signal },
      {
        nodeId: "tdd.demo-ticket",
        agent: "loop-tdd-worker",
        task: "effort: demo",
        schema: ANSWER_SCHEMA,
        timeoutMs: 1000,
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("cancelled");
    expect(bus.emitted).toEqual([]);
  });
});
