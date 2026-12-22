/**
 * The loop's inlined close-out and the level-close reconcile: the CI gate and
 * its fix-forward step, the knowledge harvest, the changelog entry, the
 * done-marking, the finalizable check, the cleared pointer and the ticket note
 * in one commit, the profile-rendered push step, the completion tag, and the
 * architecture reconcile that closes a dependency level.
 *
 * Every fixture is a schema-5 effort tree in a scratch git repository with a
 * bare origin. The delegation peer is replaced by a stub event bus whose
 * responder answers each request with a structured envelope and, where a step
 * must touch the repository (the land worker merges, the harvest writes a
 * doc), performs the work the child would have done.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { createLoopCommandHandler } from "../src/loop/command.js";
import {
  closeOutTicket,
  detectCiCommand,
  reconcileLevel,
  type CommandRun,
} from "../src/loop/closeout.js";
import { appendDeviationRow } from "../src/loop/deviations.js";
import { repairRows } from "../src/loop/repair.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  tempDir,
  type LoopRepoOptions,
} from "./lib/loop-fixtures.js";

// ─── Scratch repositories ────────────────────────────────────────────────────

afterAll(cleanupTempDirs);

beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

/** A scratch git repository with a bare origin, holding one schema-5 effort. */
function makeRepo(options: Omit<LoopRepoOptions, "origin"> = {}): {
  repo: string;
  origin: string;
} {
  const { repo, origin } = makeLoopRepo({
    prefix: "loop-closeout",
    ...options,
    origin: true,
  });
  return { repo, origin: origin! };
}

function read(path: string): string {
  return readFileSync(path, "utf-8");
}

function branches(repo: string): string[] {
  return runGit(repo, ["branch", "--format=%(refname:short)"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function localTags(repo: string): string[] {
  return runGit(repo, ["tag"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** The tags the remote carries: the loop's local tags must never appear here. */
function remoteTags(origin: string): string[] {
  return runGit(origin, ["tag"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

interface Commit {
  subject: string;
  sha: string;
  files: string[];
}

/** Every commit reachable from HEAD, oldest first, with the files it changed. */
function commits(repo: string): Commit[] {
  const out = runGit(repo, ["log", "--format=@@%H@@%s", "--name-only"]);
  const result: Commit[] = [];
  let current: Commit | null = null;
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith("@@")) {
      const [, sha, subject] = line.split("@@");
      current = { sha: sha ?? "", subject: subject ?? "", files: [] };
      result.push(current);
      continue;
    }
    const file = line.trim();
    if (file !== "" && current !== null) current.files.push(file);
  }
  return result.reverse();
}

/** One ticket's workflow_state, as its doc carries it now. */
function workflowStateOf(repo: string, slug: string): string {
  const doc = read(
    join(repo, "docs", "tasks", "demo", "tickets", slug, "ticket.md"),
  );
  return /^workflow_state: (.+)$/m.exec(doc)?.[1]?.trim() ?? "";
}

function commitsTitled(repo: string, subject: string): Commit[] {
  return commits(repo).filter((commit) => commit.subject === subject);
}

// ─── The stubbed delegation bus ──────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  cwd: string;
  timeoutMs: number;
  model?: string;
  result: { kind: string; schema: Record<string, unknown> };
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>,
): StubBus {
  const handlers = new Map<string, Set<BusHandler>>();
  const requests: DelegationRequest[] = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    on(event: string, handler: BusHandler): () => void {
      const set = handlers.get(event) ?? new Set<BusHandler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      if (event !== DELEGATION_REQUEST_EVENT) {
        deliver(event, data);
        return;
      }
      const request = data as DelegationRequest;
      requests.push(request);
      void Promise.resolve(responder(request)).then((answer) => {
        const base = {
          requestId: request.requestId,
          ownerRunId: request.ownerRunId,
          nodeId: request.nodeId,
        };
        const response =
          "transport" in answer
            ? { ...base, ...answer.transport }
            : {
                ...base,
                status: "completed",
                result: { kind: "structured", value: answer.value },
              };
        queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
      });
    },
  };
}

/** The ticket slug a request names in its identity lines. */
function ticketOf(request: DelegationRequest): string {
  return /^ticket: (.+)$/m.exec(request.task)?.[1]?.trim() ?? "";
}

/** A command runner that records every command and answers from a script. */
function commandStub(
  answer: (command: string) => {
    code: number;
    stdout?: string;
    stderr?: string;
  } = () => ({ code: 0 }),
) {
  const calls: string[] = [];
  const run: CommandRun = async (command) => {
    calls.push(command);
    const result = answer(command);
    const output = [result.stderr ?? "", result.stdout ?? ""]
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .join("\n");
    return {
      code: result.code,
      output,
      durationMs: 0,
    };
  };
  return Object.assign(run, { calls });
}

interface ResponderOptions {
  /** What the harvest worker reports and writes; empty documentation when omitted. */
  harvest?: (ticket: string) => {
    documentation_updates: string[];
    ticket_note: string;
  };
}

/** The happy-path answers; the land responder performs the real merge in the repo. */
function happyResponder(repo: string, options: ResponderOptions = {}) {
  return (request: DelegationRequest): FakeAnswer => {
    const ticket = ticketOf(request);
    switch (request.agent) {
      case "loop-tdd-worker": {
        write(join(repo, `ticket-${ticket}.txt`), `${ticket}\n`);
        // The worker commits everything it sees, the state pointer included, the
        // way a `git commit -a` run leaves the pointer on the ticket branch.
        runGit(repo, ["add", "-A"]);
        runGit(repo, ["commit", "-q", "-m", `wip: ${ticket}`]);
        return structured({
          changed_paths: [`ticket-${ticket}.txt`],
          test_files: [`tests/${ticket}.test.ts`],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      case "loop-slice-verifier":
        return structured({ verdict: "pass", findings: [] });
      case "loop-deviation-reporter":
        return structured({
          divergences: [],
          out_of_scope: false,
          api_surface_changed: false,
          categories: [],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      case "loop-land-worker": {
        const branch = `ticket/${ticket}`;
        const exists = branches(repo).includes(branch);
        if (exists) {
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, [
            "merge",
            "--no-ff",
            branch,
            "-m",
            `ticket(${ticket}): landed`,
          ]);
          runGit(repo, ["branch", "-d", branch]);
        }
        return structured({
          merged: exists,
          branch_deleted: exists,
          conflict_paths: [],
        });
      }
      case "loop-harvest-worker":
        return structured(
          options.harvest?.(ticket) ?? {
            documentation_updates: [],
            ticket_note: `The close-out for ${ticket} landed through the loop's own writers.`,
          },
        );
      case "loop-architecture-reconciler":
        return structured({ sections: [] });
      // The end-of-effort pass runs once every ticket is closed out.
      case "loop-advisory-reviewer":
        return structured({ findings: [] });
      case "loop-coherence-refactorer":
        return structured({ verdict: "refactored" });
      case "loop-test-runner":
        return structured({ verdict: "green" });
      // The review loop then reviews, triages, and accepts the effort.
      case "loop-effort-reviewer":
        return structured({
          findings: [],
          effort_claim: {
            verdict: "holds",
            evidence: "The map and the code agree.",
          },
        });
      case "loop-triage":
        return structured({ ticket_proposals: [], dispositions: [] });
      default:
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
    }
  };
}

// ─── Criterion 1: the command closes out a landed ticket and works the next ──

describe("the inlined close-out", () => {
  test("closes out the first ticket, marks it done, tags it, commits the note and cleared pointer together, pushes without tags, and works the second", async () => {
    const { repo, origin } = makeRepo({
      tickets: [{ slug: "one" }, { slug: "two" }],
      commands: { typecheck: null, lint: null, test: "npm test", format: null },
    });
    const gitCalls: string[][] = [];
    const bus = stubBus(happyResponder(repo));
    const run = commandStub();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
      run,
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    // Tickets worked serially, in level order, one chain and one close-out each.
    expect(report.worked).toEqual(["one", "two"]);
    expect(report.closeouts.map((c) => `${c.ticket}:${c.outcome}`)).toEqual([
      "one:closed",
      "two:closed",
    ]);
    // The declared command ran as each ticket's gate and as its close-out CI gate.
    expect(run.calls).toEqual(["npm test", "npm test", "npm test", "npm test"]);
    expect(report.closeouts[0]!.ciCommand).toBe("npm test");
    expect(report.closeouts[0]!.ciSource).toBe("commands");

    // Both tickets are done through the done writer, with a changelog entry each.
    const changelog = read(join(repo, "docs", "tasks", "CHANGELOG.md"));
    for (const slug of ["one", "two"]) {
      const doc = read(
        join(repo, "docs", "tasks", "demo", "tickets", slug, "ticket.md"),
      );
      expect(doc).toContain("workflow_state: done");
      expect(changelog).toContain(`(${slug})`);
      expect(doc).toContain(
        `The close-out for ${slug} landed through the loop's own writers.`,
      );
    }

    // The state pointer is cleared, and it was cleared before the note's commit.
    expect(read(join(repo, "docs", "tasks", "state.yaml"))).toContain(
      "task: null",
    );
    const noteCommit = commitsTitled(repo, "docs(ticket): note one")[0];
    expect(noteCommit).toBeDefined();
    expect(noteCommit!.files).toContain("docs/tasks/state.yaml");
    expect(noteCommit!.files).toContain(
      "docs/tasks/demo/tickets/one/ticket.md",
    );
    expect(noteCommit!.files).toContain("docs/tasks/CHANGELOG.md");
    // The pointer the commit carries is the cleared one, never the next ticket's.
    const pointerInCommit = runGit(repo, [
      "show",
      `${noteCommit!.sha}:docs/tasks/state.yaml`,
    ]);
    expect(pointerInCommit).toContain("task: null");

    // One start tag and one completion tag per ticket were created unsigned,
    // then deleted when the review loop accepted the effort for archival.
    const tagCreates = gitCalls.filter(
      (args) =>
        args.length === 3 && args[0] === "tag" && args[1] === "--no-sign",
    );
    expect(tagCreates.map((args) => args[2]).sort()).toEqual([
      "loop/ticket-complete/one",
      "loop/ticket-complete/two",
      "loop/ticket-started/one",
      "loop/ticket-started/two",
    ]);
    expect(localTags(repo)).toEqual([]);
    expect(
      commitsTitled(repo, "docs(review): accept demo for archival"),
    ).toHaveLength(1);

    // The push named the effort branch only, and the remote carries none of the loop tags.
    const pushCalls = gitCalls.filter((args) => args[0] === "push");
    expect(pushCalls).toEqual([
      ["push", "origin", "effort/demo"],
      ["push", "origin", "effort/demo"],
    ]);
    expect(remoteTags(origin)).toEqual([]);
    // The pushed branch is the one carrying both landings; the end-of-effort
    // pass then commits its own records locally after that last push.
    const remoteHead = runGit(repo, [
      "ls-remote",
      "origin",
      "refs/heads/effort/demo",
    ]).split(/\s+/)[0];
    expect(
      runGit(repo, ["merge-base", "--is-ancestor", remoteHead, "HEAD"]),
    ).toBe("");
    expect(
      runGit(repo, ["show", `${remoteHead}:docs/tasks/CHANGELOG.md`]),
    ).toContain("(two)");

    // No ticket branch survives the landings.
    expect(branches(repo)).toEqual(["effort/demo"]);
    // Two ticket landings, their close-outs, and the pass drive many git
    // subprocesses; the Windows runner needs more than the 5s default.
  }, 60_000);
});

// ─── Criterion 2: the changelog lands before the done-marking ────────────────

describe("the changelog lands before the done-marking", () => {
  const BRIEF = { effortBranch: "effort/demo", pushPolicy: "always" };

  test("a changelog refusal stops the close-out at the changelog step, before the done writer runs", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    // The changelog already holds an entry for the slug, so its writer refuses.
    write(
      join(repo, "docs", "tasks", "CHANGELOG.md"),
      "---\ntype: changelog\ntitle: Task Changelog\n---\n\n# Task Changelog\n\n## 2026-01-01, One (one)\n\nAlready here.\n",
    );
    runGit(repo, ["add", "-A"]);
    runGit(repo, ["commit", "-q", "-m", "fixture: changelog entry"]);
    const bus = stubBus(happyResponder(repo));

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run: commandStub() },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("changelog");
    expect(result.reason).toContain("already has an entry for 'one'");
    // The done writer never ran: the ticket is not done, nothing is tagged or
    // pushed, and the pointer was left alone.
    const doc = read(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
    );
    expect(doc).toContain("workflow_state: ready");
    expect(doc).not.toContain("## Implementation notes");
    expect(localTags(repo)).toEqual([]);
    expect(result.tag).toBeNull();
    expect(result.pushed).toBe(false);
  });

  test("the done writer's own refusal stops the close-out at the done step", async () => {
    // A ticket already done with no changelog entry: the changelog writer
    // accepts the write, and the done writer refuses it as already done.
    const { repo } = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    const bus = stubBus(happyResponder(repo));
    const gitCalls: string[][] = [];

    const result = await closeOutTicket(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo, gitCalls),
        run: commandStub(),
      },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(false);
    expect(result.step).toBe("done");
    expect(result.reason).toContain("already done");
    // The changelog entry landed before the refusal, which is the order the
    // done writer's check demands.
    expect(read(join(repo, "docs", "tasks", "CHANGELOG.md"))).toContain(
      "(one)",
    );
    // Nothing after the done step ran: no note, no commit, no push, no tag.
    expect(result.commits).toEqual([]);
    expect(result.pushed).toBe(false);
    expect(result.tag).toBeNull();
    expect(localTags(repo)).toEqual([]);
    expect(
      gitCalls.some((args) => args[0] === "push" || args[0] === "commit"),
    ).toBe(false);
  });
});

// ─── Criterion 3: a red CI gate fixes forward on the effort branch ──────────

describe("a red CI gate", () => {
  const BRIEF = { effortBranch: "effort/demo", pushPolicy: "always" };

  test("dispatches the fix-forward step on the effort branch and re-runs the gate", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const branchAtFixer: string[] = [];
    const bus = stubBus((request) => {
      if (request.agent === "loop-ci-fixer") {
        branchAtFixer.push(
          runGit(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim(),
        );
        // The repair the child would make, left in the working tree for the
        // loop's code to commit.
        write(join(repo, "ci-fix.txt"), "repaired\n");
        return structured({ fixed: true, changed_paths: ["ci-fix.txt"] });
      }
      return happyResponder(repo)(request);
    });
    let gateRuns = 0;
    const run = commandStub(() => {
      gateRuns += 1;
      return gateRuns === 1
        ? { code: 1, stderr: "AssertionError: expected 1 to be 2", stdout: "" }
        : { code: 0 };
    });

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("closed");
    expect(result.fixForward).toBe(true);
    expect(result.ciAttempts).toBe(2);
    // The gate ran twice with the detected command, once before and once after.
    expect(run.calls).toEqual(["npm test", "npm test"]);
    // The fix-forward step ran on the effort branch, with the failing command
    // and the gate's output as its pointers.
    const fixer = bus.requests.filter((r) => r.agent === "loop-ci-fixer");
    expect(fixer).toHaveLength(1);
    expect(fixer[0]!.nodeId).toBe("ci-fix.one");
    expect(branchAtFixer).toEqual(["effort/demo"]);
    expect(fixer[0]!.task).toContain("branch: effort/demo");
    expect(fixer[0]!.task).toContain("failing_tests: npm test exited 1");
    expect(fixer[0]!.task).toContain("expected 1 to be 2");
    // The repair was committed on the effort branch, before the note's commit.
    const repair = commitsTitled(repo, "fix(ci): repair the CI gate for one");
    expect(repair).toHaveLength(1);
    expect(repair[0]!.files).toEqual(["ci-fix.txt"]);
    expect(commits(repo).indexOf(repair[0]!)).toBeLessThan(
      commits(repo).findIndex((c) => c.subject === "docs(ticket): note one"),
    );
    // The close-out then finished the rest of its steps.
    expect(result.commits).toContain("docs(ticket): note one");
    expect(result.tag).toBe("loop/ticket-complete/one");
    // The fix-forward wrote one repair row with the CI trigger, repaired
    // outcome, and the paths it committed.
    const repairs = repairRows("demo", repo);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]).toMatchObject({
      ticket: "one",
      rung: null,
      trigger: "ci",
      outcome: "repaired",
      changed_paths: ["ci-fix.txt"],
    });
    expect(repairs[0]!.detail).toContain("expected 1 to be 2");
  });

  test("a second red gate stops and hands the effort back", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const bus = stubBus((request) => {
      if (request.agent === "loop-ci-fixer") {
        write(join(repo, "ci-fix.txt"), "an attempt\n");
        return structured({ fixed: true, changed_paths: ["ci-fix.txt"] });
      }
      return happyResponder(repo)(request);
    });
    const run = commandStub(() => ({
      code: 1,
      stderr: "still failing",
      stdout: "",
    }));

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("ci-red");
    expect(result.step).toBe("ci");
    expect(result.reason).toContain("still red");
    expect(result.reason).toContain("npm test");
    expect(result.reason).toContain("still failing");
    expect(result.ciAttempts).toBe(2);
    expect(run.calls).toEqual(["npm test", "npm test"]);
    // One fix-forward ran and its failure is recorded as an unrepairable
    // repair row with the paths it committed; the ci-red stop is kept.
    expect(
      bus.requests.filter((r) => r.agent === "loop-ci-fixer"),
    ).toHaveLength(1);
    const repairs = repairRows("demo", repo);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]).toMatchObject({
      ticket: "one",
      rung: null,
      trigger: "ci",
      outcome: "unrepairable",
      changed_paths: ["ci-fix.txt"],
    });
    expect(repairs[0]!.reason).toContain("still red");
    // The loop handed the effort back: nothing closed out after the gate.
    const doc = read(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
    );
    expect(doc).toContain("workflow_state: ready");
    expect(existsSync(join(repo, "docs", "tasks", "CHANGELOG.md"))).toBe(false);
    expect(localTags(repo)).toEqual([]);
    expect(result.tag).toBeNull();
    expect(result.pushed).toBe(false);
  });
});

// ─── Criterion 4: the knowledge harvest lands its docs and its note ──────────

describe("the knowledge harvest step", () => {
  const BRIEF = { effortBranch: "effort/demo", pushPolicy: "always" };
  const NOTE =
    "The close-out lesson: the harvest worker edits docs, the loop's code commits them.";

  test("commits the documentation updates and hands its note to the ticket note writer", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const bus = stubBus(
      happyResponder(repo, {
        harvest: () => {
          // The child folds its durable knowledge into the project docs and
          // reports the paths; the loop's code commits them.
          write(
            join(repo, "docs", "testing.md"),
            "# Testing\n\n## Test protocol\n\nRun these always:\n\n- `npm test`\n\nHarvested pattern.\n",
          );
          return {
            documentation_updates: ["docs/testing.md"],
            ticket_note: NOTE,
          };
        },
      }),
    );

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run: commandStub() },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(true);
    expect(result.documentationUpdates).toEqual(["docs/testing.md"]);

    // The harvest dispatch carried identity and pointers only.
    const harvest = bus.requests.filter(
      (r) => r.agent === "loop-harvest-worker",
    );
    expect(harvest).toHaveLength(1);
    expect(harvest[0]!.nodeId).toBe("harvest.one");
    expect(harvest[0]!.task).toContain(
      "ticket_doc: docs/tasks/demo/tickets/one/ticket.md",
    );
    expect(harvest[0]!.task).toContain(
      "architecture: docs/tasks/demo/architecture.md",
    );
    expect(harvest[0]!.task).toContain("branch: effort/demo");

    // The documentation updates were committed on the effort branch, before
    // the changelog and note commit.
    const harvestCommit = commitsTitled(
      repo,
      "docs(ticket): harvest knowledge for one",
    );
    expect(harvestCommit).toHaveLength(1);
    expect(harvestCommit[0]!.files).toEqual(["docs/testing.md"]);
    expect(
      runGit(repo, ["show", `${harvestCommit[0]!.sha}:docs/testing.md`]),
    ).toContain("Harvested pattern.");
    expect(commits(repo).indexOf(harvestCommit[0]!)).toBeLessThan(
      commits(repo).findIndex((c) => c.subject === "docs(ticket): note one"),
    );

    // The note reached the ticket note writer and the changelog entry.
    const doc = read(
      join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md"),
    );
    expect(doc).toContain("## Implementation notes");
    expect(doc).toContain(NOTE);
    expect(read(join(repo, "docs", "tasks", "CHANGELOG.md"))).toContain(NOTE);
    // The tree is clean: nothing the harvest left is uncommitted.
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("a harvest with no documentation update makes no harvest commit", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const bus = stubBus(happyResponder(repo));

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run: commandStub() },
      { effort: "demo", ticket: "one", title: "Ticket one", brief: BRIEF },
    );

    expect(result.ok).toBe(true);
    expect(result.documentationUpdates).toEqual([]);
    expect(
      commitsTitled(repo, "docs(ticket): harvest knowledge for one"),
    ).toEqual([]);
  });
});

// ─── Criterion 5: the push step follows the profile's push policy ────────────

describe("the push step", () => {
  test("with the profile's always policy the effort branch is pushed and no loop tag reaches the remote", async () => {
    const { repo, origin } = makeRepo({ tickets: [{ slug: "one" }] });
    const gitCalls: string[][] = [];
    const bus = stubBus(happyResponder(repo));

    const result = await closeOutTicket(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo, gitCalls),
        run: commandStub(),
      },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: "effort/demo", pushPolicy: "always" },
      },
    );

    expect(result.ok).toBe(true);
    expect(result.pushed).toBe(true);
    // The push names the effort branch alone: no tag refspec, no --tags.
    expect(gitCalls.filter((args) => args[0] === "push")).toEqual([
      ["push", "origin", "effort/demo"],
    ]);
    // The remote holds the closed-out branch and none of the loop's tags.
    const remoteHead = runGit(repo, [
      "ls-remote",
      "origin",
      "refs/heads/effort/demo",
    ]).split(/\s+/)[0];
    expect(remoteHead).toBe(runGit(repo, ["rev-parse", "HEAD"]).trim());
    expect(
      runGit(repo, ["show", `${remoteHead}:docs/tasks/CHANGELOG.md`]),
    ).toContain("(one)");
    expect(remoteTags(origin)).toEqual([]);
    // The loop's tags stayed local.
    expect(localTags(repo)).toEqual(["loop/ticket-complete/one"]);
  });

  test("a profile whose push policy renders no step pushes nothing and leaves the remote at the last push", async () => {
    const { repo, origin } = makeRepo({
      profile: "flat",
      tickets: [{ slug: "one" }],
    });
    const before = runGit(repo, ["rev-parse", "HEAD"]).trim();
    const gitCalls: string[][] = [];
    const bus = stubBus(happyResponder(repo));

    const result = await closeOutTicket(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo, gitCalls),
        run: commandStub(),
      },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: null, pushPolicy: null },
      },
    );

    expect(result.ok).toBe(true);
    expect(result.pushed).toBe(false);
    expect(gitCalls.some((args) => args[0] === "push")).toBe(false);
    // The close-out committed locally, and the remote still holds the old tip.
    expect(runGit(repo, ["rev-parse", "HEAD"]).trim()).not.toBe(before);
    expect(
      runGit(repo, ["ls-remote", "origin", "refs/heads/effort/demo"]).split(
        /\s+/,
      )[0],
    ).toBe(before);
    expect(remoteTags(origin)).toEqual([]);
    // The completion tag is local either way.
    expect(localTags(repo)).toEqual(["loop/ticket-complete/one"]);
  });

  test("the command's flat profile resolves no push policy, so nothing is pushed", async () => {
    const { repo, origin } = makeRepo({
      profile: "flat",
      tickets: [{ slug: "one" }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const gitCalls: string[][] = [];
    const bus = stubBus(happyResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo, gitCalls),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.closeouts).toHaveLength(1);
    expect(report.closeouts[0]!.pushed).toBe(false);
    expect(gitCalls.some((args) => args[0] === "push")).toBe(false);
    expect(remoteTags(origin)).toEqual([]);
  });
});

// ─── Criterion 6: the level barrier holds across the loop's rounds ───────────

describe("the level barrier", () => {
  test("a level-1 ticket waits until every level-0 ticket is done", async () => {
    const { repo } = makeRepo({
      tickets: [
        { slug: "a" },
        { slug: "b" },
        // Blocked by one level-0 ticket only: it becomes eligible the moment
        // `a` is done, and only the level barrier can hold it back for `b`.
        { slug: "c", blocked_by: ["a"] },
      ],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const stateAtTdd = new Map<string, string>();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        const slug = ticketOf(request);
        stateAtTdd.set(
          slug,
          ["a", "b"].map((s) => workflowStateOf(repo, s)).join(","),
        );
      }
      if (request.agent === "loop-deviation-reporter") {
        // A real divergence per ticket opens the level-close reconcile, so the
        // barrier test can assert the reconcile dispatch sits between levels.
        return structured({
          divergences: ["the module layout drifted"],
          out_of_scope: false,
          api_surface_changed: false,
          categories: ["architecture"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.worked).toEqual(["a", "b", "c"]);
    // The chains ran in level order.
    expect(
      bus.requests
        .filter((r) => r.agent === "loop-tdd-worker")
        .map((r) => r.nodeId),
    ).toEqual(["tdd.a", "tdd.b", "tdd.c"]);
    // `c` started only once both level-0 tickets were done, and `b`, the other
    // level-0 ticket, ran before it even though `c`'s own blocker was done.
    expect(stateAtTdd.get("a")).toBe("ready,ready");
    expect(stateAtTdd.get("b")).toBe("done,ready");
    expect(stateAtTdd.get("c")).toBe("done,done");
    // Each level closed with its own reconcile, in level order: level 0 after
    // `b`, and level 1 after `c`.
    expect(report.reconciles.map((r) => r.level)).toEqual([0, 1]);
    expect(report.reconciles.map((r) => r.tickets)).toEqual([
      ["a", "b"],
      ["c"],
    ]);
    const requests = bus.requests.map((r) => `${r.agent}:${r.nodeId}`);
    const firstReconcile = requests.findIndex((entry) =>
      entry.startsWith("loop-architecture-reconciler"),
    );
    expect(firstReconcile).toBeGreaterThan(
      requests.indexOf("loop-harvest-worker:harvest.b"),
    );
    expect(firstReconcile).toBeLessThan(
      requests.indexOf("loop-tdd-worker:tdd.c"),
    );
  });
});

// ─── Criterion 7: the level-close reconcile ──────────────────────────────────

describe("the level-close reconcile", () => {
  const BRIEF = { effortBranch: "effort/demo" };
  const LEVEL = {
    effort: "demo",
    level: 0,
    tickets: [{ slug: "one", subtype: "feature" }],
    brief: BRIEF,
  };

  /** Record one deviation row for a level ticket, as the chain does. */
  function recordDeviation(
    repo: string,
    ticket = "one",
    level = 0,
    categories: Array<"architecture" | "spec" | "scope" | "product"> = [
      "architecture",
    ],
  ): void {
    appendDeviationRow(
      "demo",
      {
        ticket,
        level,
        rung: 1,
        report_path: `docs/tasks/demo/tickets/${ticket}/deviation-reports/${ticket}.md`,
        categories,
        divergences: ["the module layout drifted"],
        out_of_scope: false,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
  }

  test("writes the corrected sections through the architecture writer, leaving the rest of the document alone", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [
              {
                section: "Layout",
                body: "The corrected shape.\n\nOne more line.",
              },
              {
                section: "Decisions",
                body: "A new section the reconcile adds.",
              },
            ],
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.attempts).toBe(1);
    expect(result.sections).toEqual(["Layout", "Decisions"]);
    expect(result.specSections).toEqual([]);
    expect(result.wholeBody).toBe(false);

    const doc = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(doc).toContain("The corrected shape.");
    expect(doc).toContain("One more line.");
    // The corrected section replaced the old one; the untouched section is
    // byte for byte what it was.
    expect(doc).not.toContain("The first shape.");
    expect(doc).toContain("## Contracts\n\nUntouched contract.");
    // The new section was appended through the same writer.
    expect(doc).toContain("## Decisions\n\nA new section the reconcile adds.");
    // The write was committed on the effort branch, with the spec's archival
    // note the architecture writer leaves behind.
    const commit = commitsTitled(
      repo,
      "docs(architecture): reconcile level 0 of demo",
    );
    expect(commit).toHaveLength(1);
    expect(commit[0]!.files).toEqual([
      "docs/tasks/demo/architecture.md",
      "docs/tasks/demo/spec.md",
    ]);
    expect(result.commits).toEqual([
      "docs(architecture): reconcile level 0 of demo",
    ]);

    // The reconcile dispatch is effort-level: no ticket slug, and the pointers
    // name the architecture, the base branch, and the level's deviation reports.
    const reconcile = bus.requests.filter(
      (r) => r.agent === "loop-architecture-reconciler",
    );
    expect(reconcile).toHaveLength(1);
    expect(reconcile[0]!.nodeId).toBe("reconcile");
    expect(reconcile[0]!.task).toContain(
      "architecture: docs/tasks/demo/architecture.md",
    );
    expect(reconcile[0]!.task).toContain("base: effort/demo");
    expect(reconcile[0]!.task).toContain("spec: docs/tasks/demo/spec.md");
    expect(reconcile[0]!.task).toContain(
      "deviations: ticket one: recorded; categories: architecture; report: docs/tasks/demo/tickets/one/deviation-reports/one.md",
    );
    expect(reconcile[0]!.task).toContain("phase: implement-ticket");
    expect(reconcile[0]!.task).not.toContain("ticket:");
  });

  test("a whole-body answer writes the whole document once", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [],
            whole_body:
              "# Architecture\n\n## Layout\n\nThe design changed throughout.\n",
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.wholeBody).toBe(true);
    expect(result.sections).toEqual([]);
    const doc = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(doc).toContain("The design changed throughout.");
    expect(doc).not.toContain("Untouched contract.");
    expect(
      commitsTitled(repo, "docs(architecture): reconcile level 0 of demo"),
    ).toHaveLength(1);
  });

  test("reconciles an effort with an architecture and no specification, committing the architecture alone", async () => {
    // A spec-less effort's reconcile names no specification document, and its
    // commit holds only the paths the effort has.
    const { repo } = makeRepo({
      tickets: [{ slug: "one", subtype: "bug" }],
      spec: false,
    });
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [{ section: "Layout", body: "The corrected shape." }],
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.sections).toEqual(["Layout"]);
    expect(result.reason).toBe("");
    const doc = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(doc).toContain("The corrected shape.");
    const commit = commitsTitled(
      repo,
      "docs(architecture): reconcile level 0 of demo",
    );
    expect(commit).toHaveLength(1);
    expect(commit[0]!.files).toEqual(["docs/tasks/demo/architecture.md"]);
    const reconcile = bus.requests.filter(
      (r) => r.agent === "loop-architecture-reconciler",
    );
    expect(reconcile).toHaveLength(1);
    expect(reconcile[0]!.task).not.toContain("spec:");
  });

  test("a failed reconcile retries once and then succeeds", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo);
    let attempts = 0;
    const bus = stubBus((request) => {
      if (request.agent !== "loop-architecture-reconciler")
        return happyResponder(repo)(request);
      attempts += 1;
      return attempts === 1
        ? { transport: { status: "failed", error: "reconciler crashed" } }
        : structured({
            sections: [{ section: "Layout", body: "Corrected on the retry." }],
          });
    });

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.attempts).toBe(2);
    // The retry gets its own node id, so the peer never refuses a duplicate.
    expect(result.nodeIds).toEqual(["reconcile", "reconcile-2"]);
    expect(
      read(join(repo, "docs", "tasks", "demo", "architecture.md")),
    ).toContain("Corrected on the retry.");
  });

  test("a reconcile that fails twice stops to the operator and writes nothing", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo);
    const before = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? { transport: { status: "failed", error: "reconciler crashed" } }
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.attempts).toBe(2);
    expect(result.reason).toContain("failed twice");
    expect(result.reason).toContain("reconciler crashed");
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(2);
    expect(read(join(repo, "docs", "tasks", "demo", "architecture.md"))).toBe(
      before,
    );
    expect(
      commitsTitled(repo, "docs(architecture): reconcile level 0 of demo"),
    ).toEqual([]);
  });

  test("a blocked reconcile is not retried", async () => {
    // A stated stop is the child's answer, never a failure to retry.
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? {
            value: {
              status: "blocked",
              fields: { reason: "the architecture has no settled design" },
            },
          }
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.reason).toContain("settled design");
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(1);
  });

  test("a level with no recorded deviations skips reconciliation", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const bus = stubBus((request) => happyResponder(repo)(request));

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("skipped");
    expect(result.reason).toContain("no recorded deviations");
    expect(result.specSections).toEqual([]);
    expect(bus.requests).toEqual([]);
  });

  test("a seeded empty deviation row does not open the reconcile gate", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: "docs/tasks/demo/tickets/one/deviation-reports/one.md",
        categories: [],
        divergences: [],
        out_of_scope: false,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
    const bus = stubBus((request) => happyResponder(repo)(request));

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("skipped");
    expect(result.nodeIds).toEqual([]);
    expect(bus.requests).toEqual([]);
  });

  test("a level with one real divergence beside an empty row still reconciles", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: "docs/tasks/demo/tickets/one/deviation-reports/one.md",
        categories: [],
        divergences: [],
        out_of_scope: false,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({ sections: [] })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.attempts).toBe(1);
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(1);
  });

  test("a real drive whose level tickets all reported clean deviations skips the reconcile", async () => {
    const { repo } = makeRepo({
      tickets: [{ slug: "one" }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const bus = stubBus(happyResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.deviations).toEqual([]);
    expect(report.reconciles).toHaveLength(1);
    expect(report.reconciles[0]!.outcome).toBe("skipped");
    expect(report.reconciles[0]!.nodeIds).toEqual([]);
  });

  test("a real drive whose level holds one real divergence reconciles", async () => {
    const { repo } = makeRepo({
      tickets: [{ slug: "one" }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const bus = stubBus((request) => {
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: ["the module layout drifted"],
          out_of_scope: false,
          api_surface_changed: false,
          categories: ["architecture"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.deviations).toHaveLength(1);
    expect(report.reconciles).toHaveLength(1);
    expect(report.reconciles[0]!.outcome).toBe("reconciled");
    expect(report.reconciles[0]!.nodeIds).toEqual(["reconcile"]);
  });

  test("a level whose only deviation row names another level's ticket skips", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    recordDeviation(repo, "other");
    const bus = stubBus((request) => happyResponder(repo)(request));

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("skipped");
    expect(bus.requests).toEqual([]);
  });

  test("a level with a bug-ticket deviation reconciles", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one", subtype: "bug" }] });
    recordDeviation(repo, "one", 0, ["spec"]);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [{ section: "Layout", body: "The reconciled layout." }],
            spec_sections: [
              {
                section: "Implementation Decisions",
                body: "- The bug fix settled this.",
              },
            ],
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      {
        effort: "demo",
        level: 0,
        tickets: [{ slug: "one", subtype: "bug" }],
        brief: BRIEF,
      },
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(1);
    expect(result.sections).toEqual(["Layout"]);
    expect(result.specSections).toEqual(["Implementation Decisions"]);
    expect(read(join(repo, "docs", "tasks", "demo", "spec.md"))).toContain(
      "## Implementation Decisions\n\n- The bug fix settled this.",
    );
  });

  test("writes specification sections through the specification writer beside the architecture and commits them together", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const specFile = join(repo, "docs", "tasks", "demo", "spec.md");
    write(
      specFile,
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n\n# Specification\n\n## Implementation Decisions\n\n- Old decision.\n\n## Testing Decisions\n\n- Untouched testing decision.\n",
    );
    runGit(repo, ["add", "docs/tasks/demo/spec.md"]);
    runGit(repo, ["commit", "-q", "-m", "seed the spec body"]);
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [{ section: "Layout", body: "The corrected layout." }],
            spec_sections: [
              {
                section: "Implementation Decisions",
                body: "- The corrected decision.",
              },
            ],
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.sections).toEqual(["Layout"]);
    expect(result.specSections).toEqual(["Implementation Decisions"]);
    expect(result.commits).toEqual([
      "docs(architecture): reconcile level 0 of demo",
    ]);

    // The specification section was replaced; the other section and the
    // archival note the architecture writer adds are untouched/retained.
    const spec = read(specFile);
    expect(spec).toContain(
      "## Implementation Decisions\n\n- The corrected decision.",
    );
    expect(spec).not.toContain("Old decision.");
    expect(spec).toContain(
      "## Testing Decisions\n\n- Untouched testing decision.",
    );
    expect(spec).toContain("archival");
    // The architecture correction and the specification correction landed in
    // one commit.
    const commit = commitsTitled(
      repo,
      "docs(architecture): reconcile level 0 of demo",
    );
    expect(commit).toHaveLength(1);
    expect(commit[0]!.files).toEqual([
      "docs/tasks/demo/architecture.md",
      "docs/tasks/demo/spec.md",
    ]);
    expect(
      read(join(repo, "docs", "tasks", "demo", "architecture.md")),
    ).toContain("The corrected layout.");
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("a specification-only reconcile reports and commits the written specification sections", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    const specFile = join(repo, "docs", "tasks", "demo", "spec.md");
    write(
      specFile,
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n\n# Specification\n\n## Implementation Decisions\n\n- Old decision.\n",
    );
    runGit(repo, ["add", "docs/tasks/demo/spec.md"]);
    runGit(repo, ["commit", "-q", "-m", "seed the spec body"]);
    const architectureBefore = read(
      join(repo, "docs", "tasks", "demo", "architecture.md"),
    );
    recordDeviation(repo);
    const bus = stubBus((request) =>
      request.agent === "loop-architecture-reconciler"
        ? structured({
            sections: [],
            spec_sections: [
              {
                section: "Implementation Decisions",
                body: "- The corrected decision.",
              },
            ],
          })
        : happyResponder(repo)(request),
    );

    const result = await reconcileLevel(
      { cwd: repo, events: bus, git: gitRunner(repo) },
      LEVEL,
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("reconciled");
    expect(result.sections).toEqual([]);
    expect(result.wholeBody).toBe(false);
    expect(result.specSections).toEqual(["Implementation Decisions"]);
    expect(result.commits).toEqual([
      "docs(architecture): reconcile level 0 of demo",
    ]);
    expect(read(join(repo, "docs", "tasks", "demo", "architecture.md"))).toBe(
      architectureBefore,
    );
    expect(read(specFile)).toContain("- The corrected decision.");
    expect(read(specFile)).not.toContain("Old decision.");
    const commit = commitsTitled(
      repo,
      "docs(architecture): reconcile level 0 of demo",
    );
    expect(commit).toHaveLength(1);
    expect(commit[0]!.files).toEqual(["docs/tasks/demo/spec.md"]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("a level-close reconcile failure stops the command's loop", async () => {
    const { repo } = makeRepo({
      tickets: [{ slug: "one" }, { slug: "two" }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const bus = stubBus((request) => {
      if (request.agent === "loop-architecture-reconciler") {
        return { transport: { status: "failed", error: "reconciler crashed" } };
      }
      if (request.agent === "loop-deviation-reporter") {
        return structured({
          divergences: ["the module layout drifted"],
          out_of_scope: false,
          api_surface_changed: false,
          categories: ["architecture"],
          spirit_divergence: false,
          fix_feasible: false,
          feasibility_reason: "",
          send_back: "",
        });
      }
      return happyResponder(repo)(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    // Both level-0 tickets were worked; the level's reconcile then failed
    // twice and the loop handed the effort back.
    expect(report.ok).toBe(false);
    expect(report.worked).toEqual(["one", "two"]);
    expect(report.reconciles).toHaveLength(1);
    expect(report.reconciles[0]!.attempts).toBe(2);
    expect(report.refusal).toContain("failed twice");
    expect(report.text).toContain("reconcile: level 0 failed");
    // No ticket was created after the stop: the tree still has its two tickets.
    expect(read(join(repo, "docs", "tasks", "state.yaml"))).toContain(
      "task: null",
    );
  });
});

// ─── Criterion 8: the close-out order, the writer calls, and the detection ───

describe("the close-out order", () => {
  test("runs the CI gate, the harvest, the note commit, the push, and the completion tag in that order", async () => {
    const { repo, origin } = makeRepo({ tickets: [{ slug: "one" }] });
    const timeline: string[] = [];
    const bus = stubBus((request) => {
      timeline.push(`agent:${request.agent}`);
      return happyResponder(repo)(request);
    });
    const run: CommandRun = async (command) => {
      timeline.push(`ci:${command}`);
      return { code: 0, output: "", durationMs: 0 };
    };
    const git = async (args: string[]): Promise<string> => {
      const target = args.at(-1) ?? "";
      if (["push", "tag", "commit"].includes(args[0] ?? "")) {
        timeline.push(
          `git:${args[0]}:${args[0] === "commit" ? args[args.length - 1] : target}`,
        );
      }
      return runGit(repo, args);
    };

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git, run },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: "effort/demo", pushPolicy: "always" },
      },
    );

    expect(result.ok).toBe(true);
    const steps = timeline.filter((entry) =>
      [
        "ci:npm test",
        "agent:loop-harvest-worker",
        "git:commit:docs(ticket): note one",
        "git:push:effort/demo",
        "git:tag:loop/ticket-complete/one",
      ].includes(entry),
    );
    expect(steps).toEqual([
      "ci:npm test",
      "agent:loop-harvest-worker",
      "git:commit:docs(ticket): note one",
      "git:push:effort/demo",
      "git:tag:loop/ticket-complete/one",
    ]);
    // The push ran no tag refspec and the remote stayed tag-free.
    expect(remoteTags(origin)).toEqual([]);
  });

  test("surfaces the effort graph's anomalies from the finalizable check in the report", async () => {
    // A blocked_by edge that dangles is a graph anomaly the check reports.
    const { repo } = makeRepo({
      tickets: [{ slug: "one", blocked_by: ["ghost"] }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const bus = stubBus(happyResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    const closeout = report.closeouts[0]!;
    expect(closeout.anomalies).toHaveLength(1);
    expect(closeout.anomalies[0]).toContain("missing-blocked-by-target");
    expect(report.text).toContain(`anomaly: ${closeout.anomalies[0]}`);
    // An anomaly is surfaced, never a reason to stop the loop.
    expect(report.worked).toEqual(["one"]);
  });
});

describe("the CI command detection", () => {
  function fixture(files: Record<string, string>): string {
    const root = tempDir("loop-ci-detect");
    for (const [rel, body] of Object.entries(files))
      write(join(root, rel), body);
    return root;
  }

  test("reads a package script first, preferring the dedicated ci script", () => {
    expect(
      detectCiCommand(
        fixture({
          "package.json": JSON.stringify({ scripts: { test: "vitest run" } }),
          Makefile: "test:\n\techo hi\n",
        }),
      ),
    ).toEqual({ command: "npm test", source: "package-scripts" });
    expect(
      detectCiCommand(
        fixture({
          "package.json": JSON.stringify({
            scripts: { ci: "make all", test: "vitest run" },
          }),
        }),
      ),
    ).toEqual({ command: "npm run ci", source: "package-scripts" });
  });

  test("falls back to a Makefile target", () => {
    expect(
      detectCiCommand(fixture({ Makefile: "test:\n\tgo test ./...\n" })),
    ).toEqual({
      command: "make test",
      source: "makefile",
    });
    expect(detectCiCommand(fixture({ Makefile: "ci: test\n" }))).toEqual({
      command: "make ci",
      source: "makefile",
    });
  });

  test("falls back to the CI workflow's test step", () => {
    const root = fixture({
      ".github/workflows/ci.yml":
        "jobs:\n  test:\n    steps:\n      - run: npm ci\n      - run: npm run typecheck:tests\n      - run: npm test\n",
    });
    expect(detectCiCommand(root)).toEqual({
      command: "npm test",
      source: "ci-config",
    });
  });

  test("falls back to the testing guide's run-these-always protocol", () => {
    const root = fixture({
      "docs/testing.md":
        "# Testing\n\n## Test protocol\n\nRun these always:\n\n- `npm test` -- the full test suite\n- `npm run typecheck` -- types\n",
    });
    expect(detectCiCommand(root)).toEqual({
      command: "npm test",
      source: "testing-guide",
    });
  });

  test("names no command when no tooling declares one", () => {
    expect(detectCiCommand(fixture({ "README.md": "# nothing\n" }))).toEqual({
      command: null,
      source: "none",
    });
  });

  test("a close-out with no detectable CI command stops to the operator before any write", async () => {
    const { repo } = makeRepo({ tickets: [{ slug: "one" }] });
    rmSync(join(repo, "package.json"));
    runGit(repo, ["add", "-A"]);
    runGit(repo, ["commit", "-q", "-m", "fixture: no package script"]);
    const bus = stubBus(happyResponder(repo));

    const result = await closeOutTicket(
      { cwd: repo, events: bus, git: gitRunner(repo), run: commandStub() },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: "effort/demo", pushPolicy: "always" },
      },
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("failed");
    expect(result.step).toBe("ci");
    expect(result.reason).toContain("no CI command could be detected");
    expect(result.ciCommand).toBeNull();
    expect(bus.requests).toEqual([]);
    expect(
      read(join(repo, "docs", "tasks", "demo", "tickets", "one", "ticket.md")),
    ).toContain("workflow_state: ready");
  });
});

// ─── The per-role model map reaches the chain and the level reconcile ────────

describe("the per-role model map through the drive", () => {
  test("a configured role's model reaches the chain's and the level-close reconcile's dispatch requests", async () => {
    const { repo } = makeRepo({
      tickets: [{ slug: "one" }],
      commands: {
        typecheck: null,
        lint: null,
        test: null,
        format: null,
        check: "npm run check",
      },
    });
    const settingsDir = tempDir("loop-closeout-settings");
    const globalSettingsPath = join(settingsDir, "settings.json");
    writeFileSync(
      globalSettingsPath,
      JSON.stringify({
        taskWorkflow: {
          models: {
            "loop-tdd-worker": "requesty/sonnet@eu",
            "loop-architecture-reconciler": "requesty/opus@eu",
          },
        },
      }),
      "utf-8",
    );
    const bus = stubBus(happyResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: { globalSettingsPath },
      events: bus,
      git: gitRunner(repo),
      run: commandStub(),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.reconciles.map((r) => r.level)).toEqual([0]);
    const tdd = bus.requests.find(
      (request) => request.agent === "loop-tdd-worker",
    );
    const reconcile = bus.requests.find(
      (request) => request.agent === "loop-architecture-reconciler",
    );
    expect(tdd?.model).toBe("requesty/sonnet@eu");
    expect(reconcile?.model).toBe("requesty/opus@eu");
    const verify = bus.requests.find(
      (request) => request.agent === "loop-slice-verifier",
    );
    expect("model" in verify!).toBe(false);
  });
});
