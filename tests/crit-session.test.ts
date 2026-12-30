/**
 * The crit session lifecycle: starting a review in the background, watching a
 * round finish and reporting it through the message seam, reconnecting to a
 * stored session without the original conversation, and the comment surface
 * over a stored session.
 */

import { describe, expect, test } from "vitest";
import {
  CRIT_ROUND_MESSAGE,
  startOrResumeSession,
  watchRound,
  type CritSession,
} from "../src/crit/index.js";
import { fakeCrit, type FakeReview } from "./lib/crit-fakes.js";

const BINARY = "/home/tester/.cache/pi-task-workflow/crit/crit";
const CWD = "/repo";
const DATA_DIR = "/repo/docs/architecture/.crit";

function reviewWith(round: number, unresolved: number): FakeReview {
  const comments = [];
  for (let index = 0; index < unresolved; index += 1) {
    comments.push({
      id: `c_${String(index + 1).padStart(6, "0")}`,
      scope: "line",
      path: "architecture/agents.md",
      start_line: index + 1,
      end_line: index + 1,
      body: `assumption ${index + 1}`,
      author: "Pi",
      resolved: false,
      replies: [],
    });
  }
  return {
    review_round: round,
    files: { "architecture/agents.md": { comments } },
    review_comments: [],
  };
}

describe("startOrResumeSession: start", () => {
  test("starts in working-tree mode and returns at once with session id, URL and review file", async () => {
    const fake = fakeCrit({
      review: reviewWith(1, 1),
      sessionId: "0172a642bbe1",
      url: "http://127.0.0.1:46549",
    });

    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD, dataDir: DATA_DIR },
      fake.deps,
    );

    expect(session.sessionId).toBe("0172a642bbe1");
    expect(session.url).toBe("http://127.0.0.1:46549");
    expect(session.reviewFile).toBe("/state/reviews/0172a642bbe1/review.json");
    expect(session.binaryPath).toBe(BINARY);
    expect(session.cwd).toBe(CWD);
    // The round is still blocking: the call returned before the finish.
    expect(fake.running()).toBe(true);
    const spawn = fake.calls.find((call) => call.kind === "spawn")!;
    expect(spawn.command).toBe(BINARY);
    expect(spawn.cwd).toBe(CWD);
    expect(spawn.args).toEqual(["--no-open", "-o", DATA_DIR]);
    expect(spawn.args).not.toContain("--range");
    expect(spawn.args).not.toContain("--session");
  });

  test("reviews a given file set in working-tree mode", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });

    await startOrResumeSession(
      {
        binaryPath: BINARY,
        cwd: CWD,
        files: ["architecture/guide.md", "architecture/report.md"],
      },
      fake.deps,
    );

    const spawn = fake.calls.find((call) => call.kind === "spawn")!;
    expect(spawn.args).toEqual([
      "--no-open",
      "architecture/guide.md",
      "architecture/report.md",
    ]);
    expect(spawn.args).not.toContain("--range");
  });

  test("fails naming the process output when crit exits before reporting a session", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });
    fake.deps.spawn = () => ({
      exit: Promise.resolve({
        code: 2,
        stdout: "",
        stderr: "crit: not a repo\n",
      }),
      stderr: () => "crit: not a repo\n",
      onStderr: () => {},
      kill: () => {},
    });

    await expect(
      startOrResumeSession({ binaryPath: BINARY, cwd: CWD }, fake.deps),
    ).rejects.toThrow(
      /exited \(code 2\) before reporting its session.*not a repo/s,
    );
  });
});

describe("watchRound: finish detection and message", () => {
  test("reports an unapproved finish asynchronously with approved, round and unresolved", async () => {
    const fake = fakeCrit({
      review: reviewWith(1, 2),
      live: true,
    });
    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD, dataDir: DATA_DIR },
      fake.deps,
    );

    const watching = watchRound(session, fake.deps);
    expect(fake.messages).toHaveLength(0);

    fake.finishRound({ approved: false, round: 2 });
    const result = await watching;

    expect(result).toEqual({ approved: false, round: 2, unresolved: 2 });
    expect(fake.messages).toHaveLength(1);
    const message = fake.messages[0].message;
    expect(message.customType).toBe(CRIT_ROUND_MESSAGE);
    expect(message.content).toContain("approved: false");
    expect(message.content).toContain("round 2");
    expect(message.content).toContain("unresolved: 2");
    expect(message.display).toBe(true);
    expect(fake.messages[0].options).toEqual({ triggerTurn: true });
  });

  test("reports an approved finish with no unresolved comments", async () => {
    const fake = fakeCrit({ review: reviewWith(2, 0), live: true });
    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD },
      fake.deps,
    );

    const watching = watchRound(session, fake.deps);
    fake.finishRound({ approved: true, round: 3 });

    expect(await watching).toEqual({ approved: true, round: 3, unresolved: 0 });
  });

  test("snapshots the round before crit's default approval cleanup removes the review file", async () => {
    const fake = fakeCrit({
      review: reviewWith(2, 0),
      live: true,
      cleanupOnApprove: true,
    });
    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD },
      fake.deps,
    );

    const watching = watchRound(session, fake.deps);
    fake.finishRound({ approved: true, round: 3 });

    expect(await watching).toEqual({ approved: true, round: 3, unresolved: 0 });
    expect(fake.disk.has(fake.reviewFile)).toBe(false);
  });

  test("sends no message outside a live session", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 1) });
    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD },
      fake.deps,
    );

    const watching = watchRound(session, fake.deps);
    fake.finishRound({ approved: false, round: 2 });

    expect(await watching).toEqual({
      approved: false,
      round: 2,
      unresolved: 1,
    });
    expect(fake.messages).toHaveLength(0);
  });

  test("fails naming the output when crit exits without an approval flag", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });
    const session = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD },
      fake.deps,
    );

    const watching = watchRound(session, fake.deps);
    fake.crash({ code: 1, stderr: "crit: daemon went away\n" });

    await expect(watching).rejects.toThrow(
      /exited \(code 1\) without reporting an approval flag.*daemon went away/s,
    );
  });

  test("refuses to watch a session with no running process", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });
    const stored: CritSession = {
      sessionId: "0172a642bbe1",
      url: "http://127.0.0.1:46549",
      reviewFile: fake.reviewFile,
      binaryPath: BINARY,
      cwd: CWD,
    };

    await expect(watchRound(stored, fake.deps)).rejects.toThrow(
      /no running crit process/,
    );
  });
});

describe("startOrResumeSession: reconnect to a stored session", () => {
  test("reconnects with only the stored session id and watches the next round", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 1), live: true });
    const first = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD, dataDir: DATA_DIR },
      fake.deps,
    );
    const firstWatch = watchRound(first, fake.deps);
    fake.finishRound({ approved: false, round: 1 });
    await firstWatch;

    // A fresh conversation has only the stored session id; nothing else of the
    // first call survives.
    const stored = { sessionId: first.sessionId };
    const reconnected = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD, sessionId: stored.sessionId },
      fake.deps,
    );

    expect(reconnected.sessionId).toBe(first.sessionId);
    expect(reconnected.url).toBe(first.url);
    expect(reconnected.reviewFile).toBe(first.reviewFile);
    const spawn = fake.calls.filter((call) => call.kind === "spawn").at(-1)!;
    expect(spawn.args).toEqual(["--no-open", "--session", first.sessionId]);
    const secondWatch = watchRound(reconnected, fake.deps);
    fake.finishRound({ approved: true, round: 2 });
    expect(await secondWatch).toEqual({
      approved: true,
      round: 2,
      unresolved: 1,
    });
  });

  test("reconnects to a session whose daemon had stopped and was restarted", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });
    const first = await startOrResumeSession(
      { binaryPath: BINARY, cwd: CWD },
      fake.deps,
    );
    const firstWatch = watchRound(first, fake.deps);
    fake.finishRound({ approved: true, round: 1 });
    await firstWatch;
    // The approved review stopped the daemon, so crit restarts it on reconnect.
    const reconnected = await startOrResumeSession(
      {
        binaryPath: BINARY,
        cwd: CWD,
        sessionId: first.sessionId,
        reviewFile: first.reviewFile,
      },
      fake.deps,
    );
    expect(reconnected.url).toBe(first.url);
    expect(reconnected.reviewFile).toBe(first.reviewFile);
    expect(fake.calls.filter((call) => call.kind === "spawn").length).toBe(2);
  });

  test("reuses the stored review file without asking status when one is given", async () => {
    const fake = fakeCrit({ review: reviewWith(2, 1) });
    const statusCalls: string[][] = [];
    const originalRun = fake.deps.run;
    fake.deps.run = async (command, args, options) => {
      if (args[0] === "status") statusCalls.push(args);
      return originalRun(command, args, options);
    };

    const reconnected = await startOrResumeSession(
      {
        binaryPath: BINARY,
        cwd: CWD,
        sessionId: "0172a642bbe1",
        reviewFile: "/state/reviews/0172a642bbe1/review.json",
      },
      fake.deps,
    );

    expect(reconnected.reviewFile).toBe(
      "/state/reviews/0172a642bbe1/review.json",
    );
    expect(statusCalls).toHaveLength(0);
  });

  test("resume false starts a fresh session instead of reconnecting", async () => {
    const fake = fakeCrit({ review: reviewWith(1, 0) });

    await startOrResumeSession(
      {
        binaryPath: BINARY,
        cwd: CWD,
        dataDir: DATA_DIR,
        sessionId: "0172a642bbe1",
        resume: false,
      },
      fake.deps,
    );

    const spawn = fake.calls.find((call) => call.kind === "spawn")!;
    expect(spawn.args).toEqual(["--no-open", "-o", DATA_DIR]);
    expect(spawn.args).not.toContain("--session");
  });
});
