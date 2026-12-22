/**
 * The loop's structured dispatch client.
 *
 * One delegation is one leaf agent over pi-subagents' structured delegation
 * events. The channel names are literal constants mirrored from the peer's
 * public protocol; nothing here imports the peer's internals. The client awaits
 * the matching response inside the handler, validates the structured value
 * against the request's schema, and resolves to a named failure instead of
 * throwing when the peer does not answer or answers badly.
 */

import { randomUUID } from "node:crypto";
import { messageOf } from "../core/err.js";
import { readSettingsMap, type ReadGateConfigDeps } from "../core/repo-gate.js";
import { finiteNonNegative, isObject } from "../core/shape.js";
import { KEY_SEPARATOR } from "../core/spawn-guard.js";
import { findRoot, type DelegationEventBus } from "../tools/support.js";
import { appendJournalRow, dispatchRow } from "./journal.js";

// ─── The peer's event channels ────────────────────────────────────────────────

export const DELEGATION_REQUEST_EVENT = "prompt-template:subagent:request";
export const DELEGATION_RESPONSE_EVENT = "prompt-template:subagent:response";
export const DELEGATION_CANCEL_EVENT = "prompt-template:subagent:cancel";

/** The owner run id a loop dispatch carries unless a caller overrides it. */
export const DEFAULT_OWNER_RUN_ID = "effort-loop";

/** The leaf timeout when a request names none. */
export const DEFAULT_DELEGATION_TIMEOUT_MS = 300_000;

// ─── The node-id builder ──────────────────────────────────────────────────────

/**
 * Dispatches seen per owner run and base id, for the attempt suffix. The
 * counters are keyed the way the peer keys duplicate-node refusals, on the
 * owner run id, so one command resetting its own sequence never clears an
 * overlapping run's counters.
 */
const nodeAttempts = new Map<string, Map<string, number>>();

/** Start a fresh node-id sequence for one owner run (the loop's by default). */
export function resetDelegationNodeIds(
  ownerRunId: string = DEFAULT_OWNER_RUN_ID,
): void {
  nodeAttempts.delete(ownerRunId);
}

/** One readable step or slug segment: letters, digits, underscore, and hyphen. */
function normalizeNodePart(raw: string): string {
  return raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
}

/**
 * Build the node id for one dispatch. A ticket step is
 * `<step>.<ticketSlug>` and an effort-level step is `<step>`. Repeating a step
 * in one owner run appends an attempt suffix to the step segment (`-2`, `-3`)
 * so the peer never refuses a duplicate node and the ticket slug stays the last
 * dot segment the spawn guard's `ticketFromKey` reads. Every id uses only
 * letters, digits, dot, underscore, and hyphen.
 */
export function delegationNodeId(
  step: string,
  ticketSlug?: string,
  ownerRunId: string = DEFAULT_OWNER_RUN_ID,
): string {
  const baseStep = normalizeNodePart(step) || "step";
  const rawSlug = typeof ticketSlug === "string" ? ticketSlug.trim() : "";
  const slug = rawSlug === "" ? "" : normalizeNodePart(rawSlug) || "ticket";
  const base = slug === "" ? baseStep : `${baseStep}${KEY_SEPARATOR}${slug}`;
  const attempts = nodeAttempts.get(ownerRunId) ?? new Map<string, number>();
  nodeAttempts.set(ownerRunId, attempts);
  const attempt = (attempts.get(base) ?? 0) + 1;
  attempts.set(base, attempt);
  if (attempt === 1) return base;
  return slug === ""
    ? `${baseStep}-${attempt}`
    : `${baseStep}-${attempt}${KEY_SEPARATOR}${slug}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────

/** The event bus surface, owned by the tool support module and re-exported here. */
export type { DelegationEventBus };

/** A JSON Schema object the delegation request carries. */
export type JsonSchema = Record<string, unknown>;

export interface DelegateDeps {
  events: DelegationEventBus;
  cwd: string;
  /** The owner run the peer keys duplicate-node refusals on. */
  ownerRunId?: string;
  /** The leaf timeout when a request carries none. */
  defaultTimeoutMs?: number;
  /**
   * The operator stop signal. When it aborts, the in-flight delegation is
   * cancelled through the delegation cancel event and settles as cancelled,
   * and a delegation that has not been emitted yet settles cancelled without
   * emitting a request.
   */
  signal?: AbortSignal;
  /**
   * Explicit settings paths for the per-role model map, for tests; production
   * reads the default settings seam.
   */
  settingsDeps?: ReadGateConfigDeps;
  /**
   * The model store path for the journal's price-lookup fallback, for tests;
   * production reads the agent directory's `models-store.json`.
   */
  modelsStorePath?: string;
}

export interface DelegateRequest {
  /** The node id, built with delegationNodeId. */
  nodeId: string;
  agent: string;
  task: string;
  schema: JsonSchema;
  timeoutMs?: number;
  context?: "fresh" | "fork";
  /** The model id the child runs on; omitted from the wire request when absent. */
  model?: string;
  /** The skill (or skills) attached to the child; omitted from the wire request when absent. */
  skill?: string | string[];
}

export type DelegationFailureReason = "timeout" | "cancelled" | "error";

/** The usage numbers a terminal delegation response reports. */
export interface DelegationUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** The provider-reported cost; absent when the response reported tokens only. */
  cost?: number;
}

/** The response metadata the journal row reads; absent fields are omitted. */
export interface DelegationMeta {
  requestId: string;
  runId?: string;
  model?: string;
  usage?: DelegationUsage;
}

export type DelegationResult<T = unknown> =
  | { ok: true; value: T; meta: DelegationMeta }
  | {
      ok: false;
      reason: DelegationFailureReason;
      nodeId: string;
      detail: string;
      meta: DelegationMeta;
    };

// ─── Schema validation ────────────────────────────────────────────────────────

interface SchemaError {
  field: string;
  message: string;
}

function fieldLabel(path: string): string {
  return path === "" ? "value" : path;
}

function childPath(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function indexPath(path: string, index: number): string {
  return `${path}[${index}]`;
}

function sameJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case "object":
      return isObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      return true;
  }
}

/**
 * Validate one value against the JSON Schema subset the loop's schemas use:
 * type, properties, required, additionalProperties, items, minItems, maxItems,
 * minLength, maxLength, minimum, maximum, enum, const, anyOf, oneOf, allOf.
 * Returns the first failing field path and what was wrong, or null when valid.
 */
function schemaError(
  schema: unknown,
  value: unknown,
  path: string,
): SchemaError | null {
  if (schema === true) return null;
  if (schema === false)
    return { field: fieldLabel(path), message: "is not allowed" };
  if (!isObject(schema)) return null;

  if (Array.isArray(schema.anyOf)) {
    const errors = schema.anyOf
      .map((branch) => schemaError(branch, value, path))
      .filter((error): error is SchemaError => error !== null);
    if (errors.length === schema.anyOf.length) {
      const deepest = errors.reduce((best, current) =>
        current.field.length > best.field.length ? current : best,
      );
      return deepest;
    }
  }
  if (Array.isArray(schema.oneOf)) {
    const errors = schema.oneOf
      .map((branch) => schemaError(branch, value, path))
      .filter((error): error is SchemaError => error !== null);
    const matches = schema.oneOf.length - errors.length;
    if (matches === 0) {
      const deepest = errors.reduce((best, current) =>
        current.field.length > best.field.length ? current : best,
      );
      return deepest;
    }
    if (matches > 1) {
      return {
        field: fieldLabel(path),
        message: "matches more than one allowed shape",
      };
    }
  }
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) {
      const error = schemaError(branch, value, path);
      if (error !== null) return error;
    }
  }

  if ("const" in schema && !sameJson(schema.const, value)) {
    return {
      field: fieldLabel(path),
      message: `must be ${JSON.stringify(schema.const)}`,
    };
  }
  if (
    Array.isArray(schema.enum) &&
    !schema.enum.some((allowed) => sameJson(allowed, value))
  ) {
    return {
      field: fieldLabel(path),
      message: `must be one of ${schema.enum.map((allowed) => JSON.stringify(allowed)).join(", ")}`,
    };
  }
  if (schema.type !== undefined) {
    const types = (
      Array.isArray(schema.type) ? schema.type : [schema.type]
    ).map(String);
    if (!types.some((type) => matchesType(type, value))) {
      return {
        field: fieldLabel(path),
        message: `must be ${types.join(" or ")}`,
      };
    }
  }

  if (typeof value === "string") {
    if (
      typeof schema.minLength === "number" &&
      value.length < schema.minLength
    ) {
      return {
        field: fieldLabel(path),
        message: `must be at least ${schema.minLength} character(s)${
          schema.minLength === 1 ? "" : "s"
        }`,
      };
    }
    if (
      typeof schema.maxLength === "number" &&
      value.length > schema.maxLength
    ) {
      return {
        field: fieldLabel(path),
        message: `must be at most ${schema.maxLength} character(s)`,
      };
    }
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      return {
        field: fieldLabel(path),
        message: `must be >= ${schema.minimum}`,
      };
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      return {
        field: fieldLabel(path),
        message: `must be <= ${schema.maximum}`,
      };
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      return {
        field: fieldLabel(path),
        message: `must have at least ${schema.minItems} item${
          schema.minItems === 1 ? "" : "s"
        }`,
      };
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      return {
        field: fieldLabel(path),
        message: `must have at most ${schema.maxItems} item(s)`,
      };
    }
    if (schema.items !== undefined) {
      for (let index = 0; index < value.length; index++) {
        const error = schemaError(
          schema.items,
          value[index],
          indexPath(path, index),
        );
        if (error !== null) return error;
      }
    }
  }
  if (isObject(value)) {
    const properties = isObject(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (typeof key !== "string") continue;
        if (!(key in value)) {
          return { field: childPath(path, key), message: "is required" };
        }
      }
    }
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (!(key in value)) continue;
      const error = schemaError(
        propertySchema,
        value[key],
        childPath(path, key),
      );
      if (error !== null) return error;
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in properties)) {
          return { field: childPath(path, key), message: "is not allowed" };
        }
      }
    } else if (isObject(schema.additionalProperties)) {
      for (const key of Object.keys(value)) {
        if (key in properties) continue;
        const error = schemaError(
          schema.additionalProperties,
          value[key],
          childPath(path, key),
        );
        if (error !== null) return error;
      }
    }
  }
  return null;
}

function validateValue(schema: JsonSchema, value: unknown): SchemaError | null {
  return schemaError(schema, value, "");
}

// ─── The shared envelope ──────────────────────────────────────────────────────

/** The three statuses the shared status-plus-fields envelope carries. */
export type EnvelopeStatus = "ok" | "blocked" | "failed";

export type EnvelopeCheck<T = Record<string, unknown>> =
  | { ok: true; fields: T }
  | {
      ok: false;
      status: "blocked" | "failed";
      /** The human stop reason when blocked, or what was wrong when failed. */
      reason: string;
      /** The failing field path, or null when the failure is not field-shaped. */
      field: string | null;
    };

/**
 * Validate the shared envelope `{ status, fields }` and the step's fields.
 * Returns the typed fields on an ok step; a blocked or failed step resolves to
 * a named refusal carrying its reason and, for malformed input, the failing
 * field. It never throws.
 */
export function checkEnvelope<T = Record<string, unknown>>(
  value: unknown,
  fieldsSchema: JsonSchema,
): EnvelopeCheck<T> {
  if (!isObject(value)) {
    return {
      ok: false,
      status: "failed",
      reason: "the envelope must be an object",
      field: null,
    };
  }
  const extra = Object.keys(value).find(
    (key) => key !== "status" && key !== "fields",
  );
  if (extra !== undefined) {
    return {
      ok: false,
      status: "failed",
      reason: `${extra} is not allowed in the envelope`,
      field: extra,
    };
  }
  const status = value.status;
  if (status === undefined) {
    return {
      ok: false,
      status: "failed",
      reason: "status is required",
      field: "status",
    };
  }
  if (status !== "ok" && status !== "blocked" && status !== "failed") {
    return {
      ok: false,
      status: "failed",
      reason: "status must be one of ok, blocked, failed",
      field: "status",
    };
  }
  const fields = value.fields;
  if (fields === undefined) {
    return {
      ok: false,
      status: "failed",
      reason: "fields is required",
      field: "fields",
    };
  }
  if (!isObject(fields)) {
    return {
      ok: false,
      status: "failed",
      reason: "fields must be an object",
      field: "fields",
    };
  }
  if (status === "blocked") {
    const reason =
      typeof fields.reason === "string" ? fields.reason.trim() : "";
    if (reason === "") {
      return {
        ok: false,
        status: "failed",
        reason: "fields.reason is required for a blocked step",
        field: "fields.reason",
      };
    }
    return { ok: false, status: "blocked", reason, field: null };
  }
  if (status === "failed") {
    const reason =
      typeof fields.reason === "string" ? fields.reason.trim() : "";
    return reason === ""
      ? {
          ok: false,
          status: "failed",
          reason: "the step reported status 'failed'",
          field: null,
        }
      : { ok: false, status: "failed", reason, field: "fields.reason" };
  }
  const error = schemaError(fieldsSchema, fields, "fields");
  if (error !== null) {
    return {
      ok: false,
      status: "failed",
      reason: `${error.field}: ${error.message}`,
      field: error.field,
    };
  }
  return { ok: true, fields: fields as T };
}

// ─── One structured delegation ────────────────────────────────────────────────

function failure<T>(
  reason: DelegationFailureReason,
  nodeId: string,
  detail: string,
  meta: DelegationMeta,
): DelegationResult<T> {
  return { ok: false, reason, nodeId, detail, meta };
}

/** Read the response metadata the journal row carries: request id, run id, model, usage. */
function metaFromResponse(
  response: Record<string, unknown>,
  base: DelegationMeta,
): DelegationMeta {
  const meta: DelegationMeta = { ...base };
  if (
    typeof response.requestId === "string" &&
    response.requestId.trim() !== ""
  ) {
    meta.requestId = response.requestId;
  }
  if (typeof response.runId === "string" && response.runId.trim() !== "") {
    meta.runId = response.runId;
  }
  if (typeof response.model === "string" && response.model.trim() !== "") {
    meta.model = response.model.trim();
  }
  const usage = response.usage;
  if (isObject(usage)) {
    const input = finiteNonNegative(usage.input);
    const output = finiteNonNegative(usage.output);
    const cacheRead = finiteNonNegative(usage.cacheRead);
    const cacheWrite = finiteNonNegative(usage.cacheWrite);
    if (
      input !== null ||
      output !== null ||
      cacheRead !== null ||
      cacheWrite !== null
    ) {
      const cost = finiteNonNegative(usage.cost);
      meta.usage = {
        input: input ?? 0,
        output: output ?? 0,
        cacheRead: cacheRead ?? 0,
        cacheWrite: cacheWrite ?? 0,
        ...(cost !== null ? { cost } : {}),
      };
    }
  }
  return meta;
}

function resultFromResponse<T>(
  response: Record<string, unknown>,
  nodeId: string,
  schema: JsonSchema,
  baseMeta: DelegationMeta,
): DelegationResult<T> {
  const meta = metaFromResponse(response, baseMeta);
  const status = typeof response.status === "string" ? response.status : "";
  if (status === "timed_out") {
    return failure<T>(
      "timeout",
      nodeId,
      `delegation ${nodeId} timed out`,
      meta,
    );
  }
  if (status === "cancelled") {
    return failure<T>(
      "cancelled",
      nodeId,
      `delegation ${nodeId} was cancelled`,
      meta,
    );
  }
  if (status !== "completed") {
    const error =
      typeof response.error === "string" && response.error.trim() !== ""
        ? response.error.trim()
        : "";
    return failure<T>(
      "error",
      nodeId,
      `delegation ${nodeId} returned status '${status === "" ? "unknown" : status}'${
        error === "" ? "" : `: ${error}`
      }`,
      meta,
    );
  }
  const result = response.result;
  if (!isObject(result) || result.kind !== "structured") {
    return failure<T>(
      "error",
      nodeId,
      `delegation ${nodeId} returned no structured result`,
      meta,
    );
  }
  if (!("value" in result)) {
    return failure<T>(
      "error",
      nodeId,
      `delegation ${nodeId} returned no structured value`,
      meta,
    );
  }
  const error = validateValue(schema, result.value);
  if (error !== null) {
    return failure<T>(
      "error",
      nodeId,
      `delegation ${nodeId} response failed the schema at ${error.field}: ${error.message}`,
      meta,
    );
  }
  return { ok: true, value: result.value as T, meta };
}

/**
 * Send one foreground leaf delegation and await its structured response.
 * The response value is validated against the request's schema before it is
 * returned. Every failure (peer timeout, peer cancellation, peer failure, a
 * missing result, a malformed value, or a request that cannot be emitted)
 * resolves to a named failure; the function never throws.
 */
export function delegate<T = unknown>(
  deps: DelegateDeps,
  request: DelegateRequest,
): Promise<DelegationResult<T>> {
  const ownerRunId = deps.ownerRunId ?? DEFAULT_OWNER_RUN_ID;
  const requestId = randomUUID();
  const timeoutMs =
    request.timeoutMs ?? deps.defaultTimeoutMs ?? DEFAULT_DELEGATION_TIMEOUT_MS;
  const signal = deps.signal;
  const baseMeta: DelegationMeta = {
    requestId,
    ...(request.model !== undefined ? { model: request.model } : {}),
  };

  // An already-stopped run dispatches nothing: the next step boundary halts.
  if (signal?.aborted) {
    return Promise.resolve(
      failure<T>(
        "cancelled",
        request.nodeId,
        `delegation ${request.nodeId} was cancelled`,
        baseMeta,
      ),
    );
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let off: (() => void) | void;
    let abortOff: (() => void) | void;

    const settle = (result: DelegationResult<T>): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (typeof off === "function") off();
      if (typeof abortOff === "function") abortOff();
      resolve(result);
    };

    const onResponse = (payload: unknown): void => {
      if (!isObject(payload) || payload.requestId !== requestId) return;
      settle(
        resultFromResponse<T>(
          payload,
          request.nodeId,
          request.schema,
          baseMeta,
        ),
      );
    };

    const onAbort = (): void => {
      // The operator stop aborts the in-flight child through the delegation
      // cancel event, then settles the await at this step boundary.
      try {
        deps.events.emit(DELEGATION_CANCEL_EVENT, {
          requestId,
          ownerRunId,
          nodeId: request.nodeId,
        });
      } catch {
        // A cancel that cannot reach the bus still halts the loop.
      }
      settle(
        failure<T>(
          "cancelled",
          request.nodeId,
          `delegation ${request.nodeId} was cancelled`,
          baseMeta,
        ),
      );
    };

    off = deps.events.on(DELEGATION_RESPONSE_EVENT, onResponse);
    timer = setTimeout(() => {
      settle(
        failure<T>(
          "timeout",
          request.nodeId,
          `delegation ${request.nodeId} got no response within ${timeoutMs}ms`,
          baseMeta,
        ),
      );
    }, timeoutMs);
    (timer as { unref?: () => void }).unref?.();

    if (signal !== undefined) {
      signal.addEventListener("abort", onAbort, { once: true });
      abortOff = () => signal.removeEventListener("abort", onAbort);
      if (signal.aborted) {
        onAbort();
        return;
      }
    }

    const wireRequest = {
      requestId,
      ownerRunId,
      nodeId: request.nodeId,
      agent: request.agent,
      task: request.task,
      context: request.context ?? "fresh",
      cwd: deps.cwd,
      timeoutMs,
      result: { kind: "structured", schema: request.schema },
      ...(request.model !== undefined ? { model: request.model } : {}),
      ...(request.skill !== undefined ? { skill: request.skill } : {}),
    };
    try {
      deps.events.emit(DELEGATION_REQUEST_EVENT, wireRequest);
    } catch (error) {
      settle(
        failure<T>(
          "error",
          request.nodeId,
          `delegation ${request.nodeId} could not be emitted: ${messageOf(error)}`,
          baseMeta,
        ),
      );
    }
  });
}

/**
 * One request the dispatch wrapper can hand to a child: the fields a composer
 * produces, already wrapped in `envelopeSchema`, with no node id.
 */
export interface DispatchableRequest {
  step: string;
  ticketSlug?: string;
  agent: string;
  task: string;
  schema: JsonSchema;
  /** Forwarded as the wire request's `model` when set, omitted when absent. */
  model?: string;
  /** Forwarded as the wire request's `skill` when set, omitted when absent. */
  skill?: string | string[];
  /** The effort the dispatch works, for the journal row; absent skips the journal. */
  effort?: string;
  /** The ticket's dependency level; null outside ticket work. */
  level?: number | null;
  /** The escalation ladder's rung; null outside the ladder. */
  rung?: number | null;
}

/** The step's own status: blocked and cancelled are stated stops, failed is a failure. */
export type DispatchStopStatus = "blocked" | "cancelled" | "failed";

/**
 * One dispatch's answer: the node id, and either the validated fields or the
 * refusal. `reason` names why (a delegation reason such as `timeout` or
 * `error`, or the envelope status `blocked` / `failed`); `detail` is the human
 * text. The chain keeps the distinction, the other callers read `status`.
 */
export type DispatchResult<T> =
  | { ok: true; nodeId: string; fields: T }
  | {
      ok: false;
      nodeId: string;
      status: DispatchStopStatus;
      reason: string;
      detail: string;
    };

/** The settings key the per-role model map lives under, under `taskWorkflow`. */
export const MODELS_SETTINGS_KEY = "models";

/**
 * The model id `taskWorkflow.models` names for one role, keyed by the exact
 * agent name the dispatch already uses, read through the shared settings map
 * reader (project beats global, file key order). A role with no entry, a
 * `null` entry, a blank string, or a non-string entry resolves to `undefined`,
 * so the dispatch behaves as it does today and the peer keeps its per-agent
 * override resolution. No defaults ship.
 */
export function roleModelFor(
  cwd: string,
  role: string,
  deps: ReadGateConfigDeps = {},
): string | undefined {
  const name = role.trim();
  if (name === "") return undefined;
  const map = readSettingsMap(cwd, MODELS_SETTINGS_KEY, deps);
  const entry = map.entries.find((candidate) => candidate.name === name);
  if (entry === undefined || typeof entry.value !== "string") return undefined;
  const model = entry.value.trim();
  return model === "" ? undefined : model;
}

/**
 * Compose one journal row for a finished dispatch and append it. Any write
 * failure is swallowed: the journal is a local record that never breaks the
 * dispatch it records.
 */
function recordDispatchRow(
  deps: DelegateDeps,
  composed: DispatchableRequest,
  nodeId: string,
  model: string | undefined,
  meta: {
    requestId: string;
    runId?: string;
    model?: string;
    usage?: {
      input: number;
      output: number;
      cacheRead: number;
      cacheWrite: number;
      cost?: number;
    };
  },
): void {
  const effort =
    typeof composed.effort === "string" ? composed.effort.trim() : "";
  if (effort === "") return;
  try {
    const root = findRoot(deps.cwd);
    const row = dispatchRow({
      effort,
      ticket: composed.ticketSlug ?? null,
      step: composed.step,
      nodeId,
      role: composed.agent,
      model: meta.model ?? model ?? null,
      requestId: meta.requestId,
      level: composed.level ?? null,
      rung: composed.rung ?? null,
      runId: meta.runId ?? null,
      usage: meta.usage ?? null,
      ...(deps.modelsStorePath !== undefined
        ? { modelsStorePath: deps.modelsStorePath }
        : {}),
    });
    appendJournalRow(effort, row, root);
  } catch {
    // The journal is a local record beside the effort: a write failure never
    // breaks the dispatch it was recording.
  }
}

/**
 * The one structured dispatch wrapper the loop's modules share: build the node
 * id, resolve the role's model (an explicit composed model wins over the
 * `taskWorkflow.models` entry), delegate the composed request, and check the
 * answer's envelope. Never throws; every failure resolves to a `DispatchResult`
 * carrying the node id.
 */
export async function dispatchStep<T>(
  deps: DelegateDeps,
  composed: DispatchableRequest,
  fieldsSchema: JsonSchema,
  timeoutMs?: number,
): Promise<DispatchResult<T>> {
  const nodeId = delegationNodeId(
    composed.step,
    composed.ticketSlug,
    deps.ownerRunId ?? DEFAULT_OWNER_RUN_ID,
  );
  const model =
    composed.model ??
    roleModelFor(deps.cwd, composed.agent, deps.settingsDeps ?? {});
  const delegated = await delegate(deps, {
    nodeId,
    agent: composed.agent,
    task: composed.task,
    schema: composed.schema,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(composed.skill !== undefined ? { skill: composed.skill } : {}),
  });
  recordDispatchRow(deps, composed, nodeId, model, delegated.meta);
  if (!delegated.ok) {
    return {
      ok: false,
      nodeId,
      status: delegated.reason === "cancelled" ? "cancelled" : "failed",
      reason: delegated.reason,
      detail: delegated.detail,
    };
  }
  const checked = checkEnvelope<T>(delegated.value, fieldsSchema);
  if (!checked.ok) {
    return {
      ok: false,
      nodeId,
      status: checked.status,
      reason: checked.status,
      detail: checked.reason,
    };
  }
  return { ok: true, nodeId, fields: checked.fields };
}

/**
 * Build the wire schema for one step: the shared `{ status, fields }` envelope
 * whose `fields` is either the step's own fields schema or a stop reason for a
 * blocked or failed step. A request carries this schema so the peer validates
 * the structured output before the response reaches the loop's code.
 */
export function envelopeSchema(fieldsSchema: JsonSchema): JsonSchema {
  const stopFields: JsonSchema = {
    type: "object",
    additionalProperties: false,
    required: ["reason"],
    properties: { reason: { type: "string", minLength: 1 } },
  };
  const branch = (
    status: "ok" | "blocked" | "failed",
    fields: JsonSchema,
  ): JsonSchema => ({
    type: "object",
    additionalProperties: false,
    required: ["status", "fields"],
    properties: { status: { const: status }, fields },
  });
  return {
    anyOf: [
      branch("ok", fieldsSchema),
      branch("blocked", stopFields),
      branch("failed", stopFields),
    ],
  };
}
