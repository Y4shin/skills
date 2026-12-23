/**
 * `/effort-loop`: the command registration, the report it returns, and the
 * nothing-written property.
 *
 * The command is read-only in this ticket: it derives the loop state from the
 * artifact tree, runs the mechanical preflight, reads the ticket budget, and
 * reports. No delegation is dispatched and nothing on disk changes.
 */

import {
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import {
  createLoopCommandHandler,
  registerLoopCommand,
  shellRunner,
} from "../src/loop/command.js";
import taskWorkflow from "../src/pi.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function seedState(root: string, map: string | null): void {
  write(
    join(root, "docs", "tasks", "state.yaml"),
    `schema_version: 5\nmap: ${map ?? "null"}\ntask: null\n`,
  );
}

function seedEffort(root: string, effort = "demo-effort"): void {
  const dir = join(root, "docs", "tasks", effort);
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
    "---\ntype: ticket\nsubtype: feature\ntitle: One\nstatus: stable\nworkflow_state: ready\nblocked_by: []\n---\n",
  );
}

/** A settings pair whose files are absent unless written. */
function emptySettings(): {
  globalSettingsPath: string;
  projectSettingsPath: string;
} {
  const dir = tempDir("loop-cmd-settings");
  return {
    globalSettingsPath: join(dir, "global", "settings.json"),
    projectSettingsPath: join(dir, "project", ".pi", "settings.json"),
  };
}

/** A stable snapshot of every file under a directory, for the nothing-written assertion. */
function snapshot(dir: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push([relative(dir, path), readFileSync(path, "utf-8")]);
    }
  };
  walk(dir);
  return out;
}

afterAll(cleanupTempDirs);

// ─── Registration ────────────────────────────────────────────────────────────

interface RegisteredCommand {
  description?: string;
  handler: (args: string, ctx: unknown) => Promise<void>;
}

describe("the /effort-loop command registration", () => {
  test("registers a named, described command", async () => {
    const commands = new Map<string, RegisteredCommand>();
    registerLoopCommand({
      registerCommand: (name: string, options: RegisteredCommand) =>
        commands.set(name, options),
    } as unknown as Parameters<typeof registerLoopCommand>[0]);
    const command = commands.get("effort-loop");
    expect(command).toBeDefined();
    expect(command!.description ?? "").not.toBe("");
  });

  test("the extension registers it in both gate states", async () => {
    const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
    const previousCwd = process.cwd();
    try {
      const agentDir = tempDir("loop-gate-agent");
      write(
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
        const repo = tempDir(`loop-gate-${label}`);
        write(
          join(repo, ".git", "config"),
          `[remote "origin"]\n\turl = ${origin}\n`,
        );
        seedState(repo, null);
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
        expect(registered, label).toContain("effort-loop");
      }
    } finally {
      process.chdir(previousCwd);
      if (previousAgentDir === undefined)
        delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    }
  });
});

// ─── The machinery the registered command wires ──────────────────────────────

describe("the shell command runner", () => {
  test("a command the exec seam killed on its timeout is a non-zero exit, not a pass", async () => {
    const run = shellRunner(
      async () => ({ stdout: "", stderr: "", code: 0, killed: true }),
      "/tmp",
    );
    const outcome = await run("sleep 30", 300);
    expect(outcome.code).toBe(124);
    expect(outcome.output).toContain("300ms timeout");
  });

  test("a command that exits cleanly keeps its exit status and merged output", async () => {
    const run = shellRunner(
      async () => ({
        stdout: "done\n",
        stderr: "noise\n",
        code: 0,
        killed: false,
      }),
      "/tmp",
    );
    const outcome = await run("true", 300);
    expect(outcome.code).toBe(0);
    expect(outcome.output).toBe("noise\ndone");
  });
});

// ─── The report ──────────────────────────────────────────────────────────────

describe("the /effort-loop report", () => {
  test("names the state, reason codes, eligible ticket, and budget from the args effort", async () => {
    const root = tempDir("loop-report");
    seedState(root, "demo-effort");
    seedEffort(root);
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("demo-effort", {});
    expect(report.ok).toBe(true);
    expect(report.effort).toBe("demo-effort");
    expect(report.state).toBe("open-tickets");
    expect(report.stateHolds).toEqual(["tickets-unfinished"]);
    expect(report.eligible).toBe("one");
    expect(report.ticketBudget).toBe(5);
    expect(report.preflightHolds).toEqual([]);
    expect(report.text).toContain("open-tickets");
    expect(report.text).toContain("tickets-unfinished");
    expect(report.text).toContain("one");
    expect(report.text).toContain("budget: 5");
  });

  test("defaults the effort to the state file's map pointer when no argument is given", async () => {
    const root = tempDir("loop-default");
    seedState(root, "demo-effort");
    seedEffort(root);
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("", {});
    expect(report.ok).toBe(true);
    expect(report.effort).toBe("demo-effort");
    expect(report.state).toBe("open-tickets");
  });

  test("an unresolvable effort is refused, naming the candidates", async () => {
    const root = tempDir("loop-refuse");
    seedState(root, null);
    seedEffort(root, "alpha-one");
    seedEffort(root, "alpha-two");
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("nope", {});
    expect(report.ok).toBe(false);
    expect(report.refusal).toContain("alpha-one");
    expect(report.refusal).toContain("alpha-two");
    expect(report.text).toContain("alpha-one");
  });

  test("names an unresolved effort when no argument is given and the state pointer is null", async () => {
    const root = tempDir("loop-no-effort");
    seedState(root, null);
    seedEffort(root, "only-one");
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("", {});
    expect(report.ok).toBe(false);
    expect(report.refusal).toContain("only-one");
  });

  test("names a preflight refusal in prose and by reason code", async () => {
    const root = tempDir("loop-preflight");
    seedState(root, "demo-effort");
    const dir = join(root, "docs", "tasks", "demo-effort");
    write(
      join(dir, "map.md"),
      "---\ntype: map\ntitle: Map\nstatus: stable\n---\n",
    );
    write(
      join(dir, "spec.md"),
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n",
    );
    // No architecture document: a feature effort is refused by name.
    write(
      join(dir, "tickets", "one", "ticket.md"),
      "---\ntype: ticket\nsubtype: feature\ntitle: One\nstatus: stable\nworkflow_state: ready\nblocked_by: []\n---\n",
    );
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("demo-effort", {});
    expect(report.ok).toBe(false);
    expect(report.preflightHolds).toContain("no-architecture");
    expect(report.refusal).toContain("architecture");
    expect(report.text).toContain("no-architecture");
  });

  test("a named ticket is checked by preflight", async () => {
    const root = tempDir("loop-ticket-arg");
    seedState(root, "demo-effort");
    seedEffort(root);
    write(
      join(
        root,
        "docs",
        "tasks",
        "demo-effort",
        "tickets",
        "human",
        "ticket.md",
      ),
      "---\ntype: ticket\nsubtype: feature\ntitle: Human\nstatus: stable\nworkflow_state: ready\nmode: human\nblocked_by: []\n---\n",
    );
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("demo-effort human", {});
    expect(report.preflightHolds).toContain("ticket-human-owned");
    expect(report.refusal).toContain("human-owned");
  });

  test("reads the ticket budget from the project settings over the user settings", async () => {
    const root = tempDir("loop-budget");
    seedState(root, "demo-effort");
    seedEffort(root);
    const settings = emptySettings();
    write(
      settings.globalSettingsPath,
      JSON.stringify({ taskWorkflow: { loop: { ticketBudget: 9 } } }),
    );
    write(
      settings.projectSettingsPath,
      JSON.stringify({ taskWorkflow: { loop: { ticketBudget: 2 } } }),
    );
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: settings,
    });
    const report = await handler("demo-effort", {});
    expect(report.ticketBudget).toBe(2);
    expect(report.text).toContain("budget: 2");
  });

  test("a malformed budget reports the default and carries the diagnostic", async () => {
    const root = tempDir("loop-budget-bad");
    seedState(root, "demo-effort");
    seedEffort(root);
    const settings = emptySettings();
    write(
      settings.projectSettingsPath,
      JSON.stringify({ taskWorkflow: { loop: { ticketBudget: "lots" } } }),
    );
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: settings,
    });
    const report = await handler("demo-effort", {});
    expect(report.ticketBudget).toBe(5);
    expect(report.budgetDiagnostics).toHaveLength(1);
    expect(report.text).toContain("taskWorkflow.loop.ticketBudget");
  });

  test("the registered handler reports through the session UI", async () => {
    const root = tempDir("loop-ui");
    seedState(root, "demo-effort");
    seedEffort(root);
    const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = tempDir("loop-ui-agent");
    try {
      const commands = new Map<string, RegisteredCommand>();
      registerLoopCommand({
        registerCommand: (name: string, options: RegisteredCommand) =>
          commands.set(name, options),
      } as unknown as Parameters<typeof registerLoopCommand>[0]);
      const notifies: string[] = [];
      await commands.get("effort-loop")!.handler("demo-effort", {
        cwd: root,
        ui: { notify: (message: string) => notifies.push(message) },
      });
      expect(notifies).toHaveLength(1);
      expect(notifies[0]).toContain("open-tickets");
    } finally {
      if (previousAgentDir === undefined)
        delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    }
  });

  test("the command reports and writes nothing", async () => {
    const root = tempDir("loop-readonly");
    seedState(root, "demo-effort");
    seedEffort(root);
    write(
      join(root, "docs", "tasks", "demo-effort", "review.md"),
      "---\ntype: review\ntitle: Review\n---\n",
    );
    const before = snapshot(join(root, "docs", "tasks"));
    const handler = createLoopCommandHandler({
      cwd: root,
      settingsDeps: emptySettings(),
    });
    const report = await handler("demo-effort", {});
    expect(report.text).not.toBe("");
    expect(snapshot(join(root, "docs", "tasks"))).toEqual(before);
    expect(
      readFileSync(join(root, "docs", "tasks", "state.yaml"), "utf-8"),
    ).toContain("schema_version: 5");
  });
});
