/**
 * Progress notifications while the effort loop runs: the one-line renderer,
 * the events the chain and the drive emit at their transitions, the command's
 * info-level notify wiring, and the silent run when no progress seam exists.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import {
  runTicketChain as runChain,
  type TicketChainInput,
} from "../src/loop/chain.js";
import {
  createLoopCommandHandler,
  registerLoopCommand,
} from "../src/loop/command.js";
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

// ─── The stubbed delegation bus ──────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer,
): DelegationEventBus {
  const handlers = new Map<string, Set<BusHandler>>();
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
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
      const answer = responder(request);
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
    },
  };
}

const PASSING_COMMAND_RUN = async () => ({
  code: 0,
  output: "",
  durationMs: 0,
});

const CHAIN_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
  check: "npm run check",
};

function chainRepo(): string {
  return makeLoopRepo({
    prefix: "loop-progress-chain",
    packageJson: false,
    commands: CHAIN_COMMANDS,
  }).repo;
}

function ticketChainInput(): TicketChainInput {
  return {
    effort: "demo",
    ticket: "one",
    subtype: "feature",
    size: "m",
    budgetMs: 30 * 60 * 1000,
    brief: {
      ticketBranch: "ticket/one",
      effortBranch: "effort/demo",
      mergeFlag: "--no-ff",
      pushPolicy: "always",
    },
  };
}

/** The happy-path ticket-chain answers, with the land worker merging for real. */
function chainAnswer(repo: string, request: DelegationRequest): FakeAnswer {
  switch (request.agent) {
    case "loop-tdd-worker":
      write(join(repo, "ticket-one.txt"), "one\n");
      runGit(repo, ["add", "ticket-one.txt"]);
      runGit(repo, ["commit", "-q", "-m", "wip: one"]);
      return structured({
        changed_paths: ["ticket-one.txt"],
        test_files: ["tests/one.test.ts"],
        uncertainty_stop: false,
        planning_work: "",
      });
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
      return structured({
        merged: true,
        branch_deleted: true,
        conflict_paths: [],
      });
    default:
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
  }
}

// ─── Chain step events ───────────────────────────────────────────────────────

describe("a ticket chain's step progress", () => {
  test("emits one step event per step position as a happy feature chain lands", async () => {
    const repo = chainRepo();
    const bus = stubBus((request) => chainAnswer(repo, request));
    const events: LoopProgressEvent[] = [];

    const result = await runChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_COMMAND_RUN,
        settingsDeps: isolatedSettings(repo),
        progress: (event) => events.push(event),
      },
      ticketChainInput(),
    );

    expect(result.outcome).toBe("landed");
    expect(events.every((event) => event.kind === "step")).toBe(true);
    expect(
      events.every(
        (event) => event.effort === "demo" && event.ticket === "one",
      ),
    ).toBe(true);
    expect(events.map((event) => event.step)).toEqual([
      "branch",
      "gate",
      "state",
      "tdd",
      "command-gate",
      "verify",
      "deviation",
      "land",
    ]);
  });

  test("emits planning-work when the implementation worker hands back planning work", async () => {
    const repo = chainRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: false,
          planning_work: "the design question is open",
        });
      }
      return chainAnswer(repo, request);
    });
    const events: LoopProgressEvent[] = [];

    const result = await runChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_COMMAND_RUN,
        settingsDeps: isolatedSettings(repo),
        progress: (event) => events.push(event),
      },
      ticketChainInput(),
    );

    expect(result.outcome).toBe("planning-work");
    expect(events.map((event) => event.step)).toEqual([
      "branch",
      "gate",
      "state",
      "planning-work",
    ]);
  });

  test("emits uncertainty when the implementation worker stops on an uncertainty", async () => {
    const repo = chainRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return structured({
          changed_paths: [],
          test_files: [],
          uncertainty_stop: true,
          planning_work: "",
        });
      }
      return chainAnswer(repo, request);
    });
    const events: LoopProgressEvent[] = [];

    const result = await runChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_COMMAND_RUN,
        settingsDeps: isolatedSettings(repo),
        progress: (event) => events.push(event),
      },
      ticketChainInput(),
    );

    expect(result.outcome).toBe("uncertainty");
    expect(events.map((event) => event.step)).toEqual([
      "branch",
      "gate",
      "state",
      "uncertainty",
    ]);
  });

  test("emits diagnostic when the ladder reaches the diagnostic agent", async () => {
    const repo = chainRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the ticket needs a plan",
        });
      }
      return chainAnswer(repo, request);
    });
    const events: LoopProgressEvent[] = [];

    const result = await runChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: PASSING_COMMAND_RUN,
        settingsDeps: isolatedSettings(repo),
        progress: (event) => events.push(event),
      },
      ticketChainInput(),
    );

    expect(result.outcome).toBe("escalated");
    expect(events.map((event) => event.step)).toEqual([
      "branch",
      "gate",
      "state",
      "diagnostic",
    ]);
  });
});

// ─── The drive's progress events ─────────────────────────────────────────────

function driveRepo(): string {
  return makeLoopRepo({
    prefix: "loop-progress-drive",
    commands: CHAIN_COMMANDS,
    tickets: [{ slug: "one", workflow_state: "ready" }],
    origin: true,
  }).repo;
}

/** Every agent one accepted run dispatches, with the land worker merging for real. */
function fullDriveResponder(repo: string) {
  let reconcileAttempts = 0;
  return (request: DelegationRequest): FakeAnswer => {
    switch (request.agent) {
      case "loop-tdd-worker":
        write(join(repo, "ticket-one.txt"), "one\n");
        runGit(repo, ["add", "-A"]);
        runGit(repo, ["commit", "-q", "-m", "wip: one"]);
        return structured({
          changed_paths: ["ticket-one.txt"],
          test_files: ["tests/one.test.ts"],
          uncertainty_stop: false,
          planning_work: "",
        });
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
      case "loop-land-worker":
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
      case "loop-harvest-worker":
        return structured({
          documentation_updates: [],
          ticket_note:
            "The close-out for one landed through the loop's own writers.",
        });
      case "loop-architecture-reconciler": {
        reconcileAttempts += 1;
        return reconcileAttempts === 1
          ? structured({ sections: [] })
          : structured({
              sections: [{ section: "Layout", body: "The reconciled shape." }],
            });
      }
      case "loop-advisory-reviewer":
        return structured({ findings: [] });
      case "loop-coherence-refactorer":
        return structured({ verdict: "refactored" });
      case "loop-test-runner":
        return structured({ verdict: "green" });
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

describe("the drive's progress events", () => {
  test("emits the documented transitions across an accepted run", async () => {
    const repo = driveRepo();
    const bus = stubBus(fullDriveResponder(repo));
    const events: LoopProgressEvent[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: PASSING_COMMAND_RUN,
      progress: (event) => events.push(event),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(events.map((event) => event.kind)).toEqual([
      "effort-start",
      "ticket-start",
      "step",
      "step",
      "step",
      "step",
      "step",
      "step",
      "step",
      "step",
      "ticket-closed",
      "level-reconciled",
      "effort-pass",
      "review",
    ]);
    expect(events.every((event) => event.effort === "demo")).toBe(true);
    expect(events[0]).toEqual({ kind: "effort-start", effort: "demo" });
    expect(events.find((event) => event.kind === "ticket-start")?.ticket).toBe(
      "one",
    );
    expect(events.find((event) => event.kind === "ticket-closed")?.ticket).toBe(
      "one",
    );
    expect(
      events.find((event) => event.kind === "level-reconciled")?.detail,
    ).toContain("level");
    expect(
      events.find((event) => event.kind === "effort-pass")?.detail,
    ).toContain("passed");
    expect(events.find((event) => event.kind === "review")?.detail).toContain(
      "accepted",
    );
    for (const event of events) {
      const line = progressLine(event);
      expect(line.startsWith("effort-loop:")).toBe(true);
      expect(line.split("\n")).toHaveLength(1);
    }
  });
});

// ─── The command's notify wiring ─────────────────────────────────────────────

/** Run git through the session's exec seam, and let every shell command pass. */
function fakeExec(repo: string) {
  return async (command: string, args: string[]) => {
    if (command === "git") {
      try {
        return { code: 0, stdout: runGit(repo, args), stderr: "" };
      } catch (error) {
        return {
          code: 1,
          stdout: "",
          stderr: error instanceof Error ? error.message : String(error),
        };
      }
    }
    return { code: 0, stdout: "", stderr: "" };
  };
}

/** Run a callback with a global settings directory of its own. */
async function withIsolatedAgentDir<T>(fn: () => Promise<T>): Promise<T> {
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = tempDir("loop-progress-agent");
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
}

describe("the command's progress notifications", () => {
  test("wires progress to the session notify at info level, one line each, and sends no progress as a triggered turn", async () => {
    const repo = driveRepo();
    const bus = stubBus(fullDriveResponder(repo));
    interface CommandOptions {
      handler: (args: string, ctx: unknown) => Promise<void>;
    }
    const commands = new Map<string, CommandOptions>();
    const messages: Array<{ message: unknown; options: unknown }> = [];
    registerLoopCommand({
      registerCommand: (name: string, options: CommandOptions) =>
        commands.set(name, options),
      events: bus,
      exec: fakeExec(repo),
      sendMessage: (message: unknown, options?: unknown) =>
        messages.push({ message, options }),
    } as unknown as Parameters<typeof registerLoopCommand>[0]);
    const notifications: Array<{ message: string; level: string | undefined }> =
      [];

    await withIsolatedAgentDir(async () => {
      await commands.get("effort-loop")!.handler("demo", {
        cwd: repo,
        hasUI: true,
        ui: {
          notify: (message: string, level?: string) =>
            notifications.push({ message, level }),
        },
      });
    });

    const progress = notifications.filter(
      (entry) => !entry.message.includes("\n"),
    );
    expect(progress.length).toBeGreaterThanOrEqual(7);
    expect(
      progress.every((entry) => entry.message.startsWith("effort-loop:")),
    ).toBe(true);
    expect(progress.every((entry) => entry.level === "info")).toBe(true);
    const joined = progress.map((entry) => entry.message).join("\n");
    for (const marker of [
      "effort-start",
      "ticket-start",
      "step branch",
      "step land",
      "ticket-closed",
      "level-reconciled",
      "effort-pass",
      "review",
    ]) {
      expect(joined).toContain(marker);
    }
    // The warning seam is never used on an accepted run.
    expect(notifications.some((entry) => entry.level === "warning")).toBe(
      false,
    );
    // The only triggered-turn message is the hand-back summary, never a progress line.
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    const sent = (messages[0]!.message as { content: string }).content;
    expect(sent).not.toContain("ticket-start");
    expect(sent).not.toContain("step branch");
  });

  test("a stopping run notifies progress at info level and keeps the warning for the stop report", async () => {
    const repo = driveRepo();
    const bus = stubBus((request) => {
      if (request.agent === "loop-tdd-worker") {
        return { transport: { status: "failed", error: "worker crashed" } };
      }
      if (request.agent === "loop-diagnostic") {
        return structured({
          outcome: "escalate",
          proposal: "the ticket needs a plan",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    });
    interface CommandOptions {
      handler: (args: string, ctx: unknown) => Promise<void>;
    }
    const commands = new Map<string, CommandOptions>();
    const messages: Array<{ message: unknown; options: unknown }> = [];
    registerLoopCommand({
      registerCommand: (name: string, options: CommandOptions) =>
        commands.set(name, options),
      events: bus,
      exec: fakeExec(repo),
      sendMessage: (message: unknown, options?: unknown) =>
        messages.push({ message, options }),
    } as unknown as Parameters<typeof registerLoopCommand>[0]);
    const notifications: Array<{ message: string; level: string | undefined }> =
      [];

    await withIsolatedAgentDir(async () => {
      await commands.get("effort-loop")!.handler("demo", {
        cwd: repo,
        hasUI: true,
        ui: {
          notify: (message: string, level?: string) =>
            notifications.push({ message, level }),
        },
      });
    });

    const progress = notifications.filter(
      (entry) => !entry.message.includes("\n"),
    );
    expect(progress.length).toBeGreaterThan(0);
    expect(
      progress.every((entry) => entry.message.startsWith("effort-loop:")),
    ).toBe(true);
    expect(progress.every((entry) => entry.level === "info")).toBe(true);
    // The stop report is still a warning; no progress line is.
    const warnings = notifications.filter((entry) => entry.level === "warning");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toContain("escalated");
    expect(progress.some((entry) => entry.message.includes("escalated"))).toBe(
      false,
    );
    // No progress line was sent as a triggered-turn message.
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
  });
});

// ─── The absent seam ─────────────────────────────────────────────────────────

describe("a run with no progress seam", () => {
  test("emits nothing and behaves as before", async () => {
    const repo = driveRepo();
    const bus = stubBus(fullDriveResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: PASSING_COMMAND_RUN,
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
  });

  test("a session without a notify seam runs the chain with no notifications", async () => {
    const repo = driveRepo();
    const bus = stubBus(fullDriveResponder(repo));
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: PASSING_COMMAND_RUN,
      hasUI: false,
    });

    const report = await handler("demo", { cwd: repo });

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
  });
});
