/**
 * The loop's step seams: one fields schema per agent step, and one request
 * composer per step. The composers carry identity and pointers only, never
 * authored prose instructions, and the schemas are the per-step fields the
 * shared envelope wraps.
 */

import { describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  checkEnvelope,
  delegate,
  type JsonSchema,
} from "../src/loop/delegation.js";
import { effortBlock } from "../src/loop/prompt-layers.js";
import {
  ADVISORY_REVIEW_FIELDS_SCHEMA,
  CI_FIX_FIELDS_SCHEMA,
  COHERENCE_FIELDS_SCHEMA,
  DEVIATION_FIELDS_SCHEMA,
  EFFORT_REVIEW_FIELDS_SCHEMA,
  HARVEST_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  PR_WRITER_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  REPAIR_FIELDS_SCHEMA,
  SUITE_GATE_FIELDS_SCHEMA,
  TDD_FIELDS_SCHEMA,
  TRIAGE_FIELDS_SCHEMA,
  VERIFY_FIELDS_SCHEMA,
  advisoryReviewRequest,
  ciFixRequest,
  coherenceRequest,
  deviationRequest,
  effortReviewRequest,
  harvestRequest,
  landRequest,
  prWriterRequest,
  reconcileRequest,
  repairRequest,
  suiteGateRequest,
  tddRequest,
  triageRequest,
  verifyRequest,
  type StepPointers,
  type StepRequest,
} from "../src/loop/steps.js";

// ─── A stubbed event bus for schema round-trips ──────────────────────────────

type Handler = (data: unknown) => void;

function stubBus() {
  const handlers = new Map<string, Set<Handler>>();
  return {
    on(event: string, handler: Handler): () => void {
      const set = handlers.get(event) ?? new Set<Handler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
    },
  };
}

async function delegateValue(composed: StepRequest, value: unknown) {
  const bus = stubBus();
  bus.on(DELEGATION_REQUEST_EVENT, (payload) => {
    const request = payload as Record<string, unknown>;
    bus.emit(DELEGATION_RESPONSE_EVENT, {
      requestId: request.requestId,
      nodeId: request.nodeId,
      status: "completed",
      result: { kind: "structured", value },
    });
  });
  return await delegate(
    { events: bus, cwd: "/repo" },
    {
      nodeId: `check.${composed.step}`,
      agent: composed.agent,
      task: composed.task,
      schema: composed.schema,
      timeoutMs: 1000,
    },
  );
}

// ─── The shared pointer fixture ──────────────────────────────────────────────

const ALL_POINTERS = {
  architecture: "docs/tasks/effort-one/architecture.md",
  base: "effort/effort-one",
  branch: "ticket/one",
  budget: 20,
  changesets: "pkg-one patch: added a thing",
  conflict_paths: ["src/a.ts", "tests/a.test.ts"],
  context: ["docs/context/a.md", "docs/context/b.md"],
  deviation_reports: [
    "docs/tasks/effort-one/tickets/one/deviation-reports/one.md",
  ],
  deviations:
    "ticket zero: recorded; categories: scope; report: docs/tasks/effort-one/tickets/zero/deviation-reports/zero.md",
  diff: "docs/tasks/effort-one/.work/pr-diff.patch",
  effort_branch: "effort/effort-one",
  failing_tests: ["tests/a.test.ts", "tests/b.test.ts"],
  findings: ["verifier found a broken check", "tests/a.test.ts failed"],
  last_failure: "command gate: check exited 1; output: boom",
  gate: "commands ran: check ok; check: ok",
  inconsistencies: "docs/tasks/effort-one/.work/inconsistencies.md",
  map: "docs/tasks/effort-one/map.md",
  merge_flag: "--no-ff",
  review: "docs/tasks/effort-one/review.md",
  spec: "docs/tasks/effort-one/spec.md",
  testing_guide: "docs/testing.md",
  ticket_doc: "docs/tasks/effort-one/tickets/one/ticket.md",
  // A stray prose key a caller might try to sneak in; no composer may emit it.
  instructions: "Write the code in prose, please.",
} as unknown as StepPointers;

interface StepCase {
  composer: (input: {
    effort: string;
    ticket?: string;
    pointers?: StepPointers;
  }) => StepRequest;
  step: string;
  agent: string;
  ticketScoped: boolean;
  task: string;
  schema: JsonSchema;
  valid: unknown[];
  invalid: { fields: unknown; field: string };
}

const TASK_BASE = "effort: effort-one";
const TICKET = "ticket: one";
const ARCH = "architecture: docs/tasks/effort-one/architecture.md";
const BASE = "base: effort/effort-one";
const BRANCH = "branch: ticket/one";
const BUDGET = "budget: 20";
const CHANGESETS = "changesets: pkg-one patch: added a thing";
const DIFF = "diff: docs/tasks/effort-one/.work/pr-diff.patch";
const CONTEXT = "context: docs/context/a.md, docs/context/b.md";
const DEVIATION =
  "deviation_reports: docs/tasks/effort-one/tickets/one/deviation-reports/one.md";
const DEVIATIONS =
  "deviations: ticket zero: recorded; categories: scope; report: docs/tasks/effort-one/tickets/zero/deviation-reports/zero.md";
const EFFORT_BRANCH = "effort_branch: effort/effort-one";
const FAILING = "failing_tests: tests/a.test.ts, tests/b.test.ts";
const FINDINGS =
  "findings: verifier found a broken check, tests/a.test.ts failed";
const GATE = "gate: commands ran: check ok; check: ok";
const INCONSISTENCIES =
  "inconsistencies: docs/tasks/effort-one/.work/inconsistencies.md";
const CONFLICT_PATHS = "conflict_paths: src/a.ts, tests/a.test.ts";
const LAST_FAILURE = "last_failure: command gate: check exited 1; output: boom";
const MAP = "map: docs/tasks/effort-one/map.md";
const MERGE_FLAG = "merge_flag: --no-ff";
const REVIEW = "review: docs/tasks/effort-one/review.md";
const SPEC = "spec: docs/tasks/effort-one/spec.md";
const TESTING_GUIDE = "testing_guide: docs/testing.md";
const TICKET_DOC = "ticket_doc: docs/tasks/effort-one/tickets/one/ticket.md";

const CASES: StepCase[] = [
  {
    composer: tddRequest,
    step: "tdd",
    agent: "loop-tdd-worker",
    ticketScoped: true,
    task: [
      TASK_BASE,
      ARCH,
      TICKET,
      BRANCH,
      BUDGET,
      CONTEXT,
      DEVIATIONS,
      FINDINGS,
      GATE,
      TICKET_DOC,
    ].join("\n"),
    schema: TDD_FIELDS_SCHEMA,
    valid: [
      {
        changed_paths: ["src/loop/steps.ts"],
        test_files: ["tests/loop-steps.test.ts"],
        uncertainty_stop: false,
        planning_work: "",
      },
      {
        changed_paths: ["src/loop/steps.ts"],
        test_files: [],
        uncertainty_stop: true,
        planning_work: "",
      },
      {
        changed_paths: [],
        test_files: [],
        uncertainty_stop: false,
        planning_work:
          "the config schema needs a research spike before this ticket can be implemented",
      },
    ],
    invalid: {
      fields: {
        changed_paths: "src/loop/steps.ts",
        test_files: [],
        uncertainty_stop: false,
        planning_work: "",
      },
      field: "fields.changed_paths",
    },
  },
  {
    composer: verifyRequest,
    step: "verify",
    agent: "loop-slice-verifier",
    ticketScoped: true,
    task: [
      TASK_BASE,
      ARCH,
      TICKET,
      BRANCH,
      CONTEXT,
      DEVIATIONS,
      GATE,
      TICKET_DOC,
    ].join("\n"),
    schema: VERIFY_FIELDS_SCHEMA,
    valid: [
      { verdict: "pass", findings: [] },
      { verdict: "refuse", findings: ["acceptance criterion 2 is unmet"] },
      {
        verdict: "refuse",
        findings: ["acceptance criterion 2 is unmet"],
        spirit_divergence: true,
        fix_feasible: true,
        feasibility_reason: "bounded rework in scope",
        send_back: "add the exported method",
      },
    ],
    invalid: {
      fields: { verdict: "maybe", findings: [] },
      field: "fields.verdict",
    },
  },
  {
    composer: deviationRequest,
    step: "deviation",
    agent: "loop-deviation-reporter",
    ticketScoped: true,
    task: [
      TASK_BASE,
      ARCH,
      TICKET,
      BASE,
      BRANCH,
      CONTEXT,
      DEVIATIONS,
      GATE,
      TICKET_DOC,
    ].join("\n"),
    schema: DEVIATION_FIELDS_SCHEMA,
    valid: [
      {
        divergences: [],
        out_of_scope: false,
        api_surface_changed: false,
        categories: [],
        spirit_divergence: false,
        fix_feasible: false,
        feasibility_reason: "",
        send_back: "",
      },
      {
        divergences: ["new helper"],
        out_of_scope: true,
        api_surface_changed: true,
        categories: ["architecture", "scope"],
        spirit_divergence: true,
        fix_feasible: true,
        feasibility_reason: "bounded rework without behaviour change",
        send_back: "add the exported method",
      },
    ],
    invalid: {
      fields: {
        divergences: [],
        out_of_scope: "no",
        api_surface_changed: false,
        categories: [],
        spirit_divergence: false,
        fix_feasible: false,
        feasibility_reason: "",
        send_back: "",
      },
      field: "fields.out_of_scope",
    },
  },
  {
    composer: landRequest,
    step: "land",
    agent: "loop-land-worker",
    ticketScoped: true,
    task: [
      TASK_BASE,
      EFFORT_BRANCH,
      MERGE_FLAG,
      TICKET,
      BRANCH,
      CONTEXT,
      GATE,
      TICKET_DOC,
    ].join("\n"),
    schema: LAND_FIELDS_SCHEMA,
    valid: [
      { merged: true, branch_deleted: true, conflict_paths: [] },
      { merged: false, branch_deleted: false, conflict_paths: [] },
      { merged: false, branch_deleted: false, conflict_paths: ["src/a.ts"] },
    ],
    invalid: {
      fields: { merged: true, branch_deleted: true },
      field: "fields.conflict_paths",
    },
  },
  {
    composer: repairRequest,
    step: "repair",
    agent: "loop-repairer",
    ticketScoped: true,
    task: [
      TASK_BASE,
      EFFORT_BRANCH,
      TICKET,
      BRANCH,
      CONFLICT_PATHS,
      CONTEXT,
      GATE,
      LAST_FAILURE,
      TICKET_DOC,
    ].join("\n"),
    schema: REPAIR_FIELDS_SCHEMA,
    valid: [
      {
        outcome: "repaired",
        changed_paths: ["src/a.ts"],
        reason: "fixed the failing check",
        contract_change: "",
      },
      {
        outcome: "unrepairable",
        changed_paths: [],
        reason: "needs a design decision",
        contract_change: "",
      },
      {
        outcome: "contract-change",
        changed_paths: [],
        reason: "the ticket contract needs another field",
        contract_change: "add an exported field to the ticket's API",
      },
    ],
    invalid: {
      fields: {
        outcome: "maybe",
        changed_paths: [],
        reason: "",
        contract_change: "",
      },
      field: "fields.outcome",
    },
  },
  {
    composer: ciFixRequest,
    step: "ci-fix",
    agent: "loop-ci-fixer",
    ticketScoped: false,
    task: [TASK_BASE, BRANCH, CONTEXT, FAILING].join("\n"),
    schema: CI_FIX_FIELDS_SCHEMA,
    valid: [
      { fixed: true, changed_paths: ["src/a.ts"] },
      { fixed: false, changed_paths: [] },
    ],
    invalid: {
      fields: { fixed: "yes", changed_paths: [] },
      field: "fields.fixed",
    },
  },
  {
    composer: harvestRequest,
    step: "harvest",
    agent: "loop-harvest-worker",
    ticketScoped: true,
    task: [TASK_BASE, ARCH, TICKET, BASE, BRANCH, CONTEXT, TICKET_DOC].join(
      "\n",
    ),
    schema: HARVEST_FIELDS_SCHEMA,
    valid: [
      { documentation_updates: ["README.md"], ticket_note: "what landed" },
      { documentation_updates: [], ticket_note: "" },
    ],
    invalid: {
      fields: { documentation_updates: "README.md", ticket_note: "note" },
      field: "fields.documentation_updates",
    },
  },
  {
    composer: reconcileRequest,
    step: "reconcile",
    agent: "loop-architecture-reconciler",
    ticketScoped: false,
    task: [
      TASK_BASE,
      ARCH,
      SPEC,
      BASE,
      CONTEXT,
      DEVIATION,
      DEVIATIONS,
      REVIEW,
    ].join("\n"),
    schema: RECONCILE_FIELDS_SCHEMA,
    valid: [
      { sections: [{ section: "Contracts", body: "the corrected contract" }] },
      { sections: [], whole_body: "the whole design changed" },
      {
        sections: [],
        spec_sections: [
          {
            section: "Implementation Decisions",
            body: "the corrected decision",
          },
        ],
      },
      {
        sections: [{ section: "Contracts", body: "the corrected contract" }],
        spec_sections: [{ section: "Further Notes", body: "the new note" }],
      },
    ],
    invalid: {
      fields: { sections: [{ section: "Contracts" }] },
      field: "fields.sections[0].body",
    },
  },
  {
    composer: advisoryReviewRequest,
    step: "advisory-review",
    agent: "loop-advisory-reviewer",
    ticketScoped: false,
    task: [TASK_BASE, ARCH, MAP, SPEC, BASE, CONTEXT, DEVIATIONS, GATE].join(
      "\n",
    ),
    schema: ADVISORY_REVIEW_FIELDS_SCHEMA,
    valid: [
      { findings: [] },
      {
        findings: [
          { finding: "duplication", severity: "minor", evidence: "src/a.ts:3" },
        ],
      },
    ],
    invalid: {
      fields: {
        findings: [
          { finding: "duplication", severity: "huge", evidence: "src/a.ts:3" },
        ],
      },
      field: "fields.findings[0].severity",
    },
  },
  {
    composer: coherenceRequest,
    step: "coherence",
    agent: "loop-coherence-refactorer",
    ticketScoped: false,
    task: [TASK_BASE, ARCH, BASE, CONTEXT, INCONSISTENCIES, REVIEW].join("\n"),
    schema: COHERENCE_FIELDS_SCHEMA,
    valid: [
      { verdict: "refactored" },
      { verdict: "scope-stop", reason: "the fix needs an API surface change" },
    ],
    invalid: {
      fields: { verdict: "maybe" },
      field: "fields.verdict",
    },
  },
  {
    composer: suiteGateRequest,
    step: "suite-gate",
    agent: "loop-test-runner",
    ticketScoped: false,
    task: [TASK_BASE, TESTING_GUIDE, CONTEXT].join("\n"),
    schema: SUITE_GATE_FIELDS_SCHEMA,
    valid: [
      { verdict: "green" },
      { verdict: "red", failing_tests: ["tests/a.test.ts"] },
    ],
    invalid: {
      fields: { verdict: "red" },
      field: "fields.failing_tests",
    },
  },
  {
    composer: effortReviewRequest,
    step: "effort-review",
    agent: "loop-effort-reviewer",
    ticketScoped: false,
    task: [
      TASK_BASE,
      ARCH,
      MAP,
      SPEC,
      BASE,
      CONTEXT,
      DEVIATIONS,
      GATE,
      REVIEW,
    ].join("\n"),
    schema: EFFORT_REVIEW_FIELDS_SCHEMA,
    valid: [
      {
        findings: [],
        effort_claim: { verdict: "holds", evidence: "map and code agree" },
      },
      {
        findings: [
          { finding: "one gap", severity: "major", evidence: "src/a.ts:9" },
        ],
        effort_claim: { verdict: "drifted", evidence: "non-goal changed" },
      },
    ],
    invalid: {
      fields: {
        findings: [],
        effort_claim: { verdict: "maybe", evidence: "x" },
      },
      field: "fields.effort_claim.verdict",
    },
  },
  {
    composer: triageRequest,
    step: "triage",
    agent: "loop-triage",
    ticketScoped: false,
    task: [TASK_BASE, MAP, SPEC, CONTEXT, DEVIATIONS, REVIEW].join("\n"),
    schema: TRIAGE_FIELDS_SCHEMA,
    valid: [
      {
        ticket_proposals: [
          {
            title: "Fix gap",
            subtype: "feature",
            size: "m",
            body: "Body",
            findings: ["one gap"],
          },
        ],
        dispositions: [{ finding: "one gap", disposition: "ticket" }],
      },
      {
        ticket_proposals: [],
        dispositions: [{ finding: "nit", disposition: "informational" }],
      },
    ],
    invalid: {
      fields: {
        ticket_proposals: [
          {
            title: "Fix gap",
            subtype: "chore",
            size: "m",
            body: "Body",
            findings: ["one gap"],
          },
        ],
        dispositions: [{ finding: "one gap", disposition: "ticket" }],
      },
      field: "fields.ticket_proposals[0].subtype",
    },
  },
  {
    composer: prWriterRequest,
    step: "pr-body",
    agent: "loop-pr-writer",
    ticketScoped: false,
    task: [TASK_BASE, CHANGESETS, DIFF].join("\n"),
    schema: PR_WRITER_FIELDS_SCHEMA,
    valid: [
      { title: "Add the widget", body: "## Summary\n\nThe widget now exists." },
      { title: "Fix the widget", body: "## Evidence\n\n- **Before:** broken" },
    ],
    invalid: {
      fields: { title: "", body: "## Summary" },
      field: "fields.title",
    },
  },
];

/** The last block of a layered prompt: the task layer's own lines. */
function taskLayerOf(prompt: string): string {
  return prompt.slice(prompt.lastIndexOf("\n\n") + 2);
}

// ─── Request composers ───────────────────────────────────────────────────────

describe("the step request composers", () => {
  for (const entry of CASES) {
    test(`${entry.step} emits identity and its allowed pointers only`, () => {
      const composed = entry.composer({
        effort: "effort-one",
        ...(entry.ticketScoped ? { ticket: "one" } : {}),
        pointers: ALL_POINTERS,
      });
      expect(composed.step).toBe(entry.step);
      expect(composed.agent).toBe(entry.agent);
      expect(composed.ticketSlug).toBe(entry.ticketScoped ? "one" : undefined);
      expect(composed.task.startsWith(effortBlock("effort-one").text)).toBe(
        true,
      );
      expect(taskLayerOf(composed.task)).toBe(entry.task);
      expect(composed.task).not.toContain("Write the code in prose");
      for (const line of taskLayerOf(composed.task).split("\n")) {
        expect(line).toMatch(/^[a-z][a-z0-9_]*: .+$/);
      }
    });

    test(`${entry.step} ignores a pointer key outside its own set`, () => {
      const withExtra = {
        ...ALL_POINTERS,
        prose: "Authored prose must never be emitted.",
      } as unknown as StepPointers;
      const composed = entry.composer({
        effort: "effort-one",
        ...(entry.ticketScoped ? { ticket: "one" } : {}),
        pointers: withExtra,
      });
      expect(taskLayerOf(composed.task)).toBe(entry.task);
    });
  }

  test("an effort-level composer omits the ticket line when no ticket is given", () => {
    const composed = reconcileRequest({
      effort: "effort-one",
      pointers: ALL_POINTERS,
    });
    expect(taskLayerOf(composed.task).split("\n")[0]).toBe(
      "effort: effort-one",
    );
    expect(taskLayerOf(composed.task)).not.toContain("ticket: ");
    expect(composed.ticketSlug).toBeUndefined();
  });
});

// ─── Per-step schemas ────────────────────────────────────────────────────────

describe("the per-step fields schemas", () => {
  test("both review finding schemas offer exactly the shared severity values", () => {
    for (const schema of [
      ADVISORY_REVIEW_FIELDS_SCHEMA,
      EFFORT_REVIEW_FIELDS_SCHEMA,
    ]) {
      const severity = (schema as any).properties.findings.items.properties
        .severity;
      expect(severity.enum).toEqual(["major", "minor", "nitpick"]);
    }
  });

  test("the deviation schema requires the category list and the feasibility judgment", () => {
    const base = {
      divergences: [],
      out_of_scope: false,
      api_surface_changed: false,
      categories: [],
      spirit_divergence: false,
      fix_feasible: false,
      feasibility_reason: "",
      send_back: "",
    };
    expect(
      checkEnvelope({ status: "ok", fields: base }, DEVIATION_FIELDS_SCHEMA).ok,
    ).toBe(true);
    for (const field of [
      "categories",
      "spirit_divergence",
      "fix_feasible",
      "feasibility_reason",
      "send_back",
    ]) {
      const fields = { ...base } as Record<string, unknown>;
      delete fields[field];
      const checked = checkEnvelope(
        { status: "ok", fields },
        DEVIATION_FIELDS_SCHEMA,
      );
      expect(checked.ok, field).toBe(false);
    }
    const badCategory = checkEnvelope(
      { status: "ok", fields: { ...base, categories: ["style"] } },
      DEVIATION_FIELDS_SCHEMA,
    );
    expect(badCategory.ok).toBe(false);
  });

  test("the reconcile schema accepts optional specification sections in the section/body shape", () => {
    const ok = checkEnvelope(
      {
        status: "ok",
        fields: {
          sections: [],
          spec_sections: [
            { section: "Implementation Decisions", body: "the decision" },
          ],
        },
      },
      RECONCILE_FIELDS_SCHEMA,
    );
    expect(ok.ok).toBe(true);
    const missingBody = checkEnvelope(
      {
        status: "ok",
        fields: { sections: [], spec_sections: [{ section: "Layout" }] },
      },
      RECONCILE_FIELDS_SCHEMA,
    );
    expect(missingBody.ok).toBe(false);
    if (missingBody.ok) return;
    expect(missingBody.field).toBe("fields.spec_sections[0].body");
  });

  test("the land schema requires conflict_paths so a conflicted landing reports its paths", () => {
    const ok = {
      merged: true,
      branch_deleted: true,
      conflict_paths: [],
    };
    expect(
      checkEnvelope({ status: "ok", fields: ok }, LAND_FIELDS_SCHEMA).ok,
    ).toBe(true);
    const conflict = {
      merged: false,
      branch_deleted: false,
      conflict_paths: ["src/a.ts"],
    };
    expect(
      checkEnvelope({ status: "ok", fields: conflict }, LAND_FIELDS_SCHEMA).ok,
    ).toBe(true);
    const missing = checkEnvelope(
      { status: "ok", fields: { merged: true, branch_deleted: true } },
      LAND_FIELDS_SCHEMA,
    );
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.field).toBe("fields.conflict_paths");
    const malformed = checkEnvelope(
      {
        status: "ok",
        fields: { merged: true, branch_deleted: true, conflict_paths: "a.ts" },
      },
      LAND_FIELDS_SCHEMA,
    );
    expect(malformed.ok).toBe(false);
    if (malformed.ok) return;
    expect(malformed.field).toBe("fields.conflict_paths");
  });

  test("the verifier schema accepts the optional feasibility fields and refuses a malformed one", () => {
    const checked = checkEnvelope(
      {
        status: "ok",
        fields: {
          verdict: "refuse",
          findings: ["x"],
          spirit_divergence: true,
          fix_feasible: false,
          feasibility_reason: "heavy rework",
          send_back: "",
        },
      },
      VERIFY_FIELDS_SCHEMA,
    );
    expect(checked.ok).toBe(true);
    const refused = checkEnvelope(
      {
        status: "ok",
        fields: { verdict: "refuse", findings: [], fix_feasible: "yes" },
      },
      VERIFY_FIELDS_SCHEMA,
    );
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.field).toBe("fields.fix_feasible");
  });

  for (const entry of CASES) {
    test(`${entry.step} accepts its valid shapes and refuses a malformed field `, () => {
      for (const fields of entry.valid) {
        const checked = checkEnvelope({ status: "ok", fields }, entry.schema);
        expect(checked.ok, JSON.stringify(fields)).toBe(true);
      }
      const refused = checkEnvelope(
        { status: "ok", fields: entry.invalid.fields },
        entry.schema,
      );
      expect(refused.ok).toBe(false);
      if (refused.ok) return;
      expect(refused.field).toBe(entry.invalid.field);
    });

    test(`${entry.step} request schema accepts an ok and a blocked envelope and refuses malformed fields`, async () => {
      const composed = entry.composer({
        effort: "effort-one",
        ...(entry.ticketScoped ? { ticket: "one" } : {}),
        pointers: ALL_POINTERS,
      });
      const ok = await delegateValue(composed, {
        status: "ok",
        fields: entry.valid[0],
      });
      expect(ok.ok).toBe(true);
      const blocked = await delegateValue(composed, {
        status: "blocked",
        fields: { reason: "the operator must decide" },
      });
      expect(blocked.ok).toBe(true);
      const malformed = await delegateValue(composed, {
        status: "ok",
        fields: entry.invalid.fields,
      });
      expect(malformed.ok).toBe(false);
      if (malformed.ok) return;
      expect(malformed.reason).toBe("error");
      expect(malformed.detail).toContain(entry.invalid.field);
    });
  }
});
