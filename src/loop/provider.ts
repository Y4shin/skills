/**
 * The provider-aware landing: host detection from the normalised origin, the
 * push-policy gate, the `gh` invocation, and the printed pull-request
 * instruction every fallback ends at.
 *
 * Only GitHub ships end to end: the host of the normalised origin must be
 * exactly `github.com`. Any other host, a missing or unauthenticated `gh`, a
 * failed call, or a push policy that names no push command ends at the printed
 * instruction, which is today's handoff behaviour. The landing never merges or
 * deletes the effort branch: approval and merge stay the operator's acts.
 *
 * The module also owns the pull-request body: `preparePullRequestBody`
 * dispatches the `loop-pr-writer` agent with the `pr` skill attached, given
 * the effort branch's diff against the trunk and the changeset entries the
 * close wrote, writes the returned title and body to `pr-body.md` and
 * `pr-title.txt` under the effort's `.work/` directory (reused by a rerun),
 * and falls back to the short composed body when the dispatch fails.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { readStagedEntries, readWorkspace } from "../core/changesets.js";
import { messageOf } from "../core/err.js";
import type { GitRun } from "../core/git-profile.js";
import {
  normalizeRemote,
  type ReadGateConfigDeps,
  type TrunkMergeMode,
} from "../core/repo-gate.js";
import { oneLine } from "../core/shape.js";
import { isDir, isFile, readText, relPosix } from "../tools/support.js";
import { dispatchStep, type DelegationEventBus } from "./delegation.js";
import { PR_WRITER_FIELDS_SCHEMA, prWriterRequest } from "./steps.js";

/** The only host recognised today: the host of the normalised origin. */
export const GITHUB_HOST = "github.com";

/** A recognised hosting provider. The seam is keyed on the host, so a second one is another id. */
export type ProviderId = "github";

/** What one command run reports: the exit code and the two output streams. */
export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs one argv command in a working directory; the session's exec seam in production. */
export type ProviderCommandRun = (
  command: string,
  args: string[],
  cwd: string,
) => Promise<CommandResult>;

/**
 * The host segment of a normalised remote: `normalizeRemote` already strips
 * scheme, user, port, `.git`, and trailing slash and lowercases the host, so
 * the host is the first segment and nothing new reads the remote.
 */
export function remoteHost(origin: string | null): string | null {
  if (origin === null) return null;
  const normalized = normalizeRemote(origin);
  const host = normalized.split("/")[0] ?? "";
  return host === "" ? null : host;
}

/** The hosting provider the origin names, or null when the host is unrecognised. */
export function detectProvider(origin: string | null): ProviderId | null {
  return remoteHost(origin) === GITHUB_HOST ? "github" : null;
}

/**
 * The push-policy gate: a pull request needs the branch pushed, so the policy
 * must name a push command; a policy that names none ends at the instruction.
 */
export function pushNamesCommand(pushPolicy: string | null): boolean {
  return pushPolicy === "always";
}

/** Today's printed pull-request instruction, with both names filled in from the brief. */
export function pullRequestInstruction(
  effortBranch: string,
  trunk: string,
): string {
  return (
    `Open a pull request from \`${effortBranch}\` into \`${trunk}\`: ` +
    `the effort's tickets are landed, reviewed, and archived.`
  );
}

/** The title and the body source of one pull request. */
export interface PullRequestInput {
  branch: string;
  trunk: string;
  title: string;
  /** The inline body, used when no body file is named. */
  body?: string;
  /** The body file path, preferred over the inline body when present. */
  bodyFile?: string;
}

/**
 * The `gh pr create` argument list: the base trunk, the head branch, the
 * title, and the body from the file when one is named or inline otherwise.
 */
export function ghPullRequestArgs(input: PullRequestInput): string[] {
  const args = [
    "pr",
    "create",
    "--base",
    input.trunk,
    "--head",
    input.branch,
    "--title",
    input.title,
  ];
  if (input.bodyFile !== undefined) args.push("--body-file", input.bodyFile);
  else args.push("--body", input.body ?? "");
  return args;
}

/** Whether `gh` is installed and authenticated; null when ready, else the reason. */
export async function ghReady(
  run: ProviderCommandRun,
  cwd: string,
): Promise<string | null> {
  try {
    const version = await run("gh", ["--version"], cwd);
    if (version.code !== 0) return "the gh CLI is not installed";
  } catch (error) {
    return `the gh CLI is not installed (${messageOf(error)})`;
  }
  try {
    const auth = await run("gh", ["auth", "status"], cwd);
    if (auth.code !== 0) return "the gh CLI is not authenticated";
  } catch (error) {
    return `the gh CLI is not authenticated (${messageOf(error)})`;
  }
  return null;
}

/** What `gh pr create` answered: the reported URL, or why it did not open one. */
export interface OpenPullRequestResult {
  ok: boolean;
  url: string | null;
  reason: string;
}

/** The pull-request URL `gh pr create` prints among its output. */
const PULL_REQUEST_URL = /https?:\/\/\S+\/pull\/\d+/;

/** Run `gh pr create` and read the URL it reports. Never throws. */
export async function openPullRequest(
  run: ProviderCommandRun,
  cwd: string,
  input: PullRequestInput,
): Promise<OpenPullRequestResult> {
  let result: CommandResult;
  try {
    result = await run("gh", ghPullRequestArgs(input), cwd);
  } catch (error) {
    return {
      ok: false,
      url: null,
      reason: `gh pr create could not run (${messageOf(error)})`,
    };
  }
  if (result.code !== 0) {
    const detail = `${result.stderr}\n${result.stdout}`.trim();
    return {
      ok: false,
      url: null,
      reason:
        `gh pr create failed (exit ${result.code})` +
        (detail === "" ? "" : `: ${detail}`),
    };
  }
  const match = `${result.stdout}\n${result.stderr}`.match(PULL_REQUEST_URL);
  if (match === null) {
    return {
      ok: false,
      url: null,
      reason: "gh pr create reported no pull request URL",
    };
  }
  return { ok: true, url: match[0], reason: "" };
}

/** One landed ticket the short pull-request body lists. */
export interface LandedTicket {
  slug: string;
  title: string;
}

/**
 * The short pull-request body composed in code from the effort title and the
 * landed ticket list: the fallback the landing passes when no richer body was
 * written.
 */
export function shortPullRequestBody(
  title: string,
  tickets: readonly LandedTicket[],
): string {
  const lines = [
    `# ${title}`,
    "",
    "The effort's tickets are landed, reviewed, and archived.",
  ];
  if (tickets.length > 0) {
    lines.push("", "## Landed tickets", "");
    for (const ticket of tickets)
      lines.push(`- ${ticket.slug}: ${ticket.title}`);
  }
  return lines.join("\n");
}

/** Everything one landing reads from the profile and the repository. */
export interface LandEffortInput {
  effortBranch: string | null;
  trunk: string;
  trunkMerge: TrunkMergeMode;
  pushPolicy: string | null;
  origin: string | null;
  title: string;
  body: string;
  /** A written body file, preferred over the inline body when present. */
  bodyFile?: string;
  /**
   * The `gh` readiness answer the caller already read: null when ready, the
   * reason otherwise. Absent reads readiness here; passing the answer keeps a
   * landing to one readiness check instead of two.
   */
  ghNotReady?: string | null;
}

/** The seams the landing runs through: the command runner and the git push. */
export interface LandEffortDeps {
  cwd: string;
  run: ProviderCommandRun;
  push: (branch: string) => Promise<void>;
}

/** What one landing did: nothing local, an opened pull request, or the instruction. */
export type LandEffortResult =
  | { kind: "local"; text: string }
  | {
      kind: "opened";
      provider: ProviderId;
      url: string;
      branch: string;
      trunk: string;
      text: string;
    }
  | {
      kind: "instruction";
      reason: string;
      branch: string | null;
      trunk: string;
      instruction: string;
      text: string;
    };

/**
 * Land the effort branch per the profile's trunk-merge mode. `local` is
 * untouched (the tool opens nothing and leaves the local merge to the phase).
 * `handoff` pushes the effort branch when the push policy names a push
 * command, then opens a pull request on a recognised host with an
 * authenticated `gh`, reporting the URL; every other outcome ends at the
 * printed instruction. It never merges or deletes the effort branch.
 */
export async function landEffort(
  deps: LandEffortDeps,
  input: LandEffortInput,
): Promise<LandEffortResult> {
  if (input.trunkMerge !== "handoff") {
    // Local mode is untouched: the phase performs the merge and branch
    // deletion itself, so the landing tool opens nothing and touches no
    // branch.
    return {
      kind: "local",
      text:
        `trunkMerge is '${input.trunkMerge}': no pull request is opened and the effort branch is ` +
        `left untouched; the phase performs the local landing (merge with the profile's merge flag, ` +
        `delete the effort branch, and push per the push step).`,
    };
  }

  const fallback = (reason: string): LandEffortResult => {
    if (input.effortBranch === null) {
      return {
        kind: "instruction",
        reason,
        branch: null,
        trunk: input.trunk,
        instruction: "",
        text: `No pull request was opened (${reason}); the profile names no effort branch to open one from.`,
      };
    }
    const instruction = pullRequestInstruction(input.effortBranch, input.trunk);
    return {
      kind: "instruction",
      reason,
      branch: input.effortBranch,
      trunk: input.trunk,
      instruction,
      text: `No pull request was opened (${reason}). ${instruction}`,
    };
  };

  if (input.effortBranch === null)
    return fallback("the profile names no effort branch");
  // The push-policy gate: a pull request needs the branch pushed, so a policy
  // that names no push command goes no further.
  if (!pushNamesCommand(input.pushPolicy)) {
    return fallback(
      `the push policy '${input.pushPolicy ?? "never"}' names no push command`,
    );
  }
  // Today's handoff pushes the effort branch when the push step names a
  // command, whether or not a pull request follows: the push comes first.
  try {
    await deps.push(input.effortBranch);
  } catch (error) {
    return fallback(
      `the push of '${input.effortBranch}' failed: ${messageOf(error)}`,
    );
  }
  const provider = detectProvider(input.origin);
  if (provider === null) {
    return fallback(
      input.origin === null
        ? "no origin remote was found"
        : `the origin host '${remoteHost(input.origin) ?? "unknown"}' is not recognised`,
    );
  }
  const notReady =
    input.ghNotReady !== undefined
      ? input.ghNotReady
      : await ghReady(deps.run, deps.cwd);
  if (notReady !== null) return fallback(notReady);
  const opened = await openPullRequest(deps.run, deps.cwd, {
    branch: input.effortBranch,
    trunk: input.trunk,
    title: input.title,
    body: input.body,
    ...(input.bodyFile !== undefined ? { bodyFile: input.bodyFile } : {}),
  });
  if (!opened.ok || opened.url === null) {
    return fallback(
      opened.reason || "gh pr create reported no pull request URL",
    );
  }
  return {
    kind: "opened",
    provider,
    url: opened.url,
    branch: input.effortBranch,
    trunk: input.trunk,
    text: `Opened a pull request from ${input.effortBranch} into ${input.trunk}: ${opened.url}`,
  };
}

// ─── The pull-request body file and the body writer ──────────────────────────

/** The body file the landing writes under the effort's `.work/` directory. */
export const PR_BODY_FILE_NAME = "pr-body.md";

/** The title file beside the body file: the title stays out of the body. */
export const PR_TITLE_FILE_NAME = "pr-title.txt";

/** The diff file the body writer's request points at, beside the body file. */
export const PR_DIFF_FILE_NAME = "pr-diff.patch";

/** The timeout the body writer dispatch gets when a caller names none. */
export const PR_WRITER_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * The effort's directory: the archived one when it exists, else the live one.
 * The landing runs after the archive, so an archived effort is the normal case.
 */
export function effortBaseDir(root: string, effort: string): string {
  const archived = join(root, "docs", "tasks", "archive", effort);
  if (isDir(archived)) return archived;
  const live = join(root, "docs", "tasks", effort);
  if (isDir(live)) return live;
  return archived;
}

/** The pull-request body file the landing writes and a rerun reuses. */
export function prBodyPath(root: string, effort: string): string {
  return join(effortBaseDir(root, effort), ".work", PR_BODY_FILE_NAME);
}

/**
 * The body file's content: the trimmed body plus a trailing newline. The title
 * lives in `pr-title.txt`, so the posted body does not repeat the title as a
 * leading heading.
 */
export function renderPullRequestBody(body: string): string {
  return `${body.trim()}\n`;
}

/** The title file's content: the one-line title plus a trailing newline. */
export function renderPullRequestTitle(title: string): string {
  return `${oneLine(title)}\n`;
}

/** The changeset entries the close wrote, as one line; "" when none are readable. */
async function changesetEntriesLine(cwd: string): Promise<string> {
  const read = await readWorkspace(cwd);
  if (read.workspace === null) return "";
  const staged = await readStagedEntries(read.workspace);
  if (staged.refusal !== null) return "";
  return staged.entries
    .map(
      (entry) => `${entry.package} ${entry.level}: ${oneLine(entry.summary)}`,
    )
    .join("; ");
}

/** The fields the body writer returns: the pull request's title and body. */
export interface PrWriterFields {
  title: string;
  body: string;
}

/** The seams the body writer runs through: the bus, the git diff, and settings. */
export interface PullRequestBodyDeps {
  cwd: string;
  events?: DelegationEventBus;
  git?: GitRun;
  settingsDeps?: ReadGateConfigDeps;
  ownerRunId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** What the body writer is asked about: the effort, its branch, and the fallback. */
export interface PullRequestBodyInput {
  effort: string;
  effortBranch: string;
  trunk: string;
  /** The title the short fallback body carries: the effort title. */
  fallbackTitle: string;
  /** The short body composed from the effort title and the landed ticket list. */
  fallbackBody: string;
}

/** Where the landing's title and body came from: a written file, a dispatch, or the fallback. */
export type PullRequestBodySource = "reused" | "written" | "fallback";

/** What preparing the body answered: the title, the body, and the file when one is used. */
export interface PullRequestBodyResult {
  title: string;
  /** The inline body the landing passes when no body file is written. */
  body: string;
  /** The repo-relative body file path when one was written or reused. */
  bodyFile: string | null;
  source: PullRequestBodySource;
  /** Why the fallback ran; "" otherwise. */
  reason: string;
  /** The dispatch node id when the writer ran; null otherwise. */
  nodeId: string | null;
}

/**
 * Prepare the pull-request title and body before the landing opens a pull
 * request. A written `pr-body.md` under the effort's `.work/` is reused with
 * no dispatch, so a rerun reuses the first run's body; its title comes from the
 * `pr-title.txt` beside it, falling back to the effort title when that file is
 * missing or empty. Otherwise the body writer is dispatched with the `pr` skill
 * attached, its request pointing at the written diff of the effort branch
 * against the trunk and carrying the changeset entries the close wrote; its
 * answer is written to `pr-body.md` and `pr-title.txt`. A failed dispatch, a
 * whitespace-only body, or an empty written body file falls back to the short
 * composed body. Never throws.
 */
export async function preparePullRequestBody(
  deps: PullRequestBodyDeps,
  input: PullRequestBodyInput,
): Promise<PullRequestBodyResult> {
  const workDir = join(effortBaseDir(deps.cwd, input.effort), ".work");
  const bodyPath = join(workDir, PR_BODY_FILE_NAME);
  const titlePath = join(workDir, PR_TITLE_FILE_NAME);
  const bodyFileRel = relPosix(deps.cwd, bodyPath);
  const fallback = (
    reason: string,
    nodeId: string | null = null,
  ): PullRequestBodyResult => ({
    title: input.fallbackTitle,
    body: input.fallbackBody,
    bodyFile: null,
    source: "fallback",
    reason,
    nodeId,
  });

  // A written body file stands on a rerun: the dispatch does not run again,
  // the body comes from `pr-body.md` and the title from `pr-title.txt` beside
  // it (or the effort title when that file is missing or empty).
  if (isFile(bodyPath)) {
    let written: string;
    try {
      written = readText(bodyPath);
    } catch (error) {
      return fallback(
        `the written pull-request body could not be read: ${messageOf(error)}`,
      );
    }
    // A whitespace-only file is not a body: falling back beats posting an empty
    // pull-request body through `--body-file`.
    if (written.trim() === "") {
      return fallback("the written pull-request body file is empty");
    }
    let title = input.fallbackTitle;
    if (isFile(titlePath)) {
      try {
        const written = oneLine(readText(titlePath));
        if (written !== "") title = written;
      } catch {
        // An unreadable title file falls back to the effort title; the body is
        // still reused.
      }
    }
    return {
      title,
      body: "",
      bodyFile: bodyFileRel,
      source: "reused",
      reason: "",
      nodeId: null,
    };
  }

  if (deps.events === undefined) {
    return fallback(
      "the session offered no delegation bus for the body writer",
    );
  }

  // The effort branch's diff against the trunk is written beside the body so
  // the request can point at it: the task layer carries one line per pointer.
  let diffRel: string | null = null;
  if (deps.git !== undefined) {
    let diff = "";
    try {
      diff = await deps.git(["diff", `${input.trunk}...${input.effortBranch}`]);
    } catch {
      // A diff that cannot be read never fails the landing: the writer still
      // runs with the changeset entries it has.
    }
    if (diff.trim() !== "") {
      try {
        mkdirSync(workDir, { recursive: true });
        writeFileSync(join(workDir, PR_DIFF_FILE_NAME), diff, "utf-8");
        diffRel = relPosix(deps.cwd, join(workDir, PR_DIFF_FILE_NAME));
      } catch {
        diffRel = null;
      }
    }
  }

  const changesets = await changesetEntriesLine(deps.cwd);
  const dispatched = await dispatchStep<PrWriterFields>(
    {
      cwd: deps.cwd,
      events: deps.events,
      ...(deps.settingsDeps !== undefined
        ? { settingsDeps: deps.settingsDeps }
        : {}),
      ...(deps.ownerRunId !== undefined ? { ownerRunId: deps.ownerRunId } : {}),
      ...(deps.signal !== undefined ? { signal: deps.signal } : {}),
    },
    prWriterRequest({
      effort: input.effort,
      pointers: {
        ...(changesets !== "" ? { changesets } : {}),
        ...(diffRel !== null ? { diff: diffRel } : {}),
      },
    }),
    PR_WRITER_FIELDS_SCHEMA,
    deps.timeoutMs ?? PR_WRITER_TIMEOUT_MS,
  );
  if (!dispatched.ok) return fallback(dispatched.detail, dispatched.nodeId);
  const title = oneLine(dispatched.fields.title) || input.fallbackTitle;
  const body = dispatched.fields.body.trim();
  // The schema's `minLength: 1` admits a whitespace-only body; an empty body is
  // not written, so the landing posts the short composed body instead.
  if (body === "") {
    return fallback(
      "the body writer returned an empty body",
      dispatched.nodeId,
    );
  }
  try {
    mkdirSync(workDir, { recursive: true });
    // The title is written first and the body last, so the body file's
    // presence stays the sign that both files are written.
    writeFileSync(titlePath, renderPullRequestTitle(title), "utf-8");
    writeFileSync(bodyPath, renderPullRequestBody(body), "utf-8");
  } catch (error) {
    rmSync(titlePath, { force: true });
    return fallback(
      `the pull-request body file could not be written: ${messageOf(error)}`,
      dispatched.nodeId,
    );
  }
  return {
    title,
    body: "",
    bodyFile: bodyFileRel,
    source: "written",
    reason: "",
    nodeId: dispatched.nodeId,
  };
}
