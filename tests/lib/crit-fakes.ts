/**
 * The fake crit for the crit module tests: an in-memory crit CLI and daemon
 * process that answers the same commands the real crit binary answers
 * (`--version`, `status --json`, `comments --json`, `comment`, and a blocking
 * review round), keeps its review state at the session's review file, and
 * records every call, confirmation, download and message it saw.
 */

import { basename } from "node:path";
import type {
  CritDeps,
  CritProcess,
  CritRunResult,
  CritSpawnOptions,
} from "../../src/crit/index.js";
import type {
  WarningMessage,
  WarningMessageOptions,
} from "../../src/warning.js";

export interface FakeComment {
  id: string;
  scope?: string;
  path?: string;
  start_line?: number;
  end_line?: number;
  body: string;
  anchor?: string;
  author?: string;
  created_at?: string;
  updated_at?: string;
  resolved?: boolean;
  resolved_round?: number;
  replies?: Array<{
    id: string;
    body: string;
    author?: string;
    created_at?: string;
    review_round?: number;
  }>;
}

export interface FakeReview {
  review_round?: number;
  files: Record<string, { comments: FakeComment[] }>;
  review_comments: FakeComment[];
}

export interface FakeCall {
  kind: "run" | "spawn";
  command: string;
  args: string[];
  cwd?: string;
}

export interface FakeCritWrite {
  path: string;
  data: Uint8Array;
  mode?: number;
}

export interface FakeCritOptions {
  /** What a PATH lookup for `crit` answers; null when crit is not on PATH. */
  onPath?: string | null;
  /** `--version` stdout by binary path; a path with no entry answers `crit 0.25.1`. */
  versions?: Record<string, string>;
  /** Files already on disk before the call. */
  disk?: Record<string, string | Uint8Array>;
  platform?: string;
  arch?: string;
  env?: Record<string, string>;
  homeDir?: string;
  /** The download endpoint: the published checksums and the release assets. */
  checksums?: string;
  assets?: Record<string, Uint8Array>;
  /** Whether the operator allows a download; false when absent. */
  allowDownload?: boolean;
  /** Whether the session is live and the message seam sends. */
  live?: boolean;
  sessionId?: string;
  url?: string;
  /** Where the fake daemon keeps the review file. */
  reviewFile?: string;
  /** The review state the fake starts with. */
  review?: FakeReview;
  /** Delete the review file right after the approved line, as crit's default cleanup does. */
  cleanupOnApprove?: boolean;
}

export interface FakeCrit {
  deps: CritDeps;
  disk: Map<string, string | Uint8Array>;
  writes: FakeCritWrite[];
  calls: FakeCall[];
  confirms: Array<{ title: string; message: string }>;
  fetches: string[];
  messages: Array<{ message: WarningMessage; options?: WarningMessageOptions }>;
  sessionId: string;
  url: string;
  reviewFile: string;
  /** Whether the fake round process is still blocking for a finish. */
  running(): boolean;
  /** The review state currently on disk at the review file. */
  review(): FakeReview;
  /** Finish the running round: write the round number, emit the approved line, exit. */
  finishRound(result: { approved: boolean; round?: number }): void;
  /** Exit the running process without an approval line, as a crash does. */
  crash(result: { code?: number; stderr?: string }): void;
}

function cloneReview(review: FakeReview): FakeReview {
  return JSON.parse(JSON.stringify(review)) as FakeReview;
}

function flagValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

function countUnresolved(review: FakeReview): number {
  let unresolved = 0;
  for (const file of Object.values(review.files)) {
    for (const comment of file.comments) {
      if (comment.resolved !== true) unresolved += 1;
    }
  }
  for (const comment of review.review_comments) {
    if (comment.resolved !== true) unresolved += 1;
  }
  return unresolved;
}

function countResolved(review: FakeReview): number {
  let resolved = 0;
  for (const file of Object.values(review.files)) {
    for (const comment of file.comments) {
      if (comment.resolved === true) resolved += 1;
    }
  }
  for (const comment of review.review_comments) {
    if (comment.resolved === true) resolved += 1;
  }
  return resolved;
}

/**
 * List comments the way crit 0.25.1's `crit comments --json` does: review
 * comments first, then files sorted by path, with a six-hex `c_`/`r_` id, an
 * `anchor` holding the quoted line, `resolved` and `replies` present only when
 * they apply, and no `path` on a review-level comment.
 */
function listedComments(review: FakeReview, includeResolved: boolean) {
  const out: Array<Record<string, unknown>> = [];
  const push = (comment: FakeComment, scope: string, path?: string) => {
    if (!includeResolved && comment.resolved === true) return;
    out.push({
      scope: comment.scope ?? scope,
      ...(path !== undefined ? { path } : {}),
      id: comment.id,
      start_line: comment.start_line ?? 0,
      end_line: comment.end_line ?? 0,
      body: comment.body,
      ...(comment.anchor !== undefined ? { anchor: comment.anchor } : {}),
      ...(comment.author !== undefined ? { author: comment.author } : {}),
      created_at: comment.created_at ?? "2026-12-30T00:00:00Z",
      updated_at: comment.updated_at ?? "2026-12-30T00:00:00Z",
      ...(comment.resolved === true
        ? {
            resolved: true,
            resolved_round: comment.resolved_round ?? 1,
          }
        : {}),
      ...(comment.replies !== undefined && comment.replies.length > 0
        ? { replies: comment.replies }
        : {}),
    });
  };
  for (const comment of review.review_comments) push(comment, "review");
  for (const path of Object.keys(review.files).sort()) {
    for (const comment of review.files[path].comments) {
      push(comment, "line", path);
    }
  }
  return out;
}

/**
 * Build one fake crit and its deps. The fake answers the crit CLI surface the
 * module drives and can block a review round until `finishRound` ends it.
 */
export function fakeCrit(options: FakeCritOptions = {}): FakeCrit {
  const disk = new Map<string, string | Uint8Array>();
  for (const [path, content] of Object.entries(options.disk ?? {})) {
    disk.set(path, content);
  }

  const calls: FakeCall[] = [];
  const writes: FakeCritWrite[] = [];
  const confirms: Array<{ title: string; message: string }> = [];
  const fetches: string[] = [];
  const messages: Array<{
    message: WarningMessage;
    options?: WarningMessageOptions;
  }> = [];

  const sessionId = options.sessionId ?? "0172a642bbe1";
  const url = options.url ?? "http://127.0.0.1:46549";
  const reviewFile =
    options.reviewFile ?? `/state/reviews/${sessionId}/review.json`;

  if (options.review !== undefined) {
    disk.set(reviewFile, JSON.stringify(options.review, null, 2));
  }

  let nextCommentId = 0;
  let nextReplyId = 0;

  function readReview(path: string): FakeReview {
    const value = disk.get(path);
    if (typeof value !== "string") {
      throw new Error(`no review file at ${path}`);
    }
    return JSON.parse(value) as FakeReview;
  }

  function writeReview(path: string, review: FakeReview): void {
    disk.set(path, JSON.stringify(review, null, 2));
  }

  function runCrit(args: string[]): CritRunResult {
    const command = args[0];
    if (command === "status") {
      const review = readReview(reviewFile);
      return {
        code: 0,
        stdout: JSON.stringify({
          vcs: "git",
          branch: "main",
          review_file: reviewFile,
          review_file_exists: true,
          round: review.review_round ?? 0,
          comments: {
            unresolved: countUnresolved(review),
            resolved: countResolved(review),
          },
          daemon: { running: true, pid: 4242, port: 46549 },
          sessions: [
            {
              id: sessionId,
              args: [],
              branch: "main",
              review_file: reviewFile,
              pid: 4242,
              port: 46549,
            },
          ],
        }),
        stderr: "",
      };
    }
    if (command === "comments") {
      const includeResolved = args.includes("--all");
      const positional = args.filter(
        (arg) => !arg.startsWith("-") && arg !== "comments",
      );
      const path = positional.at(-1) ?? reviewFile;
      const review = readReview(path);
      return {
        code: 0,
        stdout: JSON.stringify(listedComments(review, includeResolved)),
        stderr: "",
      };
    }
    if (command === "comment") {
      return runComment(args);
    }
    return {
      code: 1,
      stdout: "",
      stderr: `unexpected crit args: ${args.join(" ")}`,
    };
  }

  function runComment(args: string[]): CritRunResult {
    const author = flagValue(args, "--author") ?? "";
    const replyTo = flagValue(args, "--reply-to");
    const requestSession = flagValue(args, "--session");
    if (requestSession !== undefined && requestSession !== sessionId) {
      return {
        code: 1,
        stdout: "",
        stderr: `no active review session ${requestSession}`,
      };
    }
    const review = readReview(reviewFile);
    const positional = args.filter(
      (arg, index) =>
        !arg.startsWith("-") &&
        arg !== "comment" &&
        args[index - 1] !== "--session" &&
        args[index - 1] !== "--author" &&
        args[index - 1] !== "--reply-to" &&
        args[index - 1] !== "--output" &&
        args[index - 1] !== "-o",
    );
    if (replyTo !== undefined) {
      const body = positional.join(" ");
      let target: FakeComment | undefined;
      for (const file of Object.values(review.files)) {
        target = file.comments.find((comment) => comment.id === replyTo);
        if (target) break;
      }
      if (!target) {
        target = review.review_comments.find(
          (comment) => comment.id === replyTo,
        );
      }
      if (!target) {
        return {
          code: 1,
          stdout: "",
          stderr: `no comment with id ${replyTo}`,
        };
      }
      nextReplyId += 1;
      target.replies = target.replies ?? [];
      target.replies.push({
        id: `rp_${String(nextReplyId).padStart(6, "0")}`,
        body,
        author,
        created_at: "2026-12-30T00:00:00Z",
      });
      if (args.includes("--resolve")) target.resolved = true;
      writeReview(reviewFile, review);
      return {
        code: 0,
        stdout: `${args.includes("--resolve") ? `Replied to ${replyTo} and marked resolved` : `Replied to ${replyTo}`}\n`,
        stderr: "",
      };
    }
    if (positional.length < 2) {
      return {
        code: 1,
        stdout: "",
        stderr: "crit comment needs an anchor and a body",
      };
    }
    const anchor = positional[0];
    const body = positional.slice(1).join(" ");
    const match = /^(.*):(\d+)(?:-(\d+))?$/.exec(anchor);
    if (!match) {
      return {
        code: 1,
        stdout: "",
        stderr: `invalid location ${anchor}`,
      };
    }
    const path = match[1];
    const startLine = Number(match[2]);
    const endLine = match[3] !== undefined ? Number(match[3]) : startLine;
    nextCommentId += 1;
    const id = `c_${String(nextCommentId).padStart(6, "0")}`;
    review.files[path] = review.files[path] ?? { comments: [] };
    review.files[path].comments.push({
      id,
      scope: "line",
      path,
      start_line: startLine,
      end_line: endLine,
      body,
      author,
      resolved: false,
      replies: [],
    });
    writeReview(reviewFile, review);
    return {
      code: 0,
      stdout: `Added comment ${id} on ${anchor}\n`,
      stderr: "",
    };
  }

  let daemonAlive = false;
  let activeRound: {
    proc: CritProcess;
    emit: (chunk: string) => void;
    resolveExit: (result: CritRunResult) => void;
    finished: boolean;
  } | null = null;

  const spawnImpl = (
    command: string,
    args: string[],
    spawnOptions?: CritSpawnOptions,
  ): CritProcess => {
    calls.push({
      kind: "spawn",
      command,
      args: [...args],
      ...(spawnOptions?.cwd !== undefined ? { cwd: spawnOptions.cwd } : {}),
    });
    const reconnect = args.includes("--session");
    if (!reconnect) {
      daemonAlive = true;
      if (!disk.has(reviewFile)) {
        disk.set(
          reviewFile,
          JSON.stringify({ files: {}, review_comments: [] }, null, 2),
        );
      }
    }
    const startedLine = reconnect
      ? daemonAlive
        ? `Connected to crit daemon at ${url} (session ${sessionId})\n`
        : `Restarted crit daemon at ${url} (session ${sessionId}, PID 4242)\n`
      : `Started crit daemon at ${url} (session ${sessionId}, PID 4242)\n`;

    let stderrText = "";
    const handlers: Array<(chunk: string) => void> = [];
    let resolveExit!: (result: CritRunResult) => void;
    const exit = new Promise<CritRunResult>((resolve) => {
      resolveExit = resolve;
    });
    const emit = (chunk: string) => {
      stderrText += chunk;
      for (const handler of handlers) handler(chunk);
    };
    const proc: CritProcess = {
      exit,
      stderr: () => stderrText,
      onStderr(handler) {
        handlers.push(handler);
        if (stderrText !== "") handler(stderrText);
      },
      kill() {
        /* the fake process has no OS handle to kill */
      },
    };
    activeRound = { proc, emit, resolveExit, finished: false };
    queueMicrotask(() => emit(startedLine));
    return proc;
  };

  const deps: CritDeps = {
    run: async (command, args, runOptions) => {
      calls.push({
        kind: "run",
        command,
        args: [...args],
        ...(runOptions?.cwd !== undefined ? { cwd: runOptions.cwd } : {}),
      });
      if (args.length === 1 && args[0] === "--version") {
        const version = options.versions?.[command] ?? "crit 0.25.1";
        return { code: 0, stdout: `${version}\n`, stderr: "" };
      }
      return runCrit(args);
    },
    spawn: spawnImpl,
    which: (name) => (name === "crit" ? (options.onPath ?? null) : null),
    fs: {
      exists: (path) => disk.has(path),
      readText: (path) => {
        const value = disk.get(path);
        if (typeof value !== "string")
          throw new Error(`no text file at ${path}`);
        return value;
      },
      writeBytes: (path, data, mode) => {
        writes.push({
          path,
          data: Uint8Array.from(data),
          ...(mode !== undefined ? { mode } : {}),
        });
        disk.set(path, data);
      },
      mkdirp: () => {
        /* the fake disk has no directories */
      },
    },
    platform: options.platform ?? "linux",
    arch: options.arch ?? "x64",
    env: (name) => options.env?.[name],
    homeDir: () => options.homeDir ?? "/home/tester",
    fetchText: async (url) => {
      fetches.push(url);
      if (options.checksums === undefined) {
        throw new Error(`network unavailable for ${url}`);
      }
      return options.checksums;
    },
    fetchBytes: async (url) => {
      fetches.push(url);
      const asset = basename(url);
      const bytes = options.assets?.[asset];
      if (bytes === undefined) {
        throw new Error(`network unavailable for ${url}`);
      }
      return Uint8Array.from(bytes);
    },
    confirm: async (title, message) => {
      confirms.push({ title, message });
      return options.allowDownload ?? false;
    },
    ...(options.live !== undefined ? { live: options.live } : {}),
    sendMessage: (message, sendOptions) => {
      messages.push({
        message,
        ...(sendOptions !== undefined ? { options: sendOptions } : {}),
      });
    },
  };

  return {
    deps,
    disk,
    writes,
    calls,
    confirms,
    fetches,
    messages,
    sessionId,
    url,
    reviewFile,
    running: () => activeRound !== null && !activeRound.finished,
    review: () => readReview(reviewFile),
    crash: (result) => {
      const active = activeRound;
      if (active === null) throw new Error("no fake crit round was started");
      if (active.finished)
        throw new Error("the fake crit round already finished");
      active.finished = true;
      const stderr = result.stderr ?? "";
      if (stderr !== "") active.emit(stderr);
      active.resolveExit({
        code: result.code ?? 1,
        stdout: "",
        stderr: active.proc.stderr(),
      });
    },
    finishRound: (result) => {
      const active = activeRound;
      if (active === null) throw new Error("no fake crit round was started");
      if (active.finished)
        throw new Error("the fake crit round already finished");
      active.finished = true;
      const review = readReview(reviewFile);
      const nextRound = result.round ?? (review.review_round ?? 0) + 1;
      review.review_round = nextRound;
      writeReview(reviewFile, review);
      const unresolved = countUnresolved(review);
      const prompt = result.approved
        ? "Review approved. All comments are resolved\n"
        : `The review finished with ${unresolved} unresolved comment${unresolved === 1 ? "" : "s"}.\n`;
      active.emit(
        result.approved
          ? "approved: true\n\nSession: 1 file and 1s reviewed\n"
          : "approved: false\n",
      );
      if (result.approved) {
        daemonAlive = false;
        if (options.cleanupOnApprove === true) disk.delete(reviewFile);
      }
      active.resolveExit({
        code: 0,
        stdout: prompt,
        stderr: active.proc.stderr(),
      });
    },
  };
}
