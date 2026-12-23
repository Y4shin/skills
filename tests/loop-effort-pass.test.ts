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

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { createLoopCommandHandler } from "../src/loop/command.js";
import { appendDeviationRow } from "../src/loop/deviations.js";
import { suiteFailureVerdict } from "../src/loop/effort-pass.js";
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

/** A scratch git repository holding one schema-5 effort with its ticket done. */
function makeRepo(options: LoopRepoOptions = {}): string {
  return makeLoopRepo({
    prefix: "loop-effort-pass",
    commands: {
      typecheck: null,
      lint: null,
      test: null,
      format: null,
      check: "npm run check",
    },
    ...options,
    tickets: options.tickets ?? [{ slug: "one", workflow_state: "done" }],
  }).repo;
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

function writeDeviationReport(
  repo: string,
  slug = "one",
  body = DEVIATION_REPORT,
): void {
  write(
    join(
      repo,
      "docs",
      "tasks",
      "demo",
      "tickets",
      slug,
      "deviation-reports",
      `${slug}.md`,
    ),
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
              {
                finding: "Two tickets carry a duplicated helper",
                severity: "minor",
                evidence: "src/a.ts:3",
              },
            ],
          })
        );
      case "loop-architecture-reconciler":
        return (
          answers.reconcile?.(attempt) ??
          structured({
            sections: [{ section: "Layout", body: "The reconciled shape." }],
          })
        );
      case "loop-coherence-refactorer":
        return (
          answers.coherence?.(attempt, request) ??
          structured({ verdict: "refactored" })
        );
      case "loop-test-runner":
        return (
          answers.suite?.(attempt, request) ?? structured({ verdict: "green" })
        );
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
    const advisoryPath = join(
      repo,
      "docs",
      "tasks",
      "demo",
      "end-of-effort-review.md",
    );
    expect(existsSync(advisoryPath)).toBe(true);
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(
      false,
    );
    const advisory = read(advisoryPath);
    expect(advisory).toContain("pass: end-of-effort");
    expect(advisory).toContain("Two tickets carry a duplicated helper");
    expect(advisory).toContain("severity: minor");

    // The reconciled sections were written through the architecture writer.
    const architecture = read(
      join(repo, "docs", "tasks", "demo", "architecture.md"),
    );
    expect(architecture).toContain("The reconciled shape.");
    expect(architecture).not.toContain("The first shape.");
    expect(architecture).toContain("## Contracts\n\nUntouched contract.");

    // The pass leaves the tree clean: its artifact writes were committed.
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");

    // The requests carry identity and pointers only.
    const advisoryRequest = bus.requests[0]!;
    expect(advisoryRequest.task).toContain("phase: finalize-effort");
    expect(advisoryRequest.task).toContain("effort: demo");
    expect(advisoryRequest.task).toContain(
      "architecture: docs/tasks/demo/architecture.md",
    );
    expect(advisoryRequest.task).toContain("base: main");
    expect(advisoryRequest.task).toContain("map: docs/tasks/demo/map.md");
    expect(advisoryRequest.task).toContain("spec: docs/tasks/demo/spec.md");
    const coherenceRequest = bus.requests[2]!;
    expect(coherenceRequest.task).toContain("private copy of the helper");
    expect(coherenceRequest.task).toContain(
      "Two tickets carry a duplicated helper",
    );
    const suiteRequest = bus.requests[3]!;
    expect(suiteRequest.task).toContain("testing_guide: docs/testing.md");
  });

  test("writes specification sections through the specification writer beside the architecture and commits them together", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const specPath = join(repo, "docs", "tasks", "demo", "spec.md");
    write(
      specPath,
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n\n# Specification\n\n## Implementation Decisions\n\n- Old decision.\n\n## Testing Decisions\n\n- Untouched testing decision.\n",
    );
    runGit(repo, ["add", "docs/tasks/demo/spec.md"]);
    runGit(repo, ["commit", "-q", "-m", "seed the spec body"]);
    const bus = stubBus(
      passResponder({
        reconcile: () =>
          structured({
            sections: [{ section: "Layout", body: "The reconciled shape." }],
            spec_sections: [
              {
                section: "Implementation Decisions",
                body: "- The reconciled decision.",
              },
            ],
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
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.reconcile.sections).toEqual(["Layout"]);
    expect(report.effortPass!.reconcile.specSections).toEqual([
      "Implementation Decisions",
    ]);
    const spec = read(specPath);
    expect(spec).toContain(
      "## Implementation Decisions\n\n- The reconciled decision.",
    );
    expect(spec).not.toContain("Old decision.");
    expect(spec).toContain(
      "## Testing Decisions\n\n- Untouched testing decision.",
    );
    const reconcile = bus.requests.find(
      (request) => request.agent === "loop-architecture-reconciler",
    );
    expect(reconcile!.task).toContain("spec: docs/tasks/demo/spec.md");
    // Architecture and specification corrections landed in one commit and the
    // tree is left clean.
    expect(runGit(repo, ["log", "-1", "--format=%s"]).trim()).toBe(
      "docs(architecture): reconcile demo at the end of the effort",
    );
    const files = runGit(repo, ["show", "--name-only", "--format=", "HEAD"])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .sort();
    expect(files).toEqual([
      "docs/tasks/demo/architecture.md",
      "docs/tasks/demo/spec.md",
    ]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("reconciles an effort with an architecture and no specification, naming no spec pointer and committing the architecture alone", async () => {
    const repo = makeRepo({ spec: false });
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
    expect(report.effortPass!.reconcile.outcome).toBe("reconciled");
    expect(report.effortPass!.reconcile.sections).toEqual(["Layout"]);
    const reconcile = bus.requests.find(
      (request) => request.agent === "loop-architecture-reconciler",
    );
    expect(reconcile!.task).not.toContain("spec:");
    const files = runGit(repo, ["show", "--name-only", "--format=", "HEAD"])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(files).toEqual(["docs/tasks/demo/architecture.md"]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("the advisory reviewer and the reconciler receive the recorded deviation brief", async () => {
    const repo = makeRepo();
    const reportPath = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: reportPath,
        categories: ["scope"],
        divergences: ["added an unplanned helper"],
        out_of_scope: true,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    const line = `deviations: ticket one: recorded; categories: scope; report: ${reportPath}`;
    const advisory = bus.requests.find(
      (request) => request.agent === "loop-advisory-reviewer",
    );
    const reconcile = bus.requests.find(
      (request) => request.agent === "loop-architecture-reconciler",
    );
    expect(advisory!.task).toContain(line);
    expect(reconcile!.task).toContain(line);
  });

  test("runs after the loop finishes the last open ticket and the review loop accepts the effort", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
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
      if (request.agent === "loop-slice-verifier")
        return structured({ verdict: "pass", findings: [] });
      if (request.agent === "loop-deviation-reporter") {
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
      }
      if (request.agent === "loop-land-worker") {
        runGit(repo, ["checkout", "-q", "effort/demo"]);
        runGit(repo, [
          "merge",
          "--no-ff",
          "ticket/one",
          "-m",
          "ticket(one): landed",
        ]);
        runGit(repo, ["branch", "-d", "ticket/one"]);
        return structured({
          merged: true,
          branch_deleted: true,
          conflict_paths: [],
        });
      }
      if (request.agent === "loop-harvest-worker") {
        return structured({
          documentation_updates: [],
          ticket_note:
            "The close-out for one landed through the loop's own writers.",
        });
      }
      if (request.agent === "loop-effort-reviewer") {
        return structured({
          findings: [],
          effort_claim: {
            verdict: "holds",
            evidence: "The map and the code agree.",
          },
        });
      }
      if (request.agent === "loop-triage") {
        return structured({ ticket_proposals: [], dispositions: [] });
      }
      return passResponder({
        reconcile: (attempt) =>
          attempt === 1
            ? structured({ sections: [] })
            : structured({
                sections: [
                  { section: "Layout", body: "The reconciled shape." },
                ],
              }),
      })(request);
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({
        code: 0,
        output: "short gate output",
        durationMs: 0,
      }),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.worked).toEqual(["one"]);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.effortPass).not.toBeNull();
    expect(report.effortPass!.outcome).toBe("passed");
    expect(report.reviewLoops.map((loop) => loop.outcome)).toEqual([
      "accepted",
    ]);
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
    // Both effort reviewers get the last ticket chain's gate brief in their task layer.
    const advisory = bus.requests.find(
      (r) => r.agent === "loop-advisory-reviewer",
    )!;
    const effortReview = bus.requests.find(
      (r) => r.agent === "loop-effort-reviewer",
    )!;
    expect(advisory.task).toContain("commands ran: check ok");
    expect(advisory.task).toContain("check: ok; output: short gate output");
    expect(effortReview.task).toContain("commands ran: check ok");
    expect(effortReview.task).toContain("check: ok; output: short gate output");
    expect(
      existsSync(
        join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"),
      ),
    ).toBe(true);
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
    const advisory = read(
      join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"),
    );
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
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(
      false,
    );
    expect(report.effortPass!.reviewOk).toBe(true);
    expect(report.effortPass!.reviewPath).toBe(
      "docs/tasks/demo/end-of-effort-review.md",
    );
  });

  test("a failed advisory review does not gate the pass: the remaining steps still run", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        advisory: () => ({
          transport: { status: "failed", error: "reviewer crashed" },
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
    expect(report.effortPass!.ok).toBe(true);
    expect(report.effortPass!.outcome).toBe("passed");
    expect(report.effortPass!.reviewOk).toBe(false);
    expect(report.effortPass!.reviewReason).toContain("reviewer crashed");
    expect(report.effortPass!.reviewPath).toBeNull();
    expect(
      existsSync(
        join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"),
      ),
    ).toBe(false);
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
    expect(report.effortPass!.coherence.inconsistencies).toContain(
      "tests/a.test.ts",
    );
    // The reviews were not re-dispatched: counts stay at one each.
    expect(
      bus.requests.filter((r) => r.agent === "loop-advisory-reviewer"),
    ).toHaveLength(1);
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(1);
  });

  test("a second red suite goes to the operator", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () =>
          structured({ verdict: "red", failing_tests: ["tests/a.test.ts"] }),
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
    expect(
      bus.requests.filter((r) => r.agent === "loop-test-runner"),
    ).toHaveLength(2);
    expect(
      bus.requests.filter((r) => r.agent === "loop-coherence-refactorer"),
    ).toHaveLength(2);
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
      passResponder({
        suite: () => structured({ verdict: "red", failing_tests: failing }),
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
    expect(report.effortPass!.reason).toContain("large");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(report.effortPass!.coherence.attempts).toBe(1);
    expect(
      bus.requests.filter((r) => r.agent === "loop-test-runner"),
    ).toHaveLength(1);
    expect(
      bus.requests.filter((r) => r.agent === "loop-coherence-refactorer"),
    ).toHaveLength(1);
  });

  test("an ambiguous suite failure goes to the operator without a relaunch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () =>
          structured({ verdict: "red", failing_tests: ["npm test exited 1"] }),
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
    expect(
      bus.requests.filter((r) => r.agent === "loop-test-runner"),
    ).toHaveLength(1);
  });

  test("an API-surface suite failure goes to the operator without a relaunch", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () =>
          structured({
            verdict: "red",
            failing_tests: ["src/loop/steps.ts(3,5): error TS2322"],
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
    expect(report.effortPass!.outcome).toBe("suite-stopped");
    expect(report.effortPass!.reason).toContain("API-surface");
    expect(report.effortPass!.suite.attempts).toBe(1);
    expect(
      bus.requests.filter((r) => r.agent === "loop-test-runner"),
    ).toHaveLength(1);
  });

  test("the failure classifier separates relaunchable failures from operator stops", () => {
    expect(suiteFailureVerdict(["tests/a.test.ts"]).relaunch).toBe(true);
    expect(
      suiteFailureVerdict(["tests/a.test.ts > suite > case"]).relaunch,
    ).toBe(true);
    expect(suiteFailureVerdict([])).toMatchObject({ relaunch: false });
    expect(suiteFailureVerdict([]).reason).toContain("ambiguous");
    expect(suiteFailureVerdict(["npm test exited 1"]).relaunch).toBe(false);
    expect(
      suiteFailureVerdict([
        "tests/a.test.ts",
        "tests/b.test.ts",
        "tests/c.test.ts",
        "tests/d.test.ts",
        "tests/e.test.ts",
        "tests/f.test.ts",
      ]).relaunch,
    ).toBe(false);
    expect(suiteFailureVerdict(["src/a.ts(1,1): error TS2322"]).relaunch).toBe(
      false,
    );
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
          structured({
            verdict: "scope-stop",
            reason: "the fix would change the public API",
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
    expect(report.effortPass!.ok).toBe(false);
    expect(report.effortPass!.outcome).toBe("coherence-stopped");
    expect(report.effortPass!.step).toBe("coherence");
    expect(report.effortPass!.reason).toContain(
      "the fix would change the public API",
    );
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
        suite: () =>
          structured({ verdict: "red", failing_tests: ["tests/a.test.ts"] }),
        coherence: (attempt) =>
          attempt === 1
            ? structured({ verdict: "refactored" })
            : structured({
                verdict: "scope-stop",
                reason: "the fix crosses the API surface",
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
            : structured({
                sections: [
                  { section: "Layout", body: "Corrected on the retry." },
                ],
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
    const architecture = read(
      join(repo, "docs", "tasks", "demo", "architecture.md"),
    );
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
        reconcile: () => ({
          transport: { status: "failed", error: "reconciler crashed" },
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
    expect(read(join(repo, "docs", "tasks", "demo", "architecture.md"))).toBe(
      before,
    );
    expect(report.text).toContain("effort-pass: reconcile-failed (reconcile)");
  });

  test("a blocked reconcile is a stated stop and is not retried", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        reconcile: () => ({
          value: {
            status: "blocked",
            fields: { reason: "the architecture has no settled design" },
          },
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
    expect(
      bus.requests.filter((r) => r.agent === "loop-architecture-reconciler"),
    ).toHaveLength(1);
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
            whole_body:
              "# Architecture\n\n## Layout\n\nThe design changed throughout.\n",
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
    const architecture = read(
      join(repo, "docs", "tasks", "demo", "architecture.md"),
    );
    expect(architecture).toContain("The design changed throughout.");
    expect(architecture).not.toContain("Untouched contract.");
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("a coherence delegation failure stops to the operator before the suite gate", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        coherence: () => ({
          transport: { status: "failed", error: "refactorer crashed" },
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
    expect(report.effortPass!.outcome).toBe("coherence-stopped");
    expect(report.effortPass!.coherence.outcome).toBe("failed");
    expect(report.effortPass!.reason).toContain("refactorer crashed");
    expect(report.effortPass!.suite.attempts).toBe(0);
    expect(
      bus.requests.filter((r) => r.agent === "loop-test-runner"),
    ).toHaveLength(0);
  });

  test("a suite gate delegation failure stops to the operator", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const bus = stubBus(
      passResponder({
        suite: () => ({
          transport: { status: "failed", error: "test runner crashed" },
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
    expect(report.effortPass!.steps).toEqual([
      "advisory-review",
      "coherence",
      "suite-gate",
    ]);
    expect(bus.requests.map((r) => r.agent)).toEqual([
      "loop-advisory-reviewer",
      "loop-coherence-refactorer",
      "loop-test-runner",
    ]);
    expect(bus.requests[0]!.task).not.toContain("architecture:");
    expect(
      existsSync(
        join(repo, "docs", "tasks", "demo", "end-of-effort-review.md"),
      ),
    ).toBe(true);
  });

  test("an effort already accepted for archival is left alone by a re-invocation", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    write(
      join(repo, "docs", "tasks", "demo", "review.md"),
      '---\ntype: review\ntitle: Review of demo\ndispositioned: true\nreconcile: "none: nothing to reconcile"\naccepted_for_archival: true\n---\n\n## Dispositions\n\n(no findings)\n',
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

// ─── The per-role model map reaches the pass's dispatches ────────────────────

describe("the per-role model map in the end-of-effort pass", () => {
  test("a configured role's model reaches the pass's dispatch requests, and an unconfigured role carries none", async () => {
    const repo = makeRepo();
    writeDeviationReport(repo);
    const settingsDir = tempDir("loop-effort-pass-settings");
    const globalSettingsPath = join(settingsDir, "settings.json");
    writeFileSync(
      globalSettingsPath,
      JSON.stringify({
        taskWorkflow: {
          models: {
            "loop-advisory-reviewer": "requesty/opus@eu",
            "loop-test-runner": "requesty/haiku@eu",
          },
        },
      }),
      "utf-8",
    );
    const bus = stubBus(passResponder());
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: { globalSettingsPath },
      events: bus,
      git: gitRunner(repo),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.effortPass!.ok).toBe(true);
    const byAgent = new Map(
      bus.requests.map((request) => [request.agent, request]),
    );
    expect(byAgent.get("loop-advisory-reviewer")?.model).toBe(
      "requesty/opus@eu",
    );
    expect(byAgent.get("loop-test-runner")?.model).toBe("requesty/haiku@eu");
    expect("model" in byAgent.get("loop-architecture-reconciler")!).toBe(false);
  });
});
