/**
 * The per-ticket chain the loop's code owns.
 *
 * One call works one ticket through its own chain, dispatching one leaf agent
 * per step over the structured delegation bus and reading each step's validated
 * envelope before composing the next. The code, not a child, performs the
 * branch step, the mechanical preconditions gate, the state pointer, the
 * planning-work stop, the uncertainty ask-and-resume (put the uncertainty
 * file's contents to the operator, record the resolution through the named
 * writer, and re-dispatch the tdd worker with the recorded resolution path as
 * extra context), and the failure toolbelt (diagnose, split a non-atomic
 * ticket through the named splitter, retry once with the timeout raised by 50
 * percent and the failed step's output as context, then escalate with the
 * fixed question).
 *
 * The chain never implements and never authors worker prose: every child task
 * is composed from identity and pointers through `src/loop/steps.ts`.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { GitRun } from "../core/git-profile.js";
import type { ReadGateConfigDeps } from "../core/repo-gate.js";
import { messageOf } from "../core/err.js";
import { cutTo, ELLIPSIS } from "../core/shape.js";
import {
  loopRoot,
  preflightHolds,
  type LoopRoot,
  type PreflightHold,
} from "../core/loop-state.js";
import { isInside, findRoot, liveEffortDir, loadState, scanMemo, uncertaintyPathOf } from "../tools/support.js";
import { ticketTools } from "../tools/tickets.js";
import {
  dispatchStep,
  type DelegationEventBus,
  type DispatchResult,
  type JsonSchema,
} from "./delegation.js";
import {
  absentCommandConfigReason,
  gateBrief,
  readCommandConfig,
  recommendedCommands,
  runCommandGate,
  type CommandRun,
  type GateRecord,
} from "./command-gate.js";
import { createLoopGit, type LoopGit } from "./git.js";
import {
  DEVIATION_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  TDD_FIELDS_SCHEMA,
  VERIFY_FIELDS_SCHEMA,
  deviationRequest,
  landRequest,
  tddRequest,
  verifyRequest,
  type StepPointers,
  type StepRequest,
} from "./steps.js";

// ─── Budgets ──────────────────────────────────────────────────────────────────

/** The per-ticket budget in minutes by size; an absent or unknown size is m. */
export const TICKET_BUDGET_MINUTES = { s: 15, m: 30, l: 45, xl: 60 } as const;

/** The size-derived budget in milliseconds. */
export function ticketBudgetMs(size: string | null | undefined): number {
  const key = typeof size === "string" ? size.trim() : "";
  const minutes =
    (TICKET_BUDGET_MINUTES as Record<string, number>)[key] ?? TICKET_BUDGET_MINUTES.m;
  return minutes * 60 * 1000;
}

/** The timeout multiplier for one recovery retry: raised by 50 percent. */
export const RETRY_TIMEOUT_FACTOR = 1.5;

// ─── Types ────────────────────────────────────────────────────────────────────

/** The resolved git brief for one ticket: names come from the git profile only. */
export interface ChainBrief {
  ticketBranch: string | null;
  effortBranch: string | null;
  mergeFlag: string | null;
  pushPolicy: string | null;
}

/** The question one uncertainty stop puts to the operator: the ticket and the file's contents. */
export interface UncertaintyQuestion {
  effort: string;
  ticket: string;
  /** The uncertainty file's path relative to the repository root. */
  path: string;
  /** The uncertainty file's contents, as the worker left them. */
  contents: string;
}

/**
 * The operator's resolution to an uncertainty stop: the text to record through
 * `tw_resolve_uncertainty`. Absent means the session is not live, and a null,
 * undefined, or blank answer declines the ask.
 */
export type OperatorResolution = (
  question: UncertaintyQuestion,
) => string | null | undefined | Promise<string | null | undefined>;

/** The durable output references of the steps that ran. */
export interface ChainRefs {
  tdd?: string;
  verify?: string;
  deviation?: string;
  land?: string;
}

/** The chain steps, named in the position the command keeps in memory. */
export type ChainStepName =
  | "branch"
  | "gate"
  | "state"
  | "tdd"
  | "command-gate"
  | "uncertainty"
  | "planning-work"
  | "verify"
  | "deviation"
  | "split"
  | "land";

/** What the chain returns: a landed ticket or a named stop. */
export type ChainOutcomeKind =
  | "landed"
  | "uncertainty"
  | "planning-work"
  | "scope-stop"
  | "gate-refusal"
  | "command-config"
  | "refused"
  | "split"
  | "escalated"
  | "failed";

export interface ChainResult {
  ok: boolean;
  outcome: ChainOutcomeKind;
  ticket: string;
  /** The last step the chain reached. */
  step: string;
  refs: ChainRefs;
  reason: string;
  /** Present on an uncertainty stop: the uncertainty file the worker left behind. */
  uncertainty_path?: string;
  /** Present on an uncertainty stop: the uncertainty file's contents, for the report channel. */
  uncertainty_contents?: string;
  /** Present once a resolution was recorded: the resolution path handed to the resumed tdd step. */
  resolution_path?: string;
  /** Present on a gate refusal: the preflight holds and how many times the gate ran. */
  holds?: PreflightHold[];
  attempts?: number;
  /** Present on a verification refusal: the verifier's findings. */
  findings?: string[];
  /** Present on a split: the sub-ticket paths the splitter created. */
  created?: string[];
  /** The command gate's last record, once the gate ran. */
  gate?: GateRecord;
  /** The missing-conventional-name warnings the command config produced. */
  gate_warnings?: string[];
  /** The command config reader's diagnostics (an integer-like name, a malformed entry). */
  gate_diagnostics?: string[];
  /** Present on the absent-config stop: the recommended commands to configure. */
  recommended_commands?: string[];
  /** Present on an escalation: the fixed question and the diagnosis behind it. */
  question?: string;
  diagnosis?: string;
  /** Present on a landed ticket: what the land step reported. */
  merged?: boolean;
  branch_deleted?: boolean;
  /** Present on a feature ticket whose deviation report ran. */
  deviation?: {
    divergences: string[];
    out_of_scope: boolean;
    api_surface_changed: boolean;
  };
}

export interface TicketChainInput {
  effort: string;
  ticket: string;
  subtype: "feature" | "bug";
  size: string | null;
  brief: ChainBrief;
  /** The size-derived budget in milliseconds. */
  budgetMs: number;
  /** Optional extra context pointers handed to the tdd step and carried into retries. */
  extraContext?: string | readonly string[];
  /** The ticket's dependency level, carried on every dispatch row. */
  level?: number | null;
  /** The escalation ladder's rung, carried on every dispatch row. */
  rung?: number | null;
}

export interface TicketChainDeps {
  cwd: string;
  events: DelegationEventBus;
  git: GitRun;
  /** The command runner seam the gate runs the declared commands through. */
  runCommand?: CommandRun;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  ownerRunId?: string;
  /** The operator stop signal: an aborted run halts at the next step boundary. */
  signal?: AbortSignal;
  /**
   * The operator's answer to an uncertainty stop. Absent when the session is
   * not live, in which case the report channel carries the file's contents and
   * the stop stands.
   */
  operatorResolution?: OperatorResolution;
  /** Called at every step boundary; the command keeps the position in memory. */
  onPosition?: (position: { step: ChainStepName; refs: ChainRefs }) => void;
}

interface TddFields {
  changed_paths: string[];
  test_files: string[];
  uncertainty_stop: boolean;
  planning_work: string;
}

interface VerifyFields {
  verdict: "pass" | "refuse";
  findings: string[];
}

interface DeviationFields {
  divergences: string[];
  out_of_scope: boolean;
  api_surface_changed: boolean;
}

interface LandFields {
  merged: boolean;
  branch_deleted: boolean;
}

type Attempt<T> = DispatchResult<T>;

type StepOutcome<T> =
  | { ok: true; nodeId: string; fields: T }
  | { ok: false; stop: ChainResult };

// ─── Small helpers ────────────────────────────────────────────────────────────

function contextList(extra: string | readonly string[] | undefined): string[] {
  if (extra === undefined) return [];
  return (typeof extra === "string" ? [extra] : [...extra]).filter((item) => item.trim() !== "");
}

/** Merge the extra pointers onto a step's pointers without dropping existing context. */
function withContext(pointers: StepPointers, extra: readonly string[]): StepPointers {
  if (extra.length === 0) return pointers;
  const existing = pointers.context;
  const merged =
    existing === undefined
      ? [...extra]
      : typeof existing === "string"
        ? [existing, ...extra]
        : [...existing, ...extra];
  return { ...pointers, context: merged };
}

/** Whether a git failure is an already-existing ref left by an interrupted run. */
function isExistingRef(error: unknown): boolean {
  return /already exists/i.test(messageOf(error));
}

/** The fixed escalation question the failure toolbelt asks when retries are spent. */
export function escalationQuestion(ticket: string): string {
  return `Two retries for ticket ${ticket} failed. Should I increase budgets further, relax constraints, or skip this ticket?`;
}

/** The planning-work stop's reason: what the worker found and the place that settles it. */
function planningWorkReason(ticket: string, detail: string): string {
  return `ticket ${ticket} needs planning work: ${detail}; open the planning phase with /skill:wayfinder`;
}

/** The scope stop's reason: what changed, where it changed, and the boundary it crossed. */
function scopeStopReason(
  fields: DeviationFields,
  ticket: string,
  branch: string | null,
  reportPath: string,
): string {
  const boundaries: string[] = [];
  if (fields.out_of_scope) boundaries.push("out-of-scope code");
  if (fields.api_surface_changed) boundaries.push("an API surface the architecture did not name");
  const detail =
    fields.divergences.length === 0
      ? "the deviation reporter named no divergence"
      : fields.divergences.join("; ");
  const where = branch === null ? `ticket ${ticket}` : `ticket ${ticket} on branch ${branch}`;
  return `${where} changed ${boundaries.join(" and ")}: ${detail} (deviation report: ${reportPath})`;
}

// ─── Split planning ───────────────────────────────────────────────────────────

interface SplitSeed {
  slug: string;
  title: string;
  size: string;
  blocked_by: string[];
  content: string;
}

/** The acceptance criteria of a ticket body, one entry per list item of the section. */
export function acceptanceCriteriaOf(body: string): string[] {
  const items: string[] = [];
  let inSection = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^#{1,6}\s+/.test(line)) {
      inSection = /^#{1,6}\s+acceptance criteria\b/i.test(line.trim());
      continue;
    }
    if (!inSection) continue;
    const match = /^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line);
    const text = match?.[1]?.trim() ?? "";
    if (text !== "") items.push(text);
  }
  return items;
}

/** The most characters a split sub-ticket title carries, marker included. */
const SPLIT_TITLE_LIMIT = 120;

/** The size of one split part: one step smaller than the ticket, never below s. */
function partSize(size: string | null): string {
  switch (size) {
    case "xl":
      return "l";
    case "l":
      return "m";
    case "m":
      return "s";
    default:
      return "s";
  }
}

/**
 * The sub-ticket seeds a non-atomic ticket splits into: one sub-ticket per
 * acceptance criterion, chained so the sub-tickets run in order. A ticket with
 * zero or one acceptance criterion is atomic and splits into nothing.
 */
export function splitSeedsFor(slug: string, size: string | null, body: string): SplitSeed[] {
  const criteria = acceptanceCriteriaOf(body);
  if (criteria.length < 2) return [];
  return criteria.map((criterion, index) => {
    const subSlug = `${slug}-${index + 1}`;
    return {
      slug: subSlug,
      title: cutTo(criterion, SPLIT_TITLE_LIMIT - ELLIPSIS.length),
      size: partSize(size),
      blocked_by: index === 0 ? [] : [`${slug}-${index}`],
      content: `## What to build\n\n${criterion}\n`,
    };
  });
}

function ticketBodyAt(root: string, effort: string, ticket: string): string {
  const dir = liveEffortDir(root, effort);
  if (dir === null) return "";
  const index = scanMemo(root)();
  const hit = index.hits.find(
    (h) => h.art.type === "ticket" && h.art.slug === ticket && isInside(dir, h.path),
  );
  return (hit?.doc?.body ?? "").trim();
}

/**
 * One preflight request: the ticket to check against a fresh scan of the tree
 * and a fresh read of the state file. The gate composes one for its first
 * attempt and composes it again on the first refusal, so a stale read is
 * repaired rather than repeated.
 */
interface PreflightRequest {
  effort: string;
  ticket: string;
  root: LoopRoot;
}

/** Read the ticket and the tree fresh and compose the gate's preflight request. */
function buildPreflightRequest(root: string, effort: string, ticket: string): PreflightRequest {
  const state = loadState(root);
  const schemaVersion =
    typeof state.rest.schema_version === "number" ? state.rest.schema_version : null;
  const index = scanMemo(root)();
  return { effort, ticket, root: loopRoot(index, schemaVersion) };
}

/** Resolve one preflight request to its holds; empty means every precondition held. */
function resolvePreflight(request: PreflightRequest): PreflightHold[] {
  return preflightHolds(request.root, request.effort, request.ticket);
}

// ─── The chain ────────────────────────────────────────────────────────────────

/**
 * Run one ticket's chain to landed or to a named stop. Never throws: a git
 * failure, a writer refusal, a malformed step, and every stop resolve to a
 * `ChainResult` the command reports.
 */
export async function runTicketChain(
  deps: TicketChainDeps,
  input: TicketChainInput,
): Promise<ChainResult> {
  const root = findRoot(deps.cwd);
  const git: LoopGit = createLoopGit(deps.git);
  const refs: ChainRefs = {};
  const brief = input.brief;
  const { effort, ticket, subtype } = input;
  const attribution = {
    ...(input.level !== undefined ? { level: input.level } : {}),
    ...(input.rung !== undefined ? { rung: input.rung } : {}),
  };
  const ticketDocRel = `docs/tasks/${effort}/tickets/${ticket}/ticket.md`;
  const deviationReportRel = `docs/tasks/${effort}/tickets/${ticket}/deviation-reports/${ticket}.md`;
  const architectureRel = `docs/tasks/${effort}/architecture.md`;
  const uncertaintyRel = uncertaintyPathOf(root, join(root, ticketDocRel));
  const uncertaintyAbs = join(root, uncertaintyRel);

  let resolutionPath: string | undefined;
  let gateRecord: GateRecord | undefined;
  let gateWarnings: string[] = [];
  let gateDiagnostics: string[] = [];

  const position = (step: ChainStepName): void => {
    deps.onPosition?.({ step, refs: { ...refs } });
  };

  const stop = (
    outcome: ChainOutcomeKind,
    step: string,
    reason: string,
    extra: Partial<ChainResult> = {},
  ): ChainResult => ({
    ok: false,
    outcome,
    ticket,
    step,
    refs: { ...refs },
    reason,
    ...(resolutionPath !== undefined ? { resolution_path: resolutionPath } : {}),
    ...(gateRecord !== undefined ? { gate: gateRecord } : {}),
    ...(gateWarnings.length > 0 ? { gate_warnings: [...gateWarnings] } : {}),
    ...(gateDiagnostics.length > 0 ? { gate_diagnostics: [...gateDiagnostics] } : {}),
    ...extra,
  });

  // ── 1. The branch step ────────────────────────────────────────────────────
  try {
    if (brief.ticketBranch !== null) {
      if (brief.effortBranch === null) {
        return stop(
          "failed",
          "branch",
          "the git profile names a ticket branch without an effort branch to create it off",
        );
      }
      try {
        await git.createBranch(brief.ticketBranch, brief.effortBranch);
      } catch (error) {
        // A resumed ticket's branch already exists: check the existing branch
        // out instead of re-creating it. Any other git failure still stops.
        if (!isExistingRef(error)) throw error;
      }
      await git.checkout(brief.ticketBranch);
    }
    try {
      await git.createTag("started", ticket);
    } catch (error) {
      // A resumed ticket's start tag already exists: accept it as is.
      if (!isExistingRef(error)) throw error;
    }
  } catch (error) {
    return stop("failed", "branch", messageOf(error));
  }
  position("branch");

  // ── 2. The mechanical preconditions gate: build the preflight request, and
  //      rebuild it once on the first refusal ────────────────────────────────
  let request = buildPreflightRequest(root, effort, ticket);
  let holds = resolvePreflight(request);
  let attempts = 1;
  if (holds.length > 0) {
    // Re-read the ticket and the tree and compose the request again, so a
    // stale read is repaired rather than repeated.
    request = buildPreflightRequest(root, effort, ticket);
    holds = resolvePreflight(request);
    attempts = 2;
  }
  if (holds.length > 0) {
    position("gate");
    return stop("gate-refusal", "gate", holds.join(", "), { holds, attempts });
  }
  position("gate");

  // ── 3. The state pointer names the ticket before the chain runs ───────────
  try {
    await ticketTools().tw_state_set.execute(
      { field: "task", value: ticket },
      { directory: root },
    );
  } catch (error) {
    return stop("failed", "state", `state pointer refused: ${messageOf(error)}`);
  }
  position("state");

  const basePointers: StepPointers = {
    ticket_doc: ticketDocRel,
    ...(existsSync(join(root, architectureRel)) ? { architecture: architectureRel } : {}),
    ...(brief.ticketBranch !== null ? { branch: brief.ticketBranch } : {}),
  };
  const initialContext = contextList(input.extraContext);

  /**
   * The failure toolbelt after one failed step: diagnose from the step's
   * output and the partial diff, split a non-atomic ticket through the named
   * splitter, otherwise retry once with the timeout raised by 50 percent and
   * the failed output as context, then escalate with the fixed question.
   */
  const recover = async <T>(
    stepName: ChainStepName,
    first: Extract<Attempt<T>, { ok: false }>,
    compose: (extra: readonly string[]) => StepRequest,
    fieldsSchema: JsonSchema,
    timeoutMs: number,
    baseContext: readonly string[] = initialContext,
  ): Promise<StepOutcome<T>> => {
    let diff = "";
    try {
      diff = (await git.diff()).trim();
    } catch {
      // A diff that cannot be read never hides the failure it was diagnosing.
    }
    const diagnosis =
      `step ${first.nodeId} failed (${first.reason}): ${first.detail}` +
      (diff === "" ? "" : `; partial diff: ${diff}`);

    // A stated stop is the worker's answer, never a failure to retry.
    if (first.reason === "blocked" || first.reason === "cancelled") {
      return { ok: false, stop: stop("refused", stepName, first.detail) };
    }

    // Split a non-atomic ticket through the named splitter.
    const seeds = splitSeedsFor(ticket, input.size, ticketBodyAt(root, effort, ticket));
    if (seeds.length >= 2) {
      try {
        const out = await ticketTools().tw_split_ticket.execute(
          { selector: ticket, subtickets: seeds },
          { directory: root },
        );
        const details = typeof out === "string" ? {} : (out.details as Record<string, unknown>);
        const created = Array.isArray(details.created) ? (details.created as string[]) : [];
        position("split");
        return {
          ok: false,
          stop: stop("split", stepName, `ticket ${ticket} split into ${created.join(", ")}`, {
            created,
            diagnosis,
          }),
        };
      } catch (error) {
        return {
          ok: false,
          stop: stop("failed", stepName, `ticket split refused: ${messageOf(error)}`, { diagnosis }),
        };
      }
    }

    // Retry once with the timeout raised by 50 percent and the failed output pointer.
    const retryTimeoutMs = Math.round(timeoutMs * RETRY_TIMEOUT_FACTOR);
    const retryContext = [...baseContext, `failed step ${first.nodeId}: ${first.detail}`];
    const second = await dispatchStep<T>(deps, compose(retryContext), fieldsSchema, retryTimeoutMs);
    if (second.ok) return second;
    if (second.reason === "blocked" || second.reason === "cancelled") {
      return { ok: false, stop: stop("refused", stepName, second.detail) };
    }
    const question = escalationQuestion(ticket);
    return {
      ok: false,
      stop: stop("escalated", stepName, question, {
        question,
        diagnosis: `${diagnosis}; retry step ${second.nodeId} failed (${second.reason}): ${second.detail}`,
      }),
    };
  };

  const runStep = async <T>(
    stepName: ChainStepName,
    compose: (extra: readonly string[]) => StepRequest,
    fieldsSchema: JsonSchema,
    timeoutMs: number,
  ): Promise<StepOutcome<T>> => {
    const first = await dispatchStep<T>(deps, compose(initialContext), fieldsSchema, timeoutMs);
    if (first.ok) return first;
    return await recover<T>(stepName, first, compose, fieldsSchema, timeoutMs);
  };

  type UncertaintyAnswer =
    | { ok: true; resolutionPath: string }
    | { ok: false; stop: ChainResult };

  /**
   * One uncertainty stop: read the file the worker left, put its contents to the
   * operator through the resolution seam when the session is live (or leave
   * them for the report channel when it is not), and stop when nothing came
   * back. Nothing is written until a resolution is given; on a resolution, the
   * named writer records it and returns the path the resumed tdd step reads.
   */
  const uncertaintyStop = async (): Promise<UncertaintyAnswer> => {
    const hasFile = existsSync(uncertaintyAbs);
    const contents = hasFile ? readFileSync(uncertaintyAbs, "utf-8") : "";
    const fields = {
      uncertainty_path: uncertaintyRel,
      ...(hasFile ? { uncertainty_contents: contents } : {}),
    };
    const decline = (why: string): UncertaintyAnswer => {
      position("uncertainty");
      return { ok: false, stop: stop("uncertainty", "tdd", `${uncertaintyRel}; ${why}`, fields) };
    };
    if (!hasFile) {
      return decline(
        "the tdd worker reported uncertainty without leaving the file, so there was nothing to put to the operator",
      );
    }
    if (deps.operatorResolution === undefined) {
      return decline(
        "the session is not live, so the file's contents are reported here instead of put to the operator and the chain stopped without resuming",
      );
    }
    let answer: string | null | undefined;
    try {
      answer = await deps.operatorResolution({ effort, ticket, path: uncertaintyRel, contents });
    } catch (error) {
      return decline(`asking the operator failed: ${messageOf(error)}`);
    }
    const resolution = typeof answer === "string" ? answer.trim() : "";
    if (resolution === "") {
      return decline(
        "the operator declined to resolve it, so no resolution was recorded and the chain stopped without resuming",
      );
    }
    let recorded: string;
    try {
      const written = await ticketTools().tw_resolve_uncertainty.execute(
        { selector: ticket, resolution },
        { directory: root },
      );
      recorded = typeof written === "string" ? written.trim() : "";
    } catch (error) {
      position("uncertainty");
      return {
        ok: false,
        stop: stop("failed", "uncertainty", `uncertainty resolution refused: ${messageOf(error)}`, fields),
      };
    }
    if (recorded === "") {
      position("uncertainty");
      return {
        ok: false,
        stop: stop("failed", "uncertainty", "uncertainty resolution returned no path", fields),
      };
    }
    resolutionPath = recorded;
    return { ok: true, resolutionPath: recorded };
  };

  // ── 4. The tdd step and the mechanical command gate, under one mutable
  //      remaining wall-clock budget. An uncertainty stop asks the operator,
  //      records the resolution through the named writer, and re-dispatches
  //      the tdd worker with the resolution path as extra context. After the
  //      implementation the declared commands run in config order; a failing
  //      command passes back to implementation with the failure brief and the
  //      remaining budget, repeatedly, until the gate passes or the budget is
  //      spent (the one thing that escalates from the gate). ──
  let remainingMs = input.budgetMs;
  let tddContext: string[] = [...initialContext];
  let gateFailureBrief: string | undefined;
  const config = readCommandConfig(root, deps.settingsDeps ?? {});
  gateWarnings = [...config.warnings];
  gateDiagnostics = [...config.diagnostics];
  const uncertaintyNow = (fields: TddFields | null): boolean =>
    existsSync(uncertaintyAbs) || fields?.uncertainty_stop === true;
  const planningNow = (fields: TddFields | null): string => (fields?.planning_work ?? "").trim();
  const planningStop = (detail: string): ChainResult => {
    position("planning-work");
    return stop("planning-work", "tdd", planningWorkReason(ticket, detail));
  };
  const commandGateQuestion = (): string =>
    `The command gate for ticket ${ticket} spent the ticket's wall-clock budget before the checks passed. ` +
    "How should the ticket proceed?";
  const gateWarningsList = (): string[] => [...gateWarnings, ...gateDiagnostics];

  for (;;) {
    let tdd: StepOutcome<TddFields> | null = null;
    while (tdd === null) {
      const attemptBudget = remainingMs;
      const gatePointer =
        gateFailureBrief ??
        (gateWarningsList().length > 0
          ? gateWarningsList()
              .map((warning) => `warning: ${warning}`)
              .join("; ")
          : undefined);
      const composeTdd = (extra: readonly string[]): StepRequest =>
        tddRequest({
          effort,
          ticket,
          ...attribution,
          pointers: withContext(
            {
              ...basePointers,
              budget: attemptBudget,
              ...(gatePointer !== undefined ? { gate: gatePointer } : {}),
            },
            extra,
          ),
        });
      const dispatchStarted = Date.now();
      const first = await dispatchStep<TddFields>(
        deps,
        composeTdd(tddContext),
        TDD_FIELDS_SCHEMA,
        attemptBudget,
      );
      remainingMs = Math.max(0, remainingMs - (Date.now() - dispatchStarted));
      if (first.ok) {
        const planning = planningNow(first.fields);
        if (planning !== "") return planningStop(planning);
      }
      if (uncertaintyNow(first.ok ? first.fields : null)) {
        const asked = await uncertaintyStop();
        if (!asked.ok) return asked.stop;
        tddContext = [...tddContext, asked.resolutionPath];
        continue;
      }
      let recovered: StepOutcome<TddFields>;
      if (first.ok) {
        recovered = first;
      } else {
        const recoverStarted = Date.now();
        recovered = await recover<TddFields>(
          "tdd",
          first,
          composeTdd,
          TDD_FIELDS_SCHEMA,
          attemptBudget,
          tddContext,
        );
        remainingMs = Math.max(0, remainingMs - (Date.now() - recoverStarted));
      }
      if (!recovered.ok) return recovered.stop;
      const planning = planningNow(recovered.fields);
      if (planning !== "") return planningStop(planning);
      if (uncertaintyNow(recovered.fields)) {
        const asked = await uncertaintyStop();
        if (!asked.ok) return asked.stop;
        tddContext = [...tddContext, asked.resolutionPath];
        continue;
      }
      tdd = recovered;
    }
    refs.tdd = tdd.nodeId;
    position("tdd");

    // The command gate: declared commands in config order, then either verify
    // or another implementation pass inside the remaining budget.
    if (config.entries.length === 0) {
      position("command-gate");
      return stop("command-config", "command-gate", absentCommandConfigReason(), {
        recommended_commands: recommendedCommands().map(({ name, command }) => `${name}: ${command}`),
      });
    }
    if (deps.runCommand === undefined) {
      position("command-gate");
      return stop(
        "failed",
        "command-gate",
        "the command gate has no command runner seam to run the declared commands through",
      );
    }
    if (remainingMs <= 0) {
      position("command-gate");
      const question = commandGateQuestion();
      return stop("escalated", "command-gate", question, {
        question,
        diagnosis: "the ticket's wall-clock budget was spent before the command gate ran",
      });
    }
    const gate = await runCommandGate({
      effort,
      ticket,
      config,
      run: deps.runCommand,
      remainingMs,
    });
    remainingMs = gate.remainingMs;
    gateRecord = gate.record;
    position("command-gate");
    if (gate.ok) break;
    if (remainingMs <= 0) {
      const question = commandGateQuestion();
      return stop("escalated", "command-gate", question, {
        question,
        diagnosis: `command gate: ${gateBrief(gate.record, gateWarningsList())}`,
      });
    }
    gateFailureBrief = gateBrief(gate.record, gateWarningsList());
  }

  // ── 5. Verification (every ticket), verdict-gated fail-closed ─────────────
  const composeVerify = (extra: readonly string[]): StepRequest =>
    verifyRequest({ effort, ticket, ...attribution, pointers: withContext(basePointers, extra) });
  let verified: StepOutcome<VerifyFields> | null = null;
  let lastVerify: Extract<Attempt<VerifyFields>, { ok: false }> | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await dispatchStep<VerifyFields>(
      deps,
      composeVerify(initialContext),
      VERIFY_FIELDS_SCHEMA,
      input.budgetMs,
    );
    if (result.ok) {
      if (result.fields.verdict === "pass") {
        verified = result;
        break;
      }
      // A stated refusal is never retried.
      position("verify");
      return stop("refused", "verify", "verification refused", {
        findings: result.fields.findings,
      });
    }
    lastVerify = result;
    if (result.reason === "blocked" || result.reason === "cancelled") {
      position("verify");
      return stop("refused", "verify", result.detail);
    }
    // A missing verdict marker gets one retry; the loop runs at most twice.
  }
  if (verified === null) {
    position("verify");
    return stop(
      "failed",
      "verify",
      `verification returned no verdict: ${lastVerify?.detail ?? "missing verdict"}`,
    );
  }
  refs.verify = verified.nodeId;
  position("verify");

  // ── 6. The feature-only deviation report ──────────────────────────────────
  let deviation: ChainResult["deviation"];
  if (subtype === "feature") {
    const deviationStep = await runStep<DeviationFields>(
      "deviation",
      (extra) =>
        deviationRequest({
          effort,
          ticket,
          ...attribution,
          pointers: withContext(
            {
              ...basePointers,
              ...(brief.effortBranch !== null ? { base: brief.effortBranch } : {}),
            },
            extra,
          ),
        }),
      DEVIATION_FIELDS_SCHEMA,
      input.budgetMs,
    );
    if (!deviationStep.ok) return deviationStep.stop;
    refs.deviation = deviationStep.nodeId;
    deviation = {
      divergences: deviationStep.fields.divergences,
      out_of_scope: deviationStep.fields.out_of_scope,
      api_surface_changed: deviationStep.fields.api_surface_changed,
    };
    position("deviation");
    if (deviationStep.fields.out_of_scope || deviationStep.fields.api_surface_changed) {
      return stop(
        "scope-stop",
        "deviation",
        scopeStopReason(deviationStep.fields, ticket, brief.ticketBranch, deviationReportRel),
        { deviation },
      );
    }
  }

  // ── 7. The land step merges the ticket branch and deletes it ──────────────
  const landStep = await runStep<LandFields>(
    "land",
    (extra) =>
      landRequest({
        effort,
        ticket,
        ...attribution,
        pointers: withContext(
          {
            ...basePointers,
            ...(brief.effortBranch !== null ? { effort_branch: brief.effortBranch } : {}),
            ...(brief.mergeFlag !== null ? { merge_flag: brief.mergeFlag } : {}),
          },
          extra,
        ),
      }),
    LAND_FIELDS_SCHEMA,
    input.budgetMs,
  );
  if (!landStep.ok) return landStep.stop;

  const branchRequired = brief.ticketBranch !== null && brief.effortBranch !== null;
  if (
    branchRequired &&
    !(landStep.fields.merged === true && landStep.fields.branch_deleted === true)
  ) {
    position("land");
    return stop(
      "failed",
      "land",
      `the land step did not land the ticket: merged=${String(landStep.fields.merged)}, ` +
        `branch_deleted=${String(landStep.fields.branch_deleted)}`,
    );
  }
  refs.land = landStep.nodeId;
  position("land");

  return {
    ok: true,
    outcome: "landed",
    ticket,
    step: "land",
    refs: { ...refs },
    reason: "",
    ...(resolutionPath !== undefined ? { resolution_path: resolutionPath } : {}),
    ...(deviation !== undefined ? { deviation } : {}),
    ...(gateRecord !== undefined ? { gate: gateRecord } : {}),
    ...(gateWarnings.length > 0 ? { gate_warnings: [...gateWarnings] } : {}),
    ...(gateDiagnostics.length > 0 ? { gate_diagnostics: [...gateDiagnostics] } : {}),
    merged: landStep.fields.merged === true,
    branch_deleted: landStep.fields.branch_deleted === true,
  };
}
