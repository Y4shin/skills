/**
 * The crit session lifecycle: start or reconnect a review session in the
 * background, and watch a round finish.
 *
 * A review round blocks crit in the foreground until the reviewer finishes it,
 * so the module spawns the process in the background and returns as soon as it
 * reports its daemon line. The finish is detected when that process exits: its
 * stderr carries the approved flag, and the review file carries the round
 * number and the unresolved count. The result goes to the session's message
 * seam when a live session exists, the same shape the warning seam sends.
 */

import type { CritDeps, CritProcess } from "./deps.js";
import type { WarningMessage } from "../warning.js";

/** The custom message type a finished review round sends. */
export const CRIT_ROUND_MESSAGE = "task-workflow.crit-round";

/** A review session running in crit, or the stored state of one. */
export interface CritSession {
  sessionId: string;
  url: string;
  reviewFile: string;
  /** The crit binary the session's commands run through. */
  binaryPath: string;
  /** The repository root the review runs in. */
  cwd: string;
  /** The background process driving the current round; absent for a stored session. */
  process?: CritProcess;
}

export interface SessionRequest {
  /** The resolved crit binary. */
  binaryPath: string;
  /** The repository root the review runs in. */
  cwd: string;
  /** Files to review; absent or empty reviews the git working tree. */
  files?: string[];
  /** Crit's data root (`-o`); absent uses crit's state directory. */
  dataDir?: string;
  /** A stored session id to reconnect to. */
  sessionId?: string;
  /**
   * The stored review file path, when the caller has it. Reconnecting with it
   * skips the `crit status` lookup, so a review resumes on a checkout whose
   * branch no longer matches the session's branch.
   */
  reviewFile?: string;
  /** Reuse the stored session id when one is given; true when absent. */
  resume?: boolean;
}

/** What a finished round reports. */
export interface RoundResult {
  approved: boolean;
  round: number;
  unresolved: number;
}

const DAEMON_LINE = /crit daemon at (\S+) \(session ([0-9a-f]{12})/;

function waitForDaemonLine(
  proc: CritProcess,
): Promise<{ url: string; sessionId: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";
    proc.onStderr((chunk) => {
      if (settled) return;
      buffer += chunk;
      const match = DAEMON_LINE.exec(buffer);
      if (match !== null) {
        settled = true;
        resolve({ url: match[1], sessionId: match[2] });
      }
    });
    void proc.exit.then((result) => {
      if (settled) return;
      settled = true;
      const text = `${result.stderr}\n${result.stdout}`.trim();
      reject(
        new Error(
          `crit exited (code ${result.code}) before reporting its session: ${text === "" ? "no output" : text}`,
        ),
      );
    });
  });
}

interface StatusJson {
  review_file?: unknown;
  sessions?: Array<{ id?: unknown; review_file?: unknown }>;
}

function reviewFileFromStatus(stdout: string, sessionId: string): string {
  let parsed: StatusJson;
  try {
    parsed = JSON.parse(stdout) as StatusJson;
  } catch {
    throw new Error(`crit status --json did not print JSON: ${stdout.trim()}`);
  }
  const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
  const matched = sessions.find((entry) => entry?.id === sessionId);
  if (typeof matched?.review_file === "string") return matched.review_file;
  if (typeof parsed.review_file === "string") return parsed.review_file;
  throw new Error(
    `crit status --json reported no review file for session ${sessionId}`,
  );
}

/**
 * Start a review session in the background, or reconnect to the stored
 * session id. Resolves as soon as crit reports its daemon line and status
 * answers the review file, while the round keeps blocking in the background.
 */
export async function startOrResumeSession(
  request: SessionRequest,
  deps: CritDeps,
): Promise<CritSession> {
  const storedSessionId = request.sessionId;
  const reconnect = storedSessionId !== undefined && request.resume !== false;
  const args = ["--no-open"];
  if (reconnect) {
    args.push("--session", storedSessionId);
  } else {
    if (request.dataDir !== undefined) args.push("-o", request.dataDir);
    if (request.files !== undefined) args.push(...request.files);
  }

  const proc = deps.spawn(request.binaryPath, args, { cwd: request.cwd });
  const daemon = await waitForDaemonLine(proc);
  let reviewFile: string;
  if (reconnect && request.reviewFile !== undefined) {
    reviewFile = request.reviewFile;
  } else {
    const status = await deps.run(request.binaryPath, ["status", "--json"], {
      cwd: request.cwd,
    });
    if (status.code !== 0) {
      throw new Error(
        `crit status --json failed for session ${daemon.sessionId}: ${status.stderr.trim() || status.stdout.trim() || `exit ${status.code}`}`,
      );
    }
    reviewFile = reviewFileFromStatus(status.stdout, daemon.sessionId);
  }
  return {
    sessionId: daemon.sessionId,
    url: daemon.url,
    reviewFile,
    binaryPath: request.binaryPath,
    cwd: request.cwd,
    process: proc,
  };
}

interface ReviewFileJson {
  review_round?: unknown;
  files?: Record<string, { comments?: Array<{ resolved?: unknown }> }>;
  review_comments?: Array<{ resolved?: unknown }>;
}

function readRoundStats(
  reviewFile: string,
  deps: CritDeps,
): { round: number; unresolved: number } {
  const raw = JSON.parse(deps.fs.readText(reviewFile)) as ReviewFileJson;
  const round =
    typeof raw.review_round === "number" && raw.review_round > 0
      ? raw.review_round
      : 1;
  let unresolved = 0;
  for (const file of Object.values(raw.files ?? {})) {
    for (const comment of file?.comments ?? []) {
      if (comment?.resolved !== true) unresolved += 1;
    }
  }
  for (const comment of raw.review_comments ?? []) {
    if (comment?.resolved !== true) unresolved += 1;
  }
  return { round, unresolved };
}

function approvedFromStderr(stderr: string): boolean | null {
  let approved: boolean | null = null;
  for (const match of stderr.matchAll(/(?:^|\n)approved:\s*(true|false)\b/g)) {
    approved = match[1] === "true";
  }
  return approved;
}

function roundMessage(result: RoundResult): WarningMessage {
  return {
    customType: CRIT_ROUND_MESSAGE,
    content: `Crit review round ${result.round} finished. approved: ${result.approved}. unresolved: ${result.unresolved}.`,
    display: true,
  };
}

/**
 * Watch the session's running round and report its finish: the approved flag,
 * the round number and the unresolved count. In a live session the result is
 * also sent through the message seam with a triggered turn.
 */
export async function watchRound(
  session: CritSession,
  deps: CritDeps,
): Promise<RoundResult> {
  const proc = session.process;
  if (proc === undefined) {
    throw new Error(
      `session ${session.sessionId} has no running crit process to watch; reconnect with startOrResumeSession first`,
    );
  }

  // Snapshot the round's numbers when the approved line appears: crit's
  // default cleanup_on_approve removes the review file once the daemon stops,
  // and the approved line is written before that cleanup starts.
  const snapshots: Array<{ round: number; unresolved: number }> = [];
  let seen = "";
  proc.onStderr((chunk) => {
    if (snapshots.length > 0) return;
    seen += chunk;
    if (/(?:^|\n)approved:\s*(?:true|false)\b/.test(seen)) {
      try {
        snapshots.push(readRoundStats(session.reviewFile, deps));
      } catch {
        /* the review file may already be gone; the exit read below decides */
      }
    }
  });

  const exit = await proc.exit;
  const approved = approvedFromStderr(exit.stderr);
  if (approved === null) {
    const detail = exit.stderr.trim() || exit.stdout.trim();
    throw new Error(
      `crit exited (code ${exit.code}) without reporting an approval flag: ${detail === "" ? "no output" : detail}`,
    );
  }

  let stats = snapshots[0];
  if (stats === undefined) {
    try {
      stats = readRoundStats(session.reviewFile, deps);
    } catch (error) {
      throw new Error(
        `crit finished without a readable review file at ${session.reviewFile}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const result: RoundResult = {
    approved,
    round: stats.round,
    unresolved: stats.unresolved,
  };
  if (deps.live === true && deps.sendMessage !== undefined) {
    await deps.sendMessage(roundMessage(result), { triggerTurn: true });
  }
  return result;
}
