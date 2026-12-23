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
 * extra context), and the escalation ladder.
 *
 * The escalation ladder replaces the failure toolbelt's retry and automatic
 * split. Rung 1 runs on the size-derived wall-clock budget, rung 2 at the
 * configured 1.5 multiplier, and rung 3 dispatches the diagnostic agent, whose
 * three outcomes are redeploy (one more run at a clamped 100 to 150 percent of
 * the original budget, escalating automatically on failure), escalate, or
 * split (carried out by the separate split agent). A failed implementation,
 * deviation or landing step, an exhausted budget, an infeasible or unjustified
 * spirit contradiction, a refresh or landing conflict, and a verifier refusal
 * whose recovery allowance or remaining budget is spent climb; a blocked or
 * cancelled verification does not. A deviation naming a divergence is recorded
 * in the ledger and the loop continues, while a clean report lands without a
 * ledger row; a spirit contradiction with a feasible in-scope fix is recorded
 * and sent back
 * to the implementation worker with guidance through the same recovery
 * allowance. A verifier refusal feeds its findings back to the implementation
 * worker while the rung's shared recovery allowance (two actions per rung
 * attempt) and remaining wall-clock budget last, repeating implementation,
 * command gate, and verification. The deviation step runs for feature and bug
 * tickets alike, and each attempt writes its start and end journal `rung`
 * rows.
 *
 * Every implementation cycle starts by checking the ticket branch out, so a
 * failed landing or a landing conflict repair that left the effort branch checked
 * out is recovered before the worker runs again. Before verification
 * and before landing, a stale ticket branch is rebased onto the current local
 * effort branch; a current branch is a no-op and nothing is ever fetched from
 * origin. A refresh or landing conflict dispatches the bounded repairer on the
 * conflicted paths through the shared recovery allowance: the accepted paths
 * are committed, an in-progress rebase is continued, a further conflict the
 * continue reports goes back through the repairer, the gate and verification
 * run again when source changed, and landing is retried. A landing-conflict
 * repair commits the whole staged squash under the semantic
 * `ticket(<slug>): <title>` subject and records every committed path in its
 * repair row, so the effort branch keeps a ticket commit for the repaired
 * landing; mechanical gate, refresh, and post-landing repairs keep their
 * `fix(repair)` subject. A verifier refusal on the repaired, already-committed
 * landing is fed back to the repairer against the effort-branch content while
 * the shared allowance and rung budget last, then climbs with the findings;
 * the implementation worker is never dispatched again for a diff that already
 * landed. A conflict repair that exhausts the allowance or is unrepairable
 * aborts cleanly and climbs with its failure detail. The land worker
 * squash-lands the ticket diff as one semantic commit on the effort branch and
 * deletes the ticket branch only on success; a landing retry that finds the
 * ticket diff already applied treats it as merged. The final landing of the
 * effort branch into the trunk keeps the profile's merge mode and merge flag.
 *
 * A hand-back at rung 3 ends that rung `escalated`, which advances a resumed
 * run to rung 4: re-running /effort-loop takes the hand-back's redeploy option
 * for one more dispatched attempt at the clamped 100 percent base budget (a
 * diagnostic `redeploy` carries its own `nextBudgetMs` instead). A failed rung
 * 4 ends `failed` and advances to rung 5, where the ladder-ended path escalates
 * to the operator with no dispatch and no new row, so a failed redeploy ends at
 * the operator rather than looping. Clearing the ticket's rung rows from the
 * journal returns it to rung 1.
 *
 * The chain never implements and never authors worker prose: every child task
 * is composed from identity and pointers through `src/loop/steps.ts`.
 */

import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

import type { GitRun } from "../core/git-profile.js";
import {
  LADDER_SETTINGS_DEFAULTS,
  readLoopSettings,
  type LadderSettings,
  type ReadGateConfigDeps,
} from "../core/repo-gate.js";
import { messageOf } from "../core/err.js";
import { oneLine } from "../core/shape.js";
import {
  loopRoot,
  preflightHolds,
  type LoopRoot,
  type PreflightHold,
} from "../core/loop-state.js";
import {
  STATE_POINTER_REL,
  TASK_ROOT_REL,
  findRoot,
  loadState,
  readArtifactTitle,
  scanMemo,
  uncertaintyPathOf,
} from "../tools/support.js";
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
  DIAGNOSTIC_RUNG,
  REDEPLOY_RUNG,
  escalationSummary,
  ladderAttempts,
  ladderHistoryText,
  lastFailureOf,
  redeployBudgetMs,
  rungBudgetMs,
  ticketRungRows,
  writeRungEnd,
  writeRungStart,
  type EscalationSummary,
} from "./ladder.js";
import type { LoopProgress } from "./progress.js";
import { createRecoveryAllowance } from "./recovery.js";
import {
  appendDeviationRow,
  cleanDeviationJudgment,
  deviationAction,
  deviationBrief,
  type DeviationCategory,
  type DeviationDisposition,
  type DeviationJudgment,
} from "./deviations.js";
import {
  appendRepairRow,
  type RepairOutcome,
  type RepairResult,
  type RepairTrigger,
} from "./repair.js";
import {
  DEVIATION_FIELDS_SCHEMA,
  DIAGNOSTIC_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  REPAIR_FIELDS_SCHEMA,
  SPLIT_FIELDS_SCHEMA,
  TDD_FIELDS_SCHEMA,
  VERIFY_FIELDS_SCHEMA,
  deviationRequest,
  diagnosticRequest,
  landRequest,
  repairRequest,
  splitRequest,
  tddRequest,
  verifyRequest,
  type StepPointers,
  type StepRequest,
} from "./steps.js";

// ─── Budgets ──────────────────────────────────────────────────────────────────

/** The per-ticket budget in minutes by size; an absent or unknown size is m. */
export const TICKET_BUDGET_MINUTES = LADDER_SETTINGS_DEFAULTS.sizeMinutes;

/** The size-derived budget in milliseconds, honoring the ladder settings when passed. */
export function ticketBudgetMs(
  size: string | null | undefined,
  settings: LadderSettings = LADDER_SETTINGS_DEFAULTS,
): number {
  const key = typeof size === "string" ? size.trim() : "";
  const minutes =
    (settings.sizeMinutes as Record<string, number>)[key] ??
    settings.sizeMinutes.m;
  return Math.round(minutes * 60 * 1000);
}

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
  repair?: string;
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
  | "repair"
  | "diagnostic"
  | "deviation"
  | "split"
  | "land";

/** What the chain returns: a landed ticket or a named stop. */
export type ChainOutcomeKind =
  | "landed"
  | "uncertainty"
  | "planning-work"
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
  /** Present on an escalation: the question and the diagnosis behind it. */
  question?: string;
  diagnosis?: string;
  /** Present on an escalation: the attempt history, last failure output, proposal and menu. */
  escalation?: EscalationSummary;
  /** Present on a landed ticket: what the land step reported. */
  merged?: boolean;
  branch_deleted?: boolean;
  /** Present once the ticket's deviation report ran: its flags and feasibility judgment. */
  deviation?: {
    divergences: string[];
    out_of_scope: boolean;
    api_surface_changed: boolean;
    categories: DeviationCategory[];
    spirit_divergence: boolean;
    fix_feasible: boolean;
    feasibility_reason: string;
    send_back: string;
    disposition?: DeviationDisposition;
  };
}

export interface TicketChainInput {
  effort: string;
  ticket: string;
  subtype: "feature" | "bug";
  size: string | null;
  brief: ChainBrief;
  /** The size-derived rung 1 budget in milliseconds. */
  budgetMs: number;
  /** Optional extra context pointers handed to the tdd step and carried into retries. */
  extraContext?: string | readonly string[];
  /** The ticket's dependency level, carried on every dispatch row. */
  level?: number | null;
  /** The escalation ladder's starting rung, carried on every dispatch row. */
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
  /** The progress sink; absent emits nothing. */
  progress?: LoopProgress;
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
  spirit_divergence?: boolean;
  fix_feasible?: boolean;
  feasibility_reason?: string;
  send_back?: string;
}

interface DeviationFields extends DeviationJudgment {
  divergences: string[];
  out_of_scope: boolean;
  api_surface_changed: boolean;
  categories: DeviationCategory[];
}

interface LandFields {
  merged: boolean;
  branch_deleted: boolean;
  conflict_paths: string[];
}

type DiagnosticFields =
  | { outcome: "redeploy"; budget_percent: number; proposal: string }
  | { outcome: "escalate"; proposal: string }
  | { outcome: "split"; proposal: string };

interface SplitFields {
  sub_tickets: Array<{
    slug: string;
    title: string;
    size: "s" | "m" | "l" | "xl";
    blocked_by: string[];
    content: string;
  }>;
}

type Attempt<T> = DispatchResult<T>;

type StepOutcome<T> =
  { ok: true; nodeId: string; fields: T } | { ok: false; stop: ChainResult };

interface ClimbFailure {
  step: string;
  reason: string;
  detail: string;
  gate?: GateRecord;
}

type ChainAttemptResult =
  | { kind: "landed"; result: ChainResult }
  | { kind: "stop"; result: ChainResult }
  | { kind: "climb"; failure: ClimbFailure };

// ─── Small helpers ────────────────────────────────────────────────────────────

function contextList(extra: string | readonly string[] | undefined): string[] {
  if (extra === undefined) return [];
  return (typeof extra === "string" ? [extra] : [...extra]).filter(
    (item) => item.trim() !== "",
  );
}

/** Merge the extra pointers onto a step's pointers without dropping existing context. */
function withContext(
  pointers: StepPointers,
  extra: readonly string[],
): StepPointers {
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

/** The final hand-back question an escalation stop names. */
export function escalationQuestion(ticket: string): string {
  return (
    `ticket ${ticket} exhausted the escalation ladder: choose redeploy, split, ` +
    "or return to planning as a new planning task"
  );
}

/** The planning-work stop's reason: what the worker found and the place that settles it. */
function planningWorkReason(ticket: string, detail: string): string {
  return `ticket ${ticket} needs planning work: ${detail}; open the planning phase with /wayfinder`;
}

/** Normalize one repository-relative path, or null when it escapes the repository. */
function normalizedRepoPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let path = value.trim().replaceAll("\\", "/");
  while (path.startsWith("./")) path = path.slice(2);
  if (path === "" || path.startsWith("/") || /^[A-Za-z]:\//.test(path))
    return null;
  if (path.split("/").includes("..")) return null;
  const normalized = posix.normalize(path);
  if (normalized === "." || normalized === ".." || normalized.startsWith("../"))
    return null;
  return normalized;
}

/** Whether a path sits under the task tree the repairer must never write. */
function isTaskTreePath(path: string): boolean {
  return path === TASK_ROOT_REL || path.startsWith(`${TASK_ROOT_REL}/`);
}

function normalizeStartRung(rung: number | null | undefined): number {
  if (typeof rung !== "number" || !Number.isFinite(rung)) return 1;
  const whole = Math.trunc(rung);
  return whole < 1 ? 1 : whole;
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
function buildPreflightRequest(
  root: string,
  effort: string,
  ticket: string,
): PreflightRequest {
  const state = loadState(root);
  const schemaVersion =
    typeof state.rest.schema_version === "number"
      ? state.rest.schema_version
      : null;
  const index = scanMemo(root)();
  return { effort, ticket, root: loopRoot(index, schemaVersion) };
}

/** Resolve one preflight request to its holds; empty means every precondition held. */
function resolvePreflight(request: PreflightRequest): PreflightHold[] {
  return preflightHolds(request.root, request.effort, request.ticket);
}

/** The last rung's end row for one ticket, used when a resumed run starts past rung 2. */
function lastDiagnosticEndRow(
  effort: string,
  ticket: string,
  root: string,
): Record<string, unknown> | undefined {
  const rows = ticketRungRows(effort, ticket, root);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.rung !== DIAGNOSTIC_RUNG || row.event !== "end") continue;
    return row as unknown as Record<string, unknown>;
  }
  return undefined;
}

/** The sub-ticket bodies a split agent returns, trimmed for the splitter. */
function splitSeedsOf(fields: SplitFields): Array<{
  slug: string;
  title: string;
  size: string;
  blocked_by: string[];
  content: string;
}> {
  return fields.sub_tickets.map((sub) => ({
    slug: sub.slug,
    title: sub.title,
    size: sub.size,
    blocked_by: [...sub.blocked_by],
    content: sub.content,
  }));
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
  const { effort, ticket } = input;
  const ladderSettings: LadderSettings = readLoopSettings(
    root,
    deps.settingsDeps ?? {},
  ).ladder;
  const originalBudgetMs = input.budgetMs;
  const ticketDocRel = `docs/tasks/${effort}/tickets/${ticket}/ticket.md`;
  const ticketTitle = readArtifactTitle(join(root, ticketDocRel)) ?? ticket;
  const deviationReportRel = `docs/tasks/${effort}/tickets/${ticket}/deviation-reports/${ticket}.md`;
  const architectureRel = `docs/tasks/${effort}/architecture.md`;
  const uncertaintyRel = uncertaintyPathOf(root, join(root, ticketDocRel));
  const uncertaintyAbs = join(root, uncertaintyRel);

  let resolutionPath: string | undefined;
  // Deviation send-back guidance stays in the implementation worker's context
  // for the rest of the chain, across implementation cycles and rung climbs.
  const sendBackContext: string[] = [];
  let gateRecord: GateRecord | undefined;
  let gateWarnings: string[] = [];
  let gateDiagnostics: string[] = [];
  const config = readCommandConfig(root, deps.settingsDeps ?? {});

  const attributionFor = (
    rung: number,
  ): { level?: number | null; rung?: number | null } => ({
    ...(input.level !== undefined ? { level: input.level } : {}),
    rung,
  });

  let lastStep: ChainStepName | null = null;
  const position = (step: ChainStepName): void => {
    deps.onPosition?.({ step, refs: { ...refs } });
    if (step !== lastStep) {
      lastStep = step;
      deps.progress?.({ kind: "step", effort, ticket, step });
    }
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
    ...(resolutionPath !== undefined
      ? { resolution_path: resolutionPath }
      : {}),
    ...(gateRecord !== undefined ? { gate: gateRecord } : {}),
    ...(gateWarnings.length > 0 ? { gate_warnings: [...gateWarnings] } : {}),
    ...(gateDiagnostics.length > 0
      ? { gate_diagnostics: [...gateDiagnostics] }
      : {}),
    ...extra,
  });

  // A repository with no runnable commands stops before the chain creates a
  // branch or pays an implementation dispatch: there is nothing for the gate
  // to run, so tell the operator which commands to configure.
  if (config.entries.length === 0) {
    gateWarnings = [...config.warnings];
    gateDiagnostics = [...config.diagnostics];
    position("command-gate");
    return stop("command-config", "command-gate", absentCommandConfigReason(), {
      recommended_commands: recommendedCommands().map(
        ({ name, command }) => `${name}: ${command}`,
      ),
    });
  }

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
    return stop(
      "failed",
      "state",
      `state pointer refused: ${messageOf(error)}`,
    );
  }
  position("state");

  // The task-layer base pointers are rebuilt at every dispatch so the
  // `deviations` brief reads the ledger as it stands at that moment: a deviation
  // recorded mid-chain or by an earlier ticket reaches every later dispatch.
  const basePointers = (): StepPointers => ({
    ticket_doc: ticketDocRel,
    ...(existsSync(join(root, architectureRel))
      ? { architecture: architectureRel }
      : {}),
    ...(brief.ticketBranch !== null ? { branch: brief.ticketBranch } : {}),
    deviations: deviationBrief(effort, root),
  });
  const initialContext = contextList(input.extraContext);
  gateWarnings = [...config.warnings];
  gateDiagnostics = [...config.diagnostics];
  const gateWarningsList = (): string[] => [
    ...gateWarnings,
    ...gateDiagnostics,
  ];

  const planningStop = (detail: string): ChainResult => {
    position("planning-work");
    return stop("planning-work", "tdd", planningWorkReason(ticket, detail));
  };

  type UncertaintyAnswer =
    { ok: true; resolutionPath: string } | { ok: false; stop: ChainResult };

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
      return {
        ok: false,
        stop: stop("uncertainty", "tdd", `${uncertaintyRel}; ${why}`, fields),
      };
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
      answer = await deps.operatorResolution({
        effort,
        ticket,
        path: uncertaintyRel,
        contents,
      });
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
        stop: stop(
          "failed",
          "uncertainty",
          `uncertainty resolution refused: ${messageOf(error)}`,
          fields,
        ),
      };
    }
    if (recorded === "") {
      position("uncertainty");
      return {
        ok: false,
        stop: stop(
          "failed",
          "uncertainty",
          "uncertainty resolution returned no path",
          fields,
        ),
      };
    }
    resolutionPath = recorded;
    return { ok: true, resolutionPath: recorded };
  };

  /**
   * Run one rung's attempt: the tdd worker and command gate under one mutable
   * remaining budget, then verify, the deviation report, and the land step. A
   * failed tdd, deviation or land dispatch, an exhausted budget, an infeasible
   * or unjustified spirit contradiction, and a verifier refusal whose recovery
   * allowance or remaining budget is spent come back as a climb; a blocked or
   * cancelled verification, an uncertainty stop, planning work and a preflight
   * or config stop are named stops that do not climb. A deviation naming a
   * divergence is recorded and the chain continues, while a clean report writes
   * no ledger row; a feasible spirit contradiction is recorded and sent back to
   * the implementation worker with guidance through the same recovery allowance.
   */
  const runAttempt = async (
    rung: number,
    attemptBudgetMs: number,
  ): Promise<ChainAttemptResult> => {
    for (const key of Object.keys(refs) as Array<keyof ChainRefs>)
      delete refs[key];
    gateRecord = undefined;
    let remainingMs = Math.max(0, attemptBudgetMs);
    // A recorded uncertainty resolution and any deviation send-back guidance
    // stay in the worker's context on every later attempt, including the
    // attempts of a rung the ladder climbs to.
    let tddContext: string[] = [
      ...initialContext,
      ...(resolutionPath !== undefined ? [resolutionPath] : []),
      ...sendBackContext,
    ];
    const attribution = attributionFor(rung);

    const climb = (
      step: string,
      reason: string,
      detail: string,
      gate?: GateRecord,
    ): ChainAttemptResult => {
      // A climb carries the gate record the attempt left, so a failing gate's
      // record survives a later implementation failure and reaches the
      // diagnostic evidence and the escalated result.
      const carried = gate ?? gateRecord;
      return {
        kind: "climb",
        failure: {
          step,
          reason,
          detail,
          ...(carried !== undefined ? { gate: carried } : {}),
        },
      };
    };

    const spendSince = (startedAt: number): void => {
      remainingMs = Math.max(
        0,
        remainingMs - Math.max(0, Date.now() - startedAt),
      );
    };

    const refusedDispatch = (
      step: ChainStepName,
      first: Extract<Attempt<unknown>, { ok: false }>,
    ) =>
      ({
        kind: "stop",
        result: stop("refused", step, first.detail),
      }) as ChainAttemptResult;

    const uncertaintyNow = (fields: TddFields | null): boolean =>
      existsSync(uncertaintyAbs) || fields?.uncertainty_stop === true;
    const planningNow = (fields: TddFields | null): string =>
      (fields?.planning_work ?? "").trim();

    const allowance = createRecoveryAllowance();
    // A refusal's findings are kept for the rest of the attempt so the climbs
    // that call `withVerifierFindings` carry them (the gate climbs, the verify
    // climb for a spent wall-clock budget, and every repair-gateway climb),
    // while the `findings` pointer handed to the next implementation dispatch
    // holds only a refusal no green verification has answered yet.
    let verifierFindings: string[] | undefined;
    let pendingFindings: string[] | undefined;
    const recordRefusal = (findings: readonly string[]): void => {
      verifierFindings = [...findings];
      pendingFindings = [...findings];
    };
    // A climb after a refusal suffixes the findings onto its detail so the
    // diagnostic rung still sees what the verifier said.
    const withVerifierFindings = (detail: string): string =>
      verifierFindings === undefined || verifierFindings.length === 0
        ? detail
        : `${detail}; verifier findings: ${verifierFindings.join("; ")}`;
    const refusalDetail = (
      findings: readonly string[],
      exhaustion: string,
    ): string => {
      const listed =
        findings.length === 0
          ? "the verifier named no findings"
          : findings.join("; ");
      return `verification refused: ${listed} (${exhaustion})`;
    };

    const judgmentFrom = (fields: {
      spirit_divergence?: boolean;
      fix_feasible?: boolean;
      feasibility_reason?: string;
      send_back?: string;
    }): DeviationJudgment => ({
      spirit_divergence: fields.spirit_divergence === true,
      fix_feasible: fields.fix_feasible === true,
      feasibility_reason:
        typeof fields.feasibility_reason === "string"
          ? fields.feasibility_reason
          : "",
      send_back: typeof fields.send_back === "string" ? fields.send_back : "",
    });
    const sendBackGuidance = (
      judgment: DeviationJudgment,
      divergences: readonly string[],
    ): string => {
      const advice =
        oneLine(judgment.send_back) || oneLine(judgment.feasibility_reason);
      const items = divergences
        .map((item) => oneLine(item))
        .filter((item) => item !== "");
      return items.length === 0
        ? `deviation send-back: ${advice}`
        : `deviation send-back: ${advice}: ${items.join("; ")}`;
    };
    const deviationDetail = (
      judgment: DeviationJudgment,
      divergences: readonly string[],
      why?: string,
    ): string => {
      const items = divergences
        .map((item) => oneLine(item))
        .filter((item) => item !== "");
      const divergenceText =
        items.length === 0 ? "no divergence named" : items.join("; ");
      const justification =
        oneLine(judgment.feasibility_reason) || "no feasibility justification";
      const fix = judgment.fix_feasible ? "feasible fix" : "no feasible fix";
      const base = `deviation: ${divergenceText}; ${fix}; justification: ${justification}`;
      return why === undefined || why === "" ? base : `${base} (${why})`;
    };
    const addSendBackContext = (guidance: string): void => {
      if (!sendBackContext.includes(guidance)) sendBackContext.push(guidance);
      if (!tddContext.includes(guidance)) tddContext.push(guidance);
    };
    const recordDeviation = (args: {
      categories: readonly DeviationCategory[];
      divergences: readonly string[];
      out_of_scope: boolean;
      api_surface_changed: boolean;
      report_path: string | null;
      disposition: DeviationDisposition;
      decision?: string;
      reason?: string;
    }): void => {
      appendDeviationRow(
        effort,
        {
          ticket,
          level: input.level ?? null,
          rung,
          report_path: args.report_path,
          categories: args.categories,
          divergences: args.divergences,
          out_of_scope: args.out_of_scope,
          api_surface_changed: args.api_surface_changed,
          disposition: args.disposition,
          ...(args.decision !== undefined ? { decision: args.decision } : {}),
          ...(args.reason !== undefined ? { reason: args.reason } : {}),
        },
        root,
      );
    };
    type DeviationPolicyResult =
      | { kind: "continue"; disposition: "recorded" }
      | { kind: "send-back"; disposition: "sent-back"; guidance: string }
      | { kind: "climb"; disposition: "escalated"; detail: string };
    const applyDeviationPolicy = (args: {
      judgment: DeviationJudgment;
      divergences: readonly string[];
      categories: readonly DeviationCategory[];
      out_of_scope: boolean;
      api_surface_changed: boolean;
      report_path: string | null;
      /**
       * False when no implementation worker runs again on this path, so a
       * send-back would carry guidance nobody reads.
       */
      sendBackAvailable?: boolean;
    }): DeviationPolicyResult => {
      const action = deviationAction(args.judgment);
      if (action === "continue") {
        // A clean report names no divergence: the committed report stays the
        // evidence and the chain result still carries the judgment, but the
        // ledger holds no row, so a clean ticket is not a recorded deviation.
        const clean = cleanDeviationJudgment({
          spirit_divergence: args.judgment.spirit_divergence,
          divergences: args.divergences,
          out_of_scope: args.out_of_scope,
          api_surface_changed: args.api_surface_changed,
        });
        if (!clean) {
          recordDeviation({ ...args, disposition: "recorded" });
        }
        return { kind: "continue", disposition: "recorded" };
      }
      if (action === "climb") {
        const detail = deviationDetail(args.judgment, args.divergences);
        recordDeviation({ ...args, disposition: "escalated", reason: detail });
        return { kind: "climb", disposition: "escalated", detail };
      }
      if (args.sendBackAvailable === false) {
        // No implementation worker will receive guidance on this path: a
        // verifier refusal over an already-committed landing goes to the
        // repairer, so the divergence is recorded without a send-back
        // decision and without spending the send-back's recovery unit.
        recordDeviation({ ...args, disposition: "recorded" });
        return { kind: "continue", disposition: "recorded" };
      }
      const guidance = sendBackGuidance(args.judgment, args.divergences);
      if (remainingMs <= 0) {
        const detail = deviationDetail(
          args.judgment,
          args.divergences,
          "the ticket's wall-clock budget was spent before the send-back could run",
        );
        recordDeviation({ ...args, disposition: "escalated", reason: detail });
        return { kind: "climb", disposition: "escalated", detail };
      }
      if (allowance.remaining <= 0) {
        const detail = deviationDetail(
          args.judgment,
          args.divergences,
          "the rung's recovery allowance was spent",
        );
        recordDeviation({ ...args, disposition: "escalated", reason: detail });
        return { kind: "climb", disposition: "escalated", detail };
      }
      recordDeviation({
        ...args,
        disposition: "sent-back",
        decision: guidance,
      });
      allowance.take("deviation-send-back");
      return { kind: "send-back", disposition: "sent-back", guidance };
    };

    const appendRepair = (input: {
      trigger: RepairTrigger;
      outcome: RepairOutcome;
      changed_paths?: readonly string[];
      reason: string;
      detail?: string;
      deviation?: string;
    }): void => {
      appendRepairRow(effort, { ticket, rung, ...input }, root);
    };

    const validateRepairPaths = async (
      reported: readonly string[],
    ): Promise<
      { ok: true; paths: string[] } | { ok: false; reason: string }
    > => {
      const normalized: string[] = [];
      for (const raw of reported) {
        const path = normalizedRepoPath(raw);
        if (path === null) {
          return {
            ok: false,
            reason: `reported changed path '${String(raw)}' is not a repository-relative path`,
          };
        }
        if (isTaskTreePath(path)) {
          return {
            ok: false,
            reason: `a change under the task tree: ${path}`,
          };
        }
        normalized.push(path);
      }
      const unique = [...new Set(normalized)];
      let changed: string[];
      try {
        changed = (await git.changedPaths())
          .map((path) => normalizedRepoPath(path) ?? path)
          .filter((path) => path !== STATE_POINTER_REL);
      } catch (error) {
        return {
          ok: false,
          reason: `the working tree changes could not be read: ${messageOf(error)}`,
        };
      }
      const working = new Set(changed);
      for (const path of unique) {
        if (!working.has(path)) {
          return {
            ok: false,
            reason: `reported changed path '${path}' is not changed in the working tree`,
          };
        }
      }
      return { ok: true, paths: unique };
    };

    /**
     * The gate record reaches every later step in the task layer. It is
     * declared before the closures below that call it, so the repair gateway
     * and the branch refresh never depend on their call order.
     */
    const withGate = (pointers: StepPointers): StepPointers => {
      const gatePointer =
        gateRecord !== undefined
          ? gateBrief(gateRecord, gateWarningsList())
          : undefined;
      return gatePointer === undefined
        ? pointers
        : { ...pointers, gate: gatePointer };
    };

    /**
     * The bounded repair gateway: consumes one unit of the attempt's shared
     * recovery allowance, dispatches the mechanical repairer with the
     * remaining wall-clock budget as its timeout, validates the reported paths
     * against the working tree, commits accepted paths, and writes one repair
     * row. The `landing` option marks the repair of a conflicted squash merge:
     * its commit carries the semantic ticket landing subject and its row names
     * every staged path the commit carried. A contract-change result records a
     * deviation and never applies the change. The caller re-runs the gate and
     * verification on `repaired`.
     */
    const repairGateway = async (
      trigger: RepairTrigger,
      failureDetail: string,
      options: { conflictPaths?: readonly string[]; landing?: boolean } = {},
    ): Promise<{ kind: "repaired"; changed: boolean } | ChainAttemptResult> => {
      if (remainingMs <= 0) {
        const detail = withVerifierFindings(
          `${trigger} repair unavailable: the ticket's wall-clock budget was spent`,
        );
        return climb("repair", detail, detail);
      }
      if (!allowance.take("repair")) {
        const detail = withVerifierFindings(
          `${trigger} repair unavailable: the rung's recovery allowance was spent`,
        );
        return climb("repair", detail, detail);
      }
      const timeoutMs = remainingMs;
      const compose = repairRequest({
        effort,
        ticket,
        ...attribution,
        pointers: withContext(
          withGate({
            ...basePointers(),
            ...(brief.effortBranch !== null
              ? { effort_branch: brief.effortBranch }
              : {}),
            ...(options.conflictPaths !== undefined &&
            options.conflictPaths.length > 0
              ? { conflict_paths: options.conflictPaths }
              : {}),
            last_failure: failureDetail,
          }),
          initialContext,
        ),
      });
      const started = Date.now();
      const dispatched = await dispatchStep<RepairResult>(
        deps,
        compose,
        REPAIR_FIELDS_SCHEMA,
        timeoutMs,
      );
      spendSince(started);
      if (!dispatched.ok) {
        const failedDetail = `step ${dispatched.nodeId} failed (${dispatched.reason}): ${dispatched.detail}`;
        appendRepair({
          trigger,
          outcome: "unrepairable",
          changed_paths: [],
          reason: failedDetail,
          detail: failureDetail,
        });
        if (
          dispatched.reason === "blocked" ||
          dispatched.reason === "cancelled"
        ) {
          return refusedDispatch("repair", dispatched);
        }
        const detail = withVerifierFindings(failedDetail);
        return climb("repair", detail, detail);
      }
      refs.repair = dispatched.nodeId;
      position("repair");
      const fields = dispatched.fields;
      const reason =
        typeof fields.reason === "string" ? fields.reason.trim() : "";
      const reported = Array.isArray(fields.changed_paths)
        ? fields.changed_paths
        : [];
      if (fields.outcome === "contract-change") {
        const proposed =
          (typeof fields.contract_change === "string"
            ? fields.contract_change.trim()
            : "") ||
          reason ||
          "the ticket contract needs a change";
        recordDeviation({
          categories: ["spec"],
          divergences: [proposed],
          out_of_scope: false,
          api_surface_changed: false,
          report_path: null,
          disposition: "recorded",
        });
        appendRepair({
          trigger,
          outcome: "contract-change",
          changed_paths: [],
          reason: reason || proposed,
          detail: failureDetail,
          deviation: proposed,
        });
        const detail = withVerifierFindings(
          `${trigger} repair contract change: ${proposed}`,
        );
        return climb("repair", detail, detail);
      }
      if (fields.outcome === "unrepairable") {
        const why = reason || "the repairer could not repair the failure";
        appendRepair({
          trigger,
          outcome: "unrepairable",
          changed_paths: [],
          reason: why,
          detail: failureDetail,
        });
        const detail = withVerifierFindings(
          `${trigger} repair unrepairable: ${why}`,
        );
        return climb("repair", detail, detail);
      }
      if (fields.outcome !== "repaired") {
        const why = `the repairer returned an unknown outcome: ${String(fields.outcome)}`;
        appendRepair({
          trigger,
          outcome: "unrepairable",
          changed_paths: [],
          reason: why,
          detail: failureDetail,
        });
        const detail = withVerifierFindings(`repair rejected: ${why}`);
        return climb("repair", detail, detail);
      }
      const validated = await validateRepairPaths(reported);
      if (!validated.ok) {
        appendRepair({
          trigger,
          outcome: "unrepairable",
          changed_paths: [],
          reason: validated.reason,
          detail: failureDetail,
        });
        const detail = withVerifierFindings(
          `repair rejected: ${validated.reason}`,
        );
        return climb("repair", detail, detail);
      }
      const accepted = validated.paths;
      const landingCommit = options.landing === true;
      const commitSubject = landingCommit
        ? `ticket(${ticket}): ${ticketTitle}`
        : `fix(repair): repair the ${trigger} failure for ${ticket}`;
      let committed = accepted;
      if (accepted.length > 0) {
        try {
          await git.add(accepted);
          if (landingCommit) {
            // The land worker's squash merge staged the ticket's whole diff;
            // the commit carries all of it, so the repair row names every
            // committed path rather than only the repaired conflict path.
            const staged = (await git.stagedPaths())
              .map((path) => normalizedRepoPath(path) ?? path)
              .filter((path) => path !== STATE_POINTER_REL);
            committed = [...new Set([...staged, ...accepted])].sort();
          }
          await git.commit(commitSubject);
        } catch (error) {
          const why = `the repair could not be committed: ${messageOf(error)}`;
          appendRepair({
            trigger,
            outcome: "unrepairable",
            changed_paths: [],
            reason: why,
            detail: failureDetail,
          });
          const detail = withVerifierFindings(why);
          return climb("repair", detail, detail);
        }
      }
      appendRepair({
        trigger,
        outcome: "repaired",
        changed_paths: committed,
        reason: reason || "repaired",
        detail: failureDetail,
      });
      return { kind: "repaired", changed: accepted.length > 0 };
    };

    type RefreshOutcome =
      | { kind: "ok" }
      | { kind: "rebased" }
      | { kind: "repaired"; changed: boolean }
      | { kind: "fail"; result: ChainAttemptResult };

    const abortRebaseNote = async (): Promise<string> => {
      try {
        await git.rebaseAbort();
        return "";
      } catch (error) {
        return `; aborting the rebase failed: ${messageOf(error)}`;
      }
    };

    const abortMergeNote = async (): Promise<string> => {
      try {
        await git.mergeAbort();
        return "";
      } catch (error) {
        return `; aborting the conflicted merge failed: ${messageOf(error)}`;
      }
    };

    const withFailureNote = (
      result: ChainAttemptResult,
      note: string,
    ): ChainAttemptResult => {
      if (note === "" || result.kind !== "climb") return result;
      return climb(
        result.failure.step,
        `${result.failure.reason}${note}`,
        `${result.failure.detail}${note}`,
        result.failure.gate,
      );
    };

    // The private branch refresh: check the ticket branch out and rebase it
    // onto the current local effort branch before verification and before
    // landing. A current branch is a no-op; no fetch ever runs from origin. A
    // conflict is dispatched to the bounded repairer; the accepted paths are
    // committed, the rebase continues, and a further conflict on a later
    // commit goes back through the repair gateway while the allowance lasts.
    // A clean stale rebase re-runs the gate and verification as well; a
    // repaired conflict does so when source changed. A failed repair aborts the
    // rebase cleanly before the chain climbs.
    const refreshTicketBranch = async (
      step: "verify" | "land",
    ): Promise<RefreshOutcome> => {
      if (brief.ticketBranch === null || brief.effortBranch === null)
        return { kind: "ok" };
      try {
        await git.checkout(brief.ticketBranch);
      } catch (error) {
        const detail =
          `the ticket branch '${brief.ticketBranch}' could not be checked out for the branch refresh: ` +
          messageOf(error);
        return { kind: "fail", result: climb(step, detail, detail) };
      }
      let outcome;
      try {
        outcome = await git.rebaseOnto(brief.effortBranch);
      } catch (error) {
        const detail =
          `the branch refresh of '${brief.ticketBranch}' onto '${brief.effortBranch}' failed: ` +
          messageOf(error);
        return { kind: "fail", result: climb(step, detail, detail) };
      }
      if (outcome.status === "rebased") return { kind: "rebased" };
      if (outcome.status !== "conflict") return { kind: "ok" };
      let paths = outcome.paths;
      let changed = false;
      for (;;) {
        const detail = `branch refresh conflict: ${paths.join(", ")}`;
        const repaired = await repairGateway("refresh", detail, {
          conflictPaths: paths,
        });
        if (repaired.kind !== "repaired") {
          const note = await abortRebaseNote();
          return { kind: "fail", result: withFailureNote(repaired, note) };
        }
        if (repaired.changed) changed = true;
        let continued;
        try {
          continued = await git.rebaseContinue();
        } catch (error) {
          const note = await abortRebaseNote();
          const message =
            `the branch refresh could not continue after the repair: ${messageOf(error)}` +
            note;
          return { kind: "fail", result: climb(step, message, message) };
        }
        if (continued.status === "completed") {
          return { kind: "repaired", changed };
        }
        // A multi-commit rebase can conflict again on the next commit: route
        // its conflicted paths back through the same repair gateway while the
        // shared allowance and remaining budget last.
        paths = continued.paths;
      }
    };

    let deviation: ChainResult["deviation"];

    // The command gate, with bounded mechanical repair on failure: a failing
    // gate consumes one unit of the shared allowance, the repairer fixes it,
    // the chain commits accepted paths, and the gate runs again.
    const runGateCycle = async (): Promise<ChainAttemptResult | null> => {
      if (deps.runCommand === undefined) {
        position("command-gate");
        return {
          kind: "stop",
          result: stop(
            "failed",
            "command-gate",
            "the command gate has no command runner seam to run the declared commands through",
          ),
        };
      }
      for (;;) {
        if (remainingMs <= 0) {
          position("command-gate");
          const detail = withVerifierFindings(
            "the ticket's wall-clock budget was spent before the command gate ran",
          );
          return climb("command-gate", detail, detail);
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
        if (gate.ok) return null;
        const failureBrief = gateBrief(gate.record, gateWarningsList());
        if (remainingMs <= 0) {
          const detail = withVerifierFindings(`command gate: ${failureBrief}`);
          return climb("command-gate", detail, detail, gate.record);
        }
        const repaired = await repairGateway("gate", failureBrief);
        if (repaired.kind !== "repaired") return repaired;
      }
    };

    type VerifyPhaseOutcome =
      | { kind: "passed"; verified: StepOutcome<VerifyFields> }
      | { kind: "refused"; findings: string[]; sentBack: boolean }
      | { kind: "result"; result: ChainAttemptResult };

    // The verification phase: the optional stale-branch refresh (with conflict
    // repair), the verifier dispatch with its one missing-verdict retry, and
    // the deviation policy a stated refusal's spirit divergence runs through.
    // A refusal comes back as `refused`; `sentBack` is true when the deviation
    // policy already sent the findings back with guidance and spent the
    // send-back's recovery unit, so the caller's feedback rule takes no second
    // unit. On `landed` state the ticket diff is already committed on the
    // effort branch: no recovery unit is spent here, a spirit divergence is
    // recorded without send-back guidance, and the caller feeds the refusal to
    // the repair path instead of re-entering implementation.
    const runVerifyPhase = async (options: {
      refresh: boolean;
      landed?: boolean;
    }): Promise<VerifyPhaseOutcome> => {
      if (options.refresh) {
        const refresh = await refreshTicketBranch("verify");
        if (refresh.kind === "fail")
          return { kind: "result", result: refresh.result };
        if (
          refresh.kind === "rebased" ||
          (refresh.kind === "repaired" && refresh.changed)
        ) {
          const gated = await runGateCycle();
          if (gated !== null) return { kind: "result", result: gated };
        }
      }
      // The gate record reaches every reviewing step after the gate in the task
      // layer, so the agent knows the commands already ran and does not re-run
      // them. The one rendering is `gateBrief`, the same one the tdd brief uses.
      const composeVerify = (extra: readonly string[]): StepRequest =>
        verifyRequest({
          effort,
          ticket,
          ...attribution,
          pointers: withContext(withGate(basePointers()), extra),
        });
      let lastVerify: Extract<Attempt<VerifyFields>, { ok: false }> | null =
        null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (remainingMs <= 0) {
          position("verify");
          const detail = withVerifierFindings(
            "the ticket's wall-clock budget was spent before the verify step ran",
          );
          return { kind: "result", result: climb("verify", detail, detail) };
        }
        const verifyStarted = Date.now();
        const result = await dispatchStep<VerifyFields>(
          deps,
          composeVerify(initialContext),
          VERIFY_FIELDS_SCHEMA,
          remainingMs,
        );
        spendSince(verifyStarted);
        if (result.ok) {
          if (result.fields.verdict === "pass") {
            refs.verify = result.nodeId;
            // The refusal the last cycle fed back is answered: a send-back or a
            // landing conflict that re-enters the implementation cycle must not
            // hand the worker the stale findings.
            pendingFindings = undefined;
            position("verify");
            return { kind: "passed", verified: result };
          }
          // A stated refusal is handed back to the caller as `refused`: the
          // ordinary feedback rule spends a recovery unit and re-enters
          // implementation, while the landed recheck sends the findings to the
          // repairer instead. A refusal that also raises a spirit divergence
          // goes through the deviation policy first.
          position("verify");
          const findings = result.fields.findings;
          const judgment = judgmentFrom(result.fields);
          if (judgment.spirit_divergence) {
            const policy = applyDeviationPolicy({
              judgment,
              divergences: findings,
              categories: ["spec"],
              out_of_scope: false,
              api_surface_changed: false,
              report_path: deviationReportRel,
              // A landed refusal never reaches an implementation worker, so
              // its send-back records the divergence without guidance or a
              // unit of the rung allowance.
              sendBackAvailable: options.landed !== true,
            });
            if (policy.kind === "climb") {
              return {
                kind: "result",
                result: climb("verify", policy.detail, policy.detail),
              };
            }
            if (policy.kind === "send-back") {
              recordRefusal(findings);
              addSendBackContext(policy.guidance);
              return { kind: "refused", findings, sentBack: true };
            }
          }
          recordRefusal(findings);
          return { kind: "refused", findings, sentBack: false };
        }
        lastVerify = result;
        if (result.reason === "blocked" || result.reason === "cancelled") {
          position("verify");
          return {
            kind: "result",
            result: {
              kind: "stop",
              result: stop("refused", "verify", result.detail),
            },
          };
        }
        // A missing verdict marker gets one retry; the loop runs at most twice.
      }
      position("verify");
      return {
        kind: "result",
        result: {
          kind: "stop",
          result: stop(
            "failed",
            "verify",
            `verification returned no verdict: ${lastVerify?.detail ?? "missing verdict"}`,
          ),
        },
      };
    };

    // The ordinary verifier-feedback rule for a non-landed refusal: the
    // findings go back to the implementation worker while the shared rung
    // allowance and the remaining budget last, and the chain climbs with them
    // once either is spent. A deviation send-back already wrote its row and
    // spent the send-back's unit, so it re-enters implementation without a
    // second unit.
    const feedBackRefusal = (refusal: {
      findings: readonly string[];
      sentBack: boolean;
    }): ChainAttemptResult | null => {
      if (refusal.sentBack) return null;
      if (remainingMs <= 0) {
        const detail = refusalDetail(
          refusal.findings,
          "the ticket's wall-clock budget was spent before verifier feedback could run",
        );
        return climb("verify", detail, detail);
      }
      if (!allowance.take("verifier-feedback")) {
        const detail = refusalDetail(
          refusal.findings,
          "the rung's recovery allowance was spent",
        );
        return climb("verify", detail, detail);
      }
      return null;
    };

    // Re-check the gate and verification on a repaired landing that is already
    // committed on the effort branch. A verifier refusal here is fed to the
    // bounded repairer against the effort-branch content while the shared
    // allowance and the rung budget last, and climbs with the findings once
    // either is spent. The implementation worker is never dispatched again
    // for a diff that already landed.
    const recheckLandedState = async (): Promise<ChainAttemptResult | null> => {
      for (;;) {
        const gated = await runGateCycle();
        if (gated !== null) return gated;
        const rechecked = await runVerifyPhase({
          refresh: false,
          landed: true,
        });
        if (rechecked.kind === "result") return rechecked.result;
        if (rechecked.kind === "passed") return null;
        const findings = rechecked.findings;
        if (remainingMs <= 0) {
          const detail = refusalDetail(
            findings,
            "the ticket's wall-clock budget was spent before verifier feedback could run",
          );
          return climb("verify", detail, detail);
        }
        if (allowance.remaining <= 0) {
          const detail = refusalDetail(
            findings,
            "the rung's recovery allowance was spent",
          );
          return climb("verify", detail, detail);
        }
        const listed =
          findings.length === 0
            ? "the verifier named no findings"
            : findings.join("; ");
        const repaired = await repairGateway(
          "landing",
          `verification refused: ${listed}`,
        );
        if (repaired.kind !== "repaired") return repaired;
      }
    };

    const branchRequired =
      brief.ticketBranch !== null && brief.effortBranch !== null;

    // Each verifier refusal or deviation send-back feeds into one fresh
    // implementation, gate, and verification cycle while the allowance and
    // remaining budget hold. A refusal on an already-landed repair is handled
    // by the landing path's recheck instead, never by dispatching tdd again.
    implementationCycle: for (;;) {
      // The ticket branch is checked out before any implementation worker runs.
      // A failed landing or a landing conflict repair can leave the effort
      // branch checked out, so the checkout is recovered at the top of every
      // cycle, not only at attempt start.
      if (brief.ticketBranch !== null) {
        try {
          await git.checkout(brief.ticketBranch);
        } catch (error) {
          const detail = `the ticket branch '${brief.ticketBranch}' could not be checked out for the implementation cycle: ${messageOf(error)}`;
          return climb("branch", detail, detail);
        }
      }

      // ── tdd, inside the remaining rung budget ─────────────────────────────
      let tdd: StepOutcome<TddFields> | null = null;
      while (tdd === null) {
        const attemptBudget = remainingMs;
        const gatePointer =
          gateWarningsList().length > 0
            ? gateWarningsList()
                .map((warning) => `warning: ${warning}`)
                .join("; ")
            : undefined;
        const composeTdd = (extra: readonly string[]): StepRequest =>
          tddRequest({
            effort,
            ticket,
            ...attribution,
            pointers: withContext(
              {
                ...basePointers(),
                budget: attemptBudget,
                ...(pendingFindings !== undefined
                  ? { findings: pendingFindings }
                  : {}),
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
        spendSince(dispatchStarted);
        if (first.ok) {
          const planning = planningNow(first.fields);
          if (planning !== "") {
            return { kind: "stop", result: planningStop(planning) };
          }
        }
        if (uncertaintyNow(first.ok ? first.fields : null)) {
          const asked = await uncertaintyStop();
          if (!asked.ok) return { kind: "stop", result: asked.stop };
          tddContext = [...tddContext, asked.resolutionPath];
          continue;
        }
        if (!first.ok) {
          if (first.reason === "blocked" || first.reason === "cancelled") {
            return {
              kind: "stop",
              result: stop("refused", "tdd", first.detail),
            };
          }
          const detail = `step ${first.nodeId} failed (${first.reason}): ${first.detail}`;
          return climb("tdd", detail, detail);
        }
        tdd = first;
      }
      refs.tdd = tdd.nodeId;
      position("tdd");

      // ── the command gate, with bounded mechanical repair on failure ───────
      const gateFailure = await runGateCycle();
      if (gateFailure !== null) return gateFailure;

      // ── verification, after the branch refresh and any conflict repair ────
      const verification = await runVerifyPhase({ refresh: true });
      if (verification.kind === "result") return verification.result;
      if (verification.kind === "refused") {
        const answered = feedBackRefusal(verification);
        if (answered !== null) return answered;
        continue implementationCycle;
      }

      // ── The deviation report, run for both ticket subtypes ────────────────
      if (remainingMs <= 0) {
        position("deviation");
        const detail =
          "the ticket's wall-clock budget was spent before the deviation step ran";
        return climb("deviation", detail, detail);
      }
      const deviationStarted = Date.now();
      const deviationFirst = await dispatchStep<DeviationFields>(
        deps,
        deviationRequest({
          effort,
          ticket,
          ...attribution,
          pointers: withContext(
            withGate({
              ...basePointers(),
              ...(brief.effortBranch !== null
                ? { base: brief.effortBranch }
                : {}),
            }),
            initialContext,
          ),
        }),
        DEVIATION_FIELDS_SCHEMA,
        remainingMs,
      );
      spendSince(deviationStarted);
      if (!deviationFirst.ok) {
        if (
          deviationFirst.reason === "blocked" ||
          deviationFirst.reason === "cancelled"
        ) {
          return refusedDispatch("deviation", deviationFirst);
        }
        return climb(
          "deviation",
          `step ${deviationFirst.nodeId} failed (${deviationFirst.reason}): ${deviationFirst.detail}`,
          `step ${deviationFirst.nodeId} failed (${deviationFirst.reason}): ${deviationFirst.detail}`,
        );
      }
      refs.deviation = deviationFirst.nodeId;
      position("deviation");
      const deviationJudgment = judgmentFrom(deviationFirst.fields);
      const deviationCategories = Array.isArray(
        deviationFirst.fields.categories,
      )
        ? [...deviationFirst.fields.categories]
        : [];
      const deviationPolicy = applyDeviationPolicy({
        judgment: deviationJudgment,
        divergences: deviationFirst.fields.divergences,
        categories: deviationCategories,
        out_of_scope: deviationFirst.fields.out_of_scope,
        api_surface_changed: deviationFirst.fields.api_surface_changed,
        report_path: deviationReportRel,
      });
      deviation = {
        divergences: deviationFirst.fields.divergences,
        out_of_scope: deviationFirst.fields.out_of_scope,
        api_surface_changed: deviationFirst.fields.api_surface_changed,
        categories: deviationCategories,
        spirit_divergence: deviationJudgment.spirit_divergence,
        fix_feasible: deviationJudgment.fix_feasible,
        feasibility_reason: deviationJudgment.feasibility_reason,
        send_back: deviationJudgment.send_back,
        disposition: deviationPolicy.disposition,
      };
      if (deviationPolicy.kind === "climb") {
        return climb(
          "deviation",
          deviationPolicy.detail,
          deviationPolicy.detail,
        );
      }
      if (deviationPolicy.kind === "send-back") {
        addSendBackContext(deviationPolicy.guidance);
        continue implementationCycle;
      }

      // ── The land step squash-lands the ticket branch and deletes it ───────
      if (remainingMs <= 0) {
        position("land");
        const detail =
          "the ticket's wall-clock budget was spent before the land step ran";
        return climb("land", detail, detail);
      }
      // Before landing the stale ticket branch is rebased onto the current
      // local effort branch again; a current branch is a no-op.
      const landRefresh = await refreshTicketBranch("land");
      if (landRefresh.kind === "fail") return landRefresh.result;
      if (
        landRefresh.kind === "rebased" ||
        (landRefresh.kind === "repaired" && landRefresh.changed)
      ) {
        const gated = await runGateCycle();
        if (gated !== null) return gated;
        const rechecked = await runVerifyPhase({ refresh: false });
        if (rechecked.kind === "result") return rechecked.result;
        if (rechecked.kind === "refused") {
          const answered = feedBackRefusal(rechecked);
          if (answered !== null) return answered;
          continue implementationCycle;
        }
      }
      for (;;) {
        if (remainingMs <= 0) {
          position("land");
          const detail =
            "the ticket's wall-clock budget was spent before the land step ran";
          return climb("land", detail, detail);
        }
        const landStarted = Date.now();
        const landAttempt = await dispatchStep<LandFields>(
          deps,
          landRequest({
            effort,
            ticket,
            ...attribution,
            pointers: withContext(
              withGate({
                ...basePointers(),
                ...(brief.effortBranch !== null
                  ? { effort_branch: brief.effortBranch }
                  : {}),
                ...(brief.mergeFlag !== null
                  ? { merge_flag: brief.mergeFlag }
                  : {}),
              }),
              initialContext,
            ),
          }),
          LAND_FIELDS_SCHEMA,
          remainingMs,
        );
        spendSince(landStarted);
        if (!landAttempt.ok) {
          if (
            landAttempt.reason === "blocked" ||
            landAttempt.reason === "cancelled"
          ) {
            return refusedDispatch("land", landAttempt);
          }
          return climb(
            "land",
            `step ${landAttempt.nodeId} failed (${landAttempt.reason}): ${landAttempt.detail}`,
            `step ${landAttempt.nodeId} failed (${landAttempt.reason}): ${landAttempt.detail}`,
          );
        }
        const landFields = landAttempt.fields;
        const conflictPaths = Array.isArray(landFields.conflict_paths)
          ? landFields.conflict_paths.filter(
              (path) => typeof path === "string" && path.trim() !== "",
            )
          : [];
        if (conflictPaths.length > 0) {
          // The land worker left a conflicted squash merge in progress with
          // the paths it reported. The bounded repairer resolves it; the
          // resolved squash is committed as the ticket's semantic landing
          // commit, the gate and verification run again when source changed
          // (a refusal going to the repairer, not tdd), and landing is retried
          // within the allowance.
          const detail = `landing conflict: ${conflictPaths.join(", ")}`;
          const repaired = await repairGateway("landing", detail, {
            conflictPaths,
            landing: true,
          });
          if (repaired.kind !== "repaired") {
            const note = branchRequired ? await abortMergeNote() : "";
            return withFailureNote(repaired, note);
          }
          if (repaired.changed) {
            const landedCheck = await recheckLandedState();
            if (landedCheck !== null) return landedCheck;
          }
          continue;
        }
        if (
          branchRequired &&
          !(landFields.merged === true && landFields.branch_deleted === true)
        ) {
          const detail =
            `the land step did not land the ticket: merged=${String(landFields.merged)}, ` +
            `branch_deleted=${String(landFields.branch_deleted)}`;
          return climb("land", detail, detail);
        }
        refs.land = landAttempt.nodeId;
        position("land");
        const landed: ChainResult = {
          ok: true,
          outcome: "landed",
          ticket,
          step: "land",
          refs: { ...refs },
          reason: "",
          ...(resolutionPath !== undefined
            ? { resolution_path: resolutionPath }
            : {}),
          ...(deviation !== undefined ? { deviation } : {}),
          ...(gateRecord !== undefined ? { gate: gateRecord } : {}),
          ...(gateWarnings.length > 0
            ? { gate_warnings: [...gateWarnings] }
            : {}),
          ...(gateDiagnostics.length > 0
            ? { gate_diagnostics: [...gateDiagnostics] }
            : {}),
          merged: landFields.merged === true,
          branch_deleted: landFields.branch_deleted === true,
        };
        return { kind: "landed", result: landed };
      }
    }
  };

  // ── 4. The escalation ladder around the attempts ──────────────────────────
  const startRung = normalizeStartRung(input.rung);
  let rung = startRung;
  let proposal = "";
  let lastFailure = "";
  let lastGateRecord: GateRecord | undefined;
  let redeployBudget: number | undefined;

  const escalate = (step: string, diagnosis: string): ChainResult => {
    const question = escalationQuestion(ticket);
    const escalation = escalationSummary({
      effort,
      ticket,
      root,
      lastFailure,
      proposal,
    });
    return stop("escalated", step, question, {
      question,
      diagnosis,
      escalation,
      ...(lastGateRecord !== undefined ? { gate: lastGateRecord } : {}),
    });
  };

  // A resumed run past rung 2 reads the diagnostic rung's end row from the
  // journal. Rung 4 is authorised either by the diagnostic's `redeploy` (whose
  // `nextBudgetMs` sets the budget) or by the rung's hand-back `escalated`
  // ending, which is the operator's re-run taking the redeploy option at the
  // clamped 100 percent base budget. Every other start past the diagnostic rung
  // is the ladder-ended escalation: it writes no row and makes no dispatch, so
  // a failed redeploy ends at the operator instead of looping, and clearing the
  // ticket's rung rows is what re-enables a fresh attempt.
  if (rung > DIAGNOSTIC_RUNG) {
    const lastDiagnostic = lastDiagnosticEndRow(effort, ticket, root);
    const outcome =
      typeof lastDiagnostic?.outcome === "string" ? lastDiagnostic.outcome : "";
    if (typeof lastDiagnostic?.proposal === "string")
      proposal = lastDiagnostic.proposal;
    if (
      rung === REDEPLOY_RUNG &&
      (outcome === "redeploy" || outcome === "escalated")
    ) {
      const next = lastDiagnostic?.nextBudgetMs;
      redeployBudget =
        typeof next === "number" && Number.isFinite(next)
          ? next
          : redeployBudgetMs(100, originalBudgetMs, ladderSettings);
    } else {
      // No redeploy was authorised (a rung past 4, or a rung 4 with no
      // redeploy authorising row): the ladder is already at the operator's hand-back.
      lastFailure = lastFailureOf(ladderAttempts(effort, ticket, root));
      return escalate("diagnostic", "the escalation ladder already ended");
    }
  }

  for (;;) {
    if (rung === DIAGNOSTIC_RUNG) {
      writeRungStart(effort, ticket, rung, root, {
        budgetMs: originalBudgetMs,
      });
      position("diagnostic");
      const attempts = ladderAttempts(effort, ticket, root).filter(
        (attempt) => attempt.outcome !== "running",
      );
      const history = ladderHistoryText(attempts);
      const evidenceFailure = lastFailure || lastFailureOf(attempts);
      const diagnostic = await dispatchStep<DiagnosticFields>(
        deps,
        diagnosticRequest({
          effort,
          ticket,
          ...attributionFor(DIAGNOSTIC_RUNG),
          pointers: withContext(
            {
              ...basePointers(),
              attempts: history,
              last_failure: evidenceFailure,
              ...(lastGateRecord !== undefined
                ? { gate: gateBrief(lastGateRecord, gateWarningsList()) }
                : {}),
            },
            initialContext,
          ),
        }),
        DIAGNOSTIC_FIELDS_SCHEMA,
        originalBudgetMs,
      );
      if (!diagnostic.ok) {
        if (diagnostic.reason === "cancelled") {
          writeRungEnd(effort, ticket, rung, root, {
            outcome: "cancelled",
            step: "diagnostic",
            reason: diagnostic.detail,
          });
          return stop("refused", "diagnostic", diagnostic.detail);
        }
        const detail = `diagnostic step ${diagnostic.nodeId} failed (${diagnostic.reason}): ${diagnostic.detail}`;
        lastFailure = detail;
        writeRungEnd(effort, ticket, rung, root, {
          outcome: "escalated",
          step: "diagnostic",
          reason: detail,
          detail,
        });
        return escalate("diagnostic", detail);
      }
      proposal = diagnostic.fields.proposal;
      if (diagnostic.fields.outcome === "escalate") {
        writeRungEnd(effort, ticket, rung, root, {
          outcome: "escalated",
          step: "diagnostic",
          reason: diagnostic.fields.proposal,
          detail: diagnostic.fields.proposal,
          proposal,
        });
        return escalate(
          "diagnostic",
          `diagnostic proposal: ${diagnostic.fields.proposal}` +
            (evidenceFailure === ""
              ? ""
              : `; last failure: ${evidenceFailure}`),
        );
      }
      if (diagnostic.fields.outcome === "split") {
        const split = await dispatchStep<SplitFields>(
          deps,
          splitRequest({
            effort,
            ticket,
            ...attributionFor(DIAGNOSTIC_RUNG),
            pointers: withContext(
              {
                ...basePointers(),
                attempts: history,
                last_failure: evidenceFailure,
                proposal,
              },
              initialContext,
            ),
          }),
          SPLIT_FIELDS_SCHEMA,
          originalBudgetMs,
        );
        if (!split.ok) {
          if (split.reason === "cancelled") {
            writeRungEnd(effort, ticket, rung, root, {
              outcome: "cancelled",
              step: "split",
              reason: split.detail,
            });
            return stop("refused", "split", split.detail);
          }
          const detail = `split step ${split.nodeId} failed (${split.reason}): ${split.detail}`;
          lastFailure = detail;
          writeRungEnd(effort, ticket, rung, root, {
            outcome: "escalated",
            step: "split",
            reason: detail,
            detail,
            proposal,
          });
          return escalate("split", detail);
        }
        try {
          const out = await ticketTools().tw_split_ticket.execute(
            { selector: ticket, subtickets: splitSeedsOf(split.fields) },
            { directory: root },
          );
          const details =
            typeof out === "string"
              ? {}
              : (out.details as Record<string, unknown>);
          const created = Array.isArray(details.created)
            ? (details.created as string[])
            : [];
          const reason = `ticket ${ticket} split into ${created.join(", ")}`;
          writeRungEnd(effort, ticket, rung, root, {
            outcome: "split",
            step: "split",
            reason,
            detail: proposal,
            created,
            proposal,
          });
          position("split");
          return stop("split", "split", reason, {
            created,
            diagnosis: proposal,
          });
        } catch (error) {
          const detail = `ticket split refused: ${messageOf(error)}`;
          lastFailure = detail;
          writeRungEnd(effort, ticket, rung, root, {
            outcome: "escalated",
            step: "split",
            reason: detail,
            detail,
            proposal,
          });
          return escalate("split", detail);
        }
      }
      // Redeploy: one more run at the clamped percentage of the original budget.
      const nextBudgetMs = redeployBudgetMs(
        diagnostic.fields.budget_percent,
        originalBudgetMs,
        ladderSettings,
      );
      writeRungEnd(effort, ticket, rung, root, {
        outcome: "redeploy",
        step: "diagnostic",
        reason: diagnostic.fields.proposal,
        detail: diagnostic.fields.proposal,
        proposal,
        nextBudgetMs,
      });
      redeployBudget = nextBudgetMs;
      rung = REDEPLOY_RUNG;
      continue;
    }

    const attemptBudgetMs =
      rung === REDEPLOY_RUNG
        ? (redeployBudget ??
          redeployBudgetMs(100, originalBudgetMs, ladderSettings))
        : rungBudgetMs(originalBudgetMs, rung, ladderSettings);
    writeRungStart(effort, ticket, rung, root, { budgetMs: attemptBudgetMs });
    const attempt = await runAttempt(rung, attemptBudgetMs);
    if (attempt.kind === "landed") {
      writeRungEnd(effort, ticket, rung, root, {
        outcome: "landed",
        step: "land",
        reason: "landed",
      });
      return attempt.result;
    }
    if (attempt.kind === "stop") {
      // A non-climbing stop never writes the climbing `failed` outcome: a stop
      // whose chain result is `failed` (a verify dispatch with no verdict, a
      // gate with no runner seam) ends the rung as `stopped`, so the resume
      // rule restarts this same rung instead of climbing past it.
      writeRungEnd(effort, ticket, rung, root, {
        outcome:
          attempt.result.outcome === "failed"
            ? "stopped"
            : attempt.result.outcome,
        step: attempt.result.step,
        reason: attempt.result.reason,
      });
      return attempt.result;
    }

    // A climbable failure: record the partial diff as diagnostic evidence,
    // close the rung's end row, and climb or auto-escalate.
    let diff = "";
    try {
      diff = (await git.diff()).trim();
    } catch {
      // A diff that cannot be read never hides the failure it was diagnosing.
    }
    const failure = attempt.failure;
    const detail = `${failure.detail}${diff === "" ? "" : `; partial diff: ${diff}`}`;
    lastFailure = detail;
    if (failure.gate !== undefined) {
      lastGateRecord = failure.gate;
    }
    writeRungEnd(effort, ticket, rung, root, {
      outcome: "failed",
      step: failure.step,
      reason: failure.reason,
      detail,
    });
    if (rung >= REDEPLOY_RUNG) {
      return escalate(failure.step, detail);
    }
    rung += 1;
  }
}
