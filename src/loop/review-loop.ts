/**
 * The loop's effort review, triage, ticket creation, budget count, loopback,
 * follow-up stop, accepted-for-archival marker, and tag deletion.
 *
 * `runReviewLoop` runs the close reconcile first and carries its record
 * (`done`, `none`, or `unavailable`) into the finalize review write the archive
 * gate reads. It then dispatches the read-only effort reviewer, hands the
 * findings to triage, and compares the tickets created after the first review
 * against the project's `taskWorkflow.loop.ticketBudget` before creating any: a
 * round creates only as many triaged tickets as the remaining allowance allows,
 * and the budget stops the round only when the triage proposals exceed that
 * allowance. A spent budget with no new proposals proceeds through the same
 * follow-up, waived-disposition, loopback, and acceptance outcomes as any other
 * round. It then dispositions every finding through the review writer (unless
 * the budget truncated the proposals, which stops before the review write) and
 * either loops back (tickets created), accepts the effort (nothing above a
 * nitpick remains: the review carries the accepted-for-archival marker and the
 * effort's loop tags are deleted), or stops to the operator (a follow-up
 * candidate, proposals beyond the budget, or a malformed step).
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { messageOf } from "../core/err.js";
import type { GitRun } from "../core/git-profile.js";
import {
  loopFacts,
  ticketsCreatedAfterFirstReview,
  type LoopFacts,
} from "../core/loop-state.js";
import {
  readLoopSettings,
  type ReadGateConfigDeps,
} from "../core/repo-gate.js";
import { allTickets } from "../core/phase-state.js";
import type { ReviewSeverity } from "../core/review-severity.js";
import { oneLine } from "../core/shape.js";
import { slugRejection } from "../core/slug.js";
import { effortTools } from "../tools/effort.js";
import { ticketTools } from "../tools/tickets.js";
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
import {
  deviationBrief,
  deviationRows,
  deviationSummaryLines,
} from "./deviations.js";
import { createLoopGit } from "./git.js";
import type { DeviationRow } from "./journal.js";
import {
  EFFORT_REVIEW_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  TRIAGE_FIELDS_SCHEMA,
  effortReviewRequest,
  reconcileRequest,
  triageRequest,
} from "./steps.js";

// ─── Timeouts and limits ──────────────────────────────────────────────────────

/** The timeout one review-loop agent step gets when the caller names none. */
export const REVIEW_LOOP_STEP_TIMEOUT_MS = 15 * 60 * 1000;

/** The derived slug's cap, below the core slug cap so a suffix always fits. */
const TICKET_SLUG_LIMIT = 48;

export type { ReviewSeverity } from "../core/review-severity.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ReviewFinding {
  finding: string;
  severity: ReviewSeverity;
  evidence: string;
}

export interface EffortClaim {
  verdict: "holds" | "drifted";
  evidence: string;
}

export interface EffortReviewFields {
  findings: ReviewFinding[];
  effort_claim: EffortClaim;
}

export interface TriageProposal {
  title: string;
  subtype: "feature" | "bug";
  size: "s" | "m" | "l" | "xl";
  body: string;
  findings: string[];
}

export interface TriageDisposition {
  finding: string;
  disposition: "ticket" | "follow-up" | "informational";
  target?: string;
  reason?: string;
}

export interface TriageFields {
  ticket_proposals: TriageProposal[];
  dispositions: TriageDisposition[];
}

/** One finding's mapped disposition, after the severity rules are applied. */
export interface MappedDisposition {
  finding: string;
  severity: ReviewSeverity;
  disposition: "ticket" | "follow-up" | "informational";
  /** Index into the mapped proposals for a ticket disposition. */
  proposalIndex?: number;
  /** The follow-up effort slug for a follow-up disposition. */
  followUpTarget?: string;
  reason?: string;
  /**
   * True when an above-nitpick finding is dispositioned informational outside
   * the docs/tasks class: the loop stops to the operator instead of accepting
   * the waived finding silently.
   */
  waived?: boolean;
}

/** One filtered ticket proposal the mapping produced. */
export interface MappedProposal extends TriageProposal {
  findings: string[];
}

export interface MappedTriage {
  dispositions: MappedDisposition[];
  proposals: MappedProposal[];
  followUp: { target: string; findings: string[]; reason: string } | null;
}

/** The follow-up effort the triage proposed, put to the operator for a yes. */
export interface FollowUpProposal {
  target: string;
  title: string;
  findings: string[];
  reason: string;
}

export interface ReviewLoopBrief {
  effortBranch: string | null;
  startingBranch?: string | null;
}

export interface ReviewLoopDeps {
  cwd: string;
  events: DelegationEventBus;
  git: GitRun;
  ownerRunId?: string;
  timeoutMs?: number;
  /** The operator stop signal: an aborted run halts at the next step boundary. */
  signal?: AbortSignal;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  /**
   * The operator's yes for a follow-up effort. Absent or false stops the loop
   * with the proposal and creates nothing.
   */
  operatorYes?: (proposal: FollowUpProposal) => boolean | Promise<boolean>;
}

export interface ReviewLoopInput {
  effort: string;
  brief: ReviewLoopBrief;
  context?: string | readonly string[];
  /** The advisory review artifact the end-of-effort pass wrote, when present. */
  advisoryReviewPath?: string | null;
  /**
   * The last ticket chain's gate brief, handed to the effort reviewer in its
   * task layer so it knows the commands already ran and does not re-run them.
   */
  gate?: string;
}

export interface ReviewLoopBase {
  ok: boolean;
  effort: string;
  reason: string;
  /** The close reconcile record written into the review: done/none/unavailable. */
  reconcile: string;
  reconcileSections: string[];
  reconcileWholeBody: boolean;
  reconcileSpecSections: string[];
  findings: ReviewFinding[];
  effortClaim: EffortClaim | null;
  dispositions: MappedDisposition[];
  ticketsCreated: string[];
  followUp: { target: string; approved: boolean; created: boolean } | null;
  budgetCount: number;
  ticketBudget: number;
  reviewPath: string | null;
  steps: string[];
  commits: string[];
  tagsDeleted: string[];
}

export type ReviewLoopResult =
  | (ReviewLoopBase & { outcome: "loopback"; ticketsCreated: string[] })
  | (ReviewLoopBase & { outcome: "accepted" })
  | (ReviewLoopBase & { outcome: "stop"; reason: string });

// ─── Severity-to-disposition mapping ──────────────────────────────────────────

/** The normalized key a finding is matched on across the step outputs. */
function findingKey(finding: string): string {
  // The review artifact renders each finding as `- [severity] <finding>: <evidence>`,
  // and a triage agent may copy the rendered tag along with the finding text; strip
  // a leading severity tag so the match stays on the finding's own text.
  return oneLine(finding).replace(/^\[(?:major|minor|nitpick)\]\s*/i, "");
}

/** True when the finding's fix would live under the task tree, where no writer lives. */
export function isTaskTreeFinding(finding: ReviewFinding): boolean {
  const taskPath = /(?:^|[\s`'"(])docs\/tasks\//;
  return taskPath.test(finding.finding) || taskPath.test(finding.evidence);
}

/**
 * Apply the loop's severity rules to the triage output. Every finding gets
 * exactly one disposition: a nitpick and a fix under `docs/tasks/` are always
 * informational and never ticketed, a major finding must have a ticket of its
 * own, related minors may combine, a follow-up names one effort, and a ticket
 * disposition must be claimed by exactly one proposal. An above-nitpick finding
 * the triage dispositions informational outside `docs/tasks/` is marked
 * `waived`, so the caller stops to the operator instead of accepting it.
 * Throws on a malformed triage output; the caller turns the throw into a stop.
 */
export function mapTriage(
  findings: readonly ReviewFinding[],
  triage: TriageFields,
): MappedTriage {
  const entries = Array.isArray(triage.dispositions) ? triage.dispositions : [];
  const byFinding = new Map<string, TriageDisposition>();
  for (const entry of entries) {
    const key = findingKey(entry.finding);
    if (key === "") throw new Error("a triage disposition names no finding");
    if (byFinding.has(key))
      throw new Error(`triage dispositioned '${key}' more than once`);
    byFinding.set(key, entry);
  }
  const known = new Set(findings.map((f) => findingKey(f.finding)));
  for (const key of byFinding.keys()) {
    if (!known.has(key)) {
      throw new Error(
        `triage dispositioned '${key}', which is not a finding of the review`,
      );
    }
  }

  const rawProposals = Array.isArray(triage.ticket_proposals)
    ? triage.ticket_proposals
    : [];
  const proposals: MappedProposal[] = rawProposals.map((proposal) => {
    const title = oneLine(proposal.title);
    const list = (
      Array.isArray(proposal.findings) ? proposal.findings : []
    ).map(findingKey);
    if (list.some((f) => f === "")) {
      throw new Error(`ticket proposal '${title}' names an empty finding`);
    }
    for (const f of list) {
      if (!known.has(f)) {
        throw new Error(
          `ticket proposal '${title}' names '${f}', which is not a finding of the review`,
        );
      }
    }
    if (new Set(list).size !== list.length) {
      throw new Error(
        `ticket proposal '${title}' names the same finding twice`,
      );
    }
    return {
      title,
      subtype: proposal.subtype,
      size: proposal.size,
      body: typeof proposal.body === "string" ? proposal.body : "",
      findings: list,
    };
  });

  const dispositions: MappedDisposition[] = [];
  const ticketFindings = new Set<string>();
  const followUps: Array<{ finding: string; target: string; reason: string }> =
    [];

  for (const finding of findings) {
    const key = findingKey(finding.finding);
    const entry = byFinding.get(key);
    if (entry === undefined) {
      throw new Error(`finding '${key}' has no triage disposition`);
    }
    if (finding.severity === "nitpick") {
      dispositions.push({
        finding: finding.finding,
        severity: finding.severity,
        disposition: "informational",
        reason: "nitpick recorded, never ticketed",
      });
      continue;
    }
    if (isTaskTreeFinding(finding)) {
      dispositions.push({
        finding: finding.finding,
        severity: finding.severity,
        disposition: "informational",
        reason:
          "the fix would live under docs/tasks/ (no implementation writer)",
      });
      continue;
    }
    switch (entry.disposition) {
      case "informational":
        dispositions.push({
          finding: finding.finding,
          severity: finding.severity,
          disposition: "informational",
          waived: true,
          ...(oneLine(entry.reason ?? "") !== ""
            ? { reason: oneLine(entry.reason) }
            : {}),
        });
        break;
      case "follow-up": {
        const target = oneLine(entry.target ?? "");
        if (target === "") {
          throw new Error(
            `follow-up disposition for '${key}' needs a follow-up effort slug`,
          );
        }
        followUps.push({
          finding: finding.finding,
          target,
          reason: oneLine(entry.reason ?? ""),
        });
        dispositions.push({
          finding: finding.finding,
          severity: finding.severity,
          disposition: "follow-up",
          followUpTarget: target,
          ...(oneLine(entry.reason ?? "") !== ""
            ? { reason: oneLine(entry.reason) }
            : {}),
        });
        break;
      }
      case "ticket":
        ticketFindings.add(key);
        dispositions.push({
          finding: finding.finding,
          severity: finding.severity,
          disposition: "ticket",
        });
        break;
      default:
        throw new Error(
          `triage disposition for '${key}' is '${String(entry.disposition)}': use ticket, follow-up, or informational`,
        );
    }
  }

  // Only a finding dispositioned as a ticket can sit in a ticket proposal. A
  // nitpick, a docs/tasks fix, or an informational finding is stripped.
  const filtered = proposals
    .map((proposal) => ({
      ...proposal,
      findings: proposal.findings.filter((f) => ticketFindings.has(f)),
    }))
    .filter((proposal) => proposal.findings.length > 0);

  const proposalOf = new Map<string, number>();
  for (let index = 0; index < filtered.length; index++) {
    const proposal = filtered[index]!;
    const majors = proposal.findings.filter((f) => {
      const review = findings.find((item) => findingKey(item.finding) === f);
      return review?.severity === "major";
    });
    if (majors.length > 0 && proposal.findings.length > 1) {
      throw new Error(
        `major finding '${majors[0]}' needs a ticket of its own: proposal '${proposal.title}' groups it with another finding`,
      );
    }
    for (const finding of proposal.findings) {
      if (proposalOf.has(finding)) {
        throw new Error(
          `finding '${finding}' appears in more than one ticket proposal`,
        );
      }
      proposalOf.set(finding, index);
    }
  }
  for (const finding of ticketFindings) {
    if (!proposalOf.has(finding)) {
      throw new Error(
        `finding '${finding}' is dispositioned as a ticket but no ticket proposal includes it`,
      );
    }
  }
  for (const disposition of dispositions) {
    if (disposition.disposition !== "ticket") continue;
    disposition.proposalIndex = proposalOf.get(findingKey(disposition.finding));
  }

  const targets = [...new Set(followUps.map((f) => f.target))];
  if (targets.length > 1) {
    throw new Error(
      `a review names one follow-up effort, got ${targets.map((t) => `'${t}'`).join(", ")}`,
    );
  }
  const followUp =
    targets.length === 0
      ? null
      : {
          target: targets[0]!,
          findings: followUps.map((f) => f.finding),
          reason: followUps.map((f) => f.reason).find((r) => r !== "") ?? "",
        };

  return { dispositions, proposals: filtered, followUp };
}

/**
 * Derive a safe, unique ticket slug from a proposal title. The slug is
 * lowercase letters, digits, and hyphens, at most TICKET_SLUG_LIMIT characters,
 * never a Windows device name, and suffixed when `taken` already holds it.
 */
export function ticketSlugForTitle(
  title: string,
  taken: ReadonlySet<string>,
): string {
  let base = oneLine(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length > TICKET_SLUG_LIMIT) {
    base = base.slice(0, TICKET_SLUG_LIMIT).replace(/-+$/g, "");
  }
  if (base === "" || slugRejection(base) !== null) base = "review-fix";
  let candidate = base;
  let attempt = 2;
  while (taken.has(candidate) || slugRejection(candidate) !== null) {
    const suffix = `-${attempt}`;
    const head =
      base
        .slice(0, Math.max(1, TICKET_SLUG_LIMIT - suffix.length))
        .replace(/-+$/g, "") || "review-fix";
    candidate = `${head}${suffix}`;
    attempt += 1;
  }
  return candidate;
}

// ─── The review body and the triage input artifact ────────────────────────────

function reviewBody(
  findings: readonly ReviewFinding[],
  claim: EffortClaim,
  deviations: readonly DeviationRow[] = [],
): string {
  const claimLine = `${claim.verdict}: ${oneLine(claim.evidence)}`;
  const findingsSection =
    findings.length === 0
      ? "No findings."
      : `## Findings\n\n${findings
          .map(
            (f) =>
              `- [${f.severity}] ${oneLine(f.finding)}: ${oneLine(f.evidence)}`,
          )
          .join("\n")}`;
  const deviationLines = deviationSummaryLines(deviations);
  const deviationSection =
    deviationLines.length === 0
      ? "## Deviations\n\nNo recorded deviations."
      : `## Deviations\n\n${deviationLines
          .map((line) => `- ${line}`)
          .join("\n")}`;
  return `# Effort review\n\nEffort claim: ${claimLine}\n\n${findingsSection}\n\n${deviationSection}`;
}

/** The `.work` markdown artifact the triage step reads as its review pointer. */
function triageInputBody(
  findings: readonly ReviewFinding[],
  claim: EffortClaim,
  deviations: readonly DeviationRow[] = [],
): string {
  return `${reviewBody(findings, claim, deviations)}\n`;
}

// ─── The review loop ──────────────────────────────────────────────────────────

/** The operator-facing reason a spent ticket budget stops the loop. */
function budgetStopReason(count: number, budget: number): string {
  return (
    `the ticket budget is reached: ${count} ticket(s) created after the first review, ` +
    `budget ${budget}`
  );
}

/**
 * Run the effort review, triage, ticket creation, budget check, and loopback
 * decision once and return what it decided. Never throws: every dispatch
 * failure, malformed output, writer refusal, and stop resolves to a
 * `ReviewLoopResult`.
 */
export async function runReviewLoop(
  deps: ReviewLoopDeps,
  input: ReviewLoopInput,
): Promise<ReviewLoopResult> {
  const root = findRoot(deps.cwd);
  const git = createLoopGit(deps.git);
  const timeoutMs = deps.timeoutMs ?? REVIEW_LOOP_STEP_TIMEOUT_MS;
  const effort = input.effort;
  const settings = readLoopSettings(root, deps.settingsDeps ?? {});
  const context = input.context;
  const advisoryPath = input.advisoryReviewPath ?? null;

  const base: ReviewLoopBase = {
    ok: false,
    effort,
    reason: "",
    reconcile: "",
    reconcileSections: [],
    reconcileWholeBody: false,
    reconcileSpecSections: [],
    findings: [],
    effortClaim: null,
    dispositions: [],
    ticketsCreated: [],
    followUp: null,
    budgetCount: 0,
    ticketBudget: settings.ticketBudget,
    reviewPath: null,
    steps: [],
    commits: [],
    tagsDeleted: [],
  };

  const stop = (reason: string): ReviewLoopResult => ({
    ...base,
    outcome: "stop",
    ok: false,
    reason,
  });

  const dir = liveEffortDir(root, effort);
  if (dir === null) return stop(`no live effort '${effort}'`);
  const effortDirRel = `docs/tasks/${effort}`;
  const architectureRel = `${effortDirRel}/architecture.md`;
  const mapRel = `${effortDirRel}/map.md`;
  const specRel = `${effortDirRel}/spec.md`;
  const reviewRel = `${effortDirRel}/review.md`;
  const baseRev =
    input.brief.startingBranch ?? input.brief.effortBranch ?? undefined;

  const facts = loopFacts(scanMemo(root)(), dir, false);
  const ticketSlugs = allTickets(facts).map((a) => a.slug);
  const deviations = deviationRows(effort, root);

  // ── 1. The close reconcile, before the review ──────────────────────────────
  if (facts.architecture === null) {
    base.reconcile = "unavailable: the effort has no architecture document";
  } else {
    const composed = reconcileRequest({
      effort,
      pointers: {
        architecture: architectureRel,
        ...(baseRev !== undefined ? { base: baseRev } : {}),
        ...(context !== undefined ? { context } : {}),
        deviation_reports: deviationReportsOf(root, effort, ticketSlugs),
        deviations: deviationBrief(effort, root),
        ...(advisoryPath !== null ? { review: advisoryPath } : {}),
        ...reconcileSpecPointer(root, effort),
      },
    });
    let lastReason = "the reconcile step failed";
    let wrote: {
      sections: string[];
      wholeBody: boolean;
      specSections: string[];
    } | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const dispatched = await dispatchStep<ReconcileFields>(
        deps,
        composed,
        RECONCILE_FIELDS_SCHEMA,
        timeoutMs,
      );
      base.steps.push(dispatched.nodeId);
      if (!dispatched.ok) {
        if (
          dispatched.status === "blocked" ||
          dispatched.status === "cancelled"
        ) {
          return stop(dispatched.detail);
        }
        lastReason = dispatched.detail;
        continue;
      }
      try {
        wrote = await writeReconciled(root, effort, dispatched.fields);
        if (
          wrote.sections.length > 0 ||
          wrote.wholeBody ||
          wrote.specSections.length > 0
        ) {
          const commit = await commitPaths(
            git,
            reconcileCommitPaths(root, effort),
            `docs(architecture): reconcile ${effort} before the effort review`,
          );
          if (commit !== null) base.commits.push(commit);
        }
      } catch (error) {
        lastReason = `the reconcile writer refused: ${messageOf(error)}`;
        wrote = null;
      }
      break;
    }
    if (wrote === null) {
      base.reconcile = `unavailable: the reconcile step failed: ${lastReason}`;
    } else if (wrote.wholeBody) {
      base.reconcile =
        "done: reconciled the whole architecture document against the landed code";
    } else if (wrote.sections.length > 0 || wrote.specSections.length > 0) {
      const parts: string[] = [];
      if (wrote.sections.length > 0)
        parts.push(`architecture: ${wrote.sections.join(", ")}`);
      if (wrote.specSections.length > 0)
        parts.push(`specification: ${wrote.specSections.join(", ")}`);
      base.reconcile = `done: reconciled ${parts.join("; ")} against the landed code`;
    } else {
      base.reconcile =
        "none: the architecture and specification already describe what landed";
    }
    if (wrote !== null) {
      base.reconcileSections = wrote.sections;
      base.reconcileWholeBody = wrote.wholeBody;
      base.reconcileSpecSections = wrote.specSections;
    }
  }

  // ── 2. The read-only effort review ─────────────────────────────────────────
  const reviewComposed = effortReviewRequest({
    effort,
    pointers: {
      ...(facts.architecture !== null ? { architecture: architectureRel } : {}),
      ...(baseRev !== undefined ? { base: baseRev } : {}),
      ...(context !== undefined ? { context } : {}),
      deviations: deviationBrief(effort, root),
      ...(input.gate !== undefined ? { gate: input.gate } : {}),
      map: mapRel,
      ...(advisoryPath !== null ? { review: advisoryPath } : {}),
      spec: specRel,
    },
  });
  const reviewed = await dispatchStep<EffortReviewFields>(
    deps,
    reviewComposed,
    EFFORT_REVIEW_FIELDS_SCHEMA,
    timeoutMs,
  );
  base.steps.push(reviewed.nodeId);
  if (!reviewed.ok) return stop(reviewed.detail);
  base.findings = reviewed.fields.findings;
  base.effortClaim = reviewed.fields.effort_claim;

  // The triage step reads the findings from a `.work` artifact: the request
  // composers carry identity and pointers only.
  const triageInputRel = `${effortDirRel}/.work/effort-review.md`;
  try {
    mkdirSync(dirname(join(root, triageInputRel)), { recursive: true });
    writeFileSync(
      join(root, triageInputRel),
      triageInputBody(base.findings, base.effortClaim, deviations),
      "utf-8",
    );
  } catch (error) {
    return stop(
      `the effort review findings could not be written for triage: ${messageOf(error)}`,
    );
  }

  // ── 3. Triage ──────────────────────────────────────────────────────────────
  const triageComposed = triageRequest({
    effort,
    pointers: {
      ...(context !== undefined ? { context } : {}),
      deviations: deviationBrief(effort, root),
      map: mapRel,
      review: triageInputRel,
      spec: specRel,
    },
  });
  let triaged: DispatchResult<TriageFields>;
  try {
    triaged = await dispatchStep<TriageFields>(
      deps,
      triageComposed,
      TRIAGE_FIELDS_SCHEMA,
      timeoutMs,
    );
  } finally {
    // The findings artifact is a transient input for the triage child; after
    // the step answers it is no longer needed, so the tree stays clean.
    rmSync(join(root, triageInputRel), { force: true });
  }
  base.steps.push(triaged.nodeId);
  if (!triaged.ok) return stop(triaged.detail);

  let mapped: MappedTriage;
  try {
    mapped = mapTriage(base.findings, triaged.fields);
  } catch (error) {
    return stop(`the triage result is not usable: ${messageOf(error)}`);
  }
  base.dispositions = mapped.dispositions;

  // ── 4. The follow-up gate: nothing is created without the operator's yes ──
  let followUpCreated = false;
  if (mapped.followUp !== null) {
    const proposal: FollowUpProposal = {
      target: mapped.followUp.target,
      title: `Follow-up to ${effort}`,
      findings: mapped.followUp.findings,
      reason: mapped.followUp.reason,
    };
    const approved =
      deps.operatorYes !== undefined ? await deps.operatorYes(proposal) : false;
    base.followUp = { target: proposal.target, approved, created: false };
    if (!approved) {
      return stop(
        `follow-up candidate '${proposal.target}' needs the operator's yes: ` +
          (proposal.reason !== ""
            ? proposal.reason
            : proposal.findings.join("; ")),
      );
    }
    try {
      await effortTools().tw_create_effort.execute(
        {
          effort: proposal.target,
          title: proposal.title,
          origin_effort: effort,
        },
        { directory: root },
      );
    } catch (error) {
      return stop(
        `the follow-up effort '${proposal.target}' could not be created: ${messageOf(error)}`,
      );
    }
    base.followUp.created = true;
    followUpCreated = true;
    const commit = await commitPaths(
      git,
      ["docs/tasks/"],
      `docs(effort): create follow-up ${proposal.target} from ${effort}`,
    );
    if (commit !== null) base.commits.push(commit);
  }

  // ── 5. The budget count, from the tree before this round creates tickets ──
  const budgetBefore = ticketsCreatedAfterFirstReview(
    loopFacts(scanMemo(root)(), dir, false),
  );
  base.budgetCount = budgetBefore;
  // A spent budget is not itself a stop: the round stops for budget only when
  // triage proposes more tickets than the remaining allowance can create.
  const allowance = Math.max(0, base.ticketBudget - budgetBefore);

  // ── 6. Ticket creation through the ticket creator, up to the allowance ────
  const proposalsToCreate = mapped.proposals.slice(0, allowance);
  const truncated = proposalsToCreate.length < mapped.proposals.length;
  const taken = new Set(ticketSlugs);
  const proposalSlugs: string[] = [];
  for (const proposal of proposalsToCreate) {
    const slug = ticketSlugForTitle(proposal.title, taken);
    taken.add(slug);
    proposalSlugs.push(slug);
    try {
      await ticketTools().tw_add_ticket.execute(
        {
          effort,
          slug,
          title: proposal.title,
          subtype: proposal.subtype,
          size: proposal.size,
          content: proposal.body,
          review_created: true,
        },
        { directory: root },
      );
    } catch (error) {
      return stop(`the ticket creator refused '${slug}': ${messageOf(error)}`);
    }
    base.ticketsCreated.push(slug);
  }
  if (base.ticketsCreated.length > 0) {
    const commit = await commitPaths(
      git,
      ["docs/tasks/"],
      `docs(ticket): create ${base.ticketsCreated.join(", ")} from the effort review`,
    );
    if (commit !== null) base.commits.push(commit);
  }

  // The count after this round's creations, from a fresh scan before the
  // review write. A round that could not create every proposal stops here:
  // the uncreated proposals cannot be dispositioned as tickets in the review.
  const budgetFacts: LoopFacts = loopFacts(scanMemo(root)(), dir, false);
  base.budgetCount = ticketsCreatedAfterFirstReview(budgetFacts);
  if (truncated) {
    if (followUpCreated && mapped.followUp !== null) {
      return {
        ...base,
        ok: true,
        outcome: "stop",
        reason: `created follow-up effort '${mapped.followUp.target}' after the operator's yes`,
      };
    }
    return stop(budgetStopReason(base.budgetCount, base.ticketBudget));
  }

  // ── 7. The review write: every finding dispositioned, reconcile recorded ──
  const writerFindings = base.dispositions.map((disposition) => {
    const target =
      disposition.disposition === "ticket"
        ? proposalSlugs[disposition.proposalIndex ?? -1]
        : disposition.disposition === "follow-up"
          ? disposition.followUpTarget
          : undefined;
    return {
      finding: disposition.finding,
      severity: disposition.severity,
      disposition: disposition.disposition,
      ...(target !== undefined ? { target } : {}),
    };
  });
  const content = reviewBody(base.findings, base.effortClaim!, deviations);
  const writeOnce = async (
    extra: Record<string, unknown>,
  ): Promise<string | null> => {
    try {
      await effortTools().tw_write_review.execute(
        {
          selector: effort,
          content,
          findings: writerFindings,
          reconcile: base.reconcile,
          ...extra,
        },
        { directory: root },
      );
      base.reviewPath = reviewRel;
      return null;
    } catch (error) {
      return `the review writer refused: ${messageOf(error)}`;
    }
  };
  const writeError = await writeOnce({
    ...(followUpCreated && mapped.followUp !== null
      ? { follow_up: mapped.followUp.target }
      : {}),
  });
  if (writeError !== null) return stop(writeError);
  {
    const commit = await commitPaths(
      git,
      [reviewRel],
      `docs(review): record the effort review for ${effort}`,
    );
    if (commit !== null) base.commits.push(commit);
  }

  // ── 8. The outcome: follow-up stop, waived stop, loopback, or accepted ────
  if (followUpCreated && mapped.followUp !== null) {
    return {
      ...base,
      ok: true,
      outcome: "stop",
      reason: `created follow-up effort '${mapped.followUp.target}' after the operator's yes`,
    };
  }
  const waived = base.dispositions.filter(
    (disposition) => disposition.waived === true,
  );
  if (waived.length > 0) {
    return stop(
      `the triage waived above-nitpick finding${waived.length === 1 ? "" : "s"} to informational: ` +
        waived
          .map(
            (disposition) =>
              `'${disposition.finding}' (${disposition.severity}): ` +
              (disposition.reason ?? "no reason given"),
          )
          .join("; "),
    );
  }
  if (base.ticketsCreated.length > 0) {
    return {
      ...base,
      ok: true,
      outcome: "loopback",
      ticketsCreated: [...base.ticketsCreated],
    };
  }

  // Nothing above a nitpick remains: mark the effort accepted for archival and
  // delete the effort's local loop tags.
  const acceptedError = await writeOnce({ accepted_for_archival: true });
  if (acceptedError !== null)
    return stop(
      `the accepted marker could not be written: ${acceptedError.replace(/^the review writer refused: /, "")}`,
    );
  {
    const commit = await commitPaths(
      git,
      [reviewRel],
      `docs(review): accept ${effort} for archival`,
    );
    if (commit !== null) base.commits.push(commit);
  }
  try {
    const latest = loopFacts(scanMemo(root)(), dir, false);
    const known = new Set(allTickets(latest).map((a) => a.slug));
    const tags = await git.listTags();
    const mine = tags.filter((tag) => {
      const cut = tag.lastIndexOf("/");
      return cut >= 0 && known.has(tag.slice(cut + 1));
    });
    if (mine.length > 0) {
      await git.deleteTags(mine);
      base.tagsDeleted = mine;
    }
  } catch (error) {
    return stop(
      `the effort's loop tags could not be deleted: ${messageOf(error)}`,
    );
  }

  return { ...base, ok: true, outcome: "accepted", reason: "" };
}
