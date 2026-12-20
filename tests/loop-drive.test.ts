/**
 * The drive module: the loop that carries an effort from the state the tree is
 * in to the hand-back. It re-derives the state from a fresh scan every round,
 * works the open tickets, runs the end-of-effort pass and the review loop, and
 * halts at each step boundary when the operator stop fires. The chain position
 * it keeps in memory and the profile-to-brief mapping ride beside it.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { chainBriefFor, currentChainPosition, driveEffort } from "../src/loop/drive.js";
import { emptyReport } from "../src/loop/report.js";
import type { DelegationEventBus } from "../src/loop/delegation.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

/** A scratch repository holding one schema-5 effort, one ready ticket, and the named git profile. */
function makeRepo(options: { profile?: "default" | "flat"; accepted?: boolean } = {}): string {
  const repo = tempDir("loop-drive-repo");
  write(join(repo, ".pi", "settings.json"), JSON.stringify({ taskWorkflow: { git: { profile: options.profile ?? "default" } } }));
  write(join(repo, "docs", "tasks", "state.yaml"), "schema_version: 5\nmap: demo\ntask: null\n");
  const dir = join(repo, "docs", "tasks", "demo");
  write(join(dir, "map.md"), "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n");
  write(join(dir, "spec.md"), "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n");
  write(join(dir, "architecture.md"), "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n");
  write(
    join(dir, "tickets", "one", "ticket.md"),
    `---\ntype: ticket\nsubtype: feature\ntitle: One\nstatus: stable\nworkflow_state: ${
      options.accepted === true ? "done" : "ready"
    }\nblocked_by: []\nsize: m\n---\n`,
  );
  if (options.accepted === true) {
    write(
      join(dir, "review.md"),
      "---\ntype: review\ntitle: Review\naccepted_for_archival: true\ndispositioned: true\n---\n",
    );
  }
  return repo;
}

/** A delegation bus that fails the test the moment the drive dispatches a step. */
function silentBus(): DelegationEventBus {
  return {
    on: () => () => {},
    emit: () => {
      throw new Error("driveEffort dispatched a step that nothing should have dispatched");
    },
  };
}

/** A git runner that fails the test the moment the drive runs a git command. */
function silentGit(): (args: string[]) => Promise<string> {
  return async (args) => {
    throw new Error(`driveEffort ran git ${args.join(" ")}`);
  };
}

/** A report as the read-only derivation leaves it, before the drive re-derives the state. */
function derivedReport() {
  const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [], refusal: null });
  report.ok = true;
  report.effort = "demo";
  report.state = "open-tickets";
  report.stateHolds = ["tickets-unfinished"];
  return report;
}

// ─── The drive ───────────────────────────────────────────────────────────────

describe("driving an effort", () => {
  test("an effort already accepted for archival re-derives its state, dispatches nothing, and returns", async () => {
    const repo = makeRepo({ accepted: true });
    const report = derivedReport();

    await driveEffort(
      { cwd: repo, events: silentBus(), git: silentGit() },
      report,
    );

    // The stale state the derivation carried is replaced by what the tree says.
    expect(report.state).toBe("accepted-for-archival");
    expect(report.stateHolds).toEqual([]);
    expect(report.worked).toEqual([]);
    expect(report.chain).toBeNull();
    expect(report.closeouts).toEqual([]);
    expect(report.reviewLoops).toEqual([]);
    expect(report.effortPass).toBeNull();
    expect(report.ok).toBe(true);
    expect(report.stopped).toBe(false);
  });

  test("an operator stop that already fired halts before any step and reports the stop", async () => {
    const repo = makeRepo();
    const report = derivedReport();
    const controller = new AbortController();
    controller.abort();

    await driveEffort(
      { cwd: repo, events: silentBus(), git: silentGit(), stop: controller.signal },
      report,
    );

    expect(report.stopped).toBe(true);
    expect(report.ok).toBe(false);
    expect(report.refusal).toBe("operator stop: the run was cancelled");
    expect(report.text).toContain("refusal: operator stop: the run was cancelled");
    expect(report.worked).toEqual([]);
  });

  test("does nothing without the delegation bus and the git runner", async () => {
    const repo = makeRepo();
    const report = derivedReport();

    await driveEffort({ cwd: repo }, report);

    expect(report.state).toBe("open-tickets");
    expect(report.worked).toEqual([]);
    expect(report.stopped).toBe(false);
  });
});

// ─── The profile-to-brief mapping ────────────────────────────────────────────

describe("the chain brief from the git profile", () => {
  test("names the ticket branch, the effort branch, the merge flag, and the push policy", () => {
    const repo = makeRepo();
    expect(chainBriefFor(repo, "demo", "one", {})).toEqual({
      ticketBranch: "ticket/one",
      effortBranch: "effort/demo",
      mergeFlag: "--no-ff",
      pushPolicy: "always",
    });
  });

  test("a profile that requires no branch yields no branch, no merge flag, and no push policy", () => {
    const repo = makeRepo({ profile: "flat" });
    expect(chainBriefFor(repo, "demo", "one", {})).toEqual({
      ticketBranch: null,
      effortBranch: null,
      mergeFlag: null,
      pushPolicy: null,
    });
  });
});

// ─── The in-memory chain position ────────────────────────────────────────────

describe("the in-memory chain position", () => {
  test("is null before any chain has run in this process", () => {
    expect(currentChainPosition()).toBeNull();
  });
});
