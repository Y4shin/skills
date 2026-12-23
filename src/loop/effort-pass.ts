/**
 * The loop's end-of-effort pass: the advisory whole-effort review, the
 * architecture reconcile, the coherence refactor over the inconsistency list,
 * and the suite gate, in that order, with the three failure paths.
 *
 * The advisory review never gates: its findings are recorded through the
 * review writer's advisory pass into `end-of-effort-review.md` and a review
 * failure leaves `reviewOk` false while the pass continues. The reconcile's
 * corrected sections are written through the architecture writer, a failure
 * retries once and then stops to the operator. A coherence scope stop goes to
 * the operator with no relaunch. A red suite adds its failing tests to the
 * inconsistency list and re-runs coherence and the suite gate with the review
 * steps off; a large, ambiguous, or API-surface failure stops to the operator.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DEVIATION_PLANNED_MARKER,
  DEVIATION_SECTION_HEADINGS,
} from "../core/deviation-report.js";
import type { GitRun } from "../core/git-profile.js";
import { messageOf } from "../core/err.js";
import { loopFacts } from "../core/loop-state.js";
import type { ReadGateConfigDeps } from "../core/repo-gate.js";
import { oneLine } from "../core/shape.js";
import { effortTools } from "../tools/effort.js";
import { findRoot, liveEffortDir, scanMemo } from "../tools/support.js";
import {
  commitPaths,
  deviationReportsOf,
  reconcileCommitPaths,
  reconcileSpecPointer,
  writeReconciled,
  type ReconcileFields,
} from "./closeout.js";
import {
  dispatchStep,
  type DelegationEventBus,
  type DispatchResult,
} from "./delegation.js";
import { deviationBrief } from "./deviations.js";
import { createLoopGit } from "./git.js";
import {
  ADVISORY_REVIEW_FIELDS_SCHEMA,
  COHERENCE_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  SUITE_GATE_FIELDS_SCHEMA,
  advisoryReviewRequest,
  coherenceRequest,
  reconcileRequest,
  suiteGateRequest,
} from "./steps.js";

// ─── Timeouts ─────────────────────────────────────────────────────────────────

/** The timeout one end-of-effort agent step gets when the caller names none. */
export const EFFORT_PASS_STEP_TIMEOUT_MS = 15 * 60 * 1000;

/** The most failing tests one coherence relaunch is asked to repair. */
export const SUITE_RELAUNCH_MAX_FAILURES = 5;

// ─── Types ────────────────────────────────────────────────────────────────────

/** The resolved brief the pass needs: the landed branch and the diff's fixed point. */
export interface EffortPassBrief {
  /** The effort branch the tickets landed on, when the profile names one. */
  effortBranch: string | null;
  /** The branch the effort started from (the trunk): the whole-effort diff's fixed point. */
  startingBranch?: string | null;
}

export interface EffortPassDeps {
  cwd: string;
  events: DelegationEventBus;
  git: GitRun;
  ownerRunId?: string;
  /** Explicit settings paths for the per-role model map, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  /** The timeout each agent step gets; the default is EFFORT_PASS_STEP_TIMEOUT_MS. */
  timeoutMs?: number;
  /** The operator stop signal: an aborted run halts at the next step boundary. */
  signal?: AbortSignal;
}

export interface EffortPassInput {
  effort: string;
  brief: EffortPassBrief;
  /** Extra context pointers the steps may carry, when a caller supplies them. */
  context?: string | readonly string[];
  /**
   * The last ticket chain's gate brief, handed to the advisory review in its
   * task layer so it knows the commands already ran and does not re-run them.
   */
  gate?: string;
}

/** The pass steps, in the order they run. */
export type EffortPassStepName =
  "advisory-review" | "reconcile" | "coherence" | "suite-gate" | "done";

/** What the pass returns: passed, or the named stop that ended it. */
export type EffortPassOutcomeKind =
  | "passed"
  | "reconcile-failed"
  | "coherence-stopped"
  | "suite-stopped"
  | "failed";

export interface EffortPassFinding {
  finding: string;
  severity: string;
  evidence: string;
}

export interface EffortPassReconcile {
  outcome: "reconciled" | "skipped" | "failed";
  sections: string[];
  wholeBody: boolean;
  specSections: string[];
  attempts: number;
  reason: string;
}

export interface EffortPassCoherence {
  outcome: "refactored" | "scope-stop" | "skipped" | "failed";
  attempts: number;
  reason: string;
  inconsistencies: string[];
}

export interface EffortPassSuite {
  outcome: "green" | "red" | "failed";
  attempts: number;
  failingTests: string[];
  reason: string;
}

export interface EffortPassResult {
  ok: boolean;
  outcome: EffortPassOutcomeKind;
  effort: string;
  /** The last step the pass reached. */
  step: EffortPassStepName;
  reason: string;
  /** Whether the advisory review step produced its artifact; never gates. */
  reviewOk: boolean;
  reviewReason: string;
  /** The advisory review artifact's repo-relative path, once written. */
  reviewPath: string | null;
  /** The advisory review findings, for the later triage. */
  findings: EffortPassFinding[];
  reconcile: EffortPassReconcile;
  coherence: EffortPassCoherence;
  suite: EffortPassSuite;
  /** The node ids of every dispatch, in dispatch order. */
  steps: string[];
  commits: string[];
}

interface AdvisoryFields {
  findings: EffortPassFinding[];
}

interface CoherenceFields {
  verdict: "refactored" | "scope-stop";
  reason?: string;
}

interface SuiteFields {
  verdict: "green" | "red";
  failing_tests?: string[];
}

type Dispatched<T> = DispatchResult<T>;

function unique(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const value = oneLine(item);
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

// ─── The suite failure classifier ─────────────────────────────────────────────

/** Whether a red suite is relaunched with coherence, or stops to the operator. */
export interface SuiteFailureVerdict {
  relaunch: boolean;
  reason: string;
}

const TYPE_ERROR = /\berror TS\d+\b|\btypecheck\b/i;

/**
 * Classify a red suite from its failing tests. A failure is relaunchable when
 * its entries name test paths and there are not too many of them; a large,
 * ambiguous, or typecheck/API-surface failure goes to the operator instead of
 * a relaunch.
 */
export function suiteFailureVerdict(
  failingTests: readonly string[],
): SuiteFailureVerdict {
  const cleaned = failingTests.map((t) => oneLine(t)).filter((t) => t !== "");
  if (cleaned.length === 0) {
    return {
      relaunch: false,
      reason: "the suite failure is ambiguous: no failing test was named",
    };
  }
  const api = cleaned.find((t) => TYPE_ERROR.test(t));
  if (api !== undefined) {
    return {
      relaunch: false,
      reason: `the suite failure names an API-surface or typecheck error: '${api}'`,
    };
  }
  if (cleaned.length > SUITE_RELAUNCH_MAX_FAILURES) {
    return {
      relaunch: false,
      reason: `the suite failure is large: ${cleaned.length} failing tests, above ${SUITE_RELAUNCH_MAX_FAILURES}`,
    };
  }
  const ambiguous = cleaned.find((t) => /\s/.test(t) && !/[\\/.]|::/.test(t));
  if (ambiguous !== undefined) {
    return {
      relaunch: false,
      reason: `the suite failure is ambiguous: '${ambiguous}' names no test path`,
    };
  }
  return { relaunch: true, reason: "" };
}

// ─── The inconsistency list ───────────────────────────────────────────────────

const DIVERGENCE_SECTIONS = DEVIATION_SECTION_HEADINGS.map((name) =>
  name.toLowerCase(),
);

/**
 * The concrete divergence lines of one deviation report: the bullets of its
 * API-surface, abstraction, and out-of-scope sections, minus the planned
 * baseline, empty placeholders, and the "used/was specified" headline.
 */
export function deviationLines(markdown: string): string[] {
  const out: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let section = "";
  let inFrontmatter = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!.trim();
    if (index === 0 && line === "---") {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (line === "---") inFrontmatter = false;
      continue;
    }
    const heading = /^#{2,6}\s+(.+)$/.exec(line);
    if (heading !== null) {
      section = heading[1]!.trim().toLowerCase();
      continue;
    }
    if (!DIVERGENCE_SECTIONS.some((name) => section.startsWith(name))) continue;
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet === null) continue;
    let item = bullet[1]!.trim();
    if (item.toLowerCase().startsWith(DEVIATION_PLANNED_MARKER.toLowerCase()))
      continue;
    item = item.replace(/\*\*(Actual|Impact):\*\*/gi, "$1:");
    item = oneLine(item);
    if (item === "" || /^(none|no|n\/a|n\.a\.)\.?$/i.test(item)) continue;
    if (/^used\/was specified:/i.test(item)) continue;
    out.push(item);
  }
  return out;
}

/** The concrete divergence lines across the named deviation reports. */
function deviationDivergences(
  root: string,
  reports: readonly string[],
): string[] {
  const out: string[] = [];
  for (const rel of reports) {
    try {
      out.push(...deviationLines(readFileSync(join(root, rel), "utf-8")));
    } catch {
      // A report that cannot be read contributes nothing; the reconcile still ran.
    }
  }
  return out;
}

/** The advisory review findings, rendered as one line each for the coherence list. */
function findingLines(findings: readonly EffortPassFinding[]): string[] {
  return findings.map(
    (f) =>
      `${oneLine(f.finding)} (severity: ${f.severity}): ${oneLine(f.evidence)}`,
  );
}

/** The advisory review artifact body the review writer records. */
function advisoryBody(findings: readonly EffortPassFinding[]): string {
  if (findings.length === 0)
    return "The advisory whole-effort review found no findings.";
  return findings
    .map(
      (f) =>
        `- ${oneLine(f.finding)} (severity: ${f.severity}): ${oneLine(f.evidence)}`,
    )
    .join("\n");
}

// ─── The pass ─────────────────────────────────────────────────────────────────

/**
 * Run the end-of-effort pass in order and return what each step left. Never
 * throws: a delegation failure, a writer refusal, and every stop resolve to an
 * `EffortPassResult` naming the step and the reason.
 */
export async function runEndOfEffortPass(
  deps: EffortPassDeps,
  input: EffortPassInput,
): Promise<EffortPassResult> {
  const root = findRoot(deps.cwd);
  const git = createLoopGit(deps.git);
  const timeoutMs = deps.timeoutMs ?? EFFORT_PASS_STEP_TIMEOUT_MS;
  const effort = input.effort;
  const architectureRel = `docs/tasks/${effort}/architecture.md`;
  const reviewRel = `docs/tasks/${effort}/end-of-effort-review.md`;
  const mapRel = `docs/tasks/${effort}/map.md`;
  const specRel = `docs/tasks/${effort}/spec.md`;
  const base =
    input.brief.startingBranch ?? input.brief.effortBranch ?? undefined;
  const context = input.context;

  const result: EffortPassResult = {
    ok: false,
    outcome: "failed",
    effort,
    step: "advisory-review",
    reason: "",
    reviewOk: false,
    reviewReason: "",
    reviewPath: null,
    findings: [],
    reconcile: {
      outcome: "failed",
      sections: [],
      wholeBody: false,
      specSections: [],
      attempts: 0,
      reason: "",
    },
    coherence: {
      outcome: "failed",
      attempts: 0,
      reason: "",
      inconsistencies: [],
    },
    suite: { outcome: "failed", attempts: 0, failingTests: [], reason: "" },
    steps: [],
    commits: [],
  };

  const stop = (
    outcome: EffortPassOutcomeKind,
    step: EffortPassStepName,
    reason: string,
  ): EffortPassResult => {
    result.ok = false;
    result.outcome = outcome;
    result.step = step;
    result.reason = reason;
    return result;
  };

  const dir = liveEffortDir(root, effort);
  if (dir === null) {
    return stop("failed", "advisory-review", `no live effort '${effort}'`);
  }
  const facts = loopFacts(scanMemo(root)(), dir, false);
  const ticketSlugs = facts.graph.tickets.map((t) => t.slug);
  const deviationReports = deviationReportsOf(root, effort, ticketSlugs);
  const hasArchitecture = facts.architecture !== null;

  // ── 1. The advisory whole-effort review ────────────────────────────────────
  const advisory = await dispatchStep<AdvisoryFields>(
    deps,
    advisoryReviewRequest({
      effort,
      pointers: {
        ...(hasArchitecture ? { architecture: architectureRel } : {}),
        ...(base !== undefined ? { base } : {}),
        ...(context !== undefined ? { context } : {}),
        deviations: deviationBrief(effort, root),
        ...(input.gate !== undefined ? { gate: input.gate } : {}),
        map: mapRel,
        spec: specRel,
      },
    }),
    ADVISORY_REVIEW_FIELDS_SCHEMA,
    timeoutMs,
  );
  result.steps.push(advisory.nodeId);
  if (!advisory.ok) {
    result.reviewReason = advisory.detail;
  } else {
    const findings = advisory.fields.findings;
    result.findings = findings;
    try {
      await effortTools().tw_write_review.execute(
        {
          selector: effort,
          content: advisoryBody(findings),
          pass: "end-of-effort",
          findings: findings.map((f) => ({
            finding: f.finding,
            severity: f.severity,
          })),
        },
        { directory: root },
      );
      result.reviewPath = reviewRel;
      result.reviewOk = true;
      try {
        const commit = await commitPaths(
          git,
          [reviewRel],
          `docs(review): record the advisory end-of-effort review for ${effort}`,
        );
        if (commit !== null) result.commits.push(commit);
      } catch (error) {
        result.reviewOk = false;
        result.reviewReason = `the advisory review could not be committed: ${messageOf(error)}`;
      }
    } catch (error) {
      result.reviewReason = `the review writer refused: ${messageOf(error)}`;
    }
  }
  // The advisory review never gates: a failed review is recorded and the pass goes on.

  // ── 2. The architecture reconcile ──────────────────────────────────────────
  result.step = "reconcile";
  if (!hasArchitecture) {
    result.reconcile.outcome = "skipped";
    result.reconcile.reason =
      "the effort has no architecture document (bug-only)";
  } else {
    const reconcileComposed = reconcileRequest({
      effort,
      pointers: {
        architecture: architectureRel,
        ...(base !== undefined ? { base } : {}),
        ...(context !== undefined ? { context } : {}),
        deviation_reports: deviationReports,
        deviations: deviationBrief(effort, root),
        ...(result.reviewPath !== null ? { review: result.reviewPath } : {}),
        ...reconcileSpecPointer(root, effort),
      },
    });
    let lastReason = "the reconcile step failed";
    for (let attempt = 1; attempt <= 2; attempt++) {
      result.reconcile.attempts = attempt;
      const dispatched = await dispatchStep<ReconcileFields>(
        deps,
        reconcileComposed,
        RECONCILE_FIELDS_SCHEMA,
        timeoutMs,
      );
      result.steps.push(dispatched.nodeId);
      if (!dispatched.ok) {
        lastReason = dispatched.detail;
        if (
          dispatched.status === "blocked" ||
          dispatched.status === "cancelled"
        ) {
          result.reconcile.reason = dispatched.detail;
          return stop("reconcile-failed", "reconcile", dispatched.detail);
        }
        continue;
      }
      try {
        const written = await writeReconciled(root, effort, dispatched.fields);
        result.reconcile.outcome = "reconciled";
        result.reconcile.sections = written.sections;
        result.reconcile.wholeBody = written.wholeBody;
        result.reconcile.specSections = written.specSections;
        result.reconcile.reason = "";
        if (
          written.sections.length > 0 ||
          written.wholeBody ||
          written.specSections.length > 0
        ) {
          const commit = await commitPaths(
            git,
            reconcileCommitPaths(root, effort),
            `docs(architecture): reconcile ${effort} at the end of the effort`,
          );
          if (commit !== null) result.commits.push(commit);
        }
      } catch (error) {
        result.reconcile.reason = `the reconcile writer refused: ${messageOf(error)}`;
        return stop("reconcile-failed", "reconcile", result.reconcile.reason);
      }
      break;
    }
    if (result.reconcile.outcome !== "reconciled") {
      result.reconcile.outcome = "failed";
      result.reconcile.reason = `the reconcile step failed twice: ${lastReason}`;
      return stop("reconcile-failed", "reconcile", result.reconcile.reason);
    }
  }

  // ── 3. The coherence refactor ──────────────────────────────────────────────
  result.step = "coherence";
  let inconsistencies = unique([
    ...deviationDivergences(root, deviationReports),
    ...findingLines(result.findings),
  ]);
  result.coherence.inconsistencies = inconsistencies;

  const runCoherence = async (): Promise<Dispatched<CoherenceFields>> => {
    result.coherence.attempts += 1;
    const dispatched = await dispatchStep<CoherenceFields>(
      deps,
      coherenceRequest({
        effort,
        pointers: {
          ...(hasArchitecture ? { architecture: architectureRel } : {}),
          ...(base !== undefined ? { base } : {}),
          ...(context !== undefined ? { context } : {}),
          ...(inconsistencies.length > 0
            ? { inconsistencies: inconsistencies.join("; ") }
            : {}),
          ...(result.reviewPath !== null ? { review: result.reviewPath } : {}),
        },
      }),
      COHERENCE_FIELDS_SCHEMA,
      timeoutMs,
    );
    result.steps.push(dispatched.nodeId);
    return dispatched;
  };

  if (inconsistencies.length === 0) {
    result.coherence.outcome = "skipped";
    result.coherence.reason =
      "the deviation reports and review findings named no inconsistencies";
  } else {
    const coherence = await runCoherence();
    if (!coherence.ok) {
      result.coherence.outcome = "failed";
      result.coherence.reason = coherence.detail;
      return stop("coherence-stopped", "coherence", coherence.detail);
    }
    if (coherence.fields.verdict === "scope-stop") {
      const reason =
        coherence.fields.reason ??
        "the coherence refactor stopped on a scope boundary";
      result.coherence.outcome = "scope-stop";
      result.coherence.reason = reason;
      return stop("coherence-stopped", "coherence", reason);
    }
    result.coherence.outcome = "refactored";
    result.coherence.reason = "";
  }

  // ── 4. The suite gate ──────────────────────────────────────────────────────
  result.step = "suite-gate";
  const suiteComposed = suiteGateRequest({
    effort,
    pointers: {
      ...(context !== undefined ? { context } : {}),
      testing_guide: "docs/testing.md",
    },
  });
  const runSuite = async (): Promise<Dispatched<SuiteFields>> => {
    result.suite.attempts += 1;
    const dispatched = await dispatchStep<SuiteFields>(
      deps,
      suiteComposed,
      SUITE_GATE_FIELDS_SCHEMA,
      timeoutMs,
    );
    result.steps.push(dispatched.nodeId);
    return dispatched;
  };

  const finish = (): EffortPassResult => {
    result.suite.outcome = "green";
    result.step = "done";
    result.outcome = "passed";
    result.ok = true;
    result.reason = "";
    return result;
  };

  const suite = await runSuite();
  if (!suite.ok) {
    result.suite.outcome = "failed";
    result.suite.reason = suite.detail;
    return stop("suite-stopped", "suite-gate", suite.detail);
  }
  if (suite.fields.verdict === "green") {
    return finish();
  }
  const failing = suite.fields.failing_tests ?? [];
  result.suite.outcome = "red";
  result.suite.failingTests = failing;
  result.suite.reason = `the suite gate is red: ${failing.join(", ")}`;
  const verdict = suiteFailureVerdict(failing);
  if (!verdict.relaunch) {
    result.suite.reason = verdict.reason;
    return stop("suite-stopped", "suite-gate", verdict.reason);
  }

  // A red suite is emergent cross-ticket breakage: add its failures to the
  // inconsistency list and re-run coherence and the suite gate, with the
  // review steps off. A second red suite goes to the operator.
  inconsistencies = unique([...inconsistencies, ...failing]);
  result.coherence.inconsistencies = inconsistencies;
  const relaunch = await runCoherence();
  if (!relaunch.ok) {
    result.coherence.outcome = "failed";
    result.coherence.reason = relaunch.detail;
    return stop("coherence-stopped", "coherence", relaunch.detail);
  }
  if (relaunch.fields.verdict === "scope-stop") {
    const reason =
      relaunch.fields.reason ??
      "the coherence refactor stopped on a scope boundary";
    result.coherence.outcome = "scope-stop";
    result.coherence.reason = reason;
    return stop("coherence-stopped", "coherence", reason);
  }
  result.coherence.outcome = "refactored";
  result.coherence.reason = "";

  const second = await runSuite();
  if (!second.ok) {
    result.suite.outcome = "failed";
    result.suite.reason = second.detail;
    return stop("suite-stopped", "suite-gate", second.detail);
  }
  if (second.fields.verdict === "red") {
    result.suite.outcome = "red";
    result.suite.failingTests = second.fields.failing_tests ?? [];
    result.suite.reason =
      `the suite gate is still red after one coherence relaunch: ` +
      `${result.suite.failingTests.join(", ")}`;
    return stop("suite-stopped", "suite-gate", result.suite.reason);
  }
  return finish();
}
