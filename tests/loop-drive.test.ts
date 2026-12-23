/**
 * The drive module: the loop that carries an effort from the state the tree is
 * in to the hand-back. It re-derives the state from a fresh scan every round,
 * works the open tickets, runs the end-of-effort pass and the review loop, and
 * halts at each step boundary when the operator stop fires. The chain position
 * it keeps in memory and the profile-to-brief mapping ride beside it.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { loopFacts, nextTicket } from "../src/core/loop-state.js";
import { runLoopCommand } from "../src/loop/command.js";
import { appendDeviationRow } from "../src/loop/deviations.js";
import { appendRepairRow } from "../src/loop/repair.js";
import {
  chainBriefFor,
  currentChainPosition,
  driveEffort,
  ensureEffortBranch,
} from "../src/loop/drive.js";
import { emptyReport } from "../src/loop/report.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import {
  appendJournalRow,
  journalPath,
  readJournal,
  type DispatchRow,
  type RungRow,
} from "../src/loop/journal.js";
import { scanMemo } from "../src/tools/support.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  tempDir,
} from "./lib/loop-fixtures.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

afterAll(cleanupTempDirs);

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

/** A scratch repository holding one schema-5 effort, one ready ticket, and the named git profile. */
function makeRepo(
  options: { profile?: "default" | "flat"; accepted?: boolean } = {},
): string {
  const repo = tempDir("loop-drive-repo");
  write(
    join(repo, ".pi", "settings.json"),
    JSON.stringify({
      taskWorkflow: { git: { profile: options.profile ?? "default" } },
    }),
  );
  write(
    join(repo, "docs", "tasks", "state.yaml"),
    "schema_version: 5\nmap: demo\ntask: null\n",
  );
  const dir = join(repo, "docs", "tasks", "demo");
  write(
    join(dir, "map.md"),
    "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n",
  );
  write(
    join(dir, "spec.md"),
    "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n",
  );
  write(
    join(dir, "architecture.md"),
    "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n",
  );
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
      throw new Error(
        "driveEffort dispatched a step that nothing should have dispatched",
      );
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
  const report = emptyReport({ ticketBudget: 5, budgetDiagnostics: [] });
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
      {
        cwd: repo,
        events: silentBus(),
        git: silentGit(),
        stop: controller.signal,
      },
      report,
    );

    expect(report.stopped).toBe(true);
    expect(report.ok).toBe(false);
    expect(report.refusal).toBe("operator stop: the run was cancelled");
    expect(report.text).toContain(
      "refusal: operator stop: the run was cancelled",
    );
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

// ─── The effort branch is ensured before the first ticket chain runs ─────────

/** A schema-5 effort fixture whose effort branch is missing and whose trunk is checked out. */
/** The test command config the chain fixture declares. */
const DRIVE_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
  check: "npm run check",
};

/** A command runner that lets the gate's declared commands pass. */
const PASSING_RUN = async () => ({ code: 0, output: "", durationMs: 0 });

function repoWithoutEffortBranch(): string {
  const { repo } = makeLoopRepo({
    prefix: "loop-drive",
    packageJson: false,
    commands: DRIVE_COMMANDS,
  });
  runGit(repo, ["branch", "main"]);
  runGit(repo, ["checkout", "-q", "main"]);
  runGit(repo, ["branch", "-D", "effort/demo"]);
  return repo;
}

function branchSha(repo: string, branch: string): string {
  return runGit(repo, ["rev-parse", branch]).trim();
}

function branchNames(repo: string): string[] {
  return runGit(repo, ["branch", "--format=%(refname:short)"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function currentBranch(repo: string): string {
  return runGit(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
}

/** A structured delegation bus answering each request with one structured value. */
function delegationBus(
  responder: (request: { agent: string; task: string }) => unknown,
): DelegationEventBus {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    on(event, handler) {
      const set = handlers.get(event) ?? new Set<(data: unknown) => void>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event, data) {
      if (event !== DELEGATION_REQUEST_EVENT) {
        deliver(event, data);
        return;
      }
      const request = data as {
        requestId: string;
        ownerRunId: string;
        nodeId: string;
        agent: string;
        task: string;
      };
      const value = responder(request);
      queueMicrotask(() =>
        deliver(DELEGATION_RESPONSE_EVENT, {
          requestId: request.requestId,
          ownerRunId: request.ownerRunId,
          nodeId: request.nodeId,
          status: "completed",
          result: {
            kind: "structured",
            value: { status: "ok", fields: value },
          },
        }),
      );
    },
  };
}

/** The happy-path answers for one feature ticket, with the land worker merging for real. */
function chainResponder(repo: string) {
  return (request: { agent: string }): unknown => {
    switch (request.agent) {
      case "loop-tdd-worker":
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "ticket-one.txt"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        return {
          changed_paths: ["ticket-one.txt"],
          test_files: ["tests/one.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        };
      case "loop-slice-verifier":
        return { verdict: "pass", findings: [] };
      case "loop-deviation-reporter":
        return {
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        };
      case "loop-land-worker":
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, [
          "merge",
          "--no-ff",
          "ticket/one",
          "-m",
          "ticket(one): One",
        ]);
        runGit(repo, ["branch", "-d", "ticket/one"]);
        return { merged: true, branch_deleted: true, conflict_paths: [] };
      default:
        throw new Error(`unexpected agent ${request.agent}`);
    }
  };
}

describe("the report's deviation ledger", () => {
  const REPORT_PATH = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
  const ROW = {
    ticket: "one",
    level: 0,
    rung: 1,
    report_path: REPORT_PATH,
    categories: ["scope"] as const,
    divergences: ["added src/extra.ts"],
    out_of_scope: true,
    api_surface_changed: false,
    disposition: "recorded" as const,
  };

  test("drive populates the report deviations from the ledger at report time", async () => {
    const repo = makeRepo({ accepted: true });
    appendDeviationRow("demo", ROW, repo);
    const report = derivedReport();

    await driveEffort(
      { cwd: repo, events: silentBus(), git: silentGit() },
      report,
    );

    expect(report.deviations).toHaveLength(1);
    expect(report.deviations[0]!.ticket).toBe("one");
    expect(report.text).toContain("  deviations:");
    expect(report.text).toContain(
      `    - ticket one: recorded; [scope]; added src/extra.ts; report: ${REPORT_PATH}`,
    );
    expect(report.text.indexOf("  deviations:")).toBeLessThan(
      report.text.indexOf("  budget:"),
    );
  });

  test("the read-only derivation reports the ledger too", () => {
    const repo = makeRepo({ accepted: true });
    appendDeviationRow("demo", ROW, repo);

    const report = runLoopCommand(
      { cwd: repo, settingsDeps: isolatedSettings(repo) },
      "demo",
    );

    expect(report.effort).toBe("demo");
    expect(report.deviations).toHaveLength(1);
    expect(report.text).toContain("  deviations:");
  });
});

describe("the report's repair ledger", () => {
  const ROW = {
    ticket: "one",
    rung: 1,
    trigger: "gate" as const,
    outcome: "repaired" as const,
    changed_paths: ["src/a.ts"],
    reason: "fixed the broken check",
  };

  test("drive populates the report repairs from the ledger at report time", async () => {
    const repo = makeRepo({ accepted: true });
    appendRepairRow("demo", ROW, repo);
    const report = derivedReport();

    await driveEffort(
      { cwd: repo, events: silentBus(), git: silentGit() },
      report,
    );

    expect(report.repairs).toHaveLength(1);
    expect(report.repairs[0]!.ticket).toBe("one");
    expect(report.text).toContain(
      "  repairs: 1 (repaired: 1, unrepairable: 0, contract-change: 0)",
    );
    expect(report.text.indexOf("  repairs:")).toBeLessThan(
      report.text.indexOf("  budget:"),
    );
  });

  test("the read-only derivation reports the repair ledger too", () => {
    const repo = makeRepo({ accepted: true });
    appendRepairRow("demo", ROW, repo);

    const report = runLoopCommand(
      { cwd: repo, settingsDeps: isolatedSettings(repo) },
      "demo",
    );

    expect(report.effort).toBe("demo");
    expect(report.repairs).toHaveLength(1);
    expect(report.text).toContain("  repairs: 1");
  });
});

describe("ensuring the effort branch exists", () => {
  test("creates a missing effort branch off the profile's trunk without switching the checkout", async () => {
    const repo = repoWithoutEffortBranch();
    const mainSha = branchSha(repo, "main");
    const calls: string[][] = [];

    const result = await ensureEffortBranch(
      repo,
      "demo",
      isolatedSettings(repo),
      gitRunner(repo, calls),
    );

    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.branch).toBe("effort/demo");
    expect(result.base).toBe("main");
    expect(calls).toContainEqual(["branch", "effort/demo", "main"]);
    expect(calls.some((args) => args[0] === "checkout")).toBe(false);
    expect(branchSha(repo, "effort/demo")).toBe(mainSha);
    expect(currentBranch(repo)).toBe("main");
  });

  test("creates the missing effort branch before the first ticket chain runs", async () => {
    const repo = repoWithoutEffortBranch();
    const calls: string[][] = [];
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: delegationBus(chainResponder(repo)),
        git: gitRunner(repo, calls),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    const effortBranchAt = calls.findIndex(
      (args) =>
        args[0] === "branch" && args[1] === "effort/demo" && args[2] === "main",
    );
    const ticketBranchAt = calls.findIndex(
      (args) =>
        args[0] === "branch" &&
        args[1] === "ticket/one" &&
        args[2] === "effort/demo",
    );
    expect(effortBranchAt).toBeGreaterThanOrEqual(0);
    expect(ticketBranchAt).toBeGreaterThan(effortBranchAt);
    expect(
      calls.some((args) => args[0] === "checkout" && args[1] === "effort/demo"),
    ).toBe(false);
    expect(branchNames(repo)).toContain("effort/demo");
  });

  test("leaves an existing effort branch untouched and stays on the current checkout", async () => {
    const { repo } = makeLoopRepo({ prefix: "loop-drive", packageJson: false });
    const effortSha = branchSha(repo, "effort/demo");
    // Move the trunk ahead of the effort branch, so recreating it would show.
    runGit(repo, ["checkout", "-q", "-b", "main"]);
    write(join(repo, "trunk.txt"), "trunk\n");
    runGit(repo, ["add", "trunk.txt"]);
    runGit(repo, ["commit", "-q", "-m", "trunk moved"]);
    const calls: string[][] = [];

    const result = await ensureEffortBranch(
      repo,
      "demo",
      isolatedSettings(repo),
      gitRunner(repo, calls),
    );

    expect(result.ok).toBe(true);
    expect(result.created).toBe(false);
    expect(result.branch).toBe("effort/demo");
    expect(result.base).toBe("main");
    expect(calls.some((args) => args[0] === "branch")).toBe(false);
    expect(branchSha(repo, "effort/demo")).toBe(effortSha);
    expect(currentBranch(repo)).toBe("main");
  });

  test("a profile that names no branch creates nothing and runs no git command", async () => {
    const { repo } = makeLoopRepo({
      prefix: "loop-drive",
      profile: "flat",
      packageJson: false,
    });

    const result = await ensureEffortBranch(
      repo,
      "demo",
      isolatedSettings(repo),
      silentGit(),
    );

    expect(result).toEqual({
      ok: true,
      created: false,
      branch: null,
      base: null,
      reason: "",
    });
  });

  test("a failed creation stops the run with a reason naming the branch and its base, not raw git stderr", async () => {
    const repo = repoWithoutEffortBranch();
    const report = derivedReport();
    const git = async (args: string[]): Promise<string> => {
      if (args[0] === "branch" && args[1] === "effort/demo") {
        throw new Error("fatal: not a valid object name: 'effort/demo'");
      }
      return await gitRunner(repo)(args);
    };

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: silentBus(),
        git,
      },
      report,
    );

    expect(report.ok).toBe(false);
    expect(report.refusal).toContain("effort/demo");
    expect(report.refusal).toContain("main");
    expect(report.refusal).not.toContain("fatal");
    expect(report.chain).toBeNull();
    expect(report.worked).toEqual([]);
  });

  test("ensures the branch the chain uses when the profile names it in another phase", async () => {
    const repo = repoWithoutEffortBranch();
    const profilesDir = tempDir("loop-drive-profiles");
    write(
      join(profilesDir, "custom.json"),
      JSON.stringify({
        name: "custom",
        phases: { "finalize-effort": { branch: "effort/{effort}" } },
        agents: { "tdd-worker": { branch: "ticket/{ticket}" } },
      }),
    );
    write(
      join(repo, ".pi", "settings.json"),
      JSON.stringify({ taskWorkflow: { git: { profile: "custom" } } }),
    );
    const deps = { ...isolatedSettings(repo), profilesDir };

    expect(chainBriefFor(repo, "demo", "one", deps).effortBranch).toBe(
      "effort/demo",
    );
    const result = await ensureEffortBranch(
      repo,
      "demo",
      deps,
      gitRunner(repo),
      "one",
    );

    expect(result.ok).toBe(true);
    expect(result.branch).toBe("effort/demo");
    expect(result.base).toBe("main");
    expect(branchNames(repo)).toContain("effort/demo");
  });
});

// ─── Journal-driven resume ───────────────────────────────────────────────────

/** The m-sized rung 1 budget and its 1.5x rung 2 budget, in milliseconds. */
const M_BUDGET_MS = 30 * 60 * 1000;
const M_RUNG_TWO_MS = Math.round(M_BUDGET_MS * 1.5);

interface RecordedRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  timeoutMs?: number;
}

/** A delegation bus that records every request and answers with one structured value. */
function recordingBus(responder: (request: RecordedRequest) => unknown): {
  bus: DelegationEventBus;
  requests: RecordedRequest[];
} {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const requests: RecordedRequest[] = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    bus: {
      on(event, handler) {
        const set = handlers.get(event) ?? new Set<(data: unknown) => void>();
        set.add(handler);
        handlers.set(event, set);
        return () => {
          set.delete(handler);
        };
      },
      emit(event, data) {
        if (event !== DELEGATION_REQUEST_EVENT) {
          deliver(event, data);
          return;
        }
        const request = data as RecordedRequest;
        requests.push(request);
        const value = responder(request);
        queueMicrotask(() =>
          deliver(DELEGATION_RESPONSE_EVENT, {
            requestId: request.requestId,
            ownerRunId: request.ownerRunId,
            nodeId: request.nodeId,
            status: "completed",
            result: {
              kind: "structured",
              value: { status: "ok", fields: value },
            },
          }),
        );
      },
    },
  };
}

/** The happy-path answers for one feature ticket, with the land worker merging for real. */
function responderForSlug(repo: string, slug: string) {
  return (request: { agent: string }): unknown => {
    switch (request.agent) {
      case "loop-tdd-worker":
        write(join(repo, `ticket-${slug}.txt`), `${slug}\n`);
        runGit(repo, ["add", `ticket-${slug}.txt`]);
        runGit(repo, ["commit", "-q", "-m", `wip: ${slug}`]);
        return {
          changed_paths: [`ticket-${slug}.txt`],
          test_files: [`tests/${slug}.test.ts`],
          uncertainty_stop: false,
          planning_work: "",
        };
      case "loop-slice-verifier":
        return { verdict: "pass", findings: [] };
      case "loop-deviation-reporter":
        return {
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        };
      case "loop-land-worker":
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, [
          "merge",
          "--no-ff",
          `ticket/${slug}`,
          "-m",
          `ticket(${slug}): ${slug}`,
        ]);
        runGit(repo, ["branch", "-d", `ticket/${slug}`]);
        return { merged: true, branch_deleted: true, conflict_paths: [] };
      default:
        throw new Error(`unexpected agent ${request.agent}`);
    }
  };
}

function seedRung(
  repo: string,
  ticket: string,
  rung: number,
  event: "start" | "end",
  outcome?: string,
): void {
  appendJournalRow(
    "demo",
    {
      kind: "rung",
      event,
      ticket,
      rung,
      ...(outcome !== undefined ? { outcome } : {}),
    },
    repo,
  );
}

function rungRows(repo: string): RungRow[] {
  return readJournal("demo", repo).filter(
    (row): row is RungRow => row.kind === "rung",
  );
}

function dispatchRows(repo: string): DispatchRow[] {
  return readJournal("demo", repo).filter(
    (row): row is DispatchRow => row.kind === "dispatch",
  );
}

describe("journal-driven resume", () => {
  test("an unfinished ticket in the journal is worked first, whatever the tree's selection would pick", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-first",
      packageJson: false,
      commands: DRIVE_COMMANDS,
      tickets: [
        { slug: "one", workflow_state: "in-progress" },
        { slug: "two", workflow_state: "ready" },
      ],
    });
    // The tree alone would pick the in-progress ticket.
    const facts = loopFacts(
      scanMemo(repo)(),
      join(repo, "docs", "tasks", "demo"),
      false,
    );
    expect(nextTicket(facts)?.slug).toBe("one");

    seedRung(repo, "two", 1, "start");
    const { bus } = recordingBus(responderForSlug(repo, "two"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.ok).toBe(true);
    expect(report.chain?.outcome).toBe("landed");
    expect(report.chain?.ticket).toBe("two");
    expect(report.worked).toEqual(["two"]);
    expect(report.resume).toEqual({ ticket: "two", rung: 1 });
    expect(report.text).toContain("resume: two at rung 1");
  });

  test("an unterminated rung restarts at that rung with its full budget", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-unterminated",
      packageJson: false,
      commands: DRIVE_COMMANDS,
    });
    // A rung 2 that started and never ended: the run crashed mid-attempt.
    seedRung(repo, "one", 2, "start");
    const { bus, requests } = recordingBus(responderForSlug(repo, "one"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.chain?.outcome).toBe("landed");
    const tdd = requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(1);
    expect(tdd[0]!.timeoutMs).toBe(M_RUNG_TWO_MS);
    const rows = rungRows(repo);
    expect(rows.map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:2",
      "start:2",
      "end:2",
    ]);
    expect(rows[1]!.budgetMs).toBe(M_RUNG_TWO_MS);
    expect(dispatchRows(repo).every((row) => row.rung === 2)).toBe(true);
  });

  test("an unterminated rung 1 restarts at rung 1 with the full size budget", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-rung-one",
      packageJson: false,
      commands: DRIVE_COMMANDS,
    });
    seedRung(repo, "one", 1, "start");
    const { bus, requests } = recordingBus(responderForSlug(repo, "one"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.chain?.outcome).toBe("landed");
    const tdd = requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd[0]!.timeoutMs).toBe(M_BUDGET_MS);
    expect(rungRows(repo).every((row) => row.rung === 1)).toBe(true);
  });

  test("an ended rung advances to the next rung", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-ended",
      packageJson: false,
      commands: DRIVE_COMMANDS,
    });
    seedRung(repo, "one", 1, "start");
    seedRung(repo, "one", 1, "end", "failed");
    const { bus, requests } = recordingBus(responderForSlug(repo, "one"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.chain?.outcome).toBe("landed");
    const tdd = requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(1);
    expect(tdd[0]!.timeoutMs).toBe(M_RUNG_TWO_MS);
    expect(rungRows(repo).map((row) => `${row.event}:${row.rung}`)).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
    ]);
  });

  test("without a journal the tree's selection and rung 1 stay in charge", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-absent",
      packageJson: false,
      commands: DRIVE_COMMANDS,
      tickets: [
        { slug: "one", workflow_state: "in-progress" },
        { slug: "two", workflow_state: "ready" },
      ],
    });
    expect(existsSync(journalPath(repo, "demo"))).toBe(false);
    const { bus, requests } = recordingBus(responderForSlug(repo, "one"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.chain?.ticket).toBe("one");
    expect(report.worked).toEqual(["one"]);
    const tdd = requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd[0]!.timeoutMs).toBe(M_BUDGET_MS);
    expect(dispatchRows(repo).every((row) => row.rung === 1)).toBe(true);
    expect(report.resume).toBeNull();
  });

  test("the report names the ticket and the rung the resume used", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-report",
      packageJson: false,
      commands: DRIVE_COMMANDS,
    });
    seedRung(repo, "one", 2, "start");
    const { bus } = recordingBus(responderForSlug(repo, "one"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.resume).toEqual({ ticket: "one", rung: 2 });
    expect(report.text).toContain("resume: one at rung 2");
  });

  test("a ticket done in the tree is never resumed from the journal", async () => {
    const { repo } = makeLoopRepo({
      prefix: "journal-resume-done",
      packageJson: false,
      commands: DRIVE_COMMANDS,
      tickets: [
        { slug: "one", workflow_state: "done" },
        { slug: "two", workflow_state: "ready" },
      ],
    });
    // The journal still carries an unfinished rung for the done ticket.
    seedRung(repo, "one", 2, "start");
    const { bus, requests } = recordingBus(responderForSlug(repo, "two"));
    const report = derivedReport();

    await driveEffort(
      {
        cwd: repo,
        settingsDeps: isolatedSettings(repo),
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_RUN,
      },
      report,
    );

    expect(report.chain?.ticket).toBe("two");
    expect(report.worked).toEqual(["two"]);
    expect(report.resume).toBeNull();
    const tdd = requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd[0]!.timeoutMs).toBe(M_BUDGET_MS);
  });
});
