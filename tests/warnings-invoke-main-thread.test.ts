/**
 * Every warning the package raises notifies the operator and, in a live
 * session, also reaches the main-thread agent as a message with a triggered
 * turn. Info-level notifications stay notifications, an operator stop sends no
 * model message, and print mode or a session with no message seam keeps the
 * notification only.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import factory from "../src/pi.js";
import { createLoopCommandHandler } from "../src/loop/command.js";
import { registerEffortStatus } from "../src/status.js";
import { gateTools } from "../src/tools/gates.js";
import {
  cleanupTempDirs,
  isolatedSettings,
  makeLoopRepo,
} from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

const extraRoots: string[] = [];

function extraDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  extraRoots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of extraRoots.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

interface SentMessage {
  message: { customType?: string; content?: string; display?: boolean };
  options?: { triggerTurn?: boolean };
}

function notificationLog(): Array<{
  message: string;
  level: string | undefined;
}> {
  return [];
}

interface StubExtensionAPI {
  tools: Array<{ name: string; execute?: (...args: any[]) => any }>;
  handlers: Record<string, Array<(...args: any[]) => any>>;
  notifications: Array<{ message: string; level: string | undefined }>;
  messages: SentMessage[];
  activeTools: string[];
  registerTool(tool: unknown): void;
  registerCommand(): void;
  registerEntryRenderer(): void;
  appendEntry(): void;
  on(event: string, handler: (...args: any[]) => any): void;
  getAllTools(): Array<{ name: string }>;
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
  sendMessage?: (
    message: SentMessage["message"],
    options?: SentMessage["options"],
  ) => void;
  exec?: (
    command: string,
    args: string[],
    options?: unknown,
  ) => Promise<unknown>;
  ui: { notify(message: string, level?: string): void };
}

function extensionStub(
  options: {
    tools?: Array<{ name: string }>;
    withSendMessage?: boolean;
    branch?: string;
  } = {},
): StubExtensionAPI {
  const tools: StubExtensionAPI["tools"] = (options.tools ?? []).map(
    (tool) => ({ ...tool }),
  );
  const handlers: StubExtensionAPI["handlers"] = {};
  const notifications = notificationLog();
  const messages: SentMessage[] = [];
  const activeTools: string[] = [];
  const stub: StubExtensionAPI = {
    tools,
    handlers,
    notifications,
    messages,
    activeTools,
    registerTool(tool: any) {
      tools.push(tool);
    },
    registerCommand() {},
    registerEntryRenderer() {},
    appendEntry() {},
    on(event, handler) {
      (handlers[event] ??= []).push(handler);
    },
    getAllTools() {
      return [...tools];
    },
    getActiveTools() {
      return [...activeTools];
    },
    setActiveTools(names) {
      activeTools.splice(0, activeTools.length, ...names);
    },
    ...(options.withSendMessage === true
      ? {
          sendMessage: (
            message: SentMessage["message"],
            sendOptions?: SentMessage["options"],
          ) => {
            messages.push({ message, options: sendOptions });
          },
        }
      : {}),
    exec: async (_command, _args, _options) => ({
      stdout: `${options.branch ?? "main"}\n`,
      stderr: "",
      code: 0,
    }),
    ui: {
      notify(message: string, level?: string) {
        notifications.push({ message, level });
      },
    },
  };
  return stub;
}

function makeExtensionRepo(
  options: { origin?: string; settings?: unknown } = {},
): string {
  const repo = extraDir("warning-ext-repo");
  writeFile(
    join(repo, ".git", "config"),
    options.origin === undefined
      ? ""
      : `[remote "origin"]\n\turl = ${options.origin}\n`,
  );
  if (options.settings !== undefined) {
    writeFile(
      join(repo, ".pi", "settings.json"),
      JSON.stringify(options.settings),
    );
  }
  return repo;
}

let previousCwd = "";
let previousAgentDir: string | undefined;
let agentDir = "";

beforeEach(() => {
  previousCwd = process.cwd();
  previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  agentDir = extraDir("warning-ext-agent");
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(() => {
  process.chdir(previousCwd);
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
});

function useGlobalPatterns(patterns: string[]): void {
  writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({ taskWorkflow: { disableOnRepo: patterns } }),
  );
}

const WORK_PATTERNS = ["^github\\.com[:/]QNCGmbH/.*$"];

// ─── The loop command's warning path ─────────────────────────────────────────

describe("the loop command's warning path", () => {
  test("a refusal in a live session notifies the operator and sends the warning to the main thread with a triggered turn", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      appendEntry: () => {},
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    expect(messages[0]!.message.content ?? "").toContain(report.text);
    expect(messages[0]!.message.content ?? "").toContain(
      "Investigate the cause and propose a fix",
    );
  });

  test("an operator stop notifies the operator and sends no model message", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const controller = new AbortController();
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      stop: controller.signal,
      appendEntry: () => {},
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });
    controller.abort();

    const report = await handler("demo", { hasUI: true });

    expect(report.stopped).toBe(true);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.message).toBe(report.text);
    expect(messages).toEqual([]);
  });

  test("print mode notifies the operator and sends no model message", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: false,
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });

    const report = await handler("demo", { hasUI: false });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
    expect(messages).toEqual([]);
  });

  test("a session with no message seam keeps the notification only", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      notify: (message, level) => notifications.push({ message, level }),
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
  });
});

// ─── The extension's session warnings ────────────────────────────────────────

describe("the extension's warnings", () => {
  test("missing-subagent warnings reach the main thread with a triggered turn and stay notifications too", async () => {
    const repo = makeExtensionRepo();
    process.chdir(repo);
    const stub = extensionStub({ withSendMessage: true });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    await stub.handlers["session_start"][0](
      { type: "session_start", reason: "startup" },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(stub.messages.length).toBeGreaterThanOrEqual(2);
    for (const message of stub.messages) {
      expect(message.options).toEqual({ triggerTurn: true });
      expect(message.message.display).toBe(true);
    }
    const contents = stub.messages
      .map((m) => m.message.content ?? "")
      .join("\n");
    expect(contents).toContain("pi-subagents is not installed");
    expect(contents).toContain("pi-telemetry is not installed");
    for (const text of [
      "pi-subagents is not installed",
      "pi-telemetry is not installed",
    ]) {
      expect(
        stub.notifications.some(
          (n) => n.message.includes(text) && n.level === "warning",
        ),
        `the operator sees ${text}`,
      ).toBe(true);
    }
  });

  test("an info-level notification stays a notification and sends no model message", async () => {
    useGlobalPatterns([]);
    writeFile(
      join(agentDir, "settings.json"),
      JSON.stringify({ taskWorkflow: { disableOnRepo: "not-an-array" } }),
    );
    const repo = makeExtensionRepo();
    process.chdir(repo);
    const stub = extensionStub({
      withSendMessage: true,
      tools: [{ name: "subagent" }, { name: "submit_feedback" }],
    });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    await stub.handlers["session_start"][0](
      { type: "session_start", reason: "startup" },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(stub.notifications.some((n) => n.level === "info")).toBe(true);
    expect(stub.messages).toEqual([]);
  });

  test("a spawn-guard pass-through diagnostic stays an info-level notification and sends no model message", async () => {
    const repo = makeExtensionRepo({
      settings: { taskWorkflow: { git: { profile: "bogus" } } },
    });
    process.chdir(repo);
    const stub = extensionStub({ withSendMessage: true, branch: "ticket/one" });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    const result = await stub.handlers["tool_call"][0](
      {
        type: "tool_call",
        toolCallId: "call-1",
        toolName: "subagent",
        input: {
          agent: "tdd-worker",
          task: "do the thing",
          args: { effort: "demo", ticket: "one" },
        },
      },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(result).toBeUndefined();
    expect(stub.messages).toEqual([]);
    expect(
      stub.notifications.some(
        (n) =>
          n.message.includes("task-workflow spawn guard:") &&
          n.level === "info",
      ),
    ).toBe(true);
    expect(
      stub.notifications.some(
        (n) =>
          n.message.includes("task-workflow spawn guard:") &&
          n.level === "warning",
      ),
    ).toBe(false);
  });

  test("the gated skill-invocation warning reaches the main thread with a triggered turn", async () => {
    useGlobalPatterns(WORK_PATTERNS);
    const repo = makeExtensionRepo({
      origin: "git@github.com:QNCGmbH/openai.git",
    });
    process.chdir(repo);
    const stub = extensionStub({ withSendMessage: true });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    const result = await stub.handlers["input"][0](
      { type: "input", text: "/skill:implement-ticket", source: "interactive" },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(result).toEqual({ action: "handled" });
    expect(stub.messages).toHaveLength(1);
    expect(stub.messages[0]!.options).toEqual({ triggerTurn: true });
    expect(stub.messages[0]!.message.content ?? "").toContain(
      "not loading implement-ticket",
    );
    expect(
      stub.notifications.some(
        (n) =>
          n.message.includes("not loading implement-ticket") &&
          n.level === "warning",
      ),
    ).toBe(true);
  });

  test("the skill-strip warning reaches the main thread with a triggered turn", async () => {
    useGlobalPatterns(WORK_PATTERNS);
    const repo = makeExtensionRepo({
      origin: "git@github.com:QNCGmbH/openai.git",
    });
    process.chdir(repo);
    const stub = extensionStub({ withSendMessage: true });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    const result = await stub.handlers["before_agent_start"][0](
      { systemPrompt: "NO SKILLS BLOCK" },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(result.systemPrompt).toBe("NO SKILLS BLOCK");
    expect(stub.messages).toHaveLength(1);
    expect(stub.messages[0]!.options).toEqual({ triggerTurn: true });
    expect(stub.messages[0]!.message.content ?? "").toContain("skill-strip:");
  });

  test("print mode sends no model message for a warning and keeps the notification", async () => {
    const repo = makeExtensionRepo();
    process.chdir(repo);
    const stub = extensionStub({ withSendMessage: true });
    factory(stub as unknown as Parameters<typeof factory>[0]);

    await stub.handlers["session_start"][0](
      { type: "session_start", reason: "startup" },
      { cwd: repo, hasUI: false, ui: stub.ui },
    );

    expect(stub.messages).toEqual([]);
    expect(stub.notifications.some((n) => n.level === "warning")).toBe(true);
  });

  test("a session with no message seam keeps the notification only", async () => {
    const repo = makeExtensionRepo();
    process.chdir(repo);
    const stub = extensionStub();
    factory(stub as unknown as Parameters<typeof factory>[0]);

    await stub.handlers["session_start"][0](
      { type: "session_start", reason: "startup" },
      { cwd: repo, hasUI: true, ui: stub.ui },
    );

    expect(stub.notifications.some((n) => n.level === "warning")).toBe(true);
    expect(stub.messages).toEqual([]);
  });
});

// ─── The gate refusal and the effort-status refusal ──────────────────────────

describe("the tool and command warnings", () => {
  test("the gate refusal in tw_open reaches the main thread with a triggered turn", async () => {
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const result = (await gateTools(true).tw_open.execute(
      { skill: "wayfinder", effort: "ready-effort" },
      {
        directory: extraDir("warning-gate"),
        getActiveTools: () => ["tw_open", "tw_close"],
        setActiveTools: () => {},
        notify: (message, level) => notifications.push({ message, level }),
        hasUI: true,
        sendMessage: (message, options) => {
          messages.push({ message, options });
        },
      },
    )) as { details: Record<string, unknown> };

    expect(result.details.opened).toBe(false);
    expect(notifications).toEqual([
      {
        message:
          "task-workflow is gated in this work repo; not opening wayfinder",
        level: "warning",
      },
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    expect(messages[0]!.message.content ?? "").toContain(
      "not opening wayfinder",
    );
  });

  test("the gate refusal sends no message in print mode or without a message seam", async () => {
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const print = (await gateTools(true).tw_open.execute(
      { skill: "wayfinder", effort: "ready-effort" },
      {
        directory: extraDir("warning-gate"),
        notify: (message, level) => notifications.push({ message, level }),
        hasUI: false,
        sendMessage: (message, options) => {
          messages.push({ message, options });
        },
      },
    )) as { details: Record<string, unknown> };
    expect(print.details.opened).toBe(false);
    expect(messages).toEqual([]);
    expect(notifications).toHaveLength(1);

    const noSeamNotifications = notificationLog();
    const noSeam = (await gateTools(true).tw_open.execute(
      { skill: "wayfinder", effort: "ready-effort" },
      {
        directory: extraDir("warning-gate"),
        notify: (message, level) =>
          noSeamNotifications.push({ message, level }),
        hasUI: true,
      },
    )) as { details: Record<string, unknown> };
    expect(noSeam.details.opened).toBe(false);
    expect(noSeamNotifications).toHaveLength(1);
  });

  test("the /effort-status refusal reaches the main thread with a triggered turn", async () => {
    const root = extraDir("warning-status");
    writeFile(
      join(root, "docs", "tasks", "alpha-one", "map.md"),
      "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n",
    );
    const commands = new Map<
      string,
      { handler: (args: string, ctx: unknown) => Promise<void> }
    >();
    const messages: SentMessage[] = [];
    registerEffortStatus({
      registerCommand: (
        name: string,
        options: { handler: (args: string, ctx: unknown) => Promise<void> },
      ) => commands.set(name, options),
      registerEntryRenderer: () => {},
      appendEntry: () => {},
      sendMessage: (
        message: SentMessage["message"],
        options?: SentMessage["options"],
      ) => messages.push({ message, options }),
    } as unknown as Parameters<typeof registerEffortStatus>[0]);
    const notifications = notificationLog();

    await commands.get("effort-status")!.handler("nope", {
      cwd: root,
      hasUI: true,
      ui: {
        notify: (message: string, level?: string) =>
          notifications.push({ message, level }),
      },
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    expect(messages[0]!.message.content ?? "").toContain("effort-status:");
    expect(messages[0]!.message.content ?? "").toContain("alpha-one");
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.level).toBe("warning");
  });

  test("the /effort-status refusal sends no message in print mode", async () => {
    const root = extraDir("warning-status");
    writeFile(
      join(root, "docs", "tasks", "alpha-one", "map.md"),
      "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n",
    );
    const commands = new Map<
      string,
      { handler: (args: string, ctx: unknown) => Promise<void> }
    >();
    const messages: SentMessage[] = [];
    registerEffortStatus({
      registerCommand: (
        name: string,
        options: { handler: (args: string, ctx: unknown) => Promise<void> },
      ) => commands.set(name, options),
      registerEntryRenderer: () => {},
      appendEntry: () => {},
      sendMessage: (
        message: SentMessage["message"],
        options?: SentMessage["options"],
      ) => messages.push({ message, options }),
    } as unknown as Parameters<typeof registerEffortStatus>[0]);
    const notifications = notificationLog();

    await commands.get("effort-status")!.handler("nope", {
      cwd: root,
      hasUI: false,
      ui: {
        notify: (message: string, level?: string) =>
          notifications.push({ message, level }),
      },
    });

    expect(messages).toEqual([]);
    expect(notifications).toHaveLength(1);
  });
});
