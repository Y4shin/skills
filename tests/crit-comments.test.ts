/**
 * The crit comment surface: seeding anchored comments, reading the review
 * state (unresolved by default, resolved on request), and replying by comment
 * id, with no code path that resolves a thread.
 */

import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  readComments,
  replyToComments,
  resolveCrit,
  seedComments,
  startOrResumeSession,
  watchRound,
  type CritSession,
} from "../src/crit/index.js";
import { fakeCrit, type FakeReview } from "./lib/crit-fakes.js";

const SESSION_ID = "0172a642bbe1";
const REVIEW_FILE = `/state/reviews/${SESSION_ID}/review.json`;
const BINARY = "/home/tester/.cache/pi-task-workflow/crit/crit";
const CWD = "/repo";

function storedReview(): FakeReview {
  return {
    review_round: 2,
    files: {
      "architecture/agents.md": {
        comments: [
          {
            id: "c_111111",
            scope: "line",
            path: "architecture/agents.md",
            start_line: 12,
            end_line: 12,
            body: "Assumption 1: the loop owns the git branch.",
            quote: "the loop owns the git branch",
            author: "Pi",
            resolved: false,
            replies: [],
          },
          {
            id: "c_222222",
            scope: "line",
            path: "architecture/agents.md",
            start_line: 20,
            end_line: 22,
            body: "Assumption 2: agents stay package-local.",
            quote: "agents stay package-local",
            author: "Pi",
            resolved: true,
            replies: [
              {
                id: "rp_333333",
                body: "Agreed, keep it.",
                author: "Operator",
                created_at: "2026-12-30T10:00:00Z",
              },
            ],
          },
        ],
      },
    },
    review_comments: [
      {
        id: "r_444444",
        scope: "review",
        body: "The update reads as one architecture.",
        author: "Operator",
        resolved: false,
        replies: [],
      },
    ],
  };
}

function storedSession(fakeReviewFile = REVIEW_FILE): CritSession {
  return {
    sessionId: SESSION_ID,
    url: "http://127.0.0.1:46549",
    reviewFile: fakeReviewFile,
    binaryPath: BINARY,
    cwd: CWD,
  };
}

describe("readComments", () => {
  test("reads the unresolved comments of a stored session by default", async () => {
    const fake = fakeCrit({ review: storedReview() });

    const comments = await readComments(storedSession(), {}, fake.deps);

    expect(comments).toHaveLength(2);
    expect(comments.map((comment) => comment.id).sort()).toEqual([
      "c_111111",
      "r_444444",
    ]);
    const line = comments.find((comment) => comment.id === "c_111111")!;
    expect(line.scope).toBe("line");
    expect(line.path).toBe("architecture/agents.md");
    expect(line.startLine).toBe(12);
    expect(line.endLine).toBe(12);
    expect(line.body).toBe("Assumption 1: the loop owns the git branch.");
    expect(line.author).toBe("Pi");
    expect(line.resolved).toBe(false);
    expect(line.anchor).toBe("the loop owns the git branch");
    expect(line.replies).toEqual([]);
    const run = fake.calls.find((call) => call.kind === "run")!;
    expect(run.args).toEqual(["comments", "--json", REVIEW_FILE]);
  });

  test("includes the resolved comments and their replies on request", async () => {
    const fake = fakeCrit({ review: storedReview() });

    const comments = await readComments(
      storedSession(),
      { includeResolved: true },
      fake.deps,
    );

    expect(comments).toHaveLength(3);
    const resolved = comments.find((comment) => comment.id === "c_222222")!;
    expect(resolved.resolved).toBe(true);
    expect(resolved.startLine).toBe(20);
    expect(resolved.endLine).toBe(22);
    expect(resolved.replies).toEqual([
      {
        id: "rp_333333",
        body: "Agreed, keep it.",
        author: "Operator",
        createdAt: "2026-12-30T10:00:00Z",
      },
    ]);
    const run = fake.calls.find((call) => call.kind === "run")!;
    expect(run.args).toEqual(["comments", "--json", "--all", REVIEW_FILE]);
  });

  test("fails naming the command output when crit comments refuses", async () => {
    const fake = fakeCrit({ review: storedReview() });
    fake.deps.run = async () => ({
      code: 1,
      stdout: "",
      stderr: "no review file at /state/reviews/0172a642bbe1/review.json",
    });

    await expect(readComments(storedSession(), {}, fake.deps)).rejects.toThrow(
      /crit comments failed.*no review file/s,
    );
  });
});

describe("seedComments", () => {
  test("seeds one anchored comment per line and returns the seeded ids", async () => {
    const fake = fakeCrit({
      review: { files: {}, review_comments: [] },
    });

    const seeded = await seedComments(
      storedSession(),
      [
        {
          path: "architecture/agents.md",
          line: 12,
          body: "Assumption 1 landed here.",
        },
        {
          path: "architecture/report.md",
          line: 3,
          endLine: 5,
          body: "Assumption 1 in the report.",
          author: "Pi",
        },
      ],
      fake.deps,
    );

    expect(seeded).toEqual([
      {
        id: "c_000001",
        path: "architecture/agents.md",
        line: 12,
        endLine: 12,
      },
      {
        id: "c_000002",
        path: "architecture/report.md",
        line: 3,
        endLine: 5,
      },
    ]);
    const runs = fake.calls.filter((call) => call.kind === "run");
    expect(runs[0].args).toEqual([
      "comment",
      "--session",
      SESSION_ID,
      "--author",
      "Pi",
      "architecture/agents.md:12",
      "Assumption 1 landed here.",
    ]);
    expect(runs[1].args).toEqual([
      "comment",
      "--session",
      SESSION_ID,
      "--author",
      "Pi",
      "architecture/report.md:3-5",
      "Assumption 1 in the report.",
    ]);
    const stored = fake.review();
    expect(stored.files["architecture/agents.md"].comments[0]).toMatchObject({
      id: "c_000001",
      start_line: 12,
      end_line: 12,
      body: "Assumption 1 landed here.",
      author: "Pi",
      resolved: false,
    });
    expect(stored.files["architecture/report.md"].comments[0]).toMatchObject({
      id: "c_000002",
      start_line: 3,
      end_line: 5,
      body: "Assumption 1 in the report.",
      resolved: false,
    });
  });
});

describe("replyToComments", () => {
  test("replies by comment id and leaves the thread unresolved", async () => {
    const fake = fakeCrit({ review: storedReview() });

    await replyToComments(
      storedSession(),
      [
        { commentId: "c_111111", body: "Corrected in the candidate." },
        {
          commentId: "r_444444",
          body: "Kept the single description shape.",
          author: "Pi",
        },
      ],
      fake.deps,
    );

    const runs = fake.calls.filter((call) => call.kind === "run");
    expect(runs[0].args).toEqual([
      "comment",
      "--session",
      SESSION_ID,
      "--reply-to",
      "c_111111",
      "--author",
      "Pi",
      "Corrected in the candidate.",
    ]);
    expect(runs[1].args).toEqual([
      "comment",
      "--session",
      SESSION_ID,
      "--reply-to",
      "r_444444",
      "--author",
      "Pi",
      "Kept the single description shape.",
    ]);
    for (const run of runs) {
      expect(run.args).not.toContain("--resolve");
    }
    const stored = fake.review();
    const comment = stored.files["architecture/agents.md"].comments.find(
      (entry) => entry.id === "c_111111",
    )!;
    expect(comment.resolved).toBe(false);
    expect(comment.replies).toEqual([
      {
        id: "rp_000001",
        body: "Corrected in the candidate.",
        author: "Pi",
        created_at: "2026-12-30T00:00:00Z",
      },
    ]);
  });

  test("refuses a reply carrying a resolve flag and runs nothing", async () => {
    const fake = fakeCrit({ review: storedReview() });

    await expect(
      replyToComments(
        storedSession(),
        [
          {
            commentId: "c_111111",
            body: "resolving this thread",
            resolve: true,
          } as unknown as { commentId: string; body: string },
        ],
        fake.deps,
      ),
    ).rejects.toThrow(/never resolve a thread/);
    expect(fake.calls).toHaveLength(0);
    expect(
      fake.review().files["architecture/agents.md"].comments[0].resolved,
    ).toBe(false);
  });
});

describe("no code path resolves a thread", () => {
  test("the whole module surface never passes a resolve flag to crit", async () => {
    const asset = new TextEncoder().encode("crit-linux-amd64 binary");
    const digest = createHash("sha256").update(asset).digest("hex");
    const fake = fakeCrit({
      allowDownload: true,
      live: true,
      checksums: `${digest}  crit-linux-amd64\n`,
      assets: { "crit-linux-amd64": asset },
      review: storedReview(),
    });

    const resolved = await resolveCrit(fake.deps);
    const session = await startOrResumeSession(
      {
        binaryPath: resolved.binaryPath,
        cwd: CWD,
        dataDir: "/repo/docs/architecture/.crit",
      },
      fake.deps,
    );
    await seedComments(
      session,
      [{ path: "architecture/report.md", line: 1, body: "Assumption 1." }],
      fake.deps,
    );
    await readComments(session, {}, fake.deps);
    await readComments(session, { includeResolved: true }, fake.deps);
    await replyToComments(
      session,
      [{ commentId: "c_111111", body: "Corrected." }],
      fake.deps,
    );
    const watching = watchRound(session, fake.deps);
    fake.finishRound({ approved: false, round: 2 });
    await watching;

    expect(fake.calls.length).toBeGreaterThan(0);
    for (const call of fake.calls) {
      expect(call.args).not.toContain("--resolve");
      expect(call.args).not.toContain("--resolved");
      expect(call.args.join(" ")).not.toMatch(/\bresolve\b/);
    }
  });
});
