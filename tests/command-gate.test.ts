/**
 * The mechanical command gate: the repository's `taskWorkflow.commands` config,
 * the gate step in the ticket chain, the output shaping, the warnings and
 * diagnostics, the absent-config stop, and the close-out CI gate reading the
 * same config.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { runTicketChain, ticketBudgetMs } from "../src/loop/chain.js";
import { closeOutTicket } from "../src/loop/closeout.js";
import {
  CONVENTIONAL_COMMANDS,
  gateOutputFilePath,
  readCommandConfig,
  runCommandGate,
  type CommandRun,
} from "../src/loop/command-gate.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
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

const SILENT_COMMANDS = {
  typecheck: null,
  lint: null,
  test: null,
  format: null,
} as const;

function makeRepo(
  options: { commands?: Record<string, unknown>; origin?: boolean } = {},
): {
  repo: string;
  origin: string | null;
} {
  return makeLoopRepo({
    prefix: "command-gate",
    packageJson: false,
    commands: options.commands ?? {
      ...SILENT_COMMANDS,
      check: "npm run check",
    },
    ...(options.origin === true ? { origin: true } : {}),
  });
}

// ─── The stubbed delegation bus ──────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  timeoutMs: number;
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer,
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
      const answer = responder(request);
      const response =
        "transport" in answer
          ? {
              requestId: request.requestId,
              ownerRunId: request.ownerRunId,
              nodeId: request.nodeId,
              ...answer.transport,
            }
          : {
              requestId: request.requestId,
              ownerRunId: request.ownerRunId,
              nodeId: request.nodeId,
              status: "completed",
              result: { kind: "structured", value: answer.value },
            };
      queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
    },
  };
}

interface StepOptions {
  /** Record each dispatch and command in one timeline when provided. */
  timeline?: string[];
}

function happyResponder(repo: string, options: StepOptions = {}) {
  let tddCount = 0;
  return (request: DelegationRequest): FakeAnswer => {
    options.timeline?.push(`dispatch:${request.agent}`);
    switch (request.agent) {
      case "loop-tdd-worker": {
        tddCount += 1;
        const file = `ticket-one-${tddCount}.txt`;
        write(join(repo, file), `${tddCount}\n`);
        runGit(repo, ["add", file]);
        runGit(repo, ["commit", "-q", "-m", `wip: ${file}`]);
        return structured({
          changed_paths: [file],
          test_files: [`tests/one-${tddCount}.test.ts`],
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
      case "loop-repairer":
        return structured({
          outcome: "repaired",
          changed_paths: [],
          reason: "re-ran the failing check",
          contract_change: "",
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
  };
}

interface RunCall {
  command: string;
  timeoutMs: number;
}

function scriptedRun(
  answer: (
    command: string,
    index: number,
  ) => { code: number; output?: string; durationMs?: number },
  timeline?: string[],
): { run: CommandRun; calls: RunCall[] } {
  const calls: RunCall[] = [];
  const run: CommandRun = async (command, timeoutMs) => {
    const index = calls.length;
    calls.push({ command, timeoutMs });
    timeline?.push(`command:${command}`);
    const result = answer(command, index);
    return {
      code: result.code,
      output: result.output ?? "",
      durationMs: result.durationMs ?? 0,
    };
  };
  return { run, calls };
}

const BRIEF = {
  ticketBranch: "ticket/one",
  effortBranch: "effort/demo",
  mergeFlag: "--no-ff",
  pushPolicy: "always",
};

function chainInput(budgetMs = ticketBudgetMs("m")) {
  return {
    effort: "demo",
    ticket: "one",
    subtype: "feature" as const,
    size: "m",
    brief: BRIEF,
    budgetMs,
  };
}

// ─── Criterion 1: declared commands run in key order between tdd and verify ──

describe("the gate step's place in the chain", () => {
  test("declared commands run in file key order between the tdd step and the verify dispatch", async () => {
    const { repo } = makeRepo({
      commands: {
        typecheck: "tsc --noEmit",
        lint: "eslint .",
        test: "npm test",
        format: null,
      },
    });
    const timeline: string[] = [];
    const bus = stubBus(happyResponder(repo, { timeline }));
    const { run, calls } = scriptedRun(() => ({ code: 0 }), timeline);

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(calls.map((call) => call.command)).toEqual([
      "tsc --noEmit",
      "eslint .",
      "npm test",
    ]);
    expect(timeline).toEqual([
      "dispatch:loop-tdd-worker",
      "command:tsc --noEmit",
      "command:eslint .",
      "command:npm test",
      "dispatch:loop-slice-verifier",
      "dispatch:loop-deviation-reporter",
      "dispatch:loop-land-worker",
    ]);
    expect(result.gate?.commands.map((command) => command.name)).toEqual([
      "typecheck",
      "lint",
      "test",
    ]);
    expect(result.gate?.line).toContain("typecheck ok");
  });

  test("an entry object carries its optional timeout through to the runner", async () => {
    const { repo } = makeRepo({
      commands: {
        ...SILENT_COMMANDS,
        check: { command: "npm run check", timeout: 120 },
      },
    });
    const bus = stubBus(happyResponder(repo));
    const { run, calls } = scriptedRun(() => ({ code: 0 }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(calls).toEqual([{ command: "npm run check", timeoutMs: 120_000 }]);
  });
});

// ─── The command config reader ───────────────────────────────────────────────

describe("the command config reader", () => {
  test("reads entries in file key order, parses a timeout object, and keeps null as a silencing entry", () => {
    const { repo } = makeRepo({
      commands: {
        zeta: "echo z",
        format: null,
        verify: { command: "npm run verify", timeout: 30 },
      },
    });
    const config = readCommandConfig(repo, isolatedSettings(repo));
    expect(config.entries).toEqual([
      { name: "zeta", line: "echo z" },
      { name: "verify", line: "npm run verify", timeoutMs: 30_000 },
    ]);
    expect(config.diagnostics).toEqual([]);
  });

  test("an integer-like command name is diagnosed, naming the key", () => {
    const { repo } = makeRepo({
      commands: {
        ...SILENT_COMMANDS,
        "10": "echo ten",
        check: "npm run check",
      },
    });
    const config = readCommandConfig(repo, isolatedSettings(repo));
    expect(config.diagnostics).toHaveLength(1);
    expect(config.diagnostics[0]).toContain("taskWorkflow.commands.10");
    expect(config.diagnostics[0]).toContain("integer-like");
  });
});

// ─── Criterion 2: a failing command goes to the bounded repairer ─────────────

describe("a failing gate command is repaired mechanically", () => {
  test("skips verify, dispatches the repairer with the failure, then verifies after the gate passes", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const timeline: string[] = [];
    const bus = stubBus(happyResponder(repo, { timeline }));
    const { run, calls } = scriptedRun(
      (_command, index) =>
        index === 0
          ? { code: 1, output: "boom: the check failed", durationMs: 10 }
          : { code: 0, durationMs: 10 },
      timeline,
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(result.outcome).toBe("landed");
    expect(calls).toHaveLength(2);
    // The repairer dispatch carries the failing command's output; the
    // implementation worker runs once and the gate runs again after repair.
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(1);
    const repair = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    );
    expect(repair).toBeDefined();
    expect(repair!.task).toContain("boom: the check failed");
    // Verify never ran between the failing gate and the repair.
    const agents = timeline.filter((entry) => entry.startsWith("dispatch:"));
    expect(agents).toEqual([
      "dispatch:loop-tdd-worker",
      "dispatch:loop-repairer",
      "dispatch:loop-slice-verifier",
      "dispatch:loop-deviation-reporter",
      "dispatch:loop-land-worker",
    ]);
  });

  test("each implementation dispatch receives the remaining wall-clock budget", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    let verifyCalls = 0;
    const respond = happyResponder(repo);
    const bus = stubBus((request) => {
      if (request.agent === "loop-slice-verifier") {
        verifyCalls += 1;
        if (verifyCalls === 1) {
          return structured({
            verdict: "refuse",
            findings: ["tests/one.test.ts failed"],
          });
        }
      }
      return respond(request);
    });
    const { run } = scriptedRun(() => ({ code: 0, durationMs: 100 }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(100_000),
    );

    expect(result.ok).toBe(true);
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    expect(tdd).toHaveLength(2);
    // The budget pointer in the brief matches the dispatch timeout, and the
    // budget handed to each later dispatch is smaller than the one before it.
    for (const request of tdd) {
      expect(request.task).toContain(`budget: ${request.timeoutMs}`);
    }
    expect(tdd[1]!.timeoutMs).toBeLessThan(tdd[0]!.timeoutMs);
  });
});

// ─── Criterion 3: repeated gate failures consume the allowance and climb ────

describe("a failing gate uses the rung's recovery allowance and then climbs", () => {
  test("repeated failures inside the remaining budget consume the allowance and climb", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const bus = stubBus(happyResponder(repo));
    const { run, calls } = scriptedRun((_command, index) => ({
      code: 1,
      output: `failure ${index}`,
      durationMs: 50,
    }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(100_000),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // Two rungs, each with two repairs before the third failing gate climbs.
    expect(calls).toHaveLength(6);
    expect(
      bus.requests.filter((request) => request.agent === "loop-tdd-worker"),
    ).toHaveLength(2);
    expect(
      bus.requests.filter((request) => request.agent === "loop-repairer"),
    ).toHaveLength(4);
  });

  test("a spent budget climbs the ladder and skips verify", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const bus = stubBus(happyResponder(repo));
    const { run, calls } = scriptedRun(() => ({
      code: 1,
      output: "still red",
      durationMs: 10_000,
    }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(10_000),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("escalated");
    // The spent budget climbs rung 1 to rung 2 and then dispatches the diagnostic agent.
    expect(result.step).toBe("diagnostic");
    expect(calls).toHaveLength(3);
    expect(bus.requests.map((request) => request.agent)).toEqual([
      "loop-tdd-worker",
      "loop-tdd-worker",
      "loop-repairer",
      "loop-diagnostic",
    ]);
    expect(result.gate?.commands[0]?.ok).toBe(false);
    expect(result.reason).not.toBe("");
  });
});

// ─── Criterion 4: short output inline, long output as head plus a file path ──

describe("gate output shaping", () => {
  test("a short output is carried inline with no written file", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun((_command, index) =>
      index === 0
        ? { code: 1, output: "short failure text", durationMs: 1 }
        : { code: 0, durationMs: 1 },
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    const repair = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    );
    expect(repair!.task).toContain("short failure text");
    expect(repair!.task).not.toContain("full output:");
  });

  test("a long output gives the first lines plus the path of the file the gate wrote", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const longOutput = [
      "FIRST LINE MARKER",
      ...Array.from(
        { length: 60 },
        (_, index) => `filler line ${index} ${"x".repeat(30)}`,
      ),
      "TAIL LINE MARKER",
    ].join("\n");
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun((_command, index) =>
      index === 0
        ? { code: 1, output: longOutput, durationMs: 1 }
        : { code: 0, durationMs: 1 },
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    const repair = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    );
    const brief = repair!.task;
    const file = gateOutputFilePath("demo", "one", "check");
    expect(existsSync(file)).toBe(true);
    expect(brief).toContain("FIRST LINE MARKER");
    expect(brief).toContain(file);
    expect(brief).not.toContain("TAIL LINE MARKER");
    expect(readFileSync(file, "utf-8")).toBe(longOutput);
    rmSync(file, { force: true });
  });

  test("the gate record carries the shaped output and the written file path", async () => {
    const longOutput = Array.from(
      { length: 80 },
      (_, index) => `line ${index} ${"y".repeat(40)}`,
    ).join("\n");
    const config = {
      entries: [{ name: "check", line: "npm run check" }],
      warnings: [],
      diagnostics: [],
    };
    const { run } = scriptedRun(() => ({
      code: 1,
      output: longOutput,
      durationMs: 5,
    }));
    const gate = await runCommandGate({
      effort: "demo",
      ticket: "one",
      config,
      run,
      remainingMs: 60_000,
    });
    expect(gate.ok).toBe(false);
    const record = gate.record.commands[0]!;
    expect(record.name).toBe("check");
    expect(record.exitCode).toBe(1);
    expect(record.output).toContain("line 0");
    expect(record.output).not.toContain("line 79");
    expect(record.outputFile).toBe(gateOutputFilePath("demo", "one", "check"));
    expect(readFileSync(record.outputFile!, "utf-8")).toBe(longOutput);
    expect(gate.record.line).toContain("check failed (exit 1)");
    expect(gate.remainingMs).toBe(59_995);
    rmSync(record.outputFile!, { force: true });
  });

  function blockGateTempDir<T>(body: () => Promise<T>): Promise<T> {
    const scratch = tempDir("command-gate-unwritable");
    // A regular file where the gate's temp root directory needs to be makes the
    // gate's mkdir/write target impossible to create.
    writeFileSync(
      join(scratch, "task-workflow-gate"),
      "not a directory\n",
      "utf-8",
    );
    // `os.tmpdir()` reads TMPDIR on POSIX and TEMP/TMP on Windows, so all three
    // move to the blocked scratch directory.
    const names = ["TMPDIR", "TMP", "TEMP"] as const;
    const previous = names.map((name) => [name, process.env[name]] as const);
    for (const name of names) process.env[name] = scratch;
    return body().finally(() => {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });
  }

  const LONG_OUTPUT = Array.from(
    { length: 80 },
    (_, index) => `line ${index} ${"z".repeat(40)}`,
  ).join("\n");
  const gateConfig = {
    entries: [{ name: "check", line: "npm run check" }],
    warnings: [],
    diagnostics: [],
  };

  test("a long output whose file cannot be created still resolves with the head lines and no outputFile", async () => {
    const { run } = scriptedRun(() => ({
      code: 1,
      output: LONG_OUTPUT,
      durationMs: 5,
    }));

    const gate = await blockGateTempDir(() =>
      runCommandGate({
        effort: "demo",
        ticket: "one",
        config: gateConfig,
        run,
        remainingMs: 60_000,
      }),
    );

    expect(gate.ok).toBe(false);
    const record = gate.record.commands[0]!;
    expect(record.name).toBe("check");
    expect(record.ok).toBe(false);
    expect(record.exitCode).toBe(1);
    expect(record.output).toContain("line 0");
    expect(record.output).not.toContain("line 79");
    expect(record.outputFile).toBeUndefined();
    expect(gate.record.line).toContain("check failed (exit 1)");
  });

  test("a passing command with long unwritable output still resolves ok with the head lines", async () => {
    const { run } = scriptedRun(() => ({
      code: 0,
      output: LONG_OUTPUT,
      durationMs: 5,
    }));

    const gate = await blockGateTempDir(() =>
      runCommandGate({
        effort: "demo",
        ticket: "one",
        config: gateConfig,
        run,
        remainingMs: 60_000,
      }),
    );

    expect(gate.ok).toBe(true);
    const record = gate.record.commands[0]!;
    expect(record.ok).toBe(true);
    expect(record.exitCode).toBe(0);
    expect(record.output).toContain("line 0");
    expect(record.output).not.toContain("line 79");
    expect(record.outputFile).toBeUndefined();
    expect(gate.record.line).toContain("check ok");
  });

  test("a budget spent mid-list names the spent budget on the gate line", async () => {
    const config = {
      entries: [
        { name: "typecheck", line: "tsc --noEmit" },
        { name: "check", line: "npm run check" },
      ],
      warnings: [],
      diagnostics: [],
    };
    const { run, calls } = scriptedRun(() => ({
      code: 0,
      output: "clean",
      durationMs: 10,
    }));
    const gate = await runCommandGate({
      effort: "demo",
      ticket: "one",
      config,
      run,
      remainingMs: 10,
    });
    expect(gate.ok).toBe(false);
    expect(gate.remainingMs).toBe(0);
    expect(calls).toHaveLength(1);
    expect(gate.record.commands).toHaveLength(1);
    expect(gate.record.line).toContain("typecheck ok");
    expect(gate.record.line).toContain(
      "the remaining budget was spent before the remaining commands ran",
    );
  });
});

// ─── Criterion 9: the gate record reaches every post-gate reviewing brief ─────

describe("the gate record reaches the post-gate reviewing agents", () => {
  test("the verifier, deviation reporter and land worker each carry the gate line and every command's detail", async () => {
    const { repo } = makeRepo({
      commands: {
        ...SILENT_COMMANDS,
        typecheck: "tsc --noEmit",
        check: "npm run check",
      },
    });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun((command) =>
      command === "tsc --noEmit"
        ? { code: 0, output: "types clean", durationMs: 1 }
        : { code: 0, output: "check clean", durationMs: 1 },
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    const gateLine = result.gate!.line;
    expect(gateLine).toBe("commands ran: typecheck ok, check ok");
    for (const agent of [
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]) {
      const request = bus.requests.find((entry) => entry.agent === agent);
      expect(request, agent).toBeDefined();
      expect(request!.task, agent).toContain(gateLine);
      expect(request!.task, agent).toContain(
        "typecheck: ok; output: types clean",
      );
      expect(request!.task, agent).toContain("check: ok; output: check clean");
    }
  });

  test("the post-gate briefs advertise that the commands already ran and name each status", async () => {
    const { repo } = makeRepo({
      commands: {
        ...SILENT_COMMANDS,
        typecheck: "tsc --noEmit",
        check: "npm run check",
      },
    });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun(() => ({ code: 0, durationMs: 1 }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    const advertised = "commands ran: typecheck ok, check ok";
    for (const agent of [
      "loop-slice-verifier",
      "loop-deviation-reporter",
      "loop-land-worker",
    ]) {
      const request = bus.requests.find((entry) => entry.agent === agent);
      expect(request, agent).toBeDefined();
      const taskLayer = request!.task.slice(
        request!.task.lastIndexOf("\n\n") + 2,
      );
      const gateLine = taskLayer
        .split("\n")
        .find((line) => line.startsWith("gate: "));
      expect(gateLine, agent).toBeDefined();
      expect(gateLine!, agent).toContain(advertised);
      expect(gateLine!, agent).toContain("typecheck: ok");
      expect(gateLine!, agent).toContain("check: ok");
    }
  });
});

describe("the post-gate briefs carry readable command output", () => {
  const POST_GATE_AGENTS = [
    "loop-slice-verifier",
    "loop-deviation-reporter",
    "loop-land-worker",
  ];

  test("a short passing command output rides inline in every post-gate brief", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun(() => ({
      code: 0,
      output: "short passing gate output",
      durationMs: 1,
    }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    for (const agent of POST_GATE_AGENTS) {
      const request = bus.requests.find((entry) => entry.agent === agent);
      expect(request, agent).toBeDefined();
      expect(request!.task, agent).toContain("short passing gate output");
      expect(request!.task, agent).not.toContain("full output:");
    }
  });

  test("a long passing command output rides as its first lines plus the written file path", async () => {
    const { repo } = makeRepo({
      commands: { ...SILENT_COMMANDS, check: "npm run check" },
    });
    const longOutput = [
      "FIRST LINE MARKER",
      ...Array.from(
        { length: 60 },
        (_, index) => `filler line ${index} ${"x".repeat(30)}`,
      ),
      "TAIL LINE MARKER",
    ].join("\n");
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun(() => ({
      code: 0,
      output: longOutput,
      durationMs: 1,
    }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    const file = gateOutputFilePath("demo", "one", "check");
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf-8")).toBe(longOutput);
    for (const agent of POST_GATE_AGENTS) {
      const request = bus.requests.find((entry) => entry.agent === agent);
      expect(request, agent).toBeDefined();
      expect(request!.task, agent).toContain("FIRST LINE MARKER");
      expect(request!.task, agent).toContain(file);
      expect(request!.task, agent).not.toContain("TAIL LINE MARKER");
    }
    rmSync(file, { force: true });
  });
});

// ─── Criterion 5: a missing conventional name warns and null silences it ─────

describe("conventional command name warnings", () => {
  test("missing typecheck, lint, test, and format each produce a warning", () => {
    const { repo } = makeRepo({ commands: { custom: "echo custom" } });
    const config = readCommandConfig(repo, isolatedSettings(repo));
    expect(CONVENTIONAL_COMMANDS).toEqual([
      "typecheck",
      "lint",
      "test",
      "format",
    ]);
    expect(config.warnings).toHaveLength(4);
    for (const name of CONVENTIONAL_COMMANDS) {
      expect(config.warnings.join("\n")).toContain(name);
    }
  });

  test("a null value silences the warning for that name, and a configured name warns nothing", () => {
    const { repo } = makeRepo({
      commands: { format: null, lint: "eslint .", custom: "echo custom" },
    });
    const config = readCommandConfig(repo, isolatedSettings(repo));
    const text = config.warnings.join("\n");
    expect(config.warnings).toHaveLength(2);
    expect(text).toContain("typecheck");
    expect(text).toContain("test");
    expect(text).not.toContain("format");
    expect(text).not.toContain("lint");
  });

  test("the chain surfaces the warnings to the operator and to the repairer dispatch", async () => {
    const { repo } = makeRepo({ commands: { check: "npm run check" } });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun((_command, index) =>
      index === 0
        ? { code: 1, output: "failed", durationMs: 1 }
        : { code: 0, durationMs: 1 },
    );

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(result.gate_warnings).toHaveLength(4);
    expect(result.gate_warnings?.join("\n")).toContain("typecheck");
    const tdd = bus.requests.filter(
      (request) => request.agent === "loop-tdd-worker",
    );
    // The warning reaches the implementation agent on its first dispatch and
    // stays in the gate brief on the repairer dispatch.
    expect(tdd[0]!.task).toContain("typecheck");
    const repair = bus.requests.find(
      (request) => request.agent === "loop-repairer",
    );
    expect(repair!.task).toContain("typecheck");
  });
});

// ─── Criterion 6: an integer-like command name is diagnosed ──────────────────

describe("the integer-like command name diagnostic", () => {
  test("the chain carries the reader diagnostic so the operator sees it", async () => {
    const { repo } = makeRepo({
      commands: {
        ...SILENT_COMMANDS,
        "10": "echo ten",
        check: "npm run check",
      },
    });
    const bus = stubBus(happyResponder(repo));
    const { run } = scriptedRun(() => ({ code: 0 }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(true);
    expect(result.gate_diagnostics?.join("\n")).toContain(
      "taskWorkflow.commands.10",
    );
    expect(result.gate_diagnostics?.join("\n")).toContain("integer-like");
  });
});

// ─── Criterion 7: no command config stops the loop and writes nothing ────────

describe("a repository with no command config", () => {
  test("stops at the gate with recommended commands and writes no config", async () => {
    const repo = makeLoopRepo({
      prefix: "command-gate-absent",
      packageJson: false,
    }).repo;
    const settingsPath = join(repo, ".pi", "settings.json");
    const before = readFileSync(settingsPath, "utf-8");
    const bus = stubBus(happyResponder(repo));
    const { run, calls } = scriptedRun(() => ({ code: 0 }));

    const result = await runTicketChain(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        runCommand: run,
        settingsDeps: isolatedSettings(repo),
      },
      chainInput(),
    );

    expect(result.ok).toBe(false);
    expect(result.outcome).toBe("command-config");
    expect(result.step).toBe("command-gate");
    expect(calls).toEqual([]);
    // The stop fires before any branch, state pointer or implementation dispatch.
    expect(bus.requests).toEqual([]);
    expect(result.refs).toEqual({});
    expect(runGit(repo, ["branch", "--list", "ticket/one"])).toBe("");
    // The stop recommends the conventional commands.
    for (const name of CONVENTIONAL_COMMANDS) {
      expect(result.reason).toContain(name);
    }
    expect(result.recommended_commands?.join("\n")).toContain("typecheck");
    expect(result.recommended_commands?.join("\n")).toContain("npm test");
    // The loop wrote no config.
    expect(readFileSync(settingsPath, "utf-8")).toBe(before);
    expect(
      JSON.parse(readFileSync(settingsPath, "utf-8")).taskWorkflow.commands,
    ).toBeUndefined();
  });
});

// ─── Criterion 8: the close-out gate reads the config, falling back to heuristic

describe("the close-out CI gate", () => {
  function harvestResponder(): (request: DelegationRequest) => FakeAnswer {
    return (request) => {
      if (request.agent === "loop-harvest-worker") {
        return structured({
          documentation_updates: [],
          ticket_note: "Closed out one.",
        });
      }
      return {
        transport: {
          status: "failed",
          error: `unexpected agent ${request.agent}`,
        },
      };
    };
  }

  test("runs the declared commands in key order when the config exists", async () => {
    const { repo } = makeLoopRepo({
      prefix: "command-gate-closeout",
      origin: true,
      commands: { typecheck: "tsc --noEmit", test: "npm test" },
    });
    const bus = stubBus(harvestResponder());
    const { run, calls } = scriptedRun(() => ({ code: 0 }));

    const result = await closeOutTicket(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        run,
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: "effort/demo", pushPolicy: "always" },
      },
    );

    expect(result.ok).toBe(true);
    expect(result.ciSource).toBe("commands");
    expect(calls.map((call) => call.command)).toEqual([
      "tsc --noEmit",
      "npm test",
    ]);
    expect(result.ciCommand).toContain("tsc --noEmit");
    expect(result.ciCommand).toContain("npm test");
  });

  test("falls back to today's single-command heuristic when no config exists", async () => {
    const { repo } = makeLoopRepo({
      prefix: "command-gate-closeout-fallback",
      origin: true,
      packageJson: true,
    });
    const bus = stubBus(harvestResponder());
    const { run, calls } = scriptedRun(() => ({ code: 0 }));

    const result = await closeOutTicket(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        run,
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        ticket: "one",
        title: "Ticket one",
        brief: { effortBranch: "effort/demo", pushPolicy: "always" },
      },
    );

    expect(result.ok).toBe(true);
    expect(result.ciSource).toBe("package-scripts");
    expect(result.ciCommand).toBe("npm test");
    expect(calls.map((call) => call.command)).toEqual(["npm test"]);
  });
});
