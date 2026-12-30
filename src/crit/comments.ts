/**
 * The crit comment surface: seed comments anchored on given lines, read the
 * review state (unresolved by default, resolved on request), and post replies
 * by comment id.
 *
 * Resolution belongs to the reviewer alone: no function here takes a resolve
 * flag, and a reply that carries one is refused before crit is ever run.
 */

import type { CritDeps } from "./deps.js";
import type { CritSession } from "./session.js";

/** The author label the agent's seeded comments and replies carry by default. */
export const DEFAULT_COMMENT_AUTHOR = "Pi";

/** One comment to seed, anchored on a line (or an inclusive line range). */
export interface AnchorComment {
  /** The file the comment anchors on, relative to the review root. */
  path: string;
  /** The 1-based anchor line. */
  line: number;
  /** The inclusive end line of a range anchor; the line itself when absent. */
  endLine?: number;
  /** The comment body. */
  body: string;
  /** The author label; `DEFAULT_COMMENT_AUTHOR` when absent. */
  author?: string;
}

/** A seeded comment as crit reported it. */
export interface SeededComment {
  id: string;
  path: string;
  line: number;
  endLine: number;
}

export interface CritReply {
  id: string;
  body: string;
  author?: string;
  createdAt?: string;
}

/** One comment as `crit comments --json` reports it. */
export interface CritComment {
  id: string;
  scope: string;
  path?: string;
  startLine?: number;
  endLine?: number;
  body: string;
  author?: string;
  resolved: boolean;
  anchor?: string;
  replies: CritReply[];
}

/** One reply to post on a comment thread. */
export interface CommentReply {
  commentId: string;
  body: string;
  author?: string;
}

function lineAnchor(path: string, line: number, endLine?: number): string {
  if (endLine !== undefined && endLine !== line) {
    return `${path}:${line}-${endLine}`;
  }
  return `${path}:${line}`;
}

function commandFailure(
  what: string,
  result: { code: number; stdout: string; stderr: string },
): Error {
  const detail = result.stderr.trim() || result.stdout.trim();
  return new Error(
    `${what}: ${detail === "" ? `crit exited ${result.code}` : detail}`,
  );
}

/**
 * Seed one comment per anchor on the running session. Each comment is a crit
 * line comment on the session, so the reviewer sees it in place in the review.
 */
export async function seedComments(
  session: CritSession,
  comments: AnchorComment[],
  deps: CritDeps,
): Promise<SeededComment[]> {
  const seeded: SeededComment[] = [];
  for (const comment of comments) {
    const author = comment.author ?? DEFAULT_COMMENT_AUTHOR;
    const anchor = lineAnchor(comment.path, comment.line, comment.endLine);
    const result = await deps.run(
      session.binaryPath,
      [
        "comment",
        "--session",
        session.sessionId,
        "--author",
        author,
        anchor,
        comment.body,
      ],
      { cwd: session.cwd },
    );
    if (result.code !== 0) {
      throw commandFailure(`crit comment failed for ${anchor}`, result);
    }
    const idMatch = /([cr]_[0-9a-f]{6,})/.exec(result.stdout);
    if (idMatch === null) {
      throw new Error(
        `crit comment reported no comment id for ${anchor}: ${result.stdout.trim()}`,
      );
    }
    seeded.push({
      id: idMatch[1],
      path: comment.path,
      line: comment.line,
      endLine: comment.endLine ?? comment.line,
    });
  }
  return seeded;
}

interface RawReply {
  id?: unknown;
  body?: unknown;
  author?: unknown;
  created_at?: unknown;
}

interface RawComment {
  id?: unknown;
  scope?: unknown;
  path?: unknown;
  start_line?: unknown;
  end_line?: unknown;
  body?: unknown;
  author?: unknown;
  resolved?: unknown;
  anchor?: unknown;
  quote?: unknown;
  replies?: unknown;
}

function mapReply(value: unknown): CritReply {
  const raw = (value ?? {}) as RawReply;
  return {
    id: String(raw.id ?? ""),
    body: String(raw.body ?? ""),
    ...(typeof raw.author === "string" ? { author: raw.author } : {}),
    ...(typeof raw.created_at === "string"
      ? { createdAt: raw.created_at }
      : {}),
  };
}

function mapComment(value: unknown): CritComment {
  const raw = (value ?? {}) as RawComment;
  const replies = Array.isArray(raw.replies) ? raw.replies.map(mapReply) : [];
  const anchor =
    typeof raw.anchor === "string"
      ? raw.anchor
      : typeof raw.quote === "string"
        ? raw.quote
        : undefined;
  return {
    id: String(raw.id ?? ""),
    scope:
      typeof raw.scope === "string" && raw.scope !== "" ? raw.scope : "line",
    ...(typeof raw.path === "string" ? { path: raw.path } : {}),
    ...(typeof raw.start_line === "number"
      ? { startLine: raw.start_line }
      : {}),
    ...(typeof raw.end_line === "number" ? { endLine: raw.end_line } : {}),
    body: String(raw.body ?? ""),
    ...(typeof raw.author === "string" ? { author: raw.author } : {}),
    resolved: raw.resolved === true,
    ...(anchor !== undefined ? { anchor } : {}),
    replies,
  };
}

/** The review file's own round state and comments, in one reading. */
export interface ReviewFileSnapshot {
  round: number;
  unresolved: number;
  comments: CritComment[];
}

function withCommentContext(
  value: unknown,
  context: Record<string, unknown>,
): Record<string, unknown> {
  if (value === null || typeof value !== "object") return context;
  return { ...(value as Record<string, unknown>), ...context };
}

/**
 * Parse a crit review file (`<dataDir>/reviews/<session>/review.json`) into
 * the same comment shape `crit comments --json --all` reports: review-level
 * comments first, then each file's comments in sorted path order. Crit deletes
 * the review file on an approved finish, so the session watcher reads this the
 * moment the approved line appears and the round state survives that cleanup.
 */
export function reviewFileSnapshot(text: string): ReviewFileSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `review file is not JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const data = (parsed ?? {}) as {
    review_round?: unknown;
    files?: Record<string, { comments?: unknown }>;
    review_comments?: unknown;
  };
  const comments: CritComment[] = [];
  const reviewComments = Array.isArray(data.review_comments)
    ? data.review_comments
    : [];
  for (const entry of reviewComments) {
    comments.push(mapComment(withCommentContext(entry, { scope: "review" })));
  }
  const files =
    data.files !== null && typeof data.files === "object" ? data.files : {};
  for (const path of Object.keys(files).sort()) {
    const file = files[path];
    const entries = Array.isArray(file?.comments) ? file.comments : [];
    for (const entry of entries) {
      comments.push(
        mapComment(withCommentContext(entry, { scope: "line", path })),
      );
    }
  }
  const round =
    typeof data.review_round === "number" && data.review_round > 0
      ? data.review_round
      : 1;
  const unresolved = comments.filter((comment) => !comment.resolved).length;
  return { round, unresolved, comments };
}

/**
 * Read the review state of a stored session through its review file. Unresolved
 * comments only, unless `includeResolved` asks for the resolved ones too.
 */
export async function readComments(
  session: CritSession,
  options: { includeResolved?: boolean },
  deps: CritDeps,
): Promise<CritComment[]> {
  const args = ["comments", "--json"];
  if (options.includeResolved === true) args.push("--all");
  args.push(session.reviewFile);
  const result = await deps.run(session.binaryPath, args, {
    cwd: session.cwd,
  });
  if (result.code !== 0) {
    throw commandFailure(
      `crit comments failed for session ${session.sessionId}`,
      result,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(result.stdout);
  } catch {
    throw new Error(
      `crit comments --json did not print JSON: ${result.stdout.trim()}`,
    );
  }
  if (!Array.isArray(raw)) {
    throw new Error(
      `crit comments --json did not print a list: ${result.stdout.trim()}`,
    );
  }
  const comments = raw.map(mapComment);
  return options.includeResolved === true
    ? comments
    : comments.filter((comment) => !comment.resolved);
}

/**
 * Post replies to comment ids on the session. A reply never resolves a thread:
 * the reviewer's resolution is the record of agreement, so nothing here passes
 * crit's resolve flag and an attempt to smuggle one is refused.
 */
export async function replyToComments(
  session: CritSession,
  replies: CommentReply[],
  deps: CritDeps,
): Promise<void> {
  for (const reply of replies) {
    if ("resolve" in (reply as unknown as Record<string, unknown>)) {
      throw new Error(
        "replies to review comments can never resolve a thread; resolution belongs to the reviewer alone",
      );
    }
    const author = reply.author ?? DEFAULT_COMMENT_AUTHOR;
    const result = await deps.run(
      session.binaryPath,
      [
        "comment",
        "--session",
        session.sessionId,
        "--reply-to",
        reply.commentId,
        "--author",
        author,
        reply.body,
      ],
      { cwd: session.cwd },
    );
    if (result.code !== 0) {
      throw commandFailure(`crit reply failed for ${reply.commentId}`, result);
    }
  }
}
