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
 */

import { messageOf } from "../core/err.js";
import { normalizeRemote, type TrunkMergeMode } from "../core/repo-gate.js";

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
export function pullRequestInstruction(effortBranch: string, trunk: string): string {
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
export async function ghReady(run: ProviderCommandRun, cwd: string): Promise<string | null> {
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
    return { ok: false, url: null, reason: `gh pr create could not run (${messageOf(error)})` };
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
    return { ok: false, url: null, reason: "gh pr create reported no pull request URL" };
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
export function shortPullRequestBody(title: string, tickets: readonly LandedTicket[]): string {
  const lines = [
    `# ${title}`,
    "",
    "The effort's tickets are landed, reviewed, and archived.",
  ];
  if (tickets.length > 0) {
    lines.push("", "## Landed tickets", "");
    for (const ticket of tickets) lines.push(`- ${ticket.slug}: ${ticket.title}`);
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

  if (input.effortBranch === null) return fallback("the profile names no effort branch");
  // The push-policy gate: a pull request needs the branch pushed, so a policy
  // that names no push command goes no further.
  if (!pushNamesCommand(input.pushPolicy)) {
    return fallback(`the push policy '${input.pushPolicy ?? "never"}' names no push command`);
  }
  // Today's handoff pushes the effort branch when the push step names a
  // command, whether or not a pull request follows: the push comes first.
  try {
    await deps.push(input.effortBranch);
  } catch (error) {
    return fallback(`the push of '${input.effortBranch}' failed: ${messageOf(error)}`);
  }
  const provider = detectProvider(input.origin);
  if (provider === null) {
    return fallback(
      input.origin === null
        ? "no origin remote was found"
        : `the origin host '${remoteHost(input.origin) ?? "unknown"}' is not recognised`,
    );
  }
  const notReady = await ghReady(deps.run, deps.cwd);
  if (notReady !== null) return fallback(notReady);
  const opened = await openPullRequest(deps.run, deps.cwd, {
    branch: input.effortBranch,
    trunk: input.trunk,
    title: input.title,
    body: input.body,
    ...(input.bodyFile !== undefined ? { bodyFile: input.bodyFile } : {}),
  });
  if (!opened.ok || opened.url === null) {
    return fallback(opened.reason || "gh pr create reported no pull request URL");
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
