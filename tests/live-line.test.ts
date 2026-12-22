/**
 * The live footer line: the pure composition, the settings key, and the
 * event-triggered refresh.
 *
 * Three seams, in the order the ticket builds them:
 *
 * - the composition, a pure function of the phase, the position, the child and
 *   note slots, and the detail level (no tree, no terminal);
 * - the settings read, through the package's one settings seam (`pickSetting`
 *   over the project and global files);
 * - the refresh, which reads the effort named by the state pointer on a `tw_*`
 *   completion, a phase open, a phase close, and a session start, coalescing a
 *   burst into one read.
 *
 * The phase-state module is never recomputed here: fixtures choose the
 * position the composition is handed, and the refresh tests write an artifact
 * tree the module already knows how to read.
 */

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import taskWorkflow from "../src/pi.js";

import { composeLiveLine } from "../src/core/status-line.js";
import { readStatusSettings } from "../src/core/repo-gate.js";
import { skillEntry } from "../src/disclosure.js";
import {
  LIVE_STATUS_KEY,
  liveStateFor,
  refreshLiveLine,
  registerLiveLine,
  resetStatusDiagnosticMemory,
  type LiveStatusSurface,
} from "../src/live-line.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

const TICKET = (slug: string, workflowState: string) =>
  `---\ntype: ticket\nsubtype: feature\ntitle: ${slug}\nstatus: stable\nworkflow_state: ${workflowState}\nblocked_by: []\n---\n`;

/** One effort with a map, a published spec, and two tickets, one done. */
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
  write(join(dir, "tickets", "alpha", "ticket.md"), TICKET("alpha", "done"));
  write(join(dir, "tickets", "beta", "ticket.md"), TICKET("beta", "ready"));
  write(
    join(root, "docs", "tasks", "state.yaml"),
    `schema_version: 5\nmap: ${effort}\ntask: null\n`,
  );
}

interface RecordingSurface {
  setStatus: (key: string, text: string | undefined) => void;
  calls: Array<[string, string | undefined]>;
  notify: (message: string) => void;
  notifies: string[];
}

/** A recording status surface: what the footer was handed, and what was cleared. */
function surface(): RecordingSurface {
  const calls: Array<[string, string | undefined]> = [];
  const notifies: string[] = [];
  return {
    calls,
    notifies,
    setStatus: (key, text) => calls.push([key, text]),
    notify: (message) => notifies.push(message),
  };
}

function fixtureRoot(prefix: string): string {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "docs", "tasks"), { recursive: true });
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

const POSITION = {
  done: 1,
  total: 4,
  inFlight: { slug: "beta", type: "ticket" },
};

// ─── Criterion 1: the position sentence ──────────────────────────────────────

describe("the live line at position detail", () => {
  test("names the phase, the artifact in flight and the position in the total of that kind", () => {
    const line = composeLiveLine({
      phase: "implement-ticket",
      effort: "workflow-visibility",
      position: POSITION,
      detail: "position",
    });
    expect(line).toContain("implement-ticket");
    expect(line).toContain("beta");
    expect(line).toContain("ticket 2 of 4");
  });

  test("counts the artifact in flight as done plus the running one", () => {
    const line = composeLiveLine({
      phase: "implement-ticket",
      effort: "workflow-visibility",
      position: {
        done: 2,
        total: 5,
        inFlight: { slug: "gamma", type: "ticket" },
      },
      detail: "position",
    });
    expect(line).toContain("ticket 3 of 5");
  });
});

// ─── Criterion 2: the cumulative detail levels ───────────────────────────────

describe("the live line detail levels", () => {
  const input = {
    phase: "implement-ticket" as const,
    effort: "workflow-visibility",
    position: POSITION,
  };

  test("off clears the line", () => {
    expect(composeLiveLine({ ...input, detail: "off" })).toBe("");
  });

  test("phase draws the phase and drops the position", () => {
    const line = composeLiveLine({ ...input, detail: "phase" });
    expect(line).toContain("implement-ticket");
    expect(line).not.toContain("beta");
    expect(line).not.toContain("2 of 4");
  });

  test("detail adds the effort slug and the remaining count", () => {
    const line = composeLiveLine({ ...input, detail: "detail" });
    expect(line).toContain("workflow-visibility");
    expect(line).toContain("3 remaining");
  });
});

// ─── Criterion 3: the settings key ───────────────────────────────────────────

describe("the taskWorkflow.status.live settings key", () => {
  function settingsRepo(global: unknown, project: unknown) {
    const root = fixtureRoot("live-settings");
    const globalPath = join(root, "global", "settings.json");
    const projectPath = join(root, ".pi", "settings.json");
    if (global !== null) write(globalPath, JSON.stringify(global));
    if (project !== null) write(projectPath, JSON.stringify(project));
    return { root, globalPath, projectPath };
  }

  test("defaults to position when neither file names the key", () => {
    const { root, globalPath, projectPath } = settingsRepo(null, null);
    const read = readStatusSettings(root, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(read.live).toBe("position");
    expect(read.diagnostics).toEqual([]);
  });

  test("the project settings file wins over the user file", () => {
    const { root, globalPath, projectPath } = settingsRepo(
      { taskWorkflow: { status: { live: "off" } } },
      { taskWorkflow: { status: { live: "detail" } } },
    );
    const read = readStatusSettings(root, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(read.live).toBe("detail");
    expect(read.diagnostics).toEqual([]);
  });

  test("an unknown value falls back to the default and reports one diagnostic", () => {
    const { root, globalPath, projectPath } = settingsRepo(null, {
      taskWorkflow: { status: { live: "verbose" } },
    });
    const read = readStatusSettings(root, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(read.live).toBe("position");
    expect(read.diagnostics).toHaveLength(1);
    expect(read.diagnostics[0]).toContain("taskWorkflow.status.live");
  });

  test("a valid project value wins even when the user file carries an unknown one", () => {
    const { root, globalPath, projectPath } = settingsRepo(
      { taskWorkflow: { status: { live: "loud" } } },
      { taskWorkflow: { status: { live: "phase" } } },
    );
    const read = readStatusSettings(root, {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(read.live).toBe("phase");
    expect(read.diagnostics).toEqual([]);
  });
});

// ─── Criterion 4: clearing on close and with no phase ────────────────────────

describe("the live line clearance", () => {
  test("a session with no phase shows nothing", () => {
    const root = fixtureRoot("live-empty");
    seedEffort(root);
    expect(liveStateFor(root, [])).toBeNull();
    const ui = surface();
    refreshLiveLine(root, [], ui);
    expect(ui.calls).toEqual([[LIVE_STATUS_KEY, undefined]]);
  });

  test("a non-phase skill open shows nothing", () => {
    const root = fixtureRoot("live-non-phase");
    seedEffort(root);
    expect(
      liveStateFor(root, skillEntry("setup-workflow")!.toolset),
    ).toBeNull();
  });

  test("closing the phase clears the line", () => {
    const root = fixtureRoot("live-close");
    seedEffort(root);
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    expect(ui.calls.at(-1)![1]).toContain("implement-ticket");
    refreshLiveLine(root, [], ui);
    expect(ui.calls.at(-1)).toEqual([LIVE_STATUS_KEY, undefined]);
  });
});

// ─── Criterion 5: the trigger set and coalescing ─────────────────────────────

interface FakeExtensionApi {
  handlers: Record<string, Array<(...args: any[]) => any>>;
  activeTools: string[];
  getActiveTools(): string[];
  on(event: string, handler: (...args: any[]) => any): void;
}

function fakeExtensionApi(activeTools: string[] = []): FakeExtensionApi {
  const handlers: Record<string, Array<(...args: any[]) => any>> = {};
  return {
    handlers,
    activeTools,
    getActiveTools: () => [...activeTools],
    on(event, handler) {
      if (!handlers[event]) handlers[event] = [];
      handlers[event].push(handler);
    },
  };
}

function contextOf(cwd: string): any {
  return { cwd, ui: { setStatus: () => {}, notify: () => {} } };
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 5));

describe("the live line refresh triggers", () => {
  test("refreshes on a workflow tool completing, a phase open, a phase close and a session start", async () => {
    const root = fixtureRoot("live-triggers");
    const reads: string[] = [];
    const pi = fakeExtensionApi();
    const live = registerLiveLine(
      pi as unknown as ExtensionAPI,
      (readRoot): void => {
        reads.push(readRoot);
      },
    );
    const fire = async (event: string, payload: unknown): Promise<void> => {
      for (const handler of pi.handlers[event] ?? [])
        await handler(payload, contextOf(root));
      await flush();
    };

    // The entry's session-start handler schedules the first read through the
    // same controller the tool completions use.
    live.schedule(contextOf(root));
    await flush();
    expect(reads).toHaveLength(1);
    await fire("tool_execution_end", {
      type: "tool_execution_end",
      toolName: "tw_mark_done",
    });
    expect(reads).toHaveLength(2);
    await fire("tool_execution_end", {
      type: "tool_execution_end",
      toolName: "tw_open",
    });
    expect(reads).toHaveLength(3);
    await fire("tool_execution_end", {
      type: "tool_execution_end",
      toolName: "tw_close",
    });
    expect(reads).toHaveLength(4);
  });

  test("does not refresh on a tool that is not a workflow tool", async () => {
    const root = fixtureRoot("live-other-tools");
    let reads = 0;
    const pi = fakeExtensionApi();
    registerLiveLine(pi as unknown as ExtensionAPI, () => {
      reads++;
    });
    for (const toolName of ["read", "bash", "subagent", "write"]) {
      for (const handler of pi.handlers["tool_execution_end"] ?? []) {
        await handler(
          { type: "tool_execution_end", toolName },
          contextOf(root),
        );
      }
    }
    await flush();
    expect(reads).toBe(0);
  });

  test("coalesces a burst of completions into one read", async () => {
    const root = fixtureRoot("live-burst");
    let reads = 0;
    const pi = fakeExtensionApi();
    registerLiveLine(pi as unknown as ExtensionAPI, () => {
      reads++;
    });
    const handler = pi.handlers["tool_execution_end"]![0];
    for (const toolName of [
      "tw_mark_done",
      "tw_add_ticket",
      "tw_write_changelog",
      "tw_get",
    ]) {
      await handler({ type: "tool_execution_end", toolName }, contextOf(root));
    }
    expect(reads).toBe(0);
    await flush();
    expect(reads).toBe(1);
  });

  test("a stopped line drops a queued read and refuses later ones", async () => {
    const root = fixtureRoot("live-stop");
    let reads = 0;
    const pi = fakeExtensionApi();
    const live = registerLiveLine(pi as unknown as ExtensionAPI, () => {
      reads++;
    });

    // The read is queued, then the session ends before its timer fires.
    live.schedule(contextOf(root));
    live.stop();
    await flush();
    expect(reads).toBe(0);

    // A trigger that arrives after the stop draws nothing either.
    live.schedule(contextOf(root));
    await flush();
    expect(reads).toBe(0);
  });
});

// ─── Criterion 6: the position is read, never remembered ─────────────────────

describe("the live line position follows the artifacts", () => {
  test("a workflow tool writing an artifact is reflected on the next refresh", () => {
    const root = fixtureRoot("live-read");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;

    const before = liveStateFor(root, active);
    expect(before?.position.done).toBe(1);
    expect(before?.position.total).toBe(2);
    expect(before?.position.inFlight?.slug).toBe("beta");

    write(
      join(
        root,
        "docs",
        "tasks",
        "demo-effort",
        "tickets",
        "beta",
        "ticket.md",
      ),
      TICKET("beta", "done"),
    );

    const after = liveStateFor(root, active);
    expect(after?.position.done).toBe(2);
    expect(after?.position.total).toBe(2);
    expect(after?.position.inFlight).toBeNull();
  });

  test("the redrawn footer changes after the artifact write", () => {
    const root = fixtureRoot("live-redraw");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;
    const ui = surface();

    refreshLiveLine(root, active, ui);
    const first = ui.calls.at(-1)![1]!;
    expect(first).toContain("ticket 2 of 2");

    write(
      join(
        root,
        "docs",
        "tasks",
        "demo-effort",
        "tickets",
        "beta",
        "ticket.md",
      ),
      TICKET("beta", "done"),
    );

    refreshLiveLine(root, active, ui);
    const second = ui.calls.at(-1)![1]!;
    expect(second).toContain("2 of 2");
    expect(second).not.toContain("beta");
  });
});

// ─── Criterion 7: the composition is pure and cumulative ─────────────────────

describe("the composition as a pure function", () => {
  const base = {
    phase: "implement-ticket" as const,
    effort: "workflow-visibility",
    position: POSITION,
  };

  test("each level is a superset of the level below it", () => {
    const phase = composeLiveLine({ ...base, detail: "phase" });
    const position = composeLiveLine({ ...base, detail: "position" });
    const detail = composeLiveLine({ ...base, detail: "detail" });
    expect(position.startsWith(phase)).toBe(true);
    expect(detail.startsWith(position)).toBe(true);
  });

  test("children come before the note, and the note is always last", () => {
    const line = composeLiveLine({
      ...base,
      detail: "detail",
      children: "2 children running",
      note: "waiting on review",
    });
    expect(line.endsWith("waiting on review")).toBe(true);
    expect(line.indexOf("2 children running")).toBeLessThan(
      line.indexOf("waiting on review"),
    );
  });

  test("an empty child or note slot removes that segment", () => {
    const line = composeLiveLine({
      ...base,
      detail: "position",
      children: "",
      note: null,
    });
    expect(line).toBe(composeLiveLine({ ...base, detail: "position" }));
  });

  test("the answer is the line itself: there is no second, structured out-port", () => {
    const drawn = composeLiveLine({ ...base, detail: "detail", note: "n" });
    expect(drawn).toBe(
      "implement-ticket: beta (ticket 2 of 4) · workflow-visibility, 3 remaining · n",
    );
  });
});

// ─── Criterion 8: nothing is persisted ───────────────────────────────────────

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else out[path] = readFileSync(path, "utf-8");
    }
  };
  walk(dir);
  return out;
}

describe("the live line writes nothing", () => {
  test("a refresh leaves every file under docs/tasks byte-identical", () => {
    const root = fixtureRoot("live-nowrite");
    seedEffort(root);
    const tree = join(root, "docs", "tasks");
    const before = snapshot(tree);
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    refreshLiveLine(root, skillEntry("wayfinder")!.toolset, ui);
    refreshLiveLine(root, [], ui);
    expect(snapshot(tree)).toEqual(before);
  });
});

// ─── The extension entry registers the listeners ─────────────────────────────

describe("the extension entry", () => {
  test("registers the live-line session-start and tool-completion listeners", () => {
    const handlers: Record<string, Array<(...args: any[]) => any>> = {};
    const pi = {
      registerTool() {},
      registerCommand() {},
      registerEntryRenderer() {},
      appendEntry() {},
      on(event: string, handler: (...args: any[]) => any) {
        if (!handlers[event]) handlers[event] = [];
        handlers[event].push(handler);
      },
      getAllTools: () => [],
      getActiveTools: () => [],
    };
    taskWorkflow(pi as unknown as ExtensionAPI);
    expect(handlers["session_start"]?.length ?? 0).toBeGreaterThan(0);
    expect(handlers["tool_execution_end"]?.length ?? 0).toBeGreaterThan(0);
  });
});

describe("the footer honours the settings level", () => {
  test("off clears the footer even with a phase open", () => {
    const root = fixtureRoot("live-off");
    seedEffort(root);
    write(
      join(root, ".pi", "settings.json"),
      JSON.stringify({ taskWorkflow: { status: { live: "off" } } }),
    );
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    expect(ui.calls.at(-1)).toEqual([LIVE_STATUS_KEY, undefined]);
  });

  test("an unknown level draws the default and reports one diagnostic", () => {
    const root = fixtureRoot("live-unknown");
    seedEffort(root);
    write(
      join(root, ".pi", "settings.json"),
      JSON.stringify({ taskWorkflow: { status: { live: "loud" } } }),
    );
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    expect(ui.calls.at(-1)![1]).toContain("implement-ticket");
    expect(ui.notifies).toHaveLength(1);
    expect(ui.notifies[0]).toContain("taskWorkflow.status.live");
  });
});

// ─── The unknown-value diagnostic, reported once per session ─────────────────

describe("the unknown-value diagnostic", () => {
  /** One repo with an unknown `status.live` in its project settings. */
  function unknownValueRepo(value: string): { root: string; settings: string } {
    const root = fixtureRoot("live-diag");
    seedEffort(root);
    const settings = join(root, ".pi", "settings.json");
    write(
      settings,
      JSON.stringify({ taskWorkflow: { status: { live: value } } }),
    );
    return { root, settings };
  }

  const OPEN = (): string[] => skillEntry("implement-ticket")!.toolset;

  // A fresh session, so a report left in the module by an earlier test does not
  // suppress this one's.
  beforeEach(() => resetStatusDiagnosticMemory());

  test("two refreshes with the same unknown value report it once", () => {
    const { root } = unknownValueRepo("verbose");
    const ui = surface();
    refreshLiveLine(root, OPEN(), ui);
    refreshLiveLine(root, OPEN(), ui);
    expect(ui.notifies).toHaveLength(1);
    expect(ui.notifies[0]).toContain("taskWorkflow.status.live");
  });

  test("a changed unknown value reports again, naming the new value", () => {
    const { root, settings } = unknownValueRepo("verbose");
    const ui = surface();
    refreshLiveLine(root, OPEN(), ui);
    write(
      settings,
      JSON.stringify({ taskWorkflow: { status: { live: "chatty" } } }),
    );
    refreshLiveLine(root, OPEN(), ui);
    expect(ui.notifies).toHaveLength(2);
    expect(ui.notifies[1]).toContain("chatty");
  });

  test("a valid value reports nothing, however often it refreshes", () => {
    const { root } = unknownValueRepo("detail");
    const ui = surface();
    refreshLiveLine(root, OPEN(), ui);
    refreshLiveLine(root, OPEN(), ui);
    expect(ui.notifies).toEqual([]);
    expect(ui.calls.at(-1)![1]).toContain("implement-ticket");
  });

  test("neither the settings file nor the artifact tree is written to", () => {
    const { root, settings } = unknownValueRepo("verbose");
    const before = snapshot(join(root, ".pi"));
    const tree = join(root, "docs", "tasks");
    const beforeTree = snapshot(tree);
    const ui = surface();
    refreshLiveLine(root, OPEN(), ui);
    refreshLiveLine(root, OPEN(), ui);
    expect(snapshot(join(root, ".pi"))).toEqual(before);
    expect(snapshot(tree)).toEqual(beforeTree);
    expect(readFileSync(settings, "utf-8")).toContain("verbose");
    // The dedupe memory is the module's, so no file appeared to hold it.
    expect(readdirSync(root).sort()).toEqual([".git", ".pi", "docs"]);
  });

  test("the same value in a different scope reports again", () => {
    const { root, settings } = unknownValueRepo("verbose");
    const agentDir = join(root, "agent");
    const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
    const ui = surface();
    try {
      process.env.PI_CODING_AGENT_DIR = agentDir;
      refreshLiveLine(root, OPEN(), ui);
      // The typo moves from the project file to the user file: the value is the
      // same, the scope is not, so the operator hears about it once more.
      rmSync(settings);
      write(
        join(agentDir, "settings.json"),
        JSON.stringify({ taskWorkflow: { status: { live: "verbose" } } }),
      );
      refreshLiveLine(root, OPEN(), ui);
    } finally {
      if (previousAgentDir === undefined)
        delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    }
    expect(ui.notifies).toHaveLength(2);
    expect(ui.notifies[0]).toContain("project settings");
    expect(ui.notifies[1]).toContain("global settings");
  });

  test("a session start forgets the last report, so the next session reports once", async () => {
    const { root } = unknownValueRepo("verbose");
    const notifies: string[] = [];
    const handlers: Record<string, Array<(...args: any[]) => any>> = {};
    const pi = {
      registerTool() {},
      registerCommand() {},
      registerEntryRenderer() {},
      appendEntry() {},
      on(event: string, handler: (...args: any[]) => any) {
        (handlers[event] ??= []).push(handler);
      },
      getAllTools: () => [],
      getActiveTools: () => [],
    };
    taskWorkflow(pi as unknown as ExtensionAPI);
    const ctx = {
      cwd: root,
      ui: {
        setStatus() {},
        notify(message: string) {
          notifies.push(message);
        },
      },
    };
    const start = handlers["session_start"][0];
    // Two sessions in one process, the same typo in both: each reports it once.
    await start({ reason: "startup" }, ctx);
    await settle();
    await start({ reason: "startup" }, ctx);
    await settle();
    const statusNotifies = notifies.filter((message) =>
      message.includes("taskWorkflow.status.live"),
    );
    expect(statusNotifies).toHaveLength(2);
  });
});

/** Let the coalesced refresh run: one queued task behind one zero-delay timer. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}
