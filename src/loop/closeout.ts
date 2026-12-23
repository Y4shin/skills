/**
 * The loop's inlined close-out and the level-close reconcile.
 *
 * `closeOutTicket` runs the mechanical close-out from code, in order: the CI
 * gate (with the one fix-forward agent step when it is red), the knowledge
 * harvest agent step and the commit of its documentation updates, the
 * changelog entry, the done-marking, the finalizable check, the cleared state
 * pointer and the ticket note in one commit, the profile-rendered push step,
 * and the completion tag. Every named writer is called here in process; no
 * child holds a workflow tool.
 *
 * `reconcileLevel` runs after every ticket of one dependency level is done and
 * the level holds at least one recorded deviation row naming a divergence: it
 * dispatches the reconciler, writes each corrected architecture section through
 * the architecture writer and each corrected specification section through the
 * specification writer, retries a failure once, and then stops to the
 * operator. A level whose tickets wrote no such row skips the reconcile; a
 * clean report writes no row, and a legacy empty row is ignored by the gate.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { messageOf } from "../core/err.js";
import type { GitRun } from "../core/git-profile.js";
import type { ReadGateConfigDeps } from "../core/repo-gate.js";
import { cutTo } from "../core/shape.js";
import { artifactTools } from "../tools/artifacts.js";
import { effortTools } from "../tools/effort.js";
import { findRoot, isFile, relPosix } from "../tools/support.js";
import { ticketTools } from "../tools/tickets.js";
import type { ChainBrief } from "./chain.js";
import {
  readCommandConfig,
  type CommandOutcome,
  type CommandRun,
} from "./command-gate.js";
import { dispatchStep, type DelegationEventBus } from "./delegation.js";
import {
  deviationBrief,
  deviationRows,
  isEmptyDeviationRow,
} from "./deviations.js";
import { createLoopGit, type LoopGit } from "./git.js";
import { appendRepairRow } from "./repair.js";
import {
  CI_FIX_FIELDS_SCHEMA,
  HARVEST_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  ciFixRequest,
  harvestRequest,
  reconcileRequest,
} from "./steps.js";

// ─── The command runner seam ──────────────────────────────────────────────────

// The one command runner seam and its outcome live in the command gate module;
// the close-out CI gate runs the same declared commands through the same seam.
export type { CommandOutcome, CommandRun } from "./command-gate.js";

/** The timeout one close-out agent step gets when the caller names none. */
export const CLOSEOUT_STEP_TIMEOUT_MS = 15 * 60 * 1000;

/** The timeout one close-out gate command gets when its entry names none. */
export const CI_COMMAND_TIMEOUT_MS = 15 * 60 * 1000;

// ─── CI command detection ─────────────────────────────────────────────────────

/** Where the detected CI command was read from. */
export type CiSource =
  | "commands"
  | "package-scripts"
  | "makefile"
  | "ci-config"
  | "testing-guide"
  | "none";

/** The project's CI command and the repo tooling it was read from. */
export interface CiDetection {
  command: string | null;
  source: CiSource;
}

function packageScriptCommand(root: string): string | null {
  const path = join(root, "package.json");
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return null;
  }
  const scripts = (parsed as { scripts?: Record<string, unknown> } | null)
    ?.scripts;
  if (scripts === null || typeof scripts !== "object") return null;
  // A dedicated `ci` script wins over the test script; both are one command.
  for (const [name, command] of [
    ["ci", "npm run ci"],
    ["test", "npm test"],
  ] as const) {
    const present = (scripts as Record<string, unknown>)[name];
    if (typeof present === "string" && present.trim() !== "") return command;
  }
  return null;
}

function makefileCommand(root: string): string | null {
  const path = join(root, "Makefile");
  if (!existsSync(path)) return null;
  let body = "";
  try {
    body = readFileSync(path, "utf-8");
  } catch {
    return null;
  }
  for (const target of ["ci", "test"] as const) {
    if (new RegExp(`^${target}\\s*:`, "m").test(body)) return `make ${target}`;
  }
  return null;
}

function ciConfigCommand(root: string): string | null {
  const dir = join(root, ".github", "workflows");
  if (!existsSync(dir)) return null;
  let names: string[] = [];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return null;
  }
  for (const name of names) {
    if (!/\.ya?ml$/i.test(name)) continue;
    let body = "";
    try {
      body = readFileSync(join(dir, name), "utf-8");
    } catch {
      continue;
    }
    for (const line of body.split(/\r?\n/)) {
      const match = /^\s*(?:-\s*)?run:\s*(.+?)\s*$/.exec(line);
      const command = (match?.[1] ?? "").replace(/^["']|["']$/g, "").trim();
      if (command !== "" && /\btest\b/.test(command)) return command;
    }
  }
  return null;
}

function testingGuideCommand(root: string): string | null {
  const path = join(root, "docs", "testing.md");
  if (!existsSync(path)) return null;
  let body = "";
  try {
    body = readFileSync(path, "utf-8");
  } catch {
    return null;
  }
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    /^#{1,6}\s+test protocol\b/i.test(line.trim()),
  );
  if (start === -1) return null;
  let inAlways = false;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s+/.test(line)) break;
    if (/run (?:these|this) always/i.test(line)) {
      inAlways = true;
      continue;
    }
    if (!inAlways) continue;
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item === null) {
      if (line.trim() !== "") inAlways = false;
      continue;
    }
    const command = /`([^`]+)`/.exec(item[1] ?? "")?.[1]?.trim() ?? "";
    if (command !== "") return command;
  }
  return null;
}

/**
 * Detect the project's CI command from its repo tooling: the package scripts
 * first, then a Makefile target, then the CI workflow, then the `docs/testing.md`
 * protocol's "run these always" list. Null when none names one.
 */
export function detectCiCommand(root: string): CiDetection {
  const packageScript = packageScriptCommand(root);
  if (packageScript !== null)
    return { command: packageScript, source: "package-scripts" };
  const make = makefileCommand(root);
  if (make !== null) return { command: make, source: "makefile" };
  const config = ciConfigCommand(root);
  if (config !== null) return { command: config, source: "ci-config" };
  const guide = testingGuideCommand(root);
  if (guide !== null) return { command: guide, source: "testing-guide" };
  return { command: null, source: "none" };
}

// ─── Types ────────────────────────────────────────────────────────────────────

/** The close-out steps, in the order they run. */
export type CloseoutStepName =
  | "ci"
  | "harvest"
  | "changelog"
  | "done"
  | "finalizable"
  | "note"
  | "push"
  | "tag";

/** What one close-out returns: the ticket closed, or a named human stop. */
export type CloseoutOutcome = "closed" | "ci-red" | "failed";

export interface CloseoutResult {
  ok: boolean;
  outcome: CloseoutOutcome;
  ticket: string;
  /** The last step the close-out reached. */
  step: CloseoutStepName;
  reason: string;
  /** The CI command the gate ran, or null when none could be detected. */
  ciCommand: string | null;
  ciSource: CiSource;
  /** How many times the gate ran: once, or twice after a fix-forward step. */
  ciAttempts: number;
  /** True when a red gate dispatched the fix-forward step. */
  fixForward: boolean;
  /** The documentation paths the harvest worker updated and the code committed. */
  documentationUpdates: string[];
  /** The effort graph's anomalies, as the finalizable check surfaced them. */
  anomalies: string[];
  /** The commit subjects the close-out made. */
  commits: string[];
  pushed: boolean;
  /** The completion tag, or null before it was created. */
  tag: string | null;
}

export interface CloseoutDeps {
  cwd: string;
  events: DelegationEventBus;
  git: GitRun;
  run: CommandRun;
  /** Explicit settings paths, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  ownerRunId?: string;
  /** The timeout each close-out agent step gets. */
  timeoutMs?: number;
  /** The operator stop signal: an aborted run halts at the next step boundary. */
  signal?: AbortSignal;
}

export interface CloseoutInput {
  effort: string;
  ticket: string;
  /** The ticket title the changelog entry carries. */
  title: string;
  /** The profile's brief: the effort branch the push names and the push policy. */
  brief: Pick<ChainBrief, "effortBranch" | "pushPolicy">;
  /** The ticket's dependency level, carried on the close-out dispatches' journal rows. */
  level?: number | null;
}

/** What one level-close reconcile returns. */
export type LevelReconcileOutcome = "reconciled" | "skipped" | "failed";

export interface LevelReconcileResult {
  ok: boolean;
  outcome: LevelReconcileOutcome;
  /** The dependency level that closed, lowest first. */
  level: number;
  tickets: string[];
  reason: string;
  /** The corrected architecture sections the reconciler named and the code wrote. */
  sections: string[];
  /** True when the design changed throughout and the whole body was written. */
  wholeBody: boolean;
  /** The corrected specification sections the reconciler named and the code wrote. */
  specSections: string[];
  attempts: number;
  /** The node ids the reconcile dispatches carried. */
  nodeIds: string[];
  commits: string[];
}

export interface LevelReconcileDeps {
  cwd: string;
  events: DelegationEventBus;
  git: GitRun;
  ownerRunId?: string;
  timeoutMs?: number;
  /** Explicit settings paths for the per-role model map, for tests; production reads the default seam. */
  settingsDeps?: ReadGateConfigDeps;
  /** The operator stop signal: an aborted run halts at the next step boundary. */
  signal?: AbortSignal;
}

export interface LevelReconcileInput {
  effort: string;
  level: number;
  tickets: Array<{ slug: string; subtype: string | null }>;
  brief: Pick<ChainBrief, "effortBranch">;
}

interface CiFixFields {
  fixed: boolean;
  changed_paths: string[];
}

interface HarvestFields {
  documentation_updates: string[];
  ticket_note: string;
}

export interface ReconcileFields {
  sections: Array<{ section: string; body: string }>;
  whole_body?: string;
  spec_sections?: Array<{ section: string; body: string }>;
}

// ─── Small helpers ────────────────────────────────────────────────────────────

/** An output excerpt short enough to ride one pointer line. */
function excerpt(output: string, limit = 1200): string {
  return cutTo(output.trim(), limit);
}

/**
 * The anomalies the finalizable check appended to its answer: the bullet lines
 * of its `## Anomalies` section, each as the check rendered it.
 */
export function anomaliesOf(text: string): string[] {
  const at = text.indexOf("## Anomalies");
  if (at === -1) return [];
  return text
    .slice(at + "## Anomalies".length)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim());
}

/** The changelog body: the harvest note when it gave one, else the ticket's title line. */
export function changelogBody(title: string, note: string): string {
  const trimmed = note.trim();
  return trimmed !== "" ? trimmed : `Landed ${title}.`;
}

/** One commit of the named paths; returns the subject when a commit was made. */
export async function commitPaths(
  git: LoopGit,
  paths: readonly string[],
  message: string,
): Promise<string | null> {
  await git.add(paths);
  const committed = await git.commit(message);
  return committed ? message : null;
}

// ─── The inlined close-out ────────────────────────────────────────────────────

/**
 * Close out one landed ticket, from code. Never throws: a writer refusal, a red
 * CI gate, a failed step, and a git failure all resolve to a `CloseoutResult`
 * carrying the step that stopped and why.
 */
export async function closeOutTicket(
  deps: CloseoutDeps,
  input: CloseoutInput,
): Promise<CloseoutResult> {
  const root = findRoot(deps.cwd);
  const git = createLoopGit(deps.git);
  const tickets = ticketTools();
  const artifacts = artifactTools();
  const { effort, ticket, title, brief } = input;
  const timeoutMs = deps.timeoutMs ?? CLOSEOUT_STEP_TIMEOUT_MS;
  const architectureRel = `docs/tasks/${effort}/architecture.md`;
  const ticketDocRel = `docs/tasks/${effort}/tickets/${ticket}/ticket.md`;

  const result: CloseoutResult = {
    ok: false,
    outcome: "failed",
    ticket,
    step: "ci",
    reason: "",
    ciCommand: null,
    ciSource: "none",
    ciAttempts: 0,
    fixForward: false,
    documentationUpdates: [],
    anomalies: [],
    commits: [],
    pushed: false,
    tag: null,
  };

  const stop = (
    outcome: CloseoutOutcome,
    step: CloseoutStepName,
    reason: string,
  ): CloseoutResult => {
    result.outcome = outcome;
    result.step = step;
    result.reason = reason;
    result.ok = false;
    return result;
  };

  // ── 1. The CI gate, with one fix-forward step when it is red. The declared
  //      commands run in config order when the repository has a command config;
  //      otherwise today's single-command heuristic is the fallback. ──────────
  interface GateCommand {
    name: string;
    line: string;
    timeoutMs: number;
  }
  type GateAnswer =
    | { ok: true }
    | { ok: false; error: string }
    | { ok: false; failure: { command: string; code: number; output: string } };
  const config = readCommandConfig(root, deps.settingsDeps ?? {});
  const defaultCommandTimeout = deps.timeoutMs ?? CI_COMMAND_TIMEOUT_MS;
  let commands: GateCommand[];
  if (config.entries.length > 0) {
    commands = config.entries.map((entry) => ({
      name: entry.name,
      line: entry.line,
      timeoutMs: entry.timeoutMs ?? defaultCommandTimeout,
    }));
    result.ciCommand = commands.map((command) => command.line).join(" && ");
    result.ciSource = "commands";
  } else {
    const detection = detectCiCommand(root);
    result.ciCommand = detection.command;
    result.ciSource = detection.source;
    if (detection.command === null) {
      return stop(
        "failed",
        "ci",
        "no CI command could be detected from the package scripts, a Makefile, the CI workflow, or the docs/testing.md protocol",
      );
    }
    commands = [
      { name: "ci", line: detection.command, timeoutMs: defaultCommandTimeout },
    ];
  }
  const runGate = async (): Promise<GateAnswer> => {
    result.ciAttempts += 1;
    for (const command of commands) {
      let outcome: CommandOutcome;
      try {
        outcome = await deps.run(command.line, command.timeoutMs);
      } catch (error) {
        return { ok: false, error: messageOf(error) };
      }
      if (outcome.code !== 0) {
        return {
          ok: false,
          failure: {
            command: command.line,
            code: outcome.code,
            output: typeof outcome.output === "string" ? outcome.output : "",
          },
        };
      }
    }
    return { ok: true };
  };

  let gate = await runGate();
  if (!gate.ok) {
    if ("error" in gate)
      return stop("failed", "ci", `the CI gate could not run: ${gate.error}`);
    result.fixForward = true;
    const failure = gate.failure;
    const failureDetail = excerpt(failure.output);
    const fixRequest = ciFixRequest({
      effort,
      ticket,
      ...(input.level !== undefined ? { level: input.level } : {}),
      pointers: {
        ...(brief.effortBranch !== null ? { branch: brief.effortBranch } : {}),
        failing_tests: [`${failure.command} exited ${failure.code}`],
        ...(failureDetail !== "" ? { context: failureDetail } : {}),
      },
    });
    const fixed = await dispatchStep<CiFixFields>(
      deps,
      fixRequest,
      CI_FIX_FIELDS_SCHEMA,
      timeoutMs,
    );
    if (!fixed.ok) {
      const why = `the CI fix-forward step failed: ${fixed.detail}`;
      appendRepairRow(
        effort,
        {
          ticket,
          trigger: "ci",
          outcome: "unrepairable",
          changed_paths: [],
          reason: why,
          detail: failureDetail,
        },
        root,
      );
      return stop("failed", "ci", why);
    }
    const fixedPaths = Array.isArray(fixed.fields.changed_paths)
      ? fixed.fields.changed_paths.filter(
          (path) => typeof path === "string" && path.trim() !== "",
        )
      : [];
    if (fixedPaths.length > 0) {
      try {
        const commit = await commitPaths(
          git,
          fixedPaths,
          `fix(ci): repair the CI gate for ${ticket}`,
        );
        if (commit !== null) result.commits.push(commit);
      } catch (error) {
        const why = `the CI repair could not be committed: ${messageOf(error)}`;
        appendRepairRow(
          effort,
          {
            ticket,
            trigger: "ci",
            outcome: "unrepairable",
            changed_paths: [],
            reason: why,
            detail: failureDetail,
          },
          root,
        );
        return stop("failed", "ci", why);
      }
    }
    gate = await runGate();
    if (!gate.ok) {
      if ("error" in gate) {
        const why = `the CI gate could not run: ${gate.error}`;
        appendRepairRow(
          effort,
          {
            ticket,
            trigger: "ci",
            outcome: "unrepairable",
            changed_paths: fixedPaths,
            reason: why,
            detail: failureDetail,
          },
          root,
        );
        return stop("failed", "ci", why);
      }
      const detail = excerpt(gate.failure.output);
      const reason =
        `the CI gate is still red after one fix-forward attempt: '${gate.failure.command}' exited ${gate.failure.code}` +
        (detail === "" ? "" : `: ${detail}`);
      appendRepairRow(
        effort,
        {
          ticket,
          trigger: "ci",
          outcome: "unrepairable",
          changed_paths: fixedPaths,
          reason,
          detail: failureDetail,
        },
        root,
      );
      return stop("ci-red", "ci", reason);
    }
    appendRepairRow(
      effort,
      {
        ticket,
        trigger: "ci",
        outcome: "repaired",
        changed_paths: fixedPaths,
        reason: "the CI fix-forward repaired the gate",
        detail: failureDetail,
      },
      root,
    );
  }

  // ── 2. The knowledge harvest, and the commit of its documentation updates ─
  const harvest = await dispatchStep<HarvestFields>(
    deps,
    harvestRequest({
      effort,
      ticket,
      ...(input.level !== undefined ? { level: input.level } : {}),
      pointers: {
        ...(existsSync(join(root, architectureRel))
          ? { architecture: architectureRel }
          : {}),
        ...(brief.effortBranch !== null ? { branch: brief.effortBranch } : {}),
        ticket_doc: ticketDocRel,
      },
    }),
    HARVEST_FIELDS_SCHEMA,
    timeoutMs,
  );
  if (!harvest.ok) {
    return stop(
      "failed",
      "harvest",
      `the knowledge harvest step failed: ${harvest.detail}`,
    );
  }
  const updates = [...harvest.fields.documentation_updates];
  result.documentationUpdates = updates;
  if (updates.length > 0) {
    try {
      const commit = await commitPaths(
        git,
        updates,
        `docs(ticket): harvest knowledge for ${ticket}`,
      );
      if (commit !== null) result.commits.push(commit);
    } catch (error) {
      return stop(
        "failed",
        "harvest",
        `the harvest documentation updates could not be committed: ${messageOf(error)}`,
      );
    }
  }
  const note = harvest.fields.ticket_note;

  // ── 3. The changelog entry, before the done-marking ───────────────────────
  try {
    await tickets.tw_write_changelog.execute(
      { slug: ticket, title, content: changelogBody(title, note) },
      { directory: root },
    );
  } catch (error) {
    return stop(
      "failed",
      "changelog",
      `the changelog writer refused: ${messageOf(error)}`,
    );
  }

  // ── 4. The done-marking, after the changelog references the slug ──────────
  try {
    await tickets.tw_mark_done.execute(
      { selector: ticket },
      { directory: root },
    );
  } catch (error) {
    return stop(
      "failed",
      "done",
      `the done writer refused: ${messageOf(error)}`,
    );
  }

  // ── 5. The finalizable check, with any anomaly surfaced ───────────────────
  try {
    const checked = await artifacts.tw_finalizable.execute(
      { selector: ticket },
      { directory: root },
    );
    result.anomalies = anomaliesOf(typeof checked === "string" ? checked : "");
  } catch (error) {
    return stop(
      "failed",
      "finalizable",
      `the finalizable check refused: ${messageOf(error)}`,
    );
  }

  // ── 6. The cleared state pointer and the ticket note, in one commit ───────
  try {
    await tickets.tw_state_set.execute(
      { field: "task", value: "null" },
      { directory: root },
    );
    await tickets.tw_write_ticket_note.execute(
      { selector: ticket, note },
      { directory: root },
    );
  } catch (error) {
    return stop(
      "failed",
      "note",
      `the ticket note could not be written: ${messageOf(error)}`,
    );
  }
  try {
    const commit = await commitPaths(
      git,
      ["docs/tasks/"],
      `docs(ticket): note ${ticket}`,
    );
    if (commit !== null) result.commits.push(commit);
  } catch (error) {
    return stop(
      "failed",
      "note",
      `the note and pointer could not be committed: ${messageOf(error)}`,
    );
  }

  // ── 7. The push step the profile's push policy renders ────────────────────
  if (brief.pushPolicy === "always" && brief.effortBranch !== null) {
    try {
      await git.push(brief.effortBranch);
      result.pushed = true;
    } catch (error) {
      return stop(
        "failed",
        "push",
        `the push step failed: ${messageOf(error)}`,
      );
    }
  }

  // ── 8. The completion tag, unsigned and local ─────────────────────────────
  try {
    result.tag = await git.createTag("complete", ticket);
  } catch (error) {
    return stop(
      "failed",
      "tag",
      `the completion tag could not be created: ${messageOf(error)}`,
    );
  }

  result.step = "tag";
  result.outcome = "closed";
  result.ok = true;
  result.reason = "";
  return result;
}

// ─── The level-close reconcile ────────────────────────────────────────────────

/** The deviation reports of the named tickets, as repo-relative paths. */
export function deviationReportsOf(
  root: string,
  effort: string,
  tickets: readonly string[],
): string[] {
  const found: string[] = [];
  for (const slug of tickets) {
    const dir = join(
      root,
      "docs",
      "tasks",
      effort,
      "tickets",
      slug,
      "deviation-reports",
    );
    if (!existsSync(dir)) continue;
    let names: string[] = [];
    try {
      names = readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(dir, name);
      try {
        if (!statSync(path).isFile() || !name.endsWith(".md")) continue;
      } catch {
        continue;
      }
      found.push(relPosix(root, path));
    }
  }
  return found;
}

/**
 * The corrected sections the two effort-root writers take, one write each. A
 * whole architecture body answer is one write of the whole document; otherwise
 * each section body replaces its own section and leaves the rest of the
 * document alone. Specification sections always take the section-scoped
 * specification writer, beside the architecture writer, so no worker ever owns
 * either document.
 */
export async function writeReconciled(
  root: string,
  effort: string,
  fields: ReconcileFields,
): Promise<{ sections: string[]; wholeBody: boolean; specSections: string[] }> {
  const tools = effortTools();
  const architecture = tools.tw_write_architecture;
  const spec = tools.tw_write_spec;
  const wholeBody =
    typeof fields.whole_body === "string" ? fields.whole_body.trim() : "";
  const sections: string[] = [];
  if (wholeBody !== "") {
    await architecture.execute(
      { selector: effort, content: wholeBody },
      { directory: root },
    );
  } else {
    for (const entry of fields.sections) {
      await architecture.execute(
        { selector: effort, content: entry.body, section: entry.section },
        { directory: root },
      );
      sections.push(entry.section);
    }
  }
  const specSections: string[] = [];
  for (const entry of fields.spec_sections ?? []) {
    await spec.execute(
      { selector: effort, content: entry.body, section: entry.section },
      { directory: root },
    );
    specSections.push(entry.section);
  }
  return { sections, wholeBody: wholeBody !== "", specSections };
}

/**
 * The `spec` pointer a reconcile request carries: named only when the effort
 * holds a specification document, because the reconciler could only be refused
 * for a missing document and `git add` rejects a path that does not exist. The
 * effort-root writers always create the specification beside an architecture,
 * so this guard is defensive; the level close, the end-of-effort reconcile,
 * and the pre-review reconcile all use it so one effort reconciles the same
 * way whichever caller runs it.
 */
export function reconcileSpecPointer(
  root: string,
  effort: string,
): { spec?: string } {
  const rel = `docs/tasks/${effort}/spec.md`;
  return isFile(join(root, rel)) ? { spec: rel } : {};
}

/**
 * The effort-root documents a reconcile commits: the ones the effort actually
 * holds, so an effort with an architecture and no specification commits its
 * architecture alone.
 */
export function reconcileCommitPaths(root: string, effort: string): string[] {
  const base = `docs/tasks/${effort}`;
  return [`${base}/architecture.md`, `${base}/spec.md`].filter((rel) =>
    isFile(join(root, rel)),
  );
}

/**
 * Reconcile the architecture and specification at the close of one dependency
 * level. A level whose tickets hold no recorded deviation row naming a
 * divergence skips, such as one whose every ticket reported clean or climbed
 * before the deviation step ran; a legacy empty row is ignored. The request names the `spec`
 * pointer only when the effort has a specification document, and the commit
 * holds the documents that exist, so an effort with an architecture and no
 * specification reconciles and commits its architecture alone. A reconcile
 * failure is retried once; a second failure stops to the operator, and so do a
 * stated stop from the child and a refusal from either effort-root writer.
 */
export async function reconcileLevel(
  deps: LevelReconcileDeps,
  input: LevelReconcileInput,
): Promise<LevelReconcileResult> {
  const root = findRoot(deps.cwd);
  const timeoutMs = deps.timeoutMs ?? CLOSEOUT_STEP_TIMEOUT_MS;
  const tickets = input.tickets.map((t) => t.slug);
  const result: LevelReconcileResult = {
    ok: false,
    outcome: "failed",
    level: input.level,
    tickets,
    reason: "",
    sections: [],
    wholeBody: false,
    specSections: [],
    attempts: 0,
    nodeIds: [],
    commits: [],
  };

  const levelTickets = new Set(tickets);
  const recordedDeviation = deviationRows(input.effort, root).some(
    (row) => levelTickets.has(row.ticket) && !isEmptyDeviationRow(row),
  );
  if (!recordedDeviation) {
    result.ok = true;
    result.outcome = "skipped";
    result.reason =
      "the level holds no recorded deviations, so there is nothing to reconcile";
    return result;
  }

  const git = createLoopGit(deps.git);
  const architectureRel = `docs/tasks/${input.effort}/architecture.md`;
  const composed = reconcileRequest({
    effort: input.effort,
    // A level close runs inside the ticket phase, not at the effort's end.
    phase: "implement-ticket",
    pointers: {
      architecture: architectureRel,
      ...(input.brief.effortBranch !== null
        ? { base: input.brief.effortBranch }
        : {}),
      deviation_reports: deviationReportsOf(root, input.effort, tickets),
      deviations: deviationBrief(input.effort, root),
      ...reconcileSpecPointer(root, input.effort),
    },
  });

  let lastReason = "the reconcile step failed";
  for (let attempt = 0; attempt < 2; attempt++) {
    result.attempts += 1;
    const dispatched = await dispatchStep<ReconcileFields>(
      deps,
      composed,
      RECONCILE_FIELDS_SCHEMA,
      timeoutMs,
    );
    result.nodeIds.push(dispatched.nodeId);
    if (!dispatched.ok) {
      // A cancelled delegation and a stated stop from the child are the
      // operator's answer, never a failure to retry.
      if (
        dispatched.status === "cancelled" ||
        dispatched.status === "blocked"
      ) {
        result.reason = dispatched.detail;
        return result;
      }
      lastReason = dispatched.detail;
      continue;
    }
    try {
      const written = await writeReconciled(
        root,
        input.effort,
        dispatched.fields,
      );
      result.sections = written.sections;
      result.wholeBody = written.wholeBody;
      result.specSections = written.specSections;
    } catch (error) {
      result.outcome = "failed";
      result.reason = `the reconcile writer refused: ${messageOf(error)}`;
      return result;
    }
    if (
      result.sections.length === 0 &&
      !result.wholeBody &&
      result.specSections.length === 0
    ) {
      result.ok = true;
      result.outcome = "reconciled";
      result.reason = "";
      return result;
    }
    try {
      // Architecture and specification changes are committed together, over
      // the documents the effort actually holds: the architecture writer's
      // archival note on the spec rides the same write, and a spec-less
      // effort commits its architecture alone.
      const commit = await commitPaths(
        git,
        reconcileCommitPaths(root, input.effort),
        `docs(architecture): reconcile level ${input.level} of ${input.effort}`,
      );
      if (commit !== null) result.commits.push(commit);
    } catch (error) {
      result.outcome = "failed";
      result.reason = `the reconciled architecture and specification could not be committed: ${messageOf(error)}`;
      return result;
    }
    result.ok = true;
    result.outcome = "reconciled";
    result.reason = "";
    return result;
  }

  result.outcome = "failed";
  result.reason = `the reconcile step failed twice: ${lastReason}`;
  return result;
}
