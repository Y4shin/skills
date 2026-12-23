/**
 * The loop's per-step seams: one fields schema per agent step and one request
 * composer per step.
 *
 * A request composer emits identity and pointers only, never authored prose
 * instructions: the task is a fixed set of `key: value` lines naming the effort
 * (and ticket when ticket-scoped) plus the step's own allowlisted pointers. The
 * value pointed at lives in the tree or in a `.work` artifact; the child reads
 * it. The loop never composes worker prompts.
 *
 * The schemas in this module are the per-step fields. A request carries
 * `envelopeSchema(fields)` as its wire schema, and the handler checks the
 * response through `checkEnvelope(value, fields)` before reading anything.
 */

import type { PhaseKind } from "../core/phase-state.js";
import { REVIEW_SEVERITIES } from "../core/review-severity.js";
import { oneLine } from "../core/shape.js";
import { DEVIATION_CATEGORIES } from "./deviations.js";
import { envelopeSchema, type JsonSchema } from "./delegation.js";
import {
  subagentPrompt,
  EFFORT_STABLE_POINTERS,
  renderPointer,
  type TaskPointer,
} from "./prompt-layers.js";

// ─── Shared schema helpers ────────────────────────────────────────────────────

function stringArray(): JsonSchema {
  return { type: "array", items: { type: "string" } };
}

const REVIEW_FINDING_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["finding", "severity", "evidence"],
  properties: {
    finding: { type: "string", minLength: 1 },
    severity: { enum: [...REVIEW_SEVERITIES] },
    evidence: { type: "string", minLength: 1 },
  },
};

// ─── Per-step fields schemas ──────────────────────────────────────────────────

/**
 * TDD worker: changed paths, test files, whether the uncertainty stop fired,
 * and the planning work the ticket turned out to need (empty when none).
 */
export const TDD_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "changed_paths",
    "test_files",
    "uncertainty_stop",
    "planning_work",
  ],
  properties: {
    changed_paths: stringArray(),
    test_files: stringArray(),
    uncertainty_stop: { type: "boolean" },
    planning_work: { type: "string" },
  },
};

/**
 * Slice verifier: a pass or refuse verdict, its findings, and the optional
 * feasibility judgment a refusal may carry. Absent fields mean no spirit
 * divergence.
 */
export const VERIFY_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "findings"],
  properties: {
    verdict: { enum: ["pass", "refuse"] },
    findings: stringArray(),
    spirit_divergence: { type: "boolean" },
    fix_feasible: { type: "boolean" },
    feasibility_reason: { type: "string" },
    send_back: { type: "string" },
  },
};

/**
 * Deviation reporter: each divergence, the two boundary flags, the deviation
 * categories, and the structured feasibility judgment the chain's policy reads.
 */
export const DEVIATION_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "divergences",
    "out_of_scope",
    "api_surface_changed",
    "categories",
    "spirit_divergence",
    "fix_feasible",
    "feasibility_reason",
    "send_back",
  ],
  properties: {
    divergences: stringArray(),
    out_of_scope: { type: "boolean" },
    api_surface_changed: { type: "boolean" },
    categories: {
      type: "array",
      items: { enum: [...DEVIATION_CATEGORIES] },
    },
    spirit_divergence: { type: "boolean" },
    fix_feasible: { type: "boolean" },
    feasibility_reason: { type: "string" },
    send_back: { type: "string" },
  },
};

/**
 * Land worker: whether the squash landing happened, whether the ticket branch
 * was deleted, and the conflicted paths a conflicted squash merge left in
 * progress (empty on success or an ordinary block).
 */
export const LAND_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["merged", "branch_deleted", "conflict_paths"],
  properties: {
    merged: { type: "boolean" },
    branch_deleted: { type: "boolean" },
    conflict_paths: stringArray(),
  },
};

/**
 * Bounded repairer: its mechanical outcome, the paths it changed in the working
 * tree, its reason, and any proposed contract change it must not apply.
 */
export const REPAIR_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["outcome", "changed_paths", "reason", "contract_change"],
  properties: {
    outcome: { enum: ["repaired", "unrepairable", "contract-change"] },
    changed_paths: stringArray(),
    reason: { type: "string" },
    contract_change: { type: "string" },
  },
};

/** CI fix-forward: whether the gate was repaired and the paths it touched. */
export const CI_FIX_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["fixed", "changed_paths"],
  properties: {
    fixed: { type: "boolean" },
    changed_paths: stringArray(),
  },
};

/** Knowledge harvest: the documentation updates to commit and the ticket note. */
export const HARVEST_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["documentation_updates", "ticket_note"],
  properties: {
    documentation_updates: stringArray(),
    ticket_note: { type: "string" },
  },
};

/**
 * Architecture and specification reconcile: corrected architecture sections
 * (or a whole architecture body when the design changed) plus corrected
 * specification sections in the same section/body shape.
 */
export const RECONCILE_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sections"],
  properties: {
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["section", "body"],
        properties: {
          section: { type: "string", minLength: 1 },
          body: { type: "string", minLength: 1 },
        },
      },
    },
    whole_body: { type: "string", minLength: 1 },
    spec_sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["section", "body"],
        properties: {
          section: { type: "string", minLength: 1 },
          body: { type: "string", minLength: 1 },
        },
      },
    },
  },
};

/** Advisory whole-effort review: findings, each with severity and evidence. */
export const ADVISORY_REVIEW_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["findings"],
  properties: {
    findings: { type: "array", items: REVIEW_FINDING_SCHEMA },
  },
};

/** Coherence refactor: refactored, or a scope stop with its reason. */
export const COHERENCE_FIELDS_SCHEMA: JsonSchema = {
  anyOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["verdict"],
      properties: {
        verdict: { const: "refactored" },
        reason: { type: "string" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "reason"],
      properties: {
        verdict: { const: "scope-stop" },
        reason: { type: "string", minLength: 1 },
      },
    },
  ],
};

/** Suite gate: green, or red with the failing tests. */
export const SUITE_GATE_FIELDS_SCHEMA: JsonSchema = {
  anyOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["verdict"],
      properties: {
        verdict: { const: "green" },
        failing_tests: stringArray(),
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "failing_tests"],
      properties: {
        verdict: { const: "red" },
        failing_tests: {
          type: "array",
          minItems: 1,
          items: { type: "string" },
        },
      },
    },
  ],
};

/** The ladder's diagnostic agent: redeploy (clamped budget percent), escalate, or split. */
export const DIAGNOSTIC_FIELDS_SCHEMA: JsonSchema = {
  anyOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["outcome", "budget_percent", "proposal"],
      properties: {
        outcome: { const: "redeploy" },
        budget_percent: { type: "number" },
        proposal: { type: "string", minLength: 1 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["outcome", "proposal"],
      properties: {
        outcome: { const: "escalate" },
        proposal: { type: "string", minLength: 1 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["outcome", "proposal"],
      properties: {
        outcome: { const: "split" },
        proposal: { type: "string", minLength: 1 },
      },
    },
  ],
};

/** The ladder's split agent: the sub-tickets the separate splitter proposes. */
export const SPLIT_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sub_tickets"],
  properties: {
    sub_tickets: {
      type: "array",
      minItems: 2,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "title", "size", "blocked_by", "content"],
        properties: {
          slug: { type: "string", minLength: 1 },
          title: { type: "string", minLength: 1 },
          size: { enum: ["s", "m", "l", "xl"] },
          blocked_by: stringArray(),
          content: { type: "string", minLength: 1 },
        },
      },
    },
  },
};

/** Pull-request body writer: the pull request's title and its markdown body. */
export const PR_WRITER_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "body"],
  properties: {
    title: { type: "string", minLength: 1 },
    body: { type: "string", minLength: 1 },
  },
};

/** Effort review: findings with severity and evidence, plus the effort-claim verdict. */
export const EFFORT_REVIEW_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["findings", "effort_claim"],
  properties: {
    findings: { type: "array", items: REVIEW_FINDING_SCHEMA },
    effort_claim: {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "evidence"],
      properties: {
        verdict: { enum: ["holds", "drifted"] },
        evidence: { type: "string", minLength: 1 },
      },
    },
  },
};

/** Triage: ticket proposals and a disposition for every finding. */
export const TRIAGE_FIELDS_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["ticket_proposals", "dispositions"],
  properties: {
    ticket_proposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "subtype", "size", "body", "findings"],
        properties: {
          title: { type: "string", minLength: 1 },
          subtype: { enum: ["feature", "bug"] },
          size: { enum: ["s", "m", "l", "xl"] },
          body: { type: "string", minLength: 1 },
          findings: { type: "array", minItems: 1, items: { type: "string" } },
        },
      },
    },
    dispositions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["finding", "disposition"],
        properties: {
          finding: { type: "string", minLength: 1 },
          disposition: { enum: ["ticket", "follow-up", "informational"] },
          target: { type: "string" },
          reason: { type: "string" },
        },
      },
    },
  },
};

// ─── Request composers ────────────────────────────────────────────────────────

export type StepPointerValue = string | number | boolean | readonly string[];

/** Named pointers a step dispatch may carry: paths, slugs, counts, or identifiers. */
export interface StepPointers {
  architecture?: string;
  base?: string;
  branch?: string;
  budget?: number | string;
  context?: string | readonly string[];
  deviation_reports?: readonly string[];
  effort_branch?: string;
  failing_tests?: readonly string[];
  /** The changeset entries the effort close wrote, rendered as one line. */
  changesets?: string;
  /** The prior recorded deviations, one summary line per row from the ledger. */
  deviations?: string;
  /** The paths a refresh or landing conflict left unmerged. */
  conflict_paths?: readonly string[];
  /** The path of the written diff of the effort branch against the trunk. */
  diff?: string;
  /** The verifier's findings, handed back to the implementation worker on refusal. */
  findings?: readonly string[];
  /** The gate record's brief text, when the command gate ran or failed. */
  gate?: string;
  /** The ladder's attempt history, one line per attempt, for the diagnostic evidence. */
  attempts?: string;
  /** The last failure's output, for the diagnostic evidence and the hand-back. */
  last_failure?: string;
  /** The diagnostic agent's proposal, handed to the split agent and the hand-back. */
  proposal?: string;
  inconsistencies?: string;
  map?: string;
  merge_flag?: string;
  review?: string;
  spec?: string;
  testing_guide?: string;
  ticket_doc?: string;
}

export type StepPointerKey = keyof StepPointers;

export interface StepRequestInput {
  effort: string;
  ticket?: string;
  pointers?: StepPointers;
  /** Override the composer's phase for a step that runs in more than one phase. */
  phase?: PhaseKind;
  /** The ticket's dependency level, for the journal row. */
  level?: number | null;
  /** The escalation ladder's rung, for the journal row. */
  rung?: number | null;
}

/** One composed step request: identity, agent, and the envelope-wrapped schema. */
export interface StepRequest {
  step: string;
  agent: string;
  ticketSlug?: string;
  task: string;
  schema: JsonSchema;
  /** The skill (or skills) the child receives; absent when the step attaches none. */
  skill?: string | string[];
  /** The effort the dispatch works, for the journal row. */
  effort: string;
  /** The ticket's dependency level, when the dispatch carries one. */
  level?: number | null;
  /** The escalation ladder's rung, when the dispatch carries one. */
  rung?: number | null;
}

/**
 * The ordered task-layer pointers, keeping only the step's allowlisted keys.
 * `effort:` is first, the effort-stable pointers follow, then `ticket:`, and
 * the volatile pointers come last. Each group stays in key order.
 */
function composeTask(
  identity: { effort: string; ticket: string },
  pointers: StepPointers,
  allowed: readonly StepPointerKey[],
): TaskPointer[] {
  const stable: TaskPointer[] = [];
  const volatile: TaskPointer[] = [];
  for (const key of [...allowed].sort()) {
    const rendered = renderPointer(pointers[key]);
    if (rendered === "") continue;
    (EFFORT_STABLE_POINTERS.has(key) ? stable : volatile).push({
      key,
      value: rendered,
    });
  }
  const ordered: TaskPointer[] = [
    { key: "effort", value: oneLine(identity.effort) },
    ...stable,
    ...(identity.ticket === ""
      ? []
      : [{ key: "ticket", value: identity.ticket }]),
    ...volatile,
  ];
  return ordered;
}

/** The phase and the role a step's phase-and-role layer names, and the skill it attaches. */
interface StepPrompt {
  phase: PhaseKind;
  role: string;
  /** The skill (or skills) the child receives; omitted when the step attaches none. */
  skill?: string | string[];
}

function compose(
  step: string,
  agent: string,
  fieldsSchema: JsonSchema,
  allowed: readonly StepPointerKey[],
  prompt: StepPrompt,
  input: StepRequestInput,
): StepRequest {
  const ticket = oneLine(input.ticket ?? "");
  const pointers = input.pointers ?? {};
  return {
    step,
    agent,
    ...(ticket === "" ? {} : { ticketSlug: ticket }),
    task: subagentPrompt({
      effort: input.effort,
      phase: input.phase ?? prompt.phase,
      role: prompt.role,
      pointers: composeTask(
        { effort: input.effort, ticket },
        pointers,
        allowed,
      ),
    }),
    schema: envelopeSchema(fieldsSchema),
    effort: input.effort,
    ...(input.level !== undefined ? { level: input.level } : {}),
    ...(input.rung !== undefined ? { rung: input.rung } : {}),
    ...(prompt.skill !== undefined ? { skill: prompt.skill } : {}),
  };
}

/** Request composer for the ticket's TDD worker. */
export function tddRequest(input: StepRequestInput): StepRequest {
  return compose(
    "tdd",
    "loop-tdd-worker",
    TDD_FIELDS_SCHEMA,
    [
      "architecture",
      "branch",
      "budget",
      "context",
      "deviations",
      "findings",
      "gate",
      "ticket_doc",
    ],
    { phase: "implement-ticket", role: "implementer" },
    input,
  );
}

/** Request composer for the slice verifier. */
export function verifyRequest(input: StepRequestInput): StepRequest {
  return compose(
    "verify",
    "loop-slice-verifier",
    VERIFY_FIELDS_SCHEMA,
    ["architecture", "branch", "context", "deviations", "gate", "ticket_doc"],
    { phase: "implement-ticket", role: "verifier" },
    input,
  );
}

/** Request composer for the deviation reporter, run for both ticket subtypes. */
export function deviationRequest(input: StepRequestInput): StepRequest {
  return compose(
    "deviation",
    "loop-deviation-reporter",
    DEVIATION_FIELDS_SCHEMA,
    [
      "architecture",
      "base",
      "branch",
      "context",
      "deviations",
      "gate",
      "ticket_doc",
    ],
    { phase: "implement-ticket", role: "reporter" },
    input,
  );
}

/** Request composer for the land worker. */
export function landRequest(input: StepRequestInput): StepRequest {
  return compose(
    "land",
    "loop-land-worker",
    LAND_FIELDS_SCHEMA,
    ["branch", "context", "effort_branch", "gate", "merge_flag", "ticket_doc"],
    { phase: "implement-ticket", role: "ticket integrator" },
    input,
  );
}

/**
 * Request composer for the bounded repairer: the one mechanical repair step,
 * scoped to the ticket branch and the failure pointers it may read.
 */
export function repairRequest(input: StepRequestInput): StepRequest {
  return compose(
    "repair",
    "loop-repairer",
    REPAIR_FIELDS_SCHEMA,
    [
      "branch",
      "conflict_paths",
      "context",
      "effort_branch",
      "gate",
      "last_failure",
      "ticket_doc",
    ],
    { phase: "implement-ticket", role: "repairer" },
    input,
  );
}

/** Request composer for the CI fix-forward worker. */
export function ciFixRequest(input: StepRequestInput): StepRequest {
  return compose(
    "ci-fix",
    "loop-ci-fixer",
    CI_FIX_FIELDS_SCHEMA,
    ["branch", "context", "failing_tests"],
    { phase: "implement-ticket", role: "ci fixer" },
    input,
  );
}

/** Request composer for the knowledge harvest worker. */
export function harvestRequest(input: StepRequestInput): StepRequest {
  return compose(
    "harvest",
    "loop-harvest-worker",
    HARVEST_FIELDS_SCHEMA,
    ["architecture", "base", "branch", "context", "ticket_doc"],
    { phase: "implement-ticket", role: "documenter" },
    input,
  );
}

/** Request composer for the architecture reconciler. */
export function reconcileRequest(input: StepRequestInput): StepRequest {
  return compose(
    "reconcile",
    "loop-architecture-reconciler",
    RECONCILE_FIELDS_SCHEMA,
    [
      "architecture",
      "base",
      "context",
      "deviation_reports",
      "deviations",
      "review",
      "spec",
    ],
    { phase: "finalize-effort", role: "architecture editor" },
    input,
  );
}

/** Request composer for the advisory whole-effort reviewer. */
export function advisoryReviewRequest(input: StepRequestInput): StepRequest {
  return compose(
    "advisory-review",
    "loop-advisory-reviewer",
    ADVISORY_REVIEW_FIELDS_SCHEMA,
    ["architecture", "base", "context", "deviations", "gate", "map", "spec"],
    { phase: "finalize-effort", role: "advisor" },
    input,
  );
}

/** Request composer for the coherence refactorer. */
export function coherenceRequest(input: StepRequestInput): StepRequest {
  return compose(
    "coherence",
    "loop-coherence-refactorer",
    COHERENCE_FIELDS_SCHEMA,
    ["architecture", "base", "context", "inconsistencies", "review"],
    { phase: "finalize-effort", role: "refactorer" },
    input,
  );
}

/** Request composer for the suite gate runner. */
export function suiteGateRequest(input: StepRequestInput): StepRequest {
  return compose(
    "suite-gate",
    "loop-test-runner",
    SUITE_GATE_FIELDS_SCHEMA,
    ["context", "testing_guide"],
    { phase: "finalize-effort", role: "test runner" },
    input,
  );
}

/** Request composer for the holistic effort reviewer. */
export function effortReviewRequest(input: StepRequestInput): StepRequest {
  return compose(
    "effort-review",
    "loop-effort-reviewer",
    EFFORT_REVIEW_FIELDS_SCHEMA,
    [
      "architecture",
      "base",
      "context",
      "deviations",
      "gate",
      "map",
      "review",
      "spec",
    ],
    { phase: "finalize-effort", role: "effort claim reviewer" },
    input,
  );
}

/** Request composer for the triage worker. */
export function triageRequest(input: StepRequestInput): StepRequest {
  return compose(
    "triage",
    "loop-triage",
    TRIAGE_FIELDS_SCHEMA,
    ["context", "deviations", "map", "review", "spec"],
    { phase: "finalize-effort", role: "classifier" },
    input,
  );
}

/** Request composer for the ladder's diagnostic agent. */
export function diagnosticRequest(input: StepRequestInput): StepRequest {
  return compose(
    "diagnostic",
    "loop-diagnostic",
    DIAGNOSTIC_FIELDS_SCHEMA,
    ["architecture", "attempts", "gate", "last_failure", "ticket_doc"],
    { phase: "implement-ticket", role: "diagnostician" },
    input,
  );
}

/** Request composer for the ladder's separate split agent. */
export function splitRequest(input: StepRequestInput): StepRequest {
  return compose(
    "split",
    "loop-split",
    SPLIT_FIELDS_SCHEMA,
    ["architecture", "attempts", "last_failure", "proposal", "ticket_doc"],
    { phase: "implement-ticket", role: "splitter" },
    input,
  );
}

/** Request composer for the pull-request body writer, dispatched with the `pr` skill. */
export function prWriterRequest(input: StepRequestInput): StepRequest {
  return compose(
    "pr-body",
    "loop-pr-writer",
    PR_WRITER_FIELDS_SCHEMA,
    ["changesets", "diff"],
    { phase: "finalize-effort", role: "pull request writer", skill: "pr" },
    input,
  );
}
