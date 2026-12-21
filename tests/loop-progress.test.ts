/**
 * Progress notifications while the effort loop runs: the one-line renderer,
 * the events the chain and the drive emit at their transitions, the command's
 * info-level notify wiring, and the silent run when no progress seam exists.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { runTicketChain as runChain, type TicketChainDeps, type TicketChainInput } from "../src/loop/chain.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import {
  LOOP_PROGRESS_PREFIX,
  progressLine,
  type LoopProgressEvent,
} from "../src/loop/progress.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  tempDir,
} from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

// ─── The line renderer ───────────────────────────────────────────────────────

describe("the progress line", () => {
  test("starts with the effort-loop prefix and names the effort", () => {
    expect(LOOP_PROGRESS_PREFIX).toBe("effort-loop:");
    const line = progressLine({ kind: "effort-start", effort: "demo" });
    expect(line.startsWith("effort-loop:")).toBe(true);
    expect(line).toContain("demo");
    expect(line).not.toContain("\n");
    expect(line).not.toContain("undefined");
  });

  test("carries the ticket, the step and the detail when the event has them", () => {
    const line = progressLine({
      kind: "step",
      effort: "demo",
      ticket: "one",
      step: "tdd",
      detail: "wip: one passing",
    });
    expect(line.startsWith("effort-loop:")).toBe(true);
    expect(line).toContain("demo");
    expect(line).toContain("one");
    expect(line).toContain("tdd");
    expect(line).toContain("wip: one passing");
    expect(line).not.toContain("\n");
  });

  test("omits the ticket, the step and the detail when the event does not have them", () => {
    const line = progressLine({ kind: "effort-pass", effort: "demo" });
    expect(line).not.toContain("ticket");
    expect(line).not.toContain("step");
    expect(line).not.toContain("undefined");
  });

  test("collapses a multi-line detail into one line", () => {
    const line = progressLine({
      kind: "review",
      effort: "demo",
      detail: "stop:\nfirst line\nsecond line",
    });
    expect(line).not.toContain("\n");
    expect(line.startsWith("effort-loop:")).toBe(true);
    expect(line).toContain("first line second line");
  });
});
