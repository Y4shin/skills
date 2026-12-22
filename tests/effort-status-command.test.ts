/**
 * `/effort-status`: the operator's rendered timeline of one effort.
 *
 * Three seams, in the order the ticket builds them:
 *
 * - the block renderer, a pure function of the phase state (no tree, no
 *   terminal: its output is asserted as lines);
 * - the effort resolver, which answers live-before-archive and refuses a
 *   missing or ambiguous name by naming the candidates;
 * - the command itself, driven through a real AgentSession, asserting one
 *   appended custom entry and no model message.
 *
 * The phase marks come from `src/core/phase-state.ts` and are never recomputed
 * here: the fixtures below only choose which state the renderer is handed.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

import {
  renderEffortBlock,
  renderEffortLine,
} from "../src/core/effort-view.js";
import type {
  ArtifactRow,
  EffortPhaseState,
  PhaseRow,
  PhaseStatus,
} from "../src/core/phase-state.js";
import taskWorkflow from "../src/pi.js";
import {
  EFFORT_STATUS_ENTRY,
  effortStatusView,
  registerEffortStatus,
} from "../src/status.js";
import { createTaskSession, type TaskSession } from "./integration/harness.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

function artifact(
  slug: string,
  done: boolean,
  workflowState: string | null = null,
): ArtifactRow {
  return {
    type: "ticket",
    slug,
    path: `docs/tasks/x/tickets/${slug}/ticket.md`,
    done,
    workflowState,
  };
}

function phase(
  name: PhaseRow["phase"],
  status: PhaseStatus,
  args: {
    done?: number;
    total?: number;
    artifacts?: ArtifactRow[];
    inFlight?: ArtifactRow | null;
  } = {},
): PhaseRow {
  const artifacts = args.artifacts ?? [];
  return {
    phase: name,
    status,
    done: args.done ?? 0,
    total: args.total ?? 0,
    inFlight: args.inFlight ?? artifacts.find((a) => !a.done) ?? null,
    artifacts,
  };
}

/** Three phases spanning every state: one through, one current, one not started. */
function mixedState(): EffortPhaseState {
  const beta = artifact("beta", false, "in-progress");
  const gamma = artifact("gamma", false, "ready");
  const delta = artifact("delta", false, "blocked");
  return {
    effort: "view",
    archived: false,
    through: false,
    phases: [
      phase("intake", "through", { done: 1, total: 1 }),
      phase("wayfinder", "through", { done: 2, total: 2 }),
      phase("implement-ticket", "current", {
        done: 1,
        total: 4,
        artifacts: [artifact("alpha", true, "done"), beta, gamma, delta],
        inFlight: beta,
      }),
      phase("finalize-effort", "not-started"),
      phase("archive", "not-started"),
    ],
  };
}

function archivedState(): EffortPhaseState {
  return {
    effort: "closed",
    archived: true,
    through: true,
    phases: [
      phase("intake", "through", { done: 1, total: 1 }),
      phase("wayfinder", "through"),
      phase("archive", "through"),
    ],
  };
}

// ─── The renderer: a pure function over the phase state ──────────────────────

describe("the effort block renderer", () => {
  test("marks a through, a current and a not-started phase distinguishably", () => {
    const lines = renderEffortBlock(mixedState());
    const line = (needle: string): string =>
      lines.find((l) => l.includes(needle)) ?? "";
    expect(line("intake")).toContain("[x]");
    expect(line("implement-ticket")).toContain("[~]");
    expect(line("finalize-effort")).toContain("[ ]");
    expect(line("finalize-effort")).toContain("not started");
  });

  test("lists every phase in the effort's own order", () => {
    const lines = renderEffortBlock(mixedState()).filter((l) =>
      /^ {2}\[.\] \w/.test(l),
    );
    expect(
      lines.map((l) => l.replace(/^\s*\[.\]\s*/, "").split(/\s+/)[0]),
    ).toEqual([
      "intake",
      "wayfinder",
      "implement-ticket",
      "finalize-effort",
      "archive",
    ]);
  });

  test("expands the current phase's artifacts, with done, in flight and next visible", () => {
    const lines = renderEffortBlock(mixedState());
    const artifactLine = (slug: string): string =>
      lines.find((l) => l.includes(` ${slug} `)) ?? "";
    expect(artifactLine("alpha")).toContain("[x]");
    expect(artifactLine("alpha")).toContain("done");
    expect(artifactLine("beta")).toContain("[~]");
    expect(artifactLine("beta")).toContain("in progress");
    expect(artifactLine("gamma")).toContain("[>]");
    expect(artifactLine("gamma")).toContain("next");
    expect(artifactLine("delta")).toContain("[ ]");
    expect(artifactLine("delta")).toContain("blocked");
  });

  test("the block and the one line name the same in-flight artifact", () => {
    // The phase state names the artifact in flight; the block must read that
    // answer, not a second rule of its own, so a current phase whose artifact
    // carries no "in-progress" workflow state still draws as in flight and the
    // one-line text and the block agree.
    const map = artifact("map", false, "ready");
    const state: EffortPhaseState = {
      effort: "view",
      archived: false,
      through: false,
      phases: [
        phase("intake", "through", { done: 1, total: 1 }),
        phase("wayfinder", "current", {
          done: 0,
          total: 1,
          artifacts: [map],
          inFlight: map,
        }),
        phase("to-spec", "not-started"),
      ],
    };
    const block =
      renderEffortBlock(state).find((line) => line.includes(" map ")) ?? "";
    expect(block).toContain("[~]");
    expect(block).toContain("in progress");
    expect(renderEffortLine(state)).toContain("map in progress");
  });

  test("expands no artifact of a phase that is not current", () => {
    const lines = renderEffortBlock(mixedState());
    expect(lines.some((l) => l.includes("intake.md"))).toBe(false);
  });

  test("an archived effort renders every phase as through", () => {
    const lines = renderEffortBlock(archivedState());
    expect(lines[0]).toContain("archived");
    for (const name of ["intake", "wayfinder", "archive"]) {
      const line = lines.find((l) => /^ {2}\[.\] /.test(l) && l.includes(name));
      expect(line, name).toContain("[x]");
    }
    expect(lines.some((l) => l.includes("[~]") || l.includes("[ ]"))).toBe(
      false,
    );
  });
});

// ─── The block renderer, bounded by the width it is given ────────────────────

describe("the effort block renderer at a supplied width", () => {
  test("cuts every line to the width and never runs past it", () => {
    const lines = renderEffortBlock(mixedState(), 12);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(12);
  });

  test("a cut line ends with the ellipsis; a line that fits is left alone", () => {
    const marker = "…";
    const width = 12;
    const full = renderEffortBlock(mixedState());
    const cut = renderEffortBlock(mixedState(), width);
    cut.forEach((line, i) => {
      const original = full[i] ?? "";
      if (original.length <= width) {
        expect(line, original).toBe(original);
        return;
      }
      expect(line.endsWith(marker), line).toBe(true);
      // The cut keeps the line's own start, so the mark and the phase still read.
      expect(line.slice(0, -marker.length)).toBe(
        original.slice(0, width - marker.length),
      );
    });
    expect(cut.some((line) => line.endsWith(marker))).toBe(true);
  });

  test("a line exactly as long as the width is untouched", () => {
    const full = renderEffortBlock(mixedState());
    const header = full[0] ?? "";
    expect(header.length).toBeGreaterThan(0);
    const lines = renderEffortBlock(mixedState(), header.length);
    expect(lines[0]).toBe(header);
    for (const line of lines)
      expect(line.length).toBeLessThanOrEqual(header.length);
  });

  test("without a width, a long line comes back whole: the command's output is unchanged", () => {
    const longSlug = "a-ticket-with-a-much-longer-slug-than-the-terminal";
    const inFlight = artifact(longSlug, false, "in-progress");
    const state: EffortPhaseState = {
      effort: "view",
      archived: false,
      through: false,
      phases: [
        phase("intake", "through", { done: 1, total: 1 }),
        phase("implement-ticket", "current", {
          done: 0,
          total: 1,
          artifacts: [inFlight],
          inFlight,
        }),
      ],
    };
    const lines = renderEffortBlock(state);
    const line = lines.find((l) => l.includes(longSlug));
    expect(line, "the artifact's own line is drawn").toBeDefined();
    expect(line?.length ?? 0).toBeGreaterThan(40);
    expect(lines.some((l) => l.endsWith("…"))).toBe(false);
    // Byte-identical to the unwidened call the command path makes.
    expect(renderEffortBlock(state, undefined)).toEqual(lines);
  });
});

// ─── The resolver ────────────────────────────────────────────────────────────

const FIXTURE_MAP =
  "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n";

function seedEffort(
  root: string,
  name: string,
  opts: { archived?: boolean } = {},
): void {
  const dir = opts.archived
    ? join(root, "docs", "tasks", "archive", name)
    : join(root, "docs", "tasks", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "map.md"), FIXTURE_MAP, "utf-8");
}

describe("the effort resolver", () => {
  const roots: string[] = [];

  function fixtureTree(): string {
    const root = join(
      process.env.TMPDIR ?? "/tmp",
      `effort-status-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    );
    mkdirSync(join(root, "docs", "tasks"), { recursive: true });
    roots.push(root);
    return root;
  }

  test("a live effort resolves before an archived one of the same name", () => {
    const root = fixtureTree();
    seedEffort(root, "same-name");
    seedEffort(root, "same-name", { archived: true });
    const view = effortStatusView(root, "same-name");
    expect(view.kind).toBe("view");
    if (view.kind !== "view") return;
    expect(view.entry.archived).toBe(false);
  });

  test("an archived effort resolves when no live one holds the name", () => {
    const root = fixtureTree();
    seedEffort(root, "closed-effort", { archived: true });
    const view = effortStatusView(root, "closed-effort");
    expect(view.kind).toBe("view");
    if (view.kind !== "view") return;
    expect(view.entry.archived).toBe(true);
  });

  test("a name that matches several efforts is refused, naming every candidate", () => {
    const root = fixtureTree();
    seedEffort(root, "alpha-one");
    seedEffort(root, "alpha-two", { archived: true });
    const view = effortStatusView(root, "alpha");
    expect(view.kind).toBe("refused");
    if (view.kind !== "refused") return;
    expect(view.reason).toContain("alpha-one");
    expect(view.reason).toContain("alpha-two");
  });

  test("a missing name is refused, naming the candidates and guessing nothing", () => {
    const root = fixtureTree();
    seedEffort(root, "beta-effort");
    const view = effortStatusView(root, "beta");
    expect(view.kind).toBe("refused");
    if (view.kind !== "refused") return;
    expect(view.reason).toContain("beta-effort");
    // The refusal is a refusal: no block is produced for a guessed effort.
    expect(view.reason).not.toContain("[x]");
  });

  test("an empty name is refused without naming an effort", () => {
    const root = fixtureTree();
    seedEffort(root, "gamma-effort");
    const view = effortStatusView(root, "   ");
    expect(view.kind).toBe("refused");
  });
});

// ─── Registration: the command and its entry renderer ──────────────────────

interface RegisteredCommandLike {
  description?: string;
  handler: (args: string, ctx: unknown) => Promise<void>;
}

interface RegisteredRenderer {
  (entry: { data?: unknown }): { render: (width: number) => string[] };
}

interface FakePi {
  commands: Map<string, RegisteredCommandLike>;
  entries: Array<{ customType: string; data: unknown }>;
  renderers: Map<string, RegisteredRenderer>;
}

function fakePi(): FakePi {
  const fake: FakePi = {
    commands: new Map(),
    entries: [],
    renderers: new Map(),
  };
  registerEffortStatus({
    registerCommand: (name: string, options: RegisteredCommandLike) =>
      fake.commands.set(name, options),
    registerEntryRenderer: (customType: string, renderer: RegisteredRenderer) =>
      fake.renderers.set(customType, renderer),
    appendEntry: (customType: string, data?: unknown) =>
      fake.entries.push({ customType, data }),
  } as unknown as Parameters<typeof registerEffortStatus>[0]);
  return fake;
}

function commandContext(root: string, notifies: string[]): unknown {
  return {
    cwd: root,
    ui: { notify: (message: string) => notifies.push(message) },
  };
}

describe("the registered command", () => {
  test("is named, described, and appends exactly one entry", async () => {
    const root = join(
      process.env.TMPDIR ?? "/tmp",
      `effort-status-cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    );
    mkdirSync(join(root, "docs", "tasks"), { recursive: true });
    seedEffort(root, "live-effort");
    const pi = fakePi();
    const command = pi.commands.get("effort-status");
    expect(command, "the effort-status command is registered").toBeDefined();
    expect(command!.description ?? "").not.toBe("");
    const notifies: string[] = [];
    await command!.handler("live-effort", commandContext(root, notifies));
    expect(nodeEntries(pi)).toHaveLength(1);
    expect(notifies).toEqual([]);
    const data = pi.entries[0]!.data as {
      effort: string;
      archived: boolean;
      block: string[];
    };
    expect(data.effort).toBe("live-effort");
    expect(data.block.join("\n")).toContain("intake");
  });

  test("a refusal names the candidates and appends nothing", async () => {
    const root = join(
      process.env.TMPDIR ?? "/tmp",
      `effort-status-refuse-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    );
    mkdirSync(join(root, "docs", "tasks"), { recursive: true });
    seedEffort(root, "delta-one");
    seedEffort(root, "delta-two", { archived: true });
    const pi = fakePi();
    const notifies: string[] = [];
    await pi.commands
      .get("effort-status")!
      .handler("delta", commandContext(root, notifies));
    expect(nodeEntries(pi)).toHaveLength(0);
    expect(notifies).toHaveLength(1);
    expect(notifies[0]).toContain("delta-one");
    expect(notifies[0]).toContain("delta-two");
  });

  test("its entry renderer draws the block the command stored, and nothing else", () => {
    const pi = fakePi();
    const renderer = pi.renderers.get(EFFORT_STATUS_ENTRY);
    expect(
      renderer,
      "an entry renderer is registered for the entry type",
    ).toBeDefined();
    const block = ["effort x (live)", "  [x] intake           1/1"];
    const component = renderer!({
      data: { effort: "x", archived: false, block },
    });
    expect(component.render(120)).toEqual(block);
  });
});

/** The custom entries a fake extension API was handed, by the block's entry type. */
function nodeEntries(pi: FakePi): Array<{ customType: string; data: unknown }> {
  return pi.entries.filter((e) => e.customType === EFFORT_STATUS_ENTRY);
}

// ─── The command, through a real session ─────────────────────────────────────

const sessions: TaskSession[] = [];
afterEach(() => {
  while (sessions.length) sessions.pop()?.dispose();
});

async function session(): Promise<TaskSession> {
  const s = await createTaskSession({ extensions: [taskWorkflow] });
  sessions.push(s);
  return s;
}

/** The custom entries the command appended, in order. */
function statusEntries(
  s: TaskSession,
): Array<{ customType: string; data?: unknown }> {
  return s.sessionManager
    .getEntries()
    .filter(
      (e): e is Extract<typeof e, { type: "custom" }> => e.type === "custom",
    )
    .filter((e) => e.customType === EFFORT_STATUS_ENTRY);
}

describe("the /effort-status command", () => {
  test("appends one rendered block for a live effort, and starts no turn", async () => {
    const s = await session();
    seedEffort(s.cwd, "the-effort");
    await s.session.prompt("/effort-status the-effort");
    const entries = statusEntries(s);
    expect(entries).toHaveLength(1);
    const data = entries[0]!.data as { effort: string; block: string[] };
    expect(data.effort).toBe("the-effort");
    expect(data.block.join("\n")).toContain("intake");
    // No model message and no turn: the block is a custom entry, not context.
    expect(s.session.messages).toHaveLength(0);
    expect(s.events.some((e) => e.type === "agent_start")).toBe(false);
  });

  test("the appended block names the effort's phases with their marks", async () => {
    const s = await session();
    seedEffort(s.cwd, "the-effort");
    await s.session.prompt("/effort-status the-effort");
    const data = statusEntries(s)[0]!.data as { block: string[] };
    const block = data.block.join("\n");
    expect(block).toContain("[x] intake");
    expect(block).toContain("[x] wayfinder");
    expect(block).toContain("[~] to-spec");
    expect(block).toContain("not started");
  });

  test("an archived effort renders, every phase through", async () => {
    const s = await session();
    seedEffort(s.cwd, "closed", { archived: true });
    await s.session.prompt("/effort-status closed");
    const data = statusEntries(s)[0]!.data as {
      archived: boolean;
      block: string[];
    };
    expect(data.archived).toBe(true);
    expect(data.block.join("\n")).not.toContain("[ ]");
  });

  test("a missing effort is refused, changing nothing", async () => {
    const s = await session();
    seedEffort(s.cwd, "known-effort");
    await s.session.prompt("/effort-status nope");
    expect(statusEntries(s)).toHaveLength(0);
    expect(s.session.messages).toHaveLength(0);
  });
});

// ─── The documented command surface ──────────────────────────────────────────

describe("the package's documented command surface", () => {
  test("names /effort-status where the operator reads the surfaces", () => {
    const read = (path: string): string =>
      readFileSync(join(process.cwd(), path), "utf-8");
    // The README is where an operator learns the surfaces; the internals doc is
    // where the tool and command surface is enumerated.
    expect(read("README.md")).toContain("/effort-status");
    expect(
      read("skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md"),
    ).toContain("/effort-status");
  });
});
