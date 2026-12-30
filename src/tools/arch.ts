/**
 * The architecture tool family: the model-facing surfaces of the standalone
 * architecture capability. The family grows one tool per ticket; this module
 * is the single place the `arch_*` record is assembled.
 *
 * `arch_validate` checks an architecture description directory against the
 * settled schema rules and answers accept or the exact refusals. It works in
 * any repository with no effort tree, and is disclosed only while the
 * `architecture` skill is open.
 *
 * `arch_review` puts an architecture candidate in front of the operator as a
 * crit review round in working-tree mode, as a thin layer over the crit
 * integration module: it starts the session in the background, seeds one
 * comment per assumption, returns at once, and stores committable review
 * state inside the architecture output directory so a later session can
 * resume the review.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  resolve as resolvePath,
} from "node:path";
import { Type } from "typebox";
import { messageOf } from "../core/err.js";
import { markdownRelativePaths, readArchitecture } from "../arch/model.js";
import {
  nodeCritDeps,
  readComments,
  replyToComments,
  resolveCrit,
  seedComments,
  startOrResumeSession,
  watchRound,
  type AnchorComment,
  type CommentReply,
  type CritComment,
  type CritDeps,
  type CritHostSeams,
  type CritSession,
  type RoundSnapshot,
} from "../crit/index.js";
import { fitArchitecture } from "../arch/fit.js";
import { updateArchitecture } from "../arch/update.js";
import { promoteArchitecture } from "../arch/promote.js";
import { validateArchitecture } from "../arch/validate.js";
import {
  defStructured,
  findRoot,
  isInside,
  outcome,
  relPosix,
  type Tool,
  type ToolContext,
} from "./support.js";

/** One stored review state file inside the architecture output directory. */
const REVIEW_STATE_FILE = "review-state.json";
/** Crit's data root inside the architecture directory, so its review file travels with the repo. */
const CRIT_DATA_DIR = ".crit";

/** The stored review state, committable and not gitignored. */
interface ReviewState {
  sessionId: string;
  url: string;
  reviewFile: string;
  round: number;
  status: "in_progress" | "finished";
  approved?: boolean;
  unresolvedCount?: number;
  updatedAt: string;
  /** The review file's comments read when the round finished, before crit's approval cleanup. */
  finalComments?: CritComment[];
}

/** The reviewer-facing guidance carried by a started review. */
const REVIEW_GUIDANCE =
  "In crit, switch the Diff scope to the Unstaged view (the uncommitted view) to read the rendered before-and-after page for each file.";

/** The options the arch tool family accepts; tests inject a fake crit here. */
export interface ArchToolsOptions {
  /** Build the crit dependency bundle; production uses nodeCritDeps. */
  critDeps?(seams: CritHostSeams): CritDeps;
}

function resolveInputPath(ctx: ToolContext, path: string): string {
  return resolvePath(ctx.directory, path);
}

function statePathFor(archDir: string): string {
  return join(archDir, REVIEW_STATE_FILE);
}

function readReviewState(archDir: string): ReviewState | null {
  const path = statePathFor(archDir);
  if (!existsSync(path)) return null;
  const raw = JSON.parse(readFileSync(path, "utf-8")) as Partial<ReviewState>;
  if (
    typeof raw.sessionId !== "string" ||
    typeof raw.url !== "string" ||
    typeof raw.reviewFile !== "string" ||
    (raw.status !== "in_progress" && raw.status !== "finished")
  ) {
    throw new Error(`unreadable review state at ${path}`);
  }
  return {
    sessionId: raw.sessionId,
    url: raw.url,
    reviewFile: raw.reviewFile,
    round: typeof raw.round === "number" ? raw.round : 0,
    status: raw.status,
    ...(typeof raw.approved === "boolean" ? { approved: raw.approved } : {}),
    ...(typeof raw.unresolvedCount === "number"
      ? { unresolvedCount: raw.unresolvedCount }
      : {}),
    ...(Array.isArray(raw.finalComments)
      ? { finalComments: raw.finalComments as CritComment[] }
      : {}),
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : new Date(0).toISOString(),
  };
}

function writeReviewState(archDir: string, state: ReviewState): void {
  mkdirSync(archDir, { recursive: true });
  writeFileSync(
    statePathFor(archDir),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf-8",
  );
}

function safeReadReviewState(archDir: string): ReviewState | null {
  try {
    return readReviewState(archDir);
  } catch {
    return null;
  }
}

/** Every markdown file under the architecture directory, recursively, sorted. */
function markdownFilesUnder(dir: string): string[] {
  return markdownRelativePaths(dir).map((rel) => join(dir, rel));
}

/** The report beside the architecture description directory. */
function reportPathFor(archDir: string): string {
  return join(dirname(archDir), "report.md");
}

/** A path as crit names it, relative to the review root when inside it. */
function critPath(root: string, path: string): string {
  return isInside(root, path) ? relPosix(root, path) : path;
}

/** The whole reviewable set: every markdown file plus the report beside it. */
function reviewableFiles(archDir: string, reportPath: string): string[] {
  const files = new Set<string>(markdownFilesUnder(archDir));
  files.add(resolvePath(reportPath));
  return [...files].sort();
}

interface ParsedAssumption {
  number: number;
  text: string;
  reportLine: number;
  landingFile: string;
  landingLine: number;
}

interface RawAssumption {
  number: number;
  text: string;
  reportLine: number;
  landingPath: string;
  landingLine: number;
}

function lineCount(path: string): number {
  const content = readFileSync(path, "utf-8").replace(/\r?\n$/, "");
  return content.split(/\r?\n/).length;
}

function landingReference(text: string): { path: string; line: number } | null {
  const labeled =
    /landed(?:\s+(?:at|in))?\s*:?\s*`?([^\s`()]+?\.md):(\d+)`?/i.exec(text);
  if (labeled) return { path: labeled[1], line: Number(labeled[2]) };
  const backticked = /`([^`]+?\.md):(\d+)`/.exec(text);
  if (backticked) return { path: backticked[1], line: Number(backticked[2]) };
  const bare = /(?:^|\s)([^\s`()]+?\.md):(\d+)(?=$|[\s.,;:)])/.exec(text);
  if (bare) return { path: bare[1], line: Number(bare[2]) };
  return null;
}

function parseReportAssumptions(reportText: string): RawAssumption[] {
  const lines = reportText.split(/\r?\n/);
  let headingIndex = -1;
  let headingLevel = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(#{1,6})\s+assumptions\s*$/i.exec(lines[index].trim());
    if (match !== null) {
      headingIndex = index;
      headingLevel = match[1].length;
      break;
    }
  }
  if (headingIndex === -1) return [];
  const items: Array<{ number: number; lineIndex: number; parts: string[] }> =
    [];
  let current: { number: number; lineIndex: number; parts: string[] } | null =
    null;
  for (let index = headingIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = /^(#{1,6})\s+/.exec(line.trim());
    if (heading !== null) {
      if (heading[1].length <= headingLevel) break;
      current = null;
      continue;
    }
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (numbered !== null) {
      current = {
        number: Number(numbered[1]),
        lineIndex: index,
        parts: [numbered[2].trim()],
      };
      items.push(current);
      continue;
    }
    if (current !== null && line.trim() !== "") current.parts.push(line.trim());
  }
  return items.map((item) => {
    const text = item.parts.join(" ");
    const landing = landingReference(text);
    if (landing === null) {
      throw new Error(
        `assumption ${item.number} in the report names no landing location (expected path.md:line)`,
      );
    }
    return {
      number: item.number,
      text,
      reportLine: item.lineIndex + 1,
      landingPath: landing.path,
      landingLine: landing.line,
    };
  });
}

function resolveAssumptions(
  raw: RawAssumption[],
  reviewable: string[],
  archDir: string,
  root: string,
): ParsedAssumption[] {
  const known = new Set(reviewable.map((path) => resolvePath(path)));
  return raw.map((assumption) => {
    const candidates = isAbsolute(assumption.landingPath)
      ? [resolvePath(assumption.landingPath)]
      : [
          resolvePath(root, assumption.landingPath),
          resolvePath(archDir, assumption.landingPath),
        ];
    const landingFile = candidates.find((candidate) => known.has(candidate));
    if (landingFile === undefined) {
      throw new Error(
        `assumption ${assumption.number} lands at '${assumption.landingPath}', which is not one of the reviewed markdown files`,
      );
    }
    if (
      assumption.landingLine < 1 ||
      assumption.landingLine > lineCount(landingFile)
    ) {
      throw new Error(
        `assumption ${assumption.number} lands at ${assumption.landingPath}:${assumption.landingLine}, past the end of the file`,
      );
    }
    return {
      number: assumption.number,
      text: assumption.text,
      reportLine: assumption.reportLine,
      landingFile,
      landingLine: assumption.landingLine,
    };
  });
}

function hostSeams(ctx: ToolContext): CritHostSeams {
  return {
    confirm: ctx.confirm ?? (async () => false),
    ...(ctx.sendMessage !== undefined ? { sendMessage: ctx.sendMessage } : {}),
    live: ctx.hasUI === true,
  };
}

function critDepsFor(ctx: ToolContext, options: ArchToolsOptions): CritDeps {
  const build = options.critDeps ?? nodeCritDeps;
  return build(hostSeams(ctx));
}

function fail(
  text: string,
  details: Record<string, unknown>,
): {
  text: string;
  details: Record<string, unknown>;
  isError: true;
} {
  return { text, details, isError: true };
}

/** What a tool handler answers: a result or a refusal, both structured. */
type ArchToolResult = ReturnType<typeof outcome> | ReturnType<typeof fail>;

/** Read the committed source architecture at HEAD, when the directory has one. */
async function committedArchitecture(
  ctx: ToolContext,
  archDir: string,
  root: string,
): Promise<{ sourceDir: string; cleanup(): void } | null> {
  const git = ctx.git;
  if (git === undefined) return null;
  const relArch = relPosix(root, archDir);
  const spec = relArch === "" ? "." : relArch;
  let listing: string;
  try {
    listing = await git([
      "-C",
      root,
      "ls-tree",
      "-r",
      "--name-only",
      "HEAD",
      "--",
      spec,
    ]);
  } catch {
    return null;
  }
  const files = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && line.endsWith(".md"));
  if (files.length === 0) return null;
  const temp = mkdtempSync(join(tmpdir(), "arch-source-"));
  try {
    for (const file of files) {
      const content = await git(["-C", root, "show", `HEAD:${file}`]);
      const inner =
        relArch === ""
          ? file
          : file.startsWith(`${relArch}/`)
            ? file.slice(relArch.length + 1)
            : basename(file);
      const dest = join(temp, inner);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, content, "utf-8");
    }
    return {
      sourceDir: temp,
      cleanup: () => rmSync(temp, { recursive: true, force: true }),
    };
  } catch {
    rmSync(temp, { recursive: true, force: true });
    return null;
  }
}

async function requestReview(
  p: Record<string, unknown>,
  dir: string,
  ctx: ToolContext,
  options: ArchToolsOptions,
): Promise<ReturnType<typeof outcome> | ReturnType<typeof fail>> {
  try {
    readArchitecture(dir);
  } catch (error) {
    return fail(
      `Cannot start review: ${dir} is not an architecture description: ${messageOf(error)}`,
      { action: "request_review", status: "refused" },
    );
  }
  const root = findRoot(ctx.directory);
  const source = await committedArchitecture(ctx, dir, root);
  if (source !== null) {
    let drift: Array<{ unit?: string; detail: string }> = [];
    try {
      drift = validateArchitecture(dir, {
        sourceDir: source.sourceDir,
      }).refusals.filter((refusal) => refusal.rule === "prose-basis-moved");
    } catch {
      drift = [];
    } finally {
      source.cleanup();
    }
    if (drift.length > 0) {
      return fail(
        `Cannot start review: candidate prose_basis differs from the source architecture: ${drift.map((refusal) => refusal.detail).join("; ")}`,
        { action: "request_review", status: "refused", refusals: drift },
      );
    }
  }
  const reportPath = resolvePath(reportPathFor(dir));
  if (!existsSync(reportPath)) {
    return fail(
      `Cannot start review: no report at ${reportPath}; the review covers every markdown file plus the report beside the architecture description`,
      { action: "request_review", status: "refused" },
    );
  }
  const reviewable = reviewableFiles(dir, reportPath);
  const reviewFiles = reviewable.map((path) => critPath(root, path));
  let assumptions: ParsedAssumption[];
  try {
    assumptions = resolveAssumptions(
      parseReportAssumptions(readFileSync(reportPath, "utf-8")),
      reviewable,
      dir,
      root,
    );
  } catch (error) {
    return fail(`Cannot start review: ${messageOf(error)}`, {
      action: "request_review",
      status: "refused",
    });
  }
  let previous: ReviewState | null;
  try {
    previous = readReviewState(dir);
  } catch (error) {
    return fail(`Cannot start review: ${messageOf(error)}`, {
      action: "request_review",
      status: "refused",
    });
  }
  const fresh = p.fresh === true || p.resume === false;
  let reconnecting = false;
  if (previous !== null) {
    if (fresh) {
      if (ctx.confirm === undefined) {
        return fail(
          "Cannot discard the stored review session: the session has no dialog-capable UI to confirm the discard; the stored session was kept.",
          { action: "request_review", status: "refused" },
        );
      }
      const discard = await ctx.confirm(
        "Discard stored review session",
        `Discard the stored crit review session ${previous.sessionId} and start a fresh review? The stored review state at ${statePathFor(dir)} will be replaced.`,
      );
      if (!discard) {
        return fail(
          `The user declined to discard the stored review session at ${statePathFor(dir)}; the stored session was kept.`,
          {
            action: "request_review",
            status: "declined",
            sessionId: previous.sessionId,
          },
        );
      }
      previous = null;
    } else {
      reconnecting = true;
    }
  }
  const deps = critDepsFor(ctx, options);
  const resolved = await resolveCrit(deps);
  const session = await startOrResumeSession(
    reconnecting && previous !== null
      ? {
          binaryPath: resolved.binaryPath,
          cwd: root,
          sessionId: previous.sessionId,
          reviewFile: previous.reviewFile,
          resume: true,
        }
      : {
          binaryPath: resolved.binaryPath,
          cwd: root,
          files: reviewFiles,
          dataDir: join(dir, CRIT_DATA_DIR),
          resume: false,
        },
    deps,
  );
  let pendingAnchors: Array<{ number: number; anchor: AnchorComment }> = [];
  for (const assumption of assumptions) {
    pendingAnchors.push({
      number: assumption.number,
      anchor: {
        path: critPath(root, assumption.landingFile),
        line: assumption.landingLine,
        body: `Assumption ${assumption.number} (landed here): ${assumption.text}`,
      },
    });
    pendingAnchors.push({
      number: assumption.number,
      anchor: {
        path: critPath(root, reportPath),
        line: assumption.reportLine,
        body: `Assumption ${assumption.number}: ${assumption.text}`,
      },
    });
  }
  // Resuming a stored session must not seed the same assumption twice: an
  // assumption number that already has a thread keeps its existing comments.
  if (reconnecting && previous !== null && pendingAnchors.length > 0) {
    try {
      const existing = await readComments(
        session,
        { includeResolved: true },
        deps,
      );
      const seen = new Set<number>();
      for (const comment of existing) {
        const match = /^\s*assumption\s+(\d+)\b/i.exec(comment.body);
        if (match !== null) seen.add(Number(match[1]));
      }
      pendingAnchors = pendingAnchors.filter(
        (pending) => !seen.has(pending.number),
      );
    } catch {
      /* seeding again is the fallback when the review comments cannot be read */
    }
  }
  let seeded: Awaited<ReturnType<typeof seedComments>> = [];
  try {
    if (pendingAnchors.length > 0) {
      seeded = await seedComments(
        session,
        pendingAnchors.map((pending) => pending.anchor),
        deps,
      );
    }
  } catch (error) {
    session.process?.kill();
    return fail(`Cannot seed assumption comments: ${messageOf(error)}`, {
      action: "request_review",
      status: "refused",
    });
  }
  const state: ReviewState = {
    sessionId: session.sessionId,
    url: session.url,
    reviewFile: session.reviewFile,
    round: reconnecting && previous !== null ? previous.round : 0,
    status: "in_progress",
    updatedAt: new Date().toISOString(),
  };
  writeReviewState(dir, state);
  const watching = session;
  let finalSnapshot: RoundSnapshot | undefined;
  void watchRound(watching, deps, {
    onSnapshot: (snapshot) => {
      finalSnapshot = snapshot;
    },
  }).then(
    (result) => {
      const current = safeReadReviewState(dir);
      if (
        current === null ||
        current.sessionId !== watching.sessionId ||
        current.status !== "in_progress"
      )
        return;
      writeReviewState(dir, {
        ...current,
        status: "finished",
        round: result.round,
        approved: result.approved,
        unresolvedCount: result.unresolved,
        ...(finalSnapshot !== undefined
          ? { finalComments: finalSnapshot.comments }
          : {}),
        updatedAt: new Date().toISOString(),
      });
    },
    () => {
      const current = safeReadReviewState(dir);
      if (
        current === null ||
        current.sessionId !== watching.sessionId ||
        current.status !== "in_progress"
      )
        return;
      writeReviewState(dir, {
        ...current,
        status: "finished",
        updatedAt: new Date().toISOString(),
      });
    },
  );
  return outcome(
    `Review started (review_started).\nSession: ${session.sessionId}\nURL: ${session.url}\nReview file: ${session.reviewFile}\nReview set (${reviewFiles.length} files): ${reviewFiles.join(", ")}\nSeeded assumption comments: ${seeded.length}\nReviewer guidance: ${REVIEW_GUIDANCE}\nThe round runs in the background; the agent is notified when the reviewer finishes and must not poll for it.`,
    {
      action: "request_review",
      status: "review_started",
      review_started: true,
      sessionId: session.sessionId,
      url: session.url,
      reviewFile: session.reviewFile,
      stateFile: statePathFor(dir),
      files: reviewFiles,
      seededComments: seeded.length,
      resumed: reconnecting,
      guidance: REVIEW_GUIDANCE,
    },
  );
}

function inProgressMessage(action: "collect" | "reply"): string {
  return `A crit review round is in progress. The agent will be notified when the reviewer finishes the round; do not call arch_review ${action} again while it runs.`;
}

async function collectReview(
  p: Record<string, unknown>,
  dir: string,
  ctx: ToolContext,
  options: ArchToolsOptions,
): Promise<ArchToolResult> {
  const action = "collect";
  let state: ReviewState | null;
  try {
    state = readReviewState(dir);
  } catch (error) {
    return fail(`Cannot collect review: ${messageOf(error)}`, { action });
  }
  if (state === null) {
    return fail(
      `Cannot collect review: no stored review state at ${statePathFor(dir)}; call request_review first.`,
      { action, status: "refused" },
    );
  }
  if (state.status !== "finished") {
    return fail(inProgressMessage("collect"), {
      action,
      status: state.status,
      sessionId: state.sessionId,
    });
  }
  const root = findRoot(ctx.directory);
  const deps = critDepsFor(ctx, options);
  let comments: CritComment[] = [];
  let commentsError: string | undefined;
  try {
    const resolved = await resolveCrit(deps);
    const session: CritSession = {
      sessionId: state.sessionId,
      url: state.url,
      reviewFile: state.reviewFile,
      binaryPath: resolved.binaryPath,
      cwd: root,
    };
    comments = await readComments(
      session,
      { includeResolved: p.include_resolved === true },
      deps,
    );
  } catch (error) {
    // Crit's default cleanup_on_approve removes the review file once the
    // daemon stops, so an approved round reads its final comments back from
    // the snapshot taken when the approved line appeared.
    if (state.finalComments !== undefined) {
      comments =
        p.include_resolved === true
          ? state.finalComments
          : state.finalComments.filter((comment) => !comment.resolved);
    } else {
      commentsError = messageOf(error);
    }
  }
  const approved = state.approved === true;
  const lines = [
    `Review round ${state.round} finished (approved: ${state.approved ?? "unknown"}).`,
    `Unresolved comments: ${state.unresolvedCount ?? comments.filter((comment) => !comment.resolved).length}.`,
    `Returned ${comments.length} comment(s)${p.include_resolved === true ? " including resolved ones" : ""}.`,
    ...(commentsError !== undefined
      ? [`Comments could not be read: ${commentsError}`]
      : []),
  ];
  return outcome(lines.join("\n"), {
    action,
    status: state.status,
    state,
    comments,
    ...(commentsError !== undefined ? { commentsError } : {}),
  });
}

function carriesResolveFlag(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  return ["resolve", "resolved", "resolves"].some(
    (key) => key in (value as Record<string, unknown>),
  );
}

const RESOLVE_REFUSAL =
  "A reply to a review comment can never resolve a thread; resolution belongs to the reviewer alone.";

async function replyReview(
  p: Record<string, unknown>,
  dir: string,
  ctx: ToolContext,
  options: ArchToolsOptions,
): Promise<ArchToolResult> {
  const action = "reply";
  if (carriesResolveFlag(p)) {
    return fail(RESOLVE_REFUSAL, { action, status: "refused" });
  }
  const raw: Array<Record<string, unknown>> = Array.isArray(p.replies)
    ? (p.replies as Array<Record<string, unknown>>)
    : [];
  if (raw.length === 0) {
    return fail(
      "Cannot reply: replies[] must name at least one comment id and body.",
      { action, status: "refused" },
    );
  }
  for (const item of raw) {
    if (carriesResolveFlag(item)) {
      return fail(RESOLVE_REFUSAL, { action, status: "refused" });
    }
    if (
      typeof item.comment_id !== "string" ||
      item.comment_id.trim() === "" ||
      typeof item.body !== "string"
    ) {
      return fail("Cannot reply: each reply needs a comment_id and a body.", {
        action,
        status: "refused",
      });
    }
  }
  let state: ReviewState | null;
  try {
    state = readReviewState(dir);
  } catch (error) {
    return fail(`Cannot reply: ${messageOf(error)}`, { action });
  }
  if (state === null) {
    return fail(
      `Cannot reply: no stored review state at ${statePathFor(dir)}; call request_review first.`,
      { action, status: "refused" },
    );
  }
  if (state.status !== "finished") {
    return fail(inProgressMessage("reply"), {
      action,
      status: state.status,
      sessionId: state.sessionId,
    });
  }
  const replies: CommentReply[] = raw.map((item) => ({
    commentId: String(item.comment_id),
    body: String(item.body),
    ...(typeof item.author === "string" ? { author: item.author } : {}),
  }));
  const root = findRoot(ctx.directory);
  const deps = critDepsFor(ctx, options);
  try {
    const resolved = await resolveCrit(deps);
    const session: CritSession = {
      sessionId: state.sessionId,
      url: state.url,
      reviewFile: state.reviewFile,
      binaryPath: resolved.binaryPath,
      cwd: root,
    };
    await replyToComments(session, replies, deps);
  } catch (error) {
    return fail(`Cannot reply: ${messageOf(error)}`, { action });
  }
  const current = safeReadReviewState(dir);
  if (current !== null && current.status === "finished") {
    writeReviewState(dir, {
      ...current,
      updatedAt: new Date().toISOString(),
    });
  }
  return outcome(`Posted ${replies.length} reply(ies) to the review.`, {
    action,
    posted: replies.length,
  });
}

export function archTools(
  options: ArchToolsOptions = {},
): Record<string, Tool> {
  return {
    arch_validate: defStructured(
      "Validate an architecture description directory against the settled schema rules: strict " +
        "partitioning, one owner per source element, supported exceptions, real unit and symbol " +
        "references, unique section headings, relationship prose, and an unmodified prose basis. " +
        "Returns accept or the exact refusals, each with its rule and the offending unit or file. " +
        "Pass source_dir to check a candidate's prose_basis against the source architecture; " +
        "a moved basis is refused. Works in any repository and needs no effort tree.",
      Type.Object({
        architecture_dir: Type.String({
          description:
            "Path to the architecture description directory (absolute or relative to the session directory)",
        }),
        source_dir: Type.Optional(
          Type.String({
            description:
              "Path to the source architecture directory; enables the prose-basis-moved check",
          }),
        ),
      }),
      async (p, ctx) => {
        const dir = resolveInputPath(ctx, String(p.architecture_dir));
        try {
          const result = validateArchitecture(
            dir,
            p.source_dir !== undefined
              ? { sourceDir: resolveInputPath(ctx, String(p.source_dir)) }
              : {},
          );
          if (result.ok) {
            return outcome(
              `Architecture valid: ${dir} breaks no schema rule.`,
              { ok: true, refusals: [] },
            );
          }
          const lines = result.refusals.map((refusal) => {
            const where =
              refusal.unit !== undefined
                ? `unit ${refusal.unit}`
                : refusal.path !== undefined
                  ? refusal.path
                  : "architecture";
            return `${refusal.rule} (${where}): ${refusal.detail}`;
          });
          return outcome(
            `Architecture invalid: ${result.refusals.length} refusal(s).\n${lines.join("\n")}`,
            { ok: false, refusals: result.refusals },
          );
        } catch (error) {
          return {
            text: `Cannot validate architecture: ${(error as Error).message}`,
            details: { ok: false, refusals: [] },
            isError: true,
          };
        }
      },
    ),

    arch_fit: defStructured(
      "Fit a new architecture description over this codebase at clean HEAD and write it to the " +
        "operator's chosen destination, with the report carrying the numbered assumptions beside " +
        "it at dirname(destination)/report.md. Ask the operator once where to write the result, " +
        "suggesting ${REPO_ROOT}/docs/architecture/; destination accepts any path, including one " +
        "outside the repository. The run analyzes clean HEAD through the facts pipeline (the " +
        "native TypeScript adapter where it applies, the Tree-sitter fallback elsewhere, so a " +
        "dirty working tree is analyzed through a detached worktree at HEAD and the original tree " +
        "and index stay untouched), proposes units and sub-units, source ownership, relationships " +
        "and evidence from the facts, drafts the authored intent, and writes the root index with " +
        "provider provenance and coverage, the legend, the root diagram and the unit list, one " +
        "file or directory per unit with its fixed prose headers and its diagram when it has " +
        "sub-units, and the report beside the architecture. Every assumption is recorded in the " +
        "report's numbered list and as a review note where it landed. It refuses a destination " +
        "that already holds an architecture or conflicting files, and writes only inside the " +
        "destination directory and the report path. Returns what was written, the unit names and " +
        "the numbered assumptions, plus validation refusals when the written description does " +
        "not validate clean (for example unmapped files named with the instruction to create a " +
        "sub-unit).",
      Type.Object({
        destination: Type.String({
          description:
            "Path to write the architecture description directory to (absolute or relative to the session directory); any path is accepted, including one outside the repository. The suggested default is ${REPO_ROOT}/docs/architecture/",
        }),
        describe_commit: Type.Optional(
          Type.String({
            description:
              "Commit to record as the described commit; defaults to the analyzed HEAD",
          }),
        ),
      }),
      async (p, ctx) => {
        const raw = p.destination;
        if (typeof raw !== "string" || raw.trim() === "") {
          return fail(
            "Cannot fit architecture: destination is required (the suggested default is ${REPO_ROOT}/docs/architecture/).",
            { written: [], units: [], assumptions: [] },
          );
        }
        if (ctx.git === undefined) {
          return fail(
            "Cannot fit architecture: clean-HEAD analysis needs the git seam to resolve HEAD and isolate a dirty working tree.",
            { written: [], units: [], assumptions: [] },
          );
        }
        const destination = resolveInputPath(ctx, raw.trim());
        const root = findRoot(ctx.directory);
        const describeCommit =
          typeof p.describe_commit === "string" &&
          p.describe_commit.trim() !== ""
            ? p.describe_commit.trim()
            : undefined;
        try {
          const result = await fitArchitecture({
            repoRoot: root,
            destination,
            git: ctx.git,
            ...(describeCommit !== undefined ? { describeCommit } : {}),
          });
          const lines = [
            `Architecture fitted into ${result.destination}.`,
            `Described commit: ${result.describedCommit}`,
            `Providers: ${result.providers
              .map(
                (provider) =>
                  `${provider.language} via ${provider.producer} ${provider.version} (${provider.tier}, ${provider.role})`,
              )
              .join("; ")}`,
            `Units (${result.units.length}): ${result.units.join(", ")}`,
            `Assumptions: ${result.assumptions.length} (listed in ${result.reportPath})`,
            result.coverage.complete
              ? "Coverage: complete; an absent edge means no dependency where coverage is complete."
              : `Partial analysis: ${result.coverage.gaps} gap(s) recorded; an absent edge is a gap, not a claim.`,
          ];
          if (result.validation.ok) {
            lines.push(`Validated clean: ${result.destination}.`);
          } else {
            lines.push(
              `Written but not valid yet (${result.validation.refusals.length} refusal(s)):`,
              ...result.validation.refusals.map(
                (refusal) =>
                  `- ${refusal.rule}${refusal.unit !== undefined ? ` (unit ${refusal.unit})` : ""}: ${refusal.detail}`,
              ),
            );
          }
          return outcome(lines.join("\n"), {
            written: result.written,
            units: result.units,
            assumptions: result.assumptions,
            destination: result.destination,
            report: result.reportPath,
            describedCommit: result.describedCommit,
            providers: result.providers,
            coverage: result.coverage,
            ok: result.validation.ok,
            refusals: result.validation.refusals,
          });
        } catch (error) {
          return fail(`Cannot fit architecture: ${messageOf(error)}`, {
            written: [],
            units: [],
            assumptions: [],
          });
        }
      },
    ),

    arch_update: defStructured(
      "Carry an existing architecture description forward to current HEAD and write the candidate " +
        "into the working tree over the source path, with its report at dirname(source_dir)/report.md. " +
        "Always ask the operator where the source architecture is. Refuses when the source records no valid " +
        "base commit rather than guessing a comparison point. Extracts facts at the base commit and at HEAD, " +
        "preserves the fitted architecture and its assignments (authored by a human or an agent alike), " +
        "refreshes tool-derived facts and coverage, adds a unit or sub-unit where new code fits nothing " +
        "existing, drafts every newly observed edge as undeclared and open with its evidence, keeps a " +
        "previously rejected edge rejected while its evidence is unchanged, flags prose whose facts moved or " +
        "whose text names a removed unit, path or symbol with an open prose recheck, records added and removed " +
        "units, ownership changes, added and removed edges, retired declarations, new external dependencies, " +
        "renamed exports and removed units, and writes the thin review-aid layer (tier badges, changed-line " +
        "and prose highlights, the new-edge and prose recheck badges, diagram node and edge pills, the change " +
        "note under the diagram and the extended legend) over one ordinary description in the fit shape. The " +
        "described commit is HEAD and the comparison base commit is the source's described commit. The source " +
        "architecture is never replaced as committed. tier_raises is the agent's explanation raising a unit " +
        "above the fact-implied floor, each { unit, tier, why } with a file or symbol reference in why. " +
        "Returns the change summary plus candidateFiles and openItems, with validation refusals when the " +
        "candidate does not validate clean.",
      Type.Object({
        source_dir: Type.String({
          description:
            "Path to the source architecture description directory (absolute or relative to the session directory); the candidate is written over this path in the working tree",
        }),
        tier_raises: Type.Optional(
          Type.Array(
            Type.Object({
              unit: Type.String({
                description: "The fully qualified name of the unit to raise",
              }),
              tier: Type.Union(
                [
                  Type.Literal("fix or optimization"),
                  Type.Literal("feature"),
                  Type.Literal("structural-import"),
                  Type.Literal("structural"),
                  Type.Literal("new"),
                  Type.Literal("removed"),
                ],
                { description: "The change tier to raise the unit to" },
              ),
              why: Type.String({
                description:
                  "Why the tier is raised, naming a file or symbol reference as evidence",
              }),
            }),
            {
              description:
                "Tier raises above the fact-implied floor, each with a file or symbol reference",
            },
          ),
        ),
      }),
      async (p, ctx) => {
        const raw = p.source_dir;
        if (typeof raw !== "string" || raw.trim() === "") {
          return fail(
            "Cannot update architecture: source_dir is required; always ask the operator where the source architecture is.",
            { candidateFiles: [], openItems: {} },
          );
        }
        if (ctx.git === undefined) {
          return fail(
            "Cannot update architecture: clean-HEAD analysis needs the git seam to resolve the base commit and HEAD and isolate a dirty working tree.",
            { candidateFiles: [], openItems: {} },
          );
        }
        const sourceDir = resolveInputPath(ctx, raw.trim());
        const root = findRoot(ctx.directory);
        const raises = Array.isArray(p.tier_raises)
          ? (p.tier_raises as Array<{
              unit: string;
              tier: string;
              why: string;
            }>)
          : [];
        try {
          const result = await updateArchitecture({
            repoRoot: root,
            sourceDir,
            git: ctx.git,
            ...(raises.length > 0
              ? {
                  tierRaises: raises.map((raise) => ({
                    unit: String(raise.unit),
                    tier: raise.tier as never,
                    why: String(raise.why),
                  })),
                }
              : {}),
          });
          const lines: string[] = [];
          lines.push(
            `Architecture updated in ${result.sourceDir} from base ${result.baseCommit} to HEAD ${result.describedCommit}.`,
          );
          if (result.noChanges) {
            lines.push(
              "No changes: the code at HEAD matches the recorded base commit.",
            );
          } else {
            lines.push(`Changes (${result.changes.length}):`);
            for (const change of result.changes) {
              lines.push(
                `- ${change.unit}: ${change.status}, tier ${change.tier ?? "unchanged"}: ${change.reason}`,
              );
              if (change.raised !== undefined) {
                lines.push(
                  `  - raised to ${change.raised.tier}: ${change.raised.why}`,
                );
              }
            }
          }
          lines.push(
            `Open items: ${result.openItems.undeclaredEdges.length} undeclared edge(s), ` +
              `${result.openItems.proseRecheck.length} prose recheck(s), ` +
              `${result.openItems.unmappedFiles.length} unmapped file set(s).`,
          );
          lines.push(`Report: ${result.reportPath}`);
          lines.push(`Candidate files: ${result.candidateFiles.length}`);
          if (result.validation.ok) {
            lines.push(`Validated clean: ${result.sourceDir}.`);
          } else {
            lines.push(
              `Written but not valid yet (${result.validation.refusals.length} refusal(s)):`,
              ...result.validation.refusals.map(
                (refusal) =>
                  `- ${refusal.rule}${refusal.unit !== undefined ? ` (unit ${refusal.unit})` : ""}: ${refusal.detail}`,
              ),
            );
          }
          return outcome(lines.join("\n"), {
            candidateFiles: result.candidateFiles,
            openItems: result.openItems,
            changes: result.changes,
            summary: result.summary,
            baseCommit: result.baseCommit,
            describedCommit: result.describedCommit,
            sourceDir: result.sourceDir,
            report: result.reportPath,
            units: result.units,
            assumptions: result.assumptions,
            providers: result.providers,
            coverage: result.coverage,
            tiers: result.tiers,
            noChanges: result.noChanges,
            ok: result.validation.ok,
            refusals: result.validation.refusals,
          });
        } catch (error) {
          return fail(`Cannot update architecture: ${messageOf(error)}`, {
            candidateFiles: [],
            openItems: {},
          });
        }
      },
    ),

    arch_promote: defStructured(
      "Promote the reviewed architecture candidate at source_dir into the clean authoritative " +
        "architecture, mechanically. Validates the closed state and refuses while any undeclared edge is open, " +
        "any prose recheck is open, or any review comment is open (a round in progress, an unapproved round, " +
        "or unresolved comments in the stored review state). It strips the review-aid layer byte for byte, swaps " +
        "the extended legend back to the regular one while the model's own pills stay, recomputes and writes " +
        "each unit's prose_basis from the facts at the described commit, collapses a subdivided unit whose every " +
        "child was removed into a leaf and normalizes a unit between directory and file form, sets the " +
        "described commit, and appends the replacement history entry (old described commit, new described " +
        "commit, when) to the root index. Asks once for the operator's explicit confirmation before replacing " +
        "an existing source; declining leaves the source untouched. Commits the promoted copy on confirmation. " +
        "Pass confirm: true only after the operator has explicitly confirmed the replacement in conversation; " +
        "when omitted the tool asks through the confirmation dialog once.",
      Type.Object({
        source_dir: Type.String({
          description:
            "Path to the architecture description directory holding the approved candidate (absolute or relative to the session directory); the promoted copy replaces it in place",
        }),
        confirm: Type.Optional(
          Type.Boolean({
            description:
              "Explicit operator confirmation of the replacement; when omitted the tool asks through the confirmation dialog once",
          }),
        ),
      }),
      async (p, ctx) => {
        const raw = p.source_dir;
        if (typeof raw !== "string" || raw.trim() === "") {
          return fail(
            "Cannot promote architecture: source_dir is required (the directory holding the reviewed architecture candidate).",
            { promoted: false, declined: false, status: "refused" },
          );
        }
        if (ctx.git === undefined) {
          return fail(
            "Cannot promote architecture: promotion needs the git seam to resolve the described commit and commit the promoted copy.",
            { promoted: false, declined: false, status: "refused" },
          );
        }
        const sourceDir = resolveInputPath(ctx, raw.trim());
        const root = findRoot(ctx.directory);
        const confirmArg = p.confirm;
        const ask = async (
          title: string,
          message: string,
        ): Promise<boolean> => {
          if (confirmArg === true) return true;
          if (confirmArg === false) return false;
          if (ctx.confirm === undefined) {
            throw new Error(
              "the replacement needs the operator's explicit confirmation, but the session has no dialog-capable UI to ask; the source architecture was left untouched",
            );
          }
          return ctx.confirm(title, message);
        };
        try {
          const result = await promoteArchitecture({
            repoRoot: root,
            sourceDir,
            git: ctx.git,
            confirm: ask,
          });
          if (result.declined) {
            return outcome(
              `Promotion declined; the source architecture at ${result.sourceDir} was left untouched.`,
              { ...result, status: "declined" },
            );
          }
          const lines: string[] = [
            `Promoted the architecture description at ${result.sourceDir}.`,
            `Described commit: ${result.describedCommit}`,
          ];
          if (result.previousDescribedCommit !== undefined) {
            lines.push(
              `Replaced the description of ${result.previousDescribedCommit}.`,
            );
          }
          if (result.historyEntry !== undefined) {
            lines.push(
              `Replacement history entry: ${result.historyEntry.old_described_commit} -> ` +
                `${result.historyEntry.new_described_commit} at ${result.historyEntry.when}.`,
            );
          }
          lines.push(
            `Recomputed prose_basis for ${Object.keys(result.proseBasis).length} unit(s); units: ${result.units.join(", ")}.`,
          );
          if (result.form.collapsed.length > 0) {
            lines.push(
              `Collapsed to leaves: ${result.form.collapsed.join(", ")}.`,
            );
          }
          if (result.form.toDirectory.length > 0) {
            lines.push(
              `Normalized to directories: ${result.form.toDirectory.join(", ")}.`,
            );
          }
          lines.push(
            result.committed
              ? `Committed the promoted copy at ${result.commit}.`
              : "The promoted copy is in the working tree and was not committed.",
          );
          return outcome(lines.join("\n"), { ...result, status: "promoted" });
        } catch (error) {
          return fail(`Cannot promote architecture: ${messageOf(error)}`, {
            promoted: false,
            declined: false,
            status: "refused",
            sourceDir,
          });
        }
      },
    ),

    arch_review: defStructured(
      "Run the crit review round over an architecture candidate in working-tree mode. " +
        "`request_review { architecture_dir, resume?, fresh? }` verifies the description and that no " +
        "candidate prose_basis differs from the committed source architecture, starts a crit session " +
        "over every markdown file plus the report beside the description directory (no file list is " +
        "accepted), seeds one comment per assumption at its landing and report anchors (the report " +
        "carries a `## Assumptions` numbered list whose entries name the landing as path.md:line), runs the round " +
        "in the background and returns at once with review_started, the session id, the URL and the " +
        "review file; `resume` defaults to true and reuses a stored session, while `fresh` discards one " +
        "only after the operator confirms. `collect { architecture_dir, include_resolved? }` returns " +
        "the stored state after a finished round and refuses while a review is in progress with the " +
        "guidance that the agent will be notified and should not call again. `reply { architecture_dir, " +
        "replies[] }` is refused while a review runs, posts replies to comment ids, and can never " +
        "resolve a thread. There is no wait or timeout parameter. Review guidance tells the reviewer " +
        "to switch crit's Diff scope to the Unstaged view for the rendered before-and-after reading.",
      Type.Object({
        action: Type.Union(
          [
            Type.Literal("request_review"),
            Type.Literal("collect"),
            Type.Literal("reply"),
          ],
          { description: "Which review action to take" },
        ),
        architecture_dir: Type.String({
          description:
            "Path to the architecture description directory (absolute or relative to the session directory)",
        }),
        resume: Type.Optional(
          Type.Boolean({
            description:
              "Reuse a stored review session when one exists; defaults to true",
          }),
        ),
        fresh: Type.Optional(
          Type.Boolean({
            description:
              "Discard a stored review session after one operator confirmation and start a new one",
          }),
        ),
        include_resolved: Type.Optional(
          Type.Boolean({
            description:
              "For collect: include resolved comments as well as unresolved ones",
          }),
        ),
        replies: Type.Optional(
          Type.Array(
            Type.Object({
              comment_id: Type.String({
                description: "The crit comment id to reply to",
              }),
              body: Type.String({ description: "The reply body" }),
              author: Type.Optional(
                Type.String({ description: "The author label; Pi by default" }),
              ),
            }),
            {
              description:
                "For reply: replies to post; a reply can never resolve a thread",
            },
          ),
        ),
      }),
      async (p, ctx) => {
        const action = String(p.action);
        const rawDir = p.architecture_dir;
        if (typeof rawDir !== "string" || rawDir.trim() === "") {
          return fail(
            "Cannot review architecture: architecture_dir is required.",
            {
              action,
            },
          );
        }
        const dir = resolveInputPath(ctx, rawDir);
        if (action === "request_review") {
          return requestReview(p as Record<string, unknown>, dir, ctx, options);
        }
        if (action === "collect") {
          return collectReview(p as Record<string, unknown>, dir, ctx, options);
        }
        if (action === "reply") {
          return replyReview(p as Record<string, unknown>, dir, ctx, options);
        }
        return fail(`Unknown review action '${action}'.`, { action });
      },
    ),
  };
}
