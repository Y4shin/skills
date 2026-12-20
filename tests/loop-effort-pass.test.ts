/**
 * The loop's end-of-effort pass: the advisory whole-effort review recorded
 * through the review writer, the architecture reconcile recorded through the
 * architecture writer, the coherence refactor over the inconsistency list, the
 * suite gate, and the three failure paths (red suite, coherence scope stop,
 * reconcile failure).
 *
 * Every fixture is a schema-5 effort tree in a scratch git repository. The
 * delegation peer is replaced by a stub event bus whose responder answers each
 * request with a structured envelope.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { createLoopCommandHandler } from "../src/loop/command.js";
import { suiteFailureVerdict } from "../src/loop/effort-pass.js";

// ─── Scratch repositories ────────────────────────────────────────────────────

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf-8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Loop Test",
      GIT_AUTHOR_EMAIL: "loop@example.com",
      GIT_COMMITTER_NAME: "Loop Test",
      GIT_COMMITTER_EMAIL: "loop@example.com",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

function gitRunner(cwd: string, calls?: string[][]) {
  return async (args: string[]): Promise<string> => {
    calls?.push([...args]);
    return runGit(cwd, args);
  };
}

interface TicketSeed {
  slug: string;
  title?: string;
  subtype?: "feature" | "bug";
  blocked_by?: string[];
  workflow_state?: string;
}

interface RepoOptions {
  profile?: "default" | "flat";
  tickets?: TicketSeed[];
  /** False omits architecture.md, the bug-only effort shape. */
  architecture?: boolean;
}

const DEFAULT_TICKET: TicketSeed = { slug: "one", workflow_state: "done" };

/** A scratch git repository holding one schema-5 effort. */
function makeRepo(options: RepoOptions = {}): string {
  const repo = tempDir("loop-effort-pass-repo");
  const profile = options.profile ?? "default";
  const tickets = options.tickets ?? [DEFAULT_TICKET];

  write(join(repo, ".pi", "settings.json"), JSON.stringify({ taskWorkflow: { git: { profile } } }));
  write(join(repo, "docs", "tasks", "state.yaml"), "schema_version: 5\nmap: demo\ntask: null\n");
  const dir = join(repo, "docs", "tasks", "demo");
  write(join(dir, "map.md"), "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n");
  write(join(dir, "spec.md"), "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n");
  if (options.architecture !== false) {
    write(
      join(dir, "architecture.md"),
      "---\ntype: architecture\ntitle: Architecture\nstatus: stable\n---\n\n# Architecture\n\n## Layout\n\nThe first shape.\n\n## Contracts\n\nUntouched contract.\n",
    );
  }
  for (const ticket of tickets) {
    const blocked = ticket.blocked_by ?? [];
    const blockedYaml = blocked.length === 0 ? "[]" : `\n${blocked.map((b) => `  - ${b}`).join("\n")}`;
    write(
      join(dir, "tickets", ticket.slug, "ticket.md"),
      `---\ntype: ticket\nsubtype: ${ticket.subtype ?? "feature"}\ntitle: ${ticket.title ?? `Ticket ${ticket.slug}`}\n` +
        `status: stable\nworkflow_state: ${ticket.workflow_state ?? "done"}\n` +
        `blocked_by: ${blockedYaml}\nsize: m\n---\n\n` +
        "## What to build\n\nOne change.\n\n## Acceptance criteria\n\n- [ ] The one change works.\n",
    );
  }
  write(
    join(repo, "package.json"),
    JSON.stringify({ name: "fixture", version: "1.0.0", scripts: { test: "node ci.js" } }),
  );
  write(join(repo, "README.md"), "# fixture\n");

  runGit(repo, ["init", "-q"]);
  runGit(repo, ["config", "user.email", "loop@example.com"]);
  runGit(repo, ["config", "user.name", "Loop Test"]);
  runGit(repo, ["checkout", "-q", "-b", "effort/demo"]);
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", "fixture"]);
  return repo;
}

/** A settings deps object whose global file is absent, so the repo's own settings answer. */
function isolatedSettings(repo: string) {
  return { globalSettingsPath: join(repo, ".missing-global-settings.json") };
}

function read(path: string): string {
  return readFileSync(path, "utf-8");
}

const DEVIATION_REPORT = `---
type: deviation report
title: Deviation report for one
status: stable
---

## Deviation report: one

### API surface changes

- **Planned:** one helper in \`src/loop/a.ts\`.
- **Actual:** two tickets each wrote a private copy of the helper.
- **Impact:** the copies will drift.

### Abstraction usage

- Used/was specified: yes.

### Out-of-scope changes

- None.

### User attention needed?

no
`;

function writeDeviationReport(repo: string, slug = "one", body = DEVIATION_REPORT): void {
  write(
    join(repo, "docs", "tasks", "demo", "tickets", slug, "deviation-reports", `${slug}.md`),
    body,
  );
  runGit(repo, ["add", "-A"]);
  runGit(repo, ["commit", "-q", "-m", `fixture: deviation report for ${slug}`]);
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
  result: { kind: string; schema: Record<string, unknown> };
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

function stubBus(responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>): StubBus {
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
            : { ...base, status: "completed", result: { kind: "structured", value: answer.value } };
        queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
      });
    },
  };
}

interface PassAnswers {
  advisory?: () => FakeAnswer;
  reconcile?: (attempt: number) => FakeAnswer;
  coherence?: (attempt: number, request: DelegationRequest) => FakeAnswer;
  suite?: (attempt: number, request: DelegationRequest) => FakeAnswer;
}

/** The happy-path answers of the end-of-effort pass's four steps. */
function passResponder(answers: PassAnswers = {}) {
  const attempts = new Map<string, number>();
  return (request: DelegationRequest): FakeAnswer => {
    const key = request.agent;
    const attempt = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, attempt);
    switch (request.agent) {
      case "loop-advisory-reviewer":
        return (
          answers.advisory?.() ??
          structured({
            findings: [
              { finding: "Two tickets carry a duplicated helper", severity: "minor", evidence: "src/a.ts:3" },
            ],
          })
        );
      case "loop-architecture-reconciler":
        return (
          answers.reconcile?.(attempt) ??
          structured({ sections: [{ section: "Layout", body: "The reconciled shape." }] })
        );
      case "loop-coherence-refactorer":
        return answers.coherence?.(attempt, request) ?? structured({ verdict: "refactored" });
      case "loop-test-runner":
        return answers.suite?.(attempt, request) ?? structured({ verdict: "green" });
      default:
        return { transport: { status: "failed", error: `unexpected agent ${request.agent}` } };
    }
  };
}

// ─── Criterion 1: the pass runs in order and records its artifacts ───────────

describe("the end-of-effort pass", () => {
  test("runs the four steps in order on an effort whose tickets are all done and records the advisory review and reconciled sections", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("ready-for-review");
    expect(report.effortPass).not.toBeNull();
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.outcome).toBe("passed");
    // The steps ran in the fixed order, one leaf dispatch each.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(report.effortPass!.steps).toEqual([
      "advisory-review",
      "reconcile",
      "coherence",
      "suite-gate",
    ]);
    expect(report.text).toContain("effort-pass: passed");

    // The advisory review landed in the advisory artifact, never review.md.
    const advisoryPath = join(repo, "docs", "tasks", "demo", "end-of-effort-review.md");
    expect(existsSync(advisoryPath)).toBe(true);
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(false);
    const advisory = read(advisoryPath);
    expect(advisory).toContain("pass: end-of-effort");
    expect(advisory).toContain("Two tickets carry a duplicated helper");
    expect(advisory).toContain("severity: minor");

    // The reconciled sections were written through the architecture writer.
    const architecture = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(architecture).toContain("The reconciled shape.");
    expect(architecture).not.toContain("The first shape.");
    expect(architecture).toContain("## Contracts\n\nUntouched contract.");

    // The pass leaves the tree clean: its artifact writes were committed.
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");

    // The requests carry identity and pointers only.
    const advisoryRequest = bus.requests[0]!;
    expect(advisoryRequest.task).toContain("effort: demo");
    expect(advisoryRequest.task).toContain("architecture: docs/tasks/demo/architecture.md");
    expect(advisoryRequest.task).toContain("base: main");
    expect(advisoryRequest.task).toContain("map: docs/tasks/demo/map.md");
    expect(advisoryRequest.task).toContain("spec: docs/tasks/demo/spec.md");
    const coherenceRequest = bus.requests[2]!;
    expect(coherenceRequest.task).toContain("private copy of the helper");
    expect(coherenceRequest.task).toContain("Two tickets carry a duplicated helper");
    const suiteRequest = bus.requests[3]!;
    expect(suiteRequest.task).toContain("testing_guide: docs/testing.md");
  });

  test("runs after the loop finishes the last open ticket and the review loop accepts the effort", async () => {
    const repo = makeRepo({ tickets: [{ slug: "one", workflow_state: "ready" }] });
    writeDeviationReport(repo);
    const origin = tempDir("loop-effort-pass-origin");
    runGit(origin, ["init", "--bare", "-q"]);
    runGit(repo, ["remote", "add", "origin", origin]);
    runGit(repo, ["push", "-q", "origin", "effort/demo"]);

    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "-A"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        return structured({
          changed_paths: ["ticket-one.txt"],
          test_files: ["tests/one.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
      }
      if (request.agent === "loop-slice-verifier") return structured({ verdict: "pass", findings: [] });
      if (request.agent === "loop-deviation-reporter") {
        return structured({ divergences: [], out_of_scope: false, api_surface_changed: false });
      }
      if (request.agent === "loop-land-worker") {
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, ["merge", "--no-ff", "ticket/one", "-m", "ticket(one): landed"]);
        runGit(repo, ["branch", "-d", "ticket/one"]);
        return structured({ merged: true, branch_deleted: true });
      }
      if (request.agent === "loop-harvest-worker") {
        return structured({
          documentation_updates: [],
          ticket_note: "The close-out for one landed through the loop's own writers.",
        });
      }
      if (request.agent === "loop-effort-reviewer") {
        return structured({
          findings: [],
          effort_claim: { verdict: "holds", evidence: "The map and the code agree." },
        });
      }
      if (request.agent === "loop-triage") {
        return structured({ ticket_proposals: [], dispositions: [] });
      }
      return passResponder({
        reconcile: (attempt) =>
          attempt === 1
            ? structured({ sections: [] })
            : structured({ sections: [{ section: "Layout", body: "The reconciled shape." }] }),
      })(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({ code: 0, stdout: "", stderr: "" }),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.worked).toEqual(["one"]);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.effortPass).not.toBeNull();
    expect(report.effortPass!.outcome).toBe("passed");
    expect(report.reviewLoops.map((loop) => loop.outcome)).toEqual(["accepted"]);
    // The chain, the close-out, the level reconcile, and then the four pass steps.
    const passAgents = bus.requests
      .map((r) => r.agent)
      .filter((agent) =>
        [
          "loop-advisory-reviewer",
          "loop-coherence-refactorer",
          "loop-test-runner",
        ].includes(agent),
      );
    expect(passAgents).toEqual([
      "loop-advisory-reviewer",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(existsSync(join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"))).toBe(true);
    expect(read(join(repo, "docs", "tasks", "demo", "review.md"))).toContain(
      "accepted_for_archival: true",
    );
  });
});

// ─── Criterion 2: the advisory review never gates and never dispositions ─────

describe("the advisory review", () => {
  test("records findings through the advisory pass with no dispositions and never sets the archive marker", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("ready-for-review");
    const advisory = read(join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"));
    // Every finding is carried with its severity, untriaged: the advisory
    // review never dispositions its own findings.
    expect(advisory).toContain("Two tickets carry a duplicated helper");
    expect(advisory).toContain("not yet triaged (severity: minor)");
    expect(advisory).toContain("dispositioned: false");
    expect(advisory).not.toContain("dispositioned: true");
    expect(advisory).not.toContain(": ticket `");
    expect(advisory).not.toContain(": informational");
    expect(advisory).not.toContain("accepted_for_archival");
    // The artifact is the advisory review artifact; the finalize review.md is untouched.
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(false);
    expect(report.effortPass!.reviewOk).toBe(true);
    expect(report.effortPass!.reviewPath).toBe("docs/tasks/demo/end-of-effort-review.md");
  });

  test("a failed advisory review does not gate the pass: the remaining steps still run", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        advisory: () => ({ transport: { status: "failed", error: "reviewer crashed" } }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.outcome).toBe("passed");
    expect(report.effortPass!.reviewOk).toBe(false);
    expect(report.effortPass!.reviewReason).toContain("reviewer crashed");
    expect(report.effortPass!.reviewPath).toBeNull();
    expect(existsSync(join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"))).toBe(false);
    // The reconcile, coherence, and suite steps still ran in order after the failure.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(report.text).toContain("effort-pass: advisory review: ");
    // The tree is ready for review, never accepted for archival.
    expect(report.state).toBe("ready-for-review");
    expect(report.stateHolds).toContain("no-review");
  });
});

// ─── Criterion 3: the red-suite recovery path ────────────────────────────────

describe("a red suite gate", () => {
  test("adds the failing tests to the inconsistency list and re-runs coherence and the suite with the review steps off", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: (attempt) =>
          attempt === 1
            ? structured({ verdict: "red", failing_tests: ["tests/a.test.ts"] })
            : structured({ verdict: "green" }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.outcome).toBe("passed");
    // The advisory review and the reconcile ran once; the relaunch ran only
    // coherence and the suite gate.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
      "loop-test-runner",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(report.effortPass!.steps).toEqual([
      "advisory-review",
      "reconcile",
      "coherence",
      "suite-gate",
      "coherence-2",
      "suite-gate-2",
    ]);
    expect(report.effortPass!.coherence.attempts).toBe(2);
    expect(report.effortPass!.suite.attempts).toBe(2);
    // The failing test joined the inconsistency list on the relaunch.
    const relaunch = bus.requests[4]!;
    expect(relaunch.agent).toBe("loop-coherence-refactorer");
    expect(relaunch.task).toContain("tests/a.test.ts");
    expect(relaunch.task).toContain("private copy of the helper");
    expect(report.effortPass!.coherence.inconsistencies).toContain("tests/a.test.ts");
    // The reviews were not re-dispatched: counts stay at one each.
    expect(bus.requests.filter((r) => r.agent === "loop-advisory-reviewer")).toHaveLength(1);
    expect(bus.requests.filter((r) => r.agent === "loop-architecture-reconciler")).toHaveLength(1);
  });

  test("a second red suite goes to the operator", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () => structured({ verdict: "red", failing_tests: ["tests/a.test.ts"] }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.suite.attempts).toBe(2);
    expect(report.effortPass!.coherence.attempts).toBe(2);
    expect(report.effortPass!.reason).toContain("still red");
    expect(report.effortPass!.reason).toContain("tests/a.test.ts");
    // No third suite or coherence dispatch.
    expect(bus.requests.filter((r) => r.agent === "loop-test-runner")).toHaveLength(2);
    expect(bus.requests.filter((r) => r.agent === "loop-coherence-refactorer")).toHaveLength(2);
  });

  test("a large suite failure goes to the operator without a relaunch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const failing = [
      "tests/a.test.ts",
      "tests/b.test.ts",
      "tests/c.test.ts",
      "tests/d.test.ts",
      "tests/e.test.ts",
      "tests/f.test.ts",
    ];
    const bus = stubBus(
      passResponder({ suite: () => structured({ verdict: "red", failing_tests: failing }) }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.reason).toContain("large");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(report.effortPass!.coherence.attempts).toBe(1);
    expect(bus.requests.filter((r) => r.agent === "loop-test-runner")).toHaveLength(1);
    expect(bus.requests.filter((r) => r.agent === "loop-coherence-refactorer")).toHaveLength(1);
  });

  test("an ambiguous suite failure goes to the operator without a relaunch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () => structured({ verdict: "red", failing_tests: ["npm test exited 1"] }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.reason).toContain("ambiguous");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(bus.requests.filter((r) => r.agent === "loop-test-runner")).toHaveLength(1);
  });

  test("an API-surface suite failure goes to the operator without a relaunch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () =>
          structured({ verdict: "red", failing_tests: ["src/loop/steps.ts(3,5): error TS2322"] }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.reason).toContain("API-surface");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(bus.requests.filter((r) => r.agent === "loop-test-runner")).toHaveLength(1);
  });

  test("the failure classifier separates relaunchable failures from operator stops", () => {
    expect(suiteFailureVerdict(["tests/a.test.ts"]).relaunch).toBe(true);
    expect(suiteFailureVerdict(["tests/a.test.ts > suite > case"]).relaunch).toBe(true);
    expect(suiteFailureVerdict([])).toMatchObject({ relaunch: false });
    expect(suiteFailureVerdict([]).reason).toContain("ambiguous");
    expect(suiteFailureVerdict(["npm test exited 1"]).relaunch).toBe(false);
    expect(suiteFailureVerdict(["tests/a.test.ts", "tests/b.test.ts", "tests/c.test.ts", "tests/d.test.ts", "tests/e.test.ts", "tests/f.test.ts"]).relaunch).toBe(false);
    expect(suiteFailureVerdict(["src/a.ts(1,1): error TS2322"]).relaunch).toBe(false);
  });
});

// ─── Criterion 4: a coherence scope stop goes to the operator ────────────────

describe("a coherence scope stop", () => {
  test("stops to the operator with no relaunch and never runs the suite gate", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        coherence: () =>
          structured({ verdict: "scope-stop", reason: "the fix would change the public API" }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("coherence-stopped");
    expect(report.effortPass!.step).toBe("coherence");
    expect(report.effortPass!.reason).toContain("the fix would change the public API");
    expect(report.effortPass!.coherence.outcome).toBe("scope-stop");
    expect(report.effortPass!.coherence.attempts).toBe(1);
    expect(report.effortPass!.suite.attempts).toBe(0);
    // No relaunch and no suite dispatch followed the scope stop.
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
    ]);
    expect(report.text).toContain("effort-pass: coherence-stopped (coherence)");
  });

  test("a scope stop on the red-suite relaunch goes to the operator with no second suite dispatch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () => structured({ verdict: "red", failing_tests: ["tests/a.test.ts"] }),
        coherence: (attempt) =>
          attempt === 1
            ? structured({ verdict: "refactored" })
            : structured({ verdict: "scope-stop", reason: "the fix crosses the API surface" }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("coherence-stopped");
    expect(report.effortPass!.reason).toContain("crosses the API surface");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(report.effortPass!.coherence.attempts).toBe(2);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
      "loop-test-runner",
      "loop-coherence-refactorer",
    ]);
  });
});

// ─── Criterion 5: a reconcile failure retries once, then goes to the operator ─

describe("a reconcile failure", () => {
  test("retries once and then succeeds, recording the corrected section", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        reconcile: (attempt) =>
          attempt === 1
            ? { transport: { status: "failed", error: "reconciler crashed" } }
            : structured({ sections: [{ section: "Layout", body: "Corrected on the retry." }] }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.reconcile.outcome).toBe("reconciled");
    expect(report.effortPass!.reconcile.attempts).toBe(2);
    expect(report.effortPass!.reconcile.sections).toEqual(["Layout"]);
    // The retry gets its own node id, so the peer never refuses a duplicate.
    expect(report.effortPass!.steps.slice(0, 3)).toEqual([
      "advisory-review",
      "reconcile",
      "reconcile-2",
    ]);
    const architecture = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(architecture).toContain("Corrected on the retry.");
    expect(architecture).not.toContain("The first shape.");
    // The pass then continued through coherence and the suite gate.
    expect(report.effortPass!.coherence.attempts).toBe(1);
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-architecture-reconciler",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
  });

  test("a reconcile that fails twice stops to the operator and runs nothing after", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const before = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    const bus = stubBus(
      passResponder({
        reconcile: () => ({ transport: { status: "failed", error: "reconciler crashed" } }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("reconcile-failed");
    expect(report.effortPass!.step).toBe("reconcile");
    expect(report.effortPass!.reconcile.outcome).toBe("failed");
    expect(report.effortPass!.reconcile.attempts).toBe(2);
    expect(report.effortPass!.reason).toContain("failed twice");
    expect(report.effortPass!.reason).toContain("reconciler crashed");
    expect(report.effortPass!.coherence.attempts).toBe(0);
    expect(report.effortPass!.suite.attempts).toBe(0);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-architecture-reconciler",
      "loop-architecture-reconciler",
    ]);
    expect(read(join(repo, "docs", "tasks", "demo", "architecture.md"))).toBe(before);
    expect(report.text).toContain("effort-pass: reconcile-failed (reconcile)");
  });

  test("a blocked reconcile is a stated stop and is not retried", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        reconcile: () => ({
          value: { status: "blocked", fields: { reason: "the architecture has no settled design" } },
        }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("reconcile-failed");
    expect(report.effortPass!.reconcile.attempts).toBe(1);
    expect(report.effortPass!.reason).toContain("no settled design");
    expect(bus.requests.filter((r) => r.agent === "loop-architecture-reconciler")).toHaveLength(1);
  });
});

// ─── Criterion 6: the remaining recorded-artifact and stop paths ─────────────

describe("the pass's remaining recorded shapes and stops", () => {
  test("a whole-body reconcile answer rewrites the whole architecture document", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        reconcile: () =>
          structured({
            sections: [],
            whole_body: "# Architecture\n\n## Layout\n\nThe design changed throughout.\n",
          }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.reconcile.outcome).toBe("reconciled");
    expect(report.effortPass!.reconcile.wholeBody).toBe(true);
    expect(report.effortPass!.reconcile.sections).toEqual([]);
    const architecture = read(join(repo, "docs", "tasks", "demo", "architecture.md"));
    expect(architecture).toContain("The design changed throughout.");
    expect(architecture).not.toContain("Untouched contract.");
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("a coherence delegation failure stops to the operator before the suite gate", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        coherence: () => ({ transport: { status: "failed", error: "refactorer crashed" } }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("coherence-stopped");
    expect(report.effortPass!.coherence.outcome).toBe("failed");
    expect(report.effortPass!.reason).toContain("refactorer crashed");
    expect(report.effortPass!.suite.attempts).toBe(0);
    expect(bus.requests.filter((r) => r.agent === "loop-test-runner")).toHaveLength(0);
  });

  test("a suite gate delegation failure stops to the operator", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () => ({ transport: { status: "failed", error: "test runner crashed" } }),
      }),
    );
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.suite.outcome).toBe("failed");
    expect(report.effortPass!.reason).toContain("test runner crashed");
    expect(report.effortPass!.suite.attempts).toBe(1);
  });

  test("a bug-only effort with no architecture skips the reconcile and records the review", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", subtype: "bug", workflow_state: "done" }],
      architecture: false,
    });
    writeDeviationReport(repo);
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.reconcile.outcome).toBe("skipped");
    expect(report.effortPass!.reconcile.attempts).toBe(0);
    expect(report.effortPass!.steps).toEqual(["advisory-review", "coherence", "suite-gate"]);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(bus.requests[0]!.task).not.toContain("architecture:");
    expect(existsSync(join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"))).toBe(true);
  });

  test("an effort already accepted for archival is left alone by a re-invocation", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    write(
      join(repo, "docs", "tasks", "demo", "review.md"),
      "---\ntype: review\ntitle: Review of demo\ndispositioned: true\nreconcile: \"none: nothing to reconcile\"\naccepted_for_archival: true\n---\n\n## Dispositions\n\n(no findings)\n",
    );
    runGit(repo, ["add", "-A"]);
    runGit(repo, ["commit", "-q", "-m", "fixture: accepted review"]);
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.effortPass).toBeNull();
    expect(bus.requests).toEqual([]);
  });
});
