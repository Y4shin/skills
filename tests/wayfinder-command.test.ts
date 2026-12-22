/**
 * `/wayfinder`: the command registration, the state machine, the structured
 * child results and the command's write-back, the main-thread injections, the
 * phase open, the reconciliation hand-off, and the no-journal / no-state rule.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test, vi } from "vitest";

import { readMapSection } from "../src/core/art.js";
import { parse } from "../src/core/frontmatter.js";
import { SKILL_REGISTRY } from "../src/disclosure.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  delegationNodeId,
  envelopeSchema,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { journalPath, spendTotals } from "../src/loop/journal.js";
import { PHASE_INSTRUCTIONS } from "../src/loop/prompt-layers.js";
import {
  WAYFINDER_CHILD_AGENT,
  WAYFINDER_CHILD_FIELDS_SCHEMA,
  WAYFINDER_COMMAND,
  WAYFINDER_MESSAGE,
  createWayfinderCommandHandler,
  parseWayfinderArgs,
  registerWayfinderCommand,
  wayfinderResourcePath,
  type WayfinderCommandDeps,
  type WayfinderMessage,
  type WayfinderMessageOptions,
  type WayfinderResult,
} from "../src/loop/wayfinder-command.js";
import taskWorkflow from "../src/pi.js";
import { WARNING_MESSAGE } from "../src/warning.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

// ─── Writer double for the write-back rollback ────────────────────────────────
//
// The pre-write checks make the rollback unreachable through the real writers,
// so the rollback tests swap the done-marking for a double that throws. Every
// other test drives the real tools: the mock passes through unless the control
// names a failure.

const writeBackDouble = vi.hoisted(() => ({
  failDoneMarking: null as null | {
    message: string;
    /** Replace the map file with a directory before throwing, so the restore cannot write it. */
    breakMapFile?: boolean;
  },
}));

vi.mock("../src/tools/tickets.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../src/tools/tickets.js")>();
  return {
    ...original,
    ticketTools: () => {
      const tools = original.ticketTools();
      const failure = writeBackDouble.failDoneMarking;
      if (failure === null) return tools;
      const done = tools.tw_mark_done!;
      return {
        ...tools,
        tw_mark_done: {
          ...done,
          execute: (_args: Record<string, any>, ctx: { directory: string }) => {
            if (failure.breakMapFile === true) {
              const mapPath = join(
                ctx.directory,
                "docs",
                "tasks",
                "demo",
                "map.md",
              );
              rmSync(mapPath, { force: true });
              mkdirSync(mapPath);
            }
            return Promise.reject(new Error(failure.message));
          },
        },
      };
    },
  };
});

// ─── Fixture tree ─────────────────────────────────────────────────────────────

const MAP_BODY = `# Demo effort

## Destination

Ship the demo.

## Constraints

- None.

## Decisions so far

- Existing decision.

## Fog

## Non-goals

- Nothing out of scope.

## Non-negotiable facts

**Success test:** the demo works.
`;

function writeFileAt(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function writeMap(root: string, effort: string, readyForSpec = false): string {
  const path = join(root, "docs", "tasks", effort, "map.md");
  writeFileAt(
    path,
    `---\ntype: map\ntitle: Demo effort\nstatus: stable\n${
      readyForSpec ? "ready_for_spec: true\n" : ""
    }---\n${MAP_BODY}`,
  );
  return path;
}

interface TaskSeed {
  state?: string;
  blockedBy?: string[];
  body?: string;
}

function writeTask(
  root: string,
  effort: string,
  slug: string,
  subtype: string,
  seed: TaskSeed = {},
): string {
  const path = join(root, "docs", "tasks", effort, "tasks", slug, "task.md");
  writeFileAt(
    path,
    `---\ntype: task\nsubtype: ${subtype}\ntitle: ${slug} task\nstatus: stable\nworkflow_state: ${
      seed.state ?? "ready"
    }\nblocked_by: [${(seed.blockedBy ?? []).join(", ")}]\n---\n${
      seed.body ?? `\n## The question\n\nAnswer ${slug}.\n`
    }`,
  );
  return path;
}

function seedRepo(options: { readyForSpec?: boolean } = {}): string {
  const root = tempDir("wayfinder-command");
  writeFileAt(
    join(root, "docs", "tasks", "state.yaml"),
    "schema_version: 5\nmap: demo\ntask: null\n",
  );
  writeMap(root, "demo", options.readyForSpec ?? false);
  return root;
}

// ─── The delegation bus fake ──────────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequestRecord {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  skill?: string | string[];
  cwd: string;
  result: { kind: string; schema?: Record<string, unknown> };
  [key: string]: unknown;
}

class FakeBus implements DelegationEventBus {
  private readonly handlers = new Map<string, Set<BusHandler>>();
  readonly requests: DelegationRequestRecord[] = [];

  on(event: string, handler: BusHandler): () => void {
    const set = this.handlers.get(event) ?? new Set<BusHandler>();
    set.add(handler);
    this.handlers.set(event, set);
    return () => {
      set.delete(handler);
    };
  }

  emit(event: string, data: unknown): void {
    if (event === DELEGATION_REQUEST_EVENT) {
      this.requests.push(data as DelegationRequestRecord);
    }
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(data);
  }

  /** Answer one recorded request with a structured value. */
  respond(index: number, value: unknown, status = "completed"): void {
    const request = this.requests[index];
    if (request === undefined)
      throw new Error(`no delegation request at index ${index}`);
    this.emit(DELEGATION_RESPONSE_EVENT, {
      requestId: request.requestId,
      nodeId: request.nodeId,
      status,
      result: { kind: "structured", value },
    });
  }

  /** Answer one recorded request with a transport failure. */
  fail(index: number, status = "failed", error = "child failed"): void {
    const request = this.requests[index];
    if (request === undefined)
      throw new Error(`no delegation request at index ${index}`);
    this.emit(DELEGATION_RESPONSE_EVENT, {
      requestId: request.requestId,
      nodeId: request.nodeId,
      status,
      error,
    });
  }
}

// ─── The session fake ─────────────────────────────────────────────────────────

interface SentRecord {
  message: { customType: string; content: string; display: boolean };
  options?: { triggerTurn?: boolean };
  /** The active tool set at the moment the message was sent. */
  active: string[];
}

interface SessionOptions {
  active?: string[];
  live?: boolean;
  waitForIdle?: () => Promise<void>;
  nextAgentEnd?: () => Promise<void>;
  /** Omit the sendMessage seam, as a session with no message seam does. */
  noMessageSeam?: boolean;
  /** Mark the repository as gated, as a work repo is. */
  gated?: boolean;
  /** Override the live foreground wait's limit. */
  foregroundTimeoutMs?: number;
}

interface Session {
  root: string;
  bus: FakeBus;
  sent: SentRecord[];
  notifies: Array<{ message: string; level?: string }>;
  active: string[];
  handler: (args: string) => Promise<WayfinderResult>;
  /** Change the waitForIdle implementation between invocations. */
  setIdle(impl: () => Promise<void>): void;
  /** Change the nextAgentEnd implementation between invocations. */
  setNextAgentEnd(impl: (() => Promise<void>) | undefined): void;
}

function fakeSession(root: string, options: SessionOptions = {}): Session {
  const bus = new FakeBus();
  const sent: SentRecord[] = [];
  const notifies: Array<{ message: string; level?: string }> = [];
  let active = [...(options.active ?? [])];
  let idleImpl = options.waitForIdle ?? (async () => {});
  let nextImpl = options.nextAgentEnd;

  const deps: WayfinderCommandDeps = {
    cwd: root,
    live: options.live ?? true,
    ...(options.gated !== undefined ? { gated: options.gated } : {}),
    ...(options.foregroundTimeoutMs !== undefined
      ? { foregroundTimeoutMs: options.foregroundTimeoutMs }
      : {}),
    getActiveTools: () => [...active],
    setActiveTools: (names) => {
      active = [...names];
    },
    events: bus,
    ...(options.noMessageSeam === true
      ? {}
      : {
          sendMessage: (
            message: WayfinderMessage,
            opts?: WayfinderMessageOptions,
          ) => {
            sent.push({ message, options: opts, active: [...active] });
          },
        }),
    waitForIdle: () => idleImpl(),
    ...(options.nextAgentEnd !== undefined
      ? { nextAgentEnd: () => nextImpl!() }
      : {}),
    notify: (message, level) => notifies.push({ message, level }),
  };

  return {
    root,
    bus,
    sent,
    notifies,
    get active() {
      return active;
    },
    handler: createWayfinderCommandHandler(deps),
    setIdle(impl) {
      idleImpl = impl;
    },
    setNextAgentEnd(impl) {
      nextImpl = impl;
      if (impl !== undefined && !("nextAgentEnd" in deps)) {
        deps.nextAgentEnd = () => nextImpl!();
      }
    },
  };
}

/** Let queued microtasks and timers settle before asserting. */
async function tick(times = 4): Promise<void> {
  for (let i = 0; i < times; i++)
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Wait until a predicate holds, then return. */
async function waitFor(predicate: () => boolean, attempts = 50): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    if (predicate()) return;
    await tick(1);
  }
  throw new Error("condition was not reached");
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const OK_FIELDS = (slug: string) => ({
  status: "ok",
  fields: {
    notes: `The settled record for ${slug}.`,
    map_statement: `Decided ${slug}: answered the question.`,
  },
});

/** The warning-level messages the warning seam sent to the main thread. */
function warningsSent(session: Session): SentRecord[] {
  return session.sent.filter(
    (record) => record.message.customType === WARNING_MESSAGE,
  );
}

/** Assert the operator saw the warning and the main thread got the one triggered-turn warning message. */
function expectWarningRefusal(session: Session, result: WayfinderResult): void {
  expect(result.outcome).toBe("refused");
  expect(result.ok).toBe(false);
  expect(session.notifies).toEqual([
    { message: result.text, level: "warning" },
  ]);
  const warnings = warningsSent(session);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]!.message).toEqual({
    customType: WARNING_MESSAGE,
    content: result.text,
    display: true,
  });
  expect(warnings[0]!.options).toEqual({ triggerTurn: true });
  // No wayfinder instruction rides a warning: the refusal sent no pass turn.
  expect(
    session.sent.filter(
      (record) => record.message.customType === WAYFINDER_MESSAGE,
    ),
  ).toHaveLength(0);
}

// ─── AC1: the command registers and takes an effort slug plus an argument ────

interface RegisteredCommand {
  description?: string;
  handler: (args: string, ctx: unknown) => Promise<void>;
}

describe("criterion 1: the command registers and takes an effort slug plus an optional argument", () => {
  test("registers /wayfinder with a description through registerCommand", () => {
    const commands = new Map<string, RegisteredCommand>();
    registerWayfinderCommand({
      registerCommand: (name: string, options: RegisteredCommand) =>
        commands.set(name, options),
    } as unknown as Parameters<typeof registerWayfinderCommand>[0]);
    const command = commands.get(WAYFINDER_COMMAND);
    expect(WAYFINDER_COMMAND).toBe("wayfinder");
    expect(command).toBeDefined();
    expect(command!.description ?? "").not.toBe("");
  });

  test("the extension registers /wayfinder beside /effort-loop in both gate states", () => {
    const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
    const previousCwd = process.cwd();
    try {
      const agentDir = tempDir("wayfinder-gate-agent");
      writeFileAt(
        join(agentDir, "settings.json"),
        JSON.stringify({
          taskWorkflow: { disableOnRepo: ["^github\\.com[:/]QNCGmbH/.*$"] },
        }),
      );
      process.env.PI_CODING_AGENT_DIR = agentDir;
      const cases: Array<[string, string]> = [
        ["git@github.com:QNCGmbH/openai.git", "work"],
        ["https://github.com/Y4shin/skills.git", "personal"],
      ];
      for (const [origin, label] of cases) {
        const repo = tempDir(`wayfinder-gate-${label}`);
        writeFileAt(
          join(repo, ".git", "config"),
          `[remote "origin"]\n\turl = ${origin}\n`,
        );
        writeFileAt(
          join(repo, "docs", "tasks", "state.yaml"),
          "schema_version: 5\nmap: null\ntask: null\n",
        );
        process.chdir(repo);
        const registered: string[] = [];
        taskWorkflow({
          registerCommand: (name: string) => registered.push(name),
          registerEntryRenderer() {},
          appendEntry() {},
          registerTool() {},
          on() {},
          getAllTools: () => [],
          setActiveTools() {},
          getActiveTools: () => [],
          events: { on: () => () => {}, emit() {} },
          ui: { notify() {} },
        } as unknown as Parameters<typeof taskWorkflow>[0]);
        expect(registered, label).toContain("wayfinder");
        expect(registered, label).toContain("effort-loop");
      }
    } finally {
      process.chdir(previousCwd);
      if (previousAgentDir === undefined)
        delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    }
  });

  test("parses the effort slug and the optional argument text", () => {
    expect(parseWayfinderArgs("demo")).toEqual({
      effort: "demo",
      argument: "",
    });
    expect(parseWayfinderArgs("  demo   ")).toEqual({
      effort: "demo",
      argument: "",
    });
    expect(parseWayfinderArgs("demo add a prototype task")).toEqual({
      effort: "demo",
      argument: "add a prototype task",
    });
    expect(parseWayfinderArgs("")).toEqual({ effort: "", argument: "" });
  });

  test("a missing effort is refused, naming the argument form, changing nothing and opening no phase", async () => {
    const root = seedRepo();
    const session = fakeSession(root);
    const result = await session.handler("   ");
    expect(result.text).toContain("/wayfinder <effort> [argument]");
    expectWarningRefusal(session, result);
    expect(session.bus.requests).toHaveLength(0);
    expect(session.active).toEqual([]);
  });

  test("an effort that does not resolve is refused with the resolver's reason", async () => {
    const root = seedRepo();
    const session = fakeSession(root);
    const result = await session.handler("nope");
    expect(result.text).toContain("no effort 'nope'");
    expectWarningRefusal(session, result);
    expect(session.bus.requests).toHaveLength(0);
    expect(session.active).toEqual([]);
  });

  test("an archived effort and an effort with no map are refused before any turn", async () => {
    const root = seedRepo();
    writeFileAt(
      join(root, "docs", "tasks", "archive", "old", "map.md"),
      "---\ntype: map\ntitle: Old\nstatus: deprecated\n---\n",
    );
    mkdirSync(join(root, "docs", "tasks", "empty"), { recursive: true });
    const archived = fakeSession(root);
    const archivedResult = await archived.handler("old");
    expect(archivedResult.text).toContain("archived");
    expectWarningRefusal(archived, archivedResult);
    expect(archived.active).toEqual([]);

    const mapLess = fakeSession(root);
    const mapLessResult = await mapLess.handler("empty");
    expect(mapLessResult.text).toContain("no map in effort 'empty'");
    expectWarningRefusal(mapLess, mapLessResult);
    expect(mapLess.active).toEqual([]);
  });

  test("print mode refusal notifies at warning level and sends no model message", async () => {
    const root = seedRepo();
    const session = fakeSession(root, { live: false });
    const result = await session.handler("   ");

    expect(result.outcome).toBe("refused");
    expect(session.notifies).toEqual([
      { message: result.text, level: "warning" },
    ]);
    expect(session.sent).toEqual([]);
    expect(session.active).toEqual([]);
  });

  test("a session with no message seam refuses at warning level without opening the phase", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root, {
      active: ["read", "bash"],
      noMessageSeam: true,
    });
    const result = await session.handler("demo");

    expect(result.outcome).toBe("refused");
    expect(result.text).toContain("no message seam");
    expect(session.notifies).toEqual([
      { message: result.text, level: "warning" },
    ]);
    expect(session.sent).toEqual([]);
    expect(session.bus.requests).toHaveLength(0);
    expect(session.active).toEqual(["read", "bash"]);
  });
});

// ─── AC2: parallel research and prototype children, command writes back ──────

function requestIndex(session: Session, nodeId: string): number {
  const index = session.bus.requests.findIndex(
    (request) => request.nodeId === nodeId,
  );
  if (index === -1) throw new Error(`no delegation request ${nodeId}`);
  return index;
}

function taskDocOf(
  root: string,
  slug: string,
): { data: Record<string, unknown>; body: string } {
  return parse(
    readFileSync(
      join(root, "docs", "tasks", "demo", "tasks", slug, "task.md"),
      "utf-8",
    ),
  );
}

function mapDocOf(root: string): {
  data: Record<string, unknown>;
  body: string;
} {
  return parse(
    readFileSync(join(root, "docs", "tasks", "demo", "map.md"), "utf-8"),
  );
}

describe("criterion 2: ready research and prototype tasks run as parallel background children", () => {
  test("dispatches every ready research and prototype task in parallel as structured children", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research");
    writeTask(root, "demo", "proto-x", "prototype");
    // Not on the ready frontier: blocked behind ask-docs, and already done.
    writeTask(root, "demo", "later", "research", { blockedBy: ["ask-docs"] });
    writeTask(root, "demo", "already-done", "research", { state: "done" });
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 2);
    // Both requests are emitted before either child has answered: parallel children.
    expect(
      session.bus.requests.map((request) => request.nodeId).sort(),
    ).toEqual(["prototype.proto-x", "research.ask-docs"]);
    expect(session.bus.requests).toHaveLength(2);

    const research =
      session.bus.requests[requestIndex(session, "research.ask-docs")]!;
    const prototype =
      session.bus.requests[requestIndex(session, "prototype.proto-x")]!;
    expect(research.agent).toBe(WAYFINDER_CHILD_AGENT);
    expect(research.skill).toBe("research");
    expect(prototype.agent).toBe(WAYFINDER_CHILD_AGENT);
    expect(prototype.skill).toBe("prototype");
    for (const request of [research, prototype]) {
      expect(request.result).toEqual({
        kind: "structured",
        schema: envelopeSchema(WAYFINDER_CHILD_FIELDS_SCHEMA),
      });
      expect(request.task).toContain("## Effort");
      expect(request.task).toContain("phase: wayfinder");
      expect(request.task).toContain(PHASE_INSTRUCTIONS.wayfinder!);
      expect(request.task).toContain("effort: demo");
      expect(request.task).not.toContain("tw_write");
      expect(request.task).not.toContain("tw_mark_done");
    }
    expect(research.task).toContain("role: research");
    expect(research.task).toContain("ticket: ask-docs");
    expect(research.task).toContain(
      "ticket_doc: docs/tasks/demo/tasks/ask-docs/task.md",
    );
    expect(prototype.task).toContain("role: prototype");
    expect(prototype.task).toContain("ticket: proto-x");
    expect(prototype.task).toContain("map: docs/tasks/demo/map.md");
    expect(research.task).not.toContain("later");
    expect(research.task).not.toContain("already-done");

    // Answer in reverse frontier order; the command is still the single writer.
    session.bus.respond(
      requestIndex(session, "prototype.proto-x"),
      OK_FIELDS("proto-x"),
    );
    session.bus.respond(
      requestIndex(session, "research.ask-docs"),
      OK_FIELDS("ask-docs"),
    );
    const result = await run;

    expect(result.dispatched.slice().sort()).toEqual(["ask-docs", "proto-x"]);
    expect(result.completed.slice().sort()).toEqual(["ask-docs", "proto-x"]);
    expect(result.failed).toEqual([]);
    expect(result.foreground).toBeNull();

    // The command wrote the notes, the map statements and the done-markings.
    for (const slug of ["ask-docs", "proto-x"]) {
      const task = taskDocOf(root, slug);
      expect(task.data.workflow_state, slug).toBe("done");
      expect(task.body, slug).toContain("## Notes");
      expect(task.body, slug).toContain(`The settled record for ${slug}.`);
    }
    const decisions =
      readMapSection(mapDocOf(root).body, "Decisions so far") ?? [];
    expect(decisions).toContain("- Existing decision.");
    expect(decisions).toContain("- Decided ask-docs: answered the question.");
    expect(decisions).toContain("- Decided proto-x: answered the question.");
    // The ready flag is not set by the command.
    expect(mapDocOf(root).data).not.toHaveProperty("ready_for_spec");
  });

  test("a failed child leaves its task ready and open while the other children's results land", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "good", "research");
    writeTask(root, "demo", "bad", "research");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 2);
    session.bus.respond(
      requestIndex(session, "research.good"),
      OK_FIELDS("good"),
    );
    session.bus.fail(
      requestIndex(session, "research.bad"),
      "failed",
      "the sources were unreachable",
    );
    const result = await run;

    expect(result.dispatched.slice().sort()).toEqual(["bad", "good"]);
    expect(result.completed).toEqual(["good"]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.slug).toBe("bad");
    expect(result.failed[0]!.reason).toContain("the sources were unreachable");

    expect(taskDocOf(root, "good").data.workflow_state).toBe("done");
    expect(taskDocOf(root, "bad").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "bad").body).not.toContain("## Notes");
    const decisions =
      readMapSection(mapDocOf(root).body, "Decisions so far") ?? [];
    expect(decisions).toContain("- Decided good: answered the question.");
    expect(decisions.join("\n")).not.toContain("bad");
  });
});

// ─── Write-back atomicity and the done-marking precondition ─────────────────

function taskPathOf(root: string, slug: string): string {
  return join(root, "docs", "tasks", "demo", "tasks", slug, "task.md");
}

function mapPathOf(root: string): string {
  return join(root, "docs", "tasks", "demo", "map.md");
}

describe("write-back atomicity and the done-marking precondition", () => {
  test("a whitespace-only map_statement writes no notes and no map line", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research", {
      body: "\n## The question\n\nAnswer ask-docs.\n\n## Notes\n\n- Prior note.\n",
    });
    const taskBefore = readFileSync(taskPathOf(root, "ask-docs"), "utf-8");
    const mapBefore = readFileSync(mapPathOf(root), "utf-8");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, {
      status: "ok",
      fields: {
        notes: "The settled record for ask-docs.",
        map_statement: "   \n\t  ",
      },
    });
    const result = await run;

    expect(result.completed).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.slug).toBe("ask-docs");
    expect(result.failed[0]!.reason).toContain("empty map write-back sentence");
    expect(result.failed[0]!.reason).toContain("tree was left unchanged");
    expect(readFileSync(taskPathOf(root, "ask-docs"), "utf-8")).toBe(
      taskBefore,
    );
    expect(readFileSync(mapPathOf(root), "utf-8")).toBe(mapBefore);
    expect(taskDocOf(root, "ask-docs").data.workflow_state).toBe("ready");
    expect(readMapSection(mapDocOf(root).body, "Decisions so far")).toEqual([
      "- Existing decision.",
    ]);
  });

  test("a statement naming the slug only inside a longer hyphenated slug writes nothing", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research", {
      body: "\n## The question\n\nAnswer ask-docs.\n\n## Notes\n\n- Prior note.\n",
    });
    const taskBefore = readFileSync(taskPathOf(root, "ask-docs"), "utf-8");
    const mapBefore = readFileSync(mapPathOf(root), "utf-8");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, {
      status: "ok",
      fields: {
        notes: "The settled record for ask-docs.",
        map_statement: "Looked into ask-docs-archive and settled the question.",
      },
    });
    const result = await run;

    expect(result.completed).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.slug).toBe("ask-docs");
    expect(result.failed[0]!.reason).toContain("ask-docs");
    expect(result.failed[0]!.reason).toContain("stand-alone token");
    expect(result.failed[0]!.reason).toContain("tree was left unchanged");
    expect(readFileSync(taskPathOf(root, "ask-docs"), "utf-8")).toBe(
      taskBefore,
    );
    expect(readFileSync(mapPathOf(root), "utf-8")).toBe(mapBefore);
    expect(taskDocOf(root, "ask-docs").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "ask-docs").body).not.toContain(
      "The settled record for ask-docs.",
    );
    expect(readMapSection(mapDocOf(root).body, "Decisions so far")).toEqual([
      "- Existing decision.",
    ]);
  });

  test("a statement with no slug at all leaves the map section and the task's Notes exactly as they were", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research", {
      body: "\n## The question\n\nAnswer ask-docs.\n\n## Notes\n\n- Prior note.\n",
    });
    const taskBefore = readFileSync(taskPathOf(root, "ask-docs"), "utf-8");
    const mapBefore = readFileSync(mapPathOf(root), "utf-8");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, {
      status: "ok",
      fields: {
        notes: "The settled record for ask-docs.",
        map_statement: "Decided to use the simpler approach.",
      },
    });
    const result = await run;

    expect(result.completed).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.slug).toBe("ask-docs");
    expect(result.failed[0]!.reason).toContain("ask-docs");
    expect(result.failed[0]!.reason).toContain("tree was left unchanged");
    expect(readFileSync(taskPathOf(root, "ask-docs"), "utf-8")).toBe(
      taskBefore,
    );
    expect(readFileSync(mapPathOf(root), "utf-8")).toBe(mapBefore);
    expect(taskDocOf(root, "ask-docs").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "ask-docs").body).toContain("- Prior note.");
    expect(taskDocOf(root, "ask-docs").body).not.toContain(
      "The settled record for ask-docs.",
    );
    expect(readMapSection(mapDocOf(root).body, "Decisions so far")).toEqual([
      "- Existing decision.",
    ]);
  });

  test("a refusal after the notes landed restores task.md and map.md and leaves the task open", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research", {
      body: "\n## The question\n\nAnswer ask-docs.\n\n## Notes\n\n- Prior note.\n",
    });
    const taskBefore = readFileSync(taskPathOf(root, "ask-docs"), "utf-8");
    const mapBefore = readFileSync(mapPathOf(root), "utf-8");
    const session = fakeSession(root);

    writeBackDouble.failDoneMarking = {
      message: "the done-marking refused: the map is not ready",
    };
    let result: WayfinderResult;
    try {
      const run = session.handler("demo");
      await waitFor(() => session.bus.requests.length === 1);
      session.bus.respond(0, OK_FIELDS("ask-docs"));
      result = await run;
    } finally {
      writeBackDouble.failDoneMarking = null;
    }

    expect(result.completed).toEqual([]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.slug).toBe("ask-docs");
    expect(result.failed[0]!.reason).toContain(
      "the done-marking refused: the map is not ready",
    );
    expect(result.failed[0]!.reason).toContain("tree was left unchanged");
    // The notes and the map line had both landed; the rollback took both back.
    expect(readFileSync(taskPathOf(root, "ask-docs"), "utf-8")).toBe(
      taskBefore,
    );
    expect(readFileSync(mapPathOf(root), "utf-8")).toBe(mapBefore);
    expect(taskDocOf(root, "ask-docs").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "ask-docs").body).toContain("- Prior note.");
    expect(readMapSection(mapDocOf(root).body, "Decisions so far")).toEqual([
      "- Existing decision.",
    ]);
  });

  test("a restore that itself fails is named beside the original refusal", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research", {
      body: "\n## The question\n\nAnswer ask-docs.\n\n## Notes\n\n- Prior note.\n",
    });
    const taskBefore = readFileSync(taskPathOf(root, "ask-docs"), "utf-8");
    const session = fakeSession(root);

    writeBackDouble.failDoneMarking = {
      message: "the done-marking refused: the map is not ready",
      breakMapFile: true,
    };
    let result: WayfinderResult;
    try {
      const run = session.handler("demo");
      await waitFor(() => session.bus.requests.length === 1);
      session.bus.respond(0, OK_FIELDS("ask-docs"));
      result = await run;
    } finally {
      writeBackDouble.failDoneMarking = null;
    }

    expect(result.completed).toEqual([]);
    expect(result.failed).toHaveLength(1);
    const reason = result.failed[0]!.reason;
    // The refusal reaches the operator and the failed restore is named, not hidden.
    expect(reason).toContain("the done-marking refused: the map is not ready");
    expect(reason).toContain("restoring the write-back failed");
    expect(reason).toContain("map.md");
    expect(reason).toContain("may hold a partial write-back");
    expect(reason).not.toContain("the tree was left unchanged");
    // The task file's restore still landed.
    expect(readFileSync(taskPathOf(root, "ask-docs"), "utf-8")).toBe(
      taskBefore,
    );
  });
});

// ─── AC3: one human-facing task on the main thread, resource injected ────────

/** The main-thread message that carries a human-facing task's resource. */
function humanInjection(session: Session): SentRecord | undefined {
  return session.sent.find((record) =>
    /^role: (grilling|manual)$/m.test(record.message.content),
  );
}

describe("criterion 3: at most one human-facing task runs on the main thread with its resource injected", () => {
  test("runs one grilling when both a grilling and a manual task are ready, injecting the grilling resource", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "manual-one", "manual");
    writeTask(root, "demo", "grill-one", "grilling");
    writeTask(root, "demo", "grill-two", "grilling");
    const session = fakeSession(root);

    const result = await session.handler("demo");

    expect(result.foreground).toBe("grill-one");
    const human = session.sent.filter((record) =>
      /^role: (grilling|manual)$/m.test(record.message.content),
    );
    expect(human).toHaveLength(1);
    const injection = human[0]!;
    expect(injection.message.customType).toBe(WAYFINDER_MESSAGE);
    expect(injection.message.display).toBe(true);
    expect(injection.options).toEqual({ triggerTurn: true });
    const content = injection.message.content;
    expect(content).toContain("## Effort");
    expect(content).toContain("phase: wayfinder");
    expect(content).toContain("role: grilling");
    expect(content).toContain("# Wayfinder Planning Resource, Grilling");
    // The resource's placeholder tokens are injected with the effort and task.
    expect(content).toContain("docs/tasks/demo/tasks/grill-one/task.md");
    expect(content).not.toContain("<effort>");
    expect(content).not.toContain("<task-slug>");
    // The task layer points at the map and the task's context.
    expect(content).toContain("effort: demo");
    expect(content).toContain("map: docs/tasks/demo/map.md");
    expect(content).toContain("ticket: grill-one");
    expect(content).toContain(
      "context: docs/tasks/demo/tasks/grill-one/task.md",
    );
    // Exactly one: the manual task and the second grilling wait for the next pass.
    expect(content).not.toContain("manual-one");
    expect(content).not.toContain("grill-two");
    expect(content).not.toContain("# Wayfinder Planning Resource, Manual");
    expect(taskDocOf(root, "grill-one").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "manual-one").data.workflow_state).toBe("ready");
    expect(taskDocOf(root, "grill-two").data.workflow_state).toBe("ready");
  });

  test("runs a ready manual task when no grilling is ready, injecting the manual resource", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "manual-one", "manual");
    // A grilling behind the manual task is not on the ready frontier.
    writeTask(root, "demo", "grill-later", "grilling", {
      blockedBy: ["manual-one"],
    });
    const session = fakeSession(root);

    const result = await session.handler("demo");

    expect(result.foreground).toBe("manual-one");
    const human = session.sent.filter((record) =>
      /^role: (grilling|manual)$/m.test(record.message.content),
    );
    expect(human).toHaveLength(1);
    const content = human[0]!.message.content;
    expect(content).toContain("role: manual");
    expect(content).toContain("# Wayfinder Planning Resource, Manual");
    expect(content).toContain("docs/tasks/demo/tasks/manual-one/task.md");
    expect(content).not.toContain("grill-later");
  });
});

// ─── AC4: the phase opens; the read-only skill text is never injected ────────

function wayfinderToolset(): string[] {
  return SKILL_REGISTRY.find((entry) => entry.name === "wayfinder")!.toolset;
}

describe("criterion 4: the wayfinder phase opens and the skill text is never injected", () => {
  test("opens the wayfinder phase so the model's write-back has the toolset", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root, { active: ["read", "bash"] });

    const result = await session.handler("demo");

    expect(result.outcome).toBe("pass");
    const injection = humanInjection(session)!;
    expect(injection).toBeDefined();
    // The phase was open when the instruction was injected.
    for (const tool of wayfinderToolset()) {
      expect(injection.active, tool).toContain(tool);
    }
    expect(injection.active).toContain("tw_close");
    expect(injection.active).toContain("read");
    expect(injection.active).toContain("bash");
    for (const tool of wayfinderToolset()) {
      expect(session.active, tool).toContain(tool);
    }
  });

  test("never injects the read-only wayfinder skill text, only the task resources", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root);

    await session.handler("demo");

    const injected = session.sent
      .map((record) => record.message.content)
      .join("\n");
    for (const phrase of [
      "## Open first",
      "## Plan, don't do",
      "## The bounded pass",
      "Wayfinder is the single planning-phase skill",
      "Never mark an implementation ticket complete from Wayfinder",
    ]) {
      expect(injected, phrase).not.toContain(phrase);
    }
    const source = readFileSync(
      join(process.cwd(), "src/loop/wayfinder-command.ts"),
      "utf-8",
    );
    expect(source).not.toContain("SKILL.md");
  });

  test("a refused phase open stops the pass before any child or instruction", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research");
    writeTask(root, "demo", "grill-one", "grilling");
    const intakeTools = SKILL_REGISTRY.find(
      (entry) => entry.name === "intake",
    )!.toolset;
    const session = fakeSession(root, { active: [...intakeTools] });

    const result = await session.handler("demo");

    expect(result.text).toContain("conflicts");
    expect(result.text).toContain("intake");
    expectWarningRefusal(session, result);
    expect(session.bus.requests).toHaveLength(0);
    expect(session.active).toEqual([...intakeTools]);
  });

  test("an already-open wayfinder phase is accepted instead of stopping the pass", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root, {
      active: [...wayfinderToolset(), "tw_close"],
    });

    const result = await session.handler("demo");

    expect(result.outcome).toBe("pass");
    expect(result.foreground).toBe("grill-one");
    expect(session.sent.length).toBeGreaterThanOrEqual(1);
  });

  test("a gated repository refuses the phase open instead of bypassing the opener's gate", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root, {
      gated: true,
      active: ["tw_open", "tw_close"],
    });

    const result = await session.handler("demo");

    expect(result.outcome).toBe("refused");
    expect(result.text).toContain("gated");
    expect(result.text).toContain("wayfinder");
    expectWarningRefusal(session, result);
    // Nothing opened, no wayfinder instruction sent, no child dispatched.
    expect(session.active).toEqual(["tw_open", "tw_close"]);
    expect(
      session.sent.filter(
        (record) => record.message.customType === WAYFINDER_MESSAGE,
      ),
    ).toHaveLength(0);
    expect(session.bus.requests).toHaveLength(0);
  });
});

// ─── AC5: the reconcile pass waits for the foreground and every child ────────

function reconcileMessage(session: Session): SentRecord | undefined {
  return session.sent.find((record) =>
    /^role: reconcile$/m.test(record.message.content),
  );
}

describe("criterion 5: the reconciliation pass runs after the foreground task and every child", () => {
  test("injects the reconcile resource after the foreground turn and every child, and ends there", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    writeTask(root, "demo", "ask-docs", "research");
    const firstIdle = deferred();
    const secondIdle = deferred();
    let idleCalls = 0;
    const session = fakeSession(root, {
      waitForIdle: () => {
        idleCalls++;
        return idleCalls === 1 ? firstIdle.promise : secondIdle.promise;
      },
    });

    const run = session.handler("demo");
    await waitFor(
      () => session.bus.requests.length === 1 && session.sent.length === 1,
    );
    expect(reconcileMessage(session)).toBeUndefined();

    // The foreground turn ends with the grilling written back and marked done.
    const grillPath = join(
      root,
      "docs",
      "tasks",
      "demo",
      "tasks",
      "grill-one",
      "task.md",
    );
    writeFileSync(
      grillPath,
      readFileSync(grillPath, "utf-8").replace(
        "workflow_state: ready",
        "workflow_state: done",
      ),
    );
    firstIdle.resolve();
    await tick();
    // Still no reconcile: the background child has not answered yet.
    expect(session.sent).toHaveLength(1);

    session.bus.respond(
      requestIndex(session, "research.ask-docs"),
      OK_FIELDS("ask-docs"),
    );
    await waitFor(() => session.sent.length === 2);
    // The child's result landed before the reconcile instruction went out.
    expect(taskDocOf(root, "ask-docs").data.workflow_state).toBe("done");

    const reconcile = session.sent[1]!;
    expect(reconcile.message.customType).toBe(WAYFINDER_MESSAGE);
    expect(reconcile.message.display).toBe(true);
    expect(reconcile.options).toEqual({ triggerTurn: true });
    const content = reconcile.message.content;
    expect(content).toContain("phase: wayfinder");
    expect(content).toContain("role: reconcile");
    expect(content).toContain("# Wayfinder Planning Resource, Reconcile");
    // The effort block was sent this session; the builder skips it.
    expect(content).not.toContain("## Effort");
    expect(content).toContain("effort: demo");
    expect(content).toContain("map: docs/tasks/demo/map.md");
    expect(content).toContain("worked: grill-one, ask-docs");
    expect(content).not.toContain("ticket:");
    // The reconcile turn's toolset is open for its write-back.
    for (const tool of wayfinderToolset()) {
      expect(reconcile.active, tool).toContain(tool);
    }

    // The invocation ends after the reconciliation turn completes.
    secondIdle.resolve();
    const result = await run;
    expect(result.outcome).toBe("pass");
    expect(result.reconciled).toBe(true);
    expect(idleCalls).toBe(2);
    expect(session.sent).toHaveLength(2);
    expect(reconcileMessage(session)).toBe(session.sent[1]);
  });

  test("runs the reconciliation pass on an empty frontier with no foreground or child", async () => {
    const root = seedRepo();
    const session = fakeSession(root);

    const result = await session.handler("demo");

    expect(result.outcome).toBe("pass");
    expect(result.reconciled).toBe(true);
    expect(result.foreground).toBeNull();
    expect(result.dispatched).toEqual([]);
    expect(session.sent).toHaveLength(1);
    const content = session.sent[0]!.message.content;
    expect(content).toContain("role: reconcile");
    expect(content).toContain("# Wayfinder Planning Resource, Reconcile");
    expect(content).toContain("map: docs/tasks/demo/map.md");
    // No pointer lines: the resource names `worked:` and `failed:` in its own
    // prose, so the absence is the pointer line's, not the words'.
    expect(content).not.toMatch(/^worked:/m);
    expect(content).not.toMatch(/^failed:/m);
    for (const tool of wayfinderToolset()) {
      expect(session.active, tool).toContain(tool);
    }
  });

  test("waits for a grilling across operator turns before running the reconcile", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const nextGate = deferred();
    let nextCalls = 0;
    const session = fakeSession(root, {
      live: true,
      nextAgentEnd: async () => {
        nextCalls++;
        await nextGate.promise;
        const taskPath = join(
          root,
          "docs",
          "tasks",
          "demo",
          "tasks",
          "grill-one",
          "task.md",
        );
        writeFileSync(
          taskPath,
          readFileSync(taskPath, "utf-8").replace(
            "workflow_state: ready",
            "workflow_state: done",
          ),
        );
      },
    });

    const run = session.handler("demo");
    await waitFor(() => session.sent.length === 1 && nextCalls === 1);
    // The first turn ended with questions; the grilling is not settled yet.
    expect(reconcileMessage(session)).toBeUndefined();

    nextGate.resolve();
    await waitFor(() => session.sent.length === 2);
    const reconcile = reconcileMessage(session)!;
    expect(reconcile).toBeDefined();
    expect(reconcile.message.content).toContain("worked: grill-one");
    const result = await run;
    expect(result.reconciled).toBe(true);
    expect(nextCalls).toBe(1);
  });

  test("a foreground task that never settles hits the wait limit and the reconcile still runs", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    let nextCalls = 0;
    const session = fakeSession(root, {
      live: true,
      foregroundTimeoutMs: 10,
      nextAgentEnd: () => {
        nextCalls++;
        return new Promise<void>(() => {});
      },
    });

    const result = await session.handler("demo");

    expect(nextCalls).toBe(1);
    expect(result.outcome).toBe("pass");
    expect(result.reconciled).toBe(true);
    // The unsettled grilling is not reported as worked, and the reconcile ran.
    expect(result.foreground).toBe("grill-one");
    expect(reconcileMessage(session)?.message.content).not.toContain(
      "worked: grill-one",
    );
  });

  test("still runs the reconciliation pass when a child failed", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "bad", "research");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.fail(0, "failed", "no sources were reachable");
    const result = await run;

    expect(result.reconciled).toBe(true);
    expect(result.failed).toHaveLength(1);
    const reconcile = reconcileMessage(session)!;
    expect(reconcile).toBeDefined();
    expect(reconcile.message.content).toContain("failed: bad");
    expect(session.sent).toHaveLength(1);
  });

  test("a completed pass notifies its one-line summary at info level", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, OK_FIELDS("ask-docs"));
    const result = await run;

    expect(result.outcome).toBe("pass");
    expect(result.text).toContain("wayfinder: demo");
    expect(result.text).not.toContain("\n");
    expect(session.notifies).toEqual([{ message: result.text, level: "info" }]);
    // Info-level stays a notification: no triggered-turn warning reaches the model.
    expect(warningsSent(session)).toHaveLength(0);
  });
});

// ─── AC6: the ready-map no-op, and the argument as operator input ────────────

describe("criterion 6: a ready map with nothing open is a no-op; an argument runs reconcile", () => {
  test("a ready map with nothing open gives the no-op message naming the argument form", async () => {
    const root = seedRepo({ readyForSpec: true });
    writeTask(root, "demo", "finished", "research", { state: "done" });
    const before = readFileSync(
      join(root, "docs", "tasks", "demo", "map.md"),
      "utf-8",
    );
    const session = fakeSession(root);

    const result = await session.handler("demo");

    expect(result.outcome).toBe("no-op");
    expect(result.ok).toBe(true);
    expect(result.reconciled).toBe(false);
    expect(result.text).toContain("/wayfinder <effort> [argument]");
    expect(result.text).toContain("ready for the specification");
    expect(result.dispatched).toEqual([]);
    expect(result.foreground).toBeNull();
    expect(session.sent).toHaveLength(0);
    expect(session.bus.requests).toHaveLength(0);
    expect(session.active).toEqual([]);
    expect(session.notifies.at(-1)?.message).toBe(result.text);
    expect(session.notifies.at(-1)?.level).toBe("info");
    // The no-op changes nothing.
    expect(
      readFileSync(join(root, "docs", "tasks", "demo", "map.md"), "utf-8"),
    ).toBe(before);
  });

  test("an argument on a ready map runs the reconciliation path with the text as operator input", async () => {
    const root = seedRepo({ readyForSpec: true });
    writeTask(root, "demo", "finished", "research", { state: "done" });
    const session = fakeSession(root);

    const result = await session.handler(
      "demo add a prototype task for the parser",
    );

    expect(result.outcome).toBe("pass");
    expect(result.reconciled).toBe(true);
    expect(result.foreground).toBeNull();
    expect(result.dispatched).toEqual([]);
    expect(session.sent).toHaveLength(1);
    const content = session.sent[0]!.message.content;
    expect(content).toContain("role: reconcile");
    expect(content).toContain("# Wayfinder Planning Resource, Reconcile");
    expect(content).toContain("map: docs/tasks/demo/map.md");
    expect(content).toContain("argument: add a prototype task for the parser");
    // The command itself does not clear the ready flag: adding a task through
    // the model's writers does that.
    expect(mapDocOf(root).data.ready_for_spec).toBe(true);
  });

  test("an open ready task or an unready map is never a no-op", async () => {
    // A ready flag with a ready research task: the task is still open.
    const withTask = seedRepo({ readyForSpec: true });
    writeTask(withTask, "demo", "still-open", "research");
    const sessionA = fakeSession(withTask);
    const runA = sessionA.handler("demo");
    await waitFor(() => sessionA.bus.requests.length === 1);
    expect(sessionA.bus.requests[0]!.nodeId).toBe("research.still-open");
    sessionA.bus.respond(0, OK_FIELDS("still-open"));
    const resultA = await runA;
    expect(resultA.outcome).toBe("pass");
    expect(resultA.reconciled).toBe(true);

    // Nothing open, but the map is not ready: the reconcile runs.
    const unready = seedRepo({ readyForSpec: false });
    const sessionB = fakeSession(unready);
    const resultB = await sessionB.handler("demo");
    expect(resultB.outcome).toBe("pass");
    expect(resultB.reconciled).toBe(true);
    expect(reconcileMessage(sessionB)).toBeDefined();
  });

  test("the argument reaches both the foreground instruction and the reconcile instruction", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const session = fakeSession(root);

    const result = await session.handler("demo focus on the API boundary");

    expect(result.outcome).toBe("pass");
    const human = humanInjection(session)!;
    expect(human.message.content).toContain(
      "argument: focus on the API boundary",
    );
    const reconcile = reconcileMessage(session)!;
    expect(reconcile.message.content).toContain(
      "argument: focus on the API boundary",
    );
  });
});

// ─── AC7: no journal, and no state kept between invocations ──────────────────

describe("criterion 7: wayfinder keeps no journal and no state between invocations", () => {
  test("a dispatched child writes no journal row and creates no journal or .work directory", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research");
    const session = fakeSession(root);

    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    expect("effort" in session.bus.requests[0]!).toBe(false);
    session.bus.respond(0, OK_FIELDS("ask-docs"));
    const result = await run;

    expect(result.completed).toEqual(["ask-docs"]);
    expect(existsSync(journalPath(root, "demo"))).toBe(false);
    expect(existsSync(join(root, "docs", "tasks", "demo", ".work"))).toBe(
      false,
    );
    expect(spendTotals("demo", root)).toEqual({
      effortCost: 0,
      ticketCost: 0,
      currentTicket: null,
    });
  });

  test("an invocation leaves an overlapping loop run's node-id sequence intact", async () => {
    resetDelegationNodeIds();
    expect(delegationNodeId("tdd", "one")).toBe("tdd.one");

    const root = seedRepo();
    writeTask(root, "demo", "ask-docs", "research");
    const session = fakeSession(root);
    const run = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, OK_FIELDS("ask-docs"));
    await run;

    // The loop's own sequence carries on from where it was: a wayfinder pass
    // neither resets it nor takes an id in its namespace.
    expect(delegationNodeId("tdd", "one")).toBe("tdd-2.one");
    resetDelegationNodeIds();
  });

  test("a second invocation re-derives the frontier from the tree instead of the first invocation", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "first", "research");
    const session = fakeSession(root);

    // First invocation: works the ready task and ends in the reconcile.
    const run1 = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 1);
    session.bus.respond(0, OK_FIELDS("first"));
    const result1 = await run1;
    expect(result1.dispatched).toEqual(["first"]);
    expect(result1.completed).toEqual(["first"]);
    expect(result1.reconciled).toBe(true);
    expect(session.sent).toHaveLength(1);

    // A new ready task appears; the next invocation sees only that one.
    writeTask(root, "demo", "second", "research");
    const run2 = session.handler("demo");
    await waitFor(() => session.bus.requests.length === 2);
    expect(session.bus.requests[1]!.nodeId).toBe("research.second");
    session.bus.respond(1, OK_FIELDS("second"));
    const result2 = await run2;
    expect(result2.dispatched).toEqual(["second"]);
    expect(result2.completed).toEqual(["second"]);
    expect(result2.reconciled).toBe(true);
    expect(session.sent).toHaveLength(2);

    // With nothing left ready, a third invocation dispatches nothing.
    const result3 = await session.handler("demo");
    expect(session.bus.requests).toHaveLength(2);
    expect(result3.dispatched).toEqual([]);
    expect(result3.completed).toEqual([]);
    expect(result3.reconciled).toBe(true);
    // The session's builder skips the stable layers it already sent, so the
    // third reconcile carries the task layer alone; nothing carried over from
    // the earlier passes but the tree's own state.
    expect(session.sent).toHaveLength(3);
    const thirdReconcile = session.sent[2]!.message.content;
    expect(thirdReconcile).toContain("effort: demo");
    expect(thirdReconcile).toContain("map: docs/tasks/demo/map.md");
    expect(thirdReconcile).not.toMatch(/^worked:/m);
    expect(existsSync(journalPath(root, "demo"))).toBe(false);

    // A fresh session derives the same empty frontier from the tree alone.
    const fresh = fakeSession(root);
    const result4 = await fresh.handler("demo");
    expect(result4.dispatched).toEqual([]);
    expect(result4.completed).toEqual([]);
    expect(result4.reconciled).toBe(true);
    expect(fresh.bus.requests).toHaveLength(0);
    expect(reconcileMessage(fresh)).toBeDefined();
  });
});

// ─── The registered command's session wiring ─────────────────────────────────

describe("the registered command wires the session's own seams", () => {
  test("triggers the main-thread turns, waits for idle, and waits for agent_end across a grilling", async () => {
    const root = seedRepo();
    writeTask(root, "demo", "grill-one", "grilling");
    const bus = new FakeBus();
    const sent: Array<{
      message: WayfinderMessage;
      options?: WayfinderMessageOptions;
    }> = [];
    const agentEnd: Array<() => void> = [];
    const notifies: Array<{ message: string; level?: string }> = [];
    let active: string[] = [];
    let idleCalls = 0;
    const commands = new Map<
      string,
      {
        description?: string;
        handler: (args: string, ctx: unknown) => Promise<void>;
      }
    >();

    registerWayfinderCommand({
      registerCommand: (
        name: string,
        options: {
          description?: string;
          handler: (args: string, ctx: unknown) => Promise<void>;
        },
      ) => commands.set(name, options),
      events: bus,
      getActiveTools: () => [...active],
      setActiveTools: (names: string[]) => {
        active = [...names];
      },
      sendMessage: (
        message: WayfinderMessage,
        options?: WayfinderMessageOptions,
      ) => {
        sent.push({ message, options });
      },
      on: (event: string, handler: () => void) => {
        if (event === "agent_end") agentEnd.push(handler);
        return () => {
          const index = agentEnd.indexOf(handler);
          if (index !== -1) agentEnd.splice(index, 1);
        };
      },
    } as unknown as Parameters<typeof registerWayfinderCommand>[0]);

    const run = commands.get(WAYFINDER_COMMAND)!.handler("demo", {
      cwd: root,
      hasUI: true,
      waitForIdle: async () => {
        idleCalls++;
      },
      ui: {
        notify: (message: string, level?: string) =>
          notifies.push({ message, level }),
      },
    });

    await waitFor(() => sent.length === 1 && agentEnd.length === 1);
    expect(sent[0]!.options).toEqual({ triggerTurn: true });
    expect(sent[0]!.message.customType).toBe(WAYFINDER_MESSAGE);
    for (const tool of wayfinderToolset()) expect(active, tool).toContain(tool);

    // The operator's grilling settles the task; the turn ends and the
    // registered command's agent_end seam resumes the state machine.
    const taskPath = join(
      root,
      "docs",
      "tasks",
      "demo",
      "tasks",
      "grill-one",
      "task.md",
    );
    writeFileSync(
      taskPath,
      readFileSync(taskPath, "utf-8").replace(
        "workflow_state: ready",
        "workflow_state: done",
      ),
    );
    for (const handler of [...agentEnd]) handler();

    await waitFor(() => sent.length === 2);
    await run;
    expect(agentEnd).toHaveLength(0);
    expect(idleCalls).toBe(2);
    expect(sent[1]!.message.content).toContain("role: reconcile");
    expect(sent[1]!.options).toEqual({ triggerTurn: true });
    // The completed pass notifies its one-line summary at info level.
    expect(notifies).toHaveLength(1);
    expect(notifies[0]!.level).toBe("info");
    expect(notifies[0]!.message).toContain("wayfinder: demo");
    expect(notifies[0]!.message).toContain("reconciled the map");
  });
});
