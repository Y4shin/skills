/**
 * `tw_effort_state`: the same effort timeline inside an answer.
 *
 * One presentation surface, two reach paths. `/effort-status` appends a custom
 * entry that never enters model context; this tool answers with one line of
 * text and draws the same block through its result renderer. The seams this
 * file pins, in the ticket's order:
 *
 * - the tool's text result, one line naming the effort, its current phase and
 *   the position inside it (the model's only cost);
 * - the structured details, carrying the full phase state;
 * - the result renderer, drawing the block the command draws, from the same
 *   pure renderer;
 * - the refusal, the command's own wording, as an error result naming the
 *   candidates;
 * - an archived effort, every phase through;
 * - the package's tool surface and documentation.
 *
 * Every fixture is a real tree on disk, read through the same scan the command
 * reads, so the two surfaces are compared against one source.
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { ALWAYS_DECLARED } from "../src/disclosure.js";
import { PHASES, type EffortPhaseState } from "../src/core/phase-state.js";
import taskWorkflow from "../src/pi.js";
import { createTools } from "../src/pi.js";
import { effortStatusView } from "../src/status.js";
import {
  call,
  createTaskSession,
  reply,
  type TaskSession,
} from "./integration/harness.js";

// ─── Fixtures: a real effort tree on disk ───────────────────────────────────

const roots: string[] = [];

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

/** One frontmatter document, in the shape the artifact parser reads. */
function doc(fields: Record<string, string | boolean>): string {
  const lines = Object.entries(fields).map(
    ([key, value]) => `${key}: ${String(value)}`,
  );
  return `---\n${lines.join("\n")}\n---\n\n# ${String(fields.title ?? "Document")}\n`;
}

function write(path: string, text: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text, "utf-8");
}

interface SeedOptions {
  /** How many implementation tickets the effort holds. */
  tickets?: number;
  /** How many of those tickets are done. */
  done?: number;
  /** Seed the effort under the archive instead of the live tree. */
  archived?: boolean;
}

/**
 * One effort with a ready map, a stable spec and architecture, and a ticket
 * graph: mid `implement-ticket` by default, so the current phase has a
 * position worth naming.
 */
function seedEffort(
  root: string,
  name: string,
  options: SeedOptions = {},
): string {
  const dir = options.archived
    ? join(root, "docs", "tasks", "archive", name)
    : join(root, "docs", "tasks", name);
  // The archive move deprecates the map and its done items; the spec keeps
  // its status, and the architecture is a living document like the spec.
  const itemStatus = options.archived ? "deprecated" : "stable";
  write(
    join(dir, "map.md"),
    doc({
      type: "map",
      title: "Map",
      ready_for_spec: true,
      status: itemStatus,
    }),
  );
  write(
    join(dir, "spec.md"),
    doc({ type: "spec", title: "Spec", status: "stable" }),
  );
  write(
    join(dir, "architecture.md"),
    doc({ type: "architecture", title: "Architecture", status: "stable" }),
  );
  const total = options.tickets ?? 3;
  const done = options.done ?? 1;
  for (let i = 0; i < total; i += 1) {
    const slug = `ticket-${String.fromCharCode(97 + i)}`;
    write(
      join(dir, "tickets", slug, "ticket.md"),
      doc({
        type: "ticket",
        subtype: "feature",
        title: slug,
        status: itemStatus,
        workflow_state:
          i < done ? "done" : i === done ? "in-progress" : "ready",
      }),
    );
  }
  return dir;
}

function fixtureTree(): string {
  const root = mkdtempSync(join(tmpdir(), "effort-state-tool-"));
  mkdirSync(join(root, "docs", "tasks"), { recursive: true });
  roots.push(root);
  return root;
}

// ─── The text result: one line, the model's only cost ───────────────────────

describe("the effort-state tool's text result", () => {
  test("is one line naming the effort, the current phase and the position", async () => {
    const root = fixtureTree();
    seedEffort(root, "alpha");
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "alpha" },
      { directory: root },
    )) as {
      text: string;
    };
    expect(result.text).not.toContain("\n");
    expect(result.text).toContain("alpha");
    expect(result.text).toContain("implement-ticket");
    expect(result.text).toContain("1/3");
  });
});

// ─── The structured result: the full phase state ────────────────────────────

describe("the effort-state tool's structured result", () => {
  test("carries the full phase state, not just the line it printed", async () => {
    const root = fixtureTree();
    seedEffort(root, "alpha");
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "alpha" },
      { directory: root },
    )) as {
      details: { state?: EffortPhaseState };
    };
    const state = result.details.state;
    expect(state, "the details carry the phase state").toBeDefined();
    if (state === undefined) return;
    expect(state.effort).toBe("alpha");
    expect(state.archived).toBe(false);
    expect(state.through).toBe(false);
    expect(state.phases.map((row) => row.phase)).toEqual([...PHASES]);

    const implementation = state.phases.find(
      (row) => row.phase === "implement-ticket",
    );
    expect(implementation?.status).toBe("current");
    expect(implementation?.done).toBe(1);
    expect(implementation?.total).toBe(3);
    const rows = (implementation?.artifacts ?? [])
      .map((art) => [art.slug, art.done] as const)
      .sort(([left], [right]) => left.localeCompare(right));
    expect(rows).toEqual([
      ["ticket-a", true],
      ["ticket-b", false],
      ["ticket-c", false],
    ]);
  });
});

// ─── The result renderer: the command's own block ───────────────────────────

describe("the effort-state tool's result renderer", () => {
  test("draws the block the command draws, from the same pure renderer", async () => {
    const root = fixtureTree();
    seedEffort(root, "alpha");
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "alpha" },
      { directory: root },
    )) as {
      text: string;
      details: Record<string, unknown>;
    };
    const renderer = tools.tw_effort_state.renderResult;
    expect(renderer, "the tool defines a result renderer").toBeDefined();
    if (renderer === undefined) return;
    const lines = renderer({
      content: [{ type: "text", text: result.text }],
      details: result.details,
    }).render(120);

    // The command's own lines, read from the same tree: the two surfaces draw
    // one block, so a change to either is a change to both.
    const view = effortStatusView(root, "alpha");
    expect(view.kind).toBe("view");
    if (view.kind !== "view") return;
    expect(lines).toEqual(view.entry.block);
    expect(lines.join("\n")).toContain("[~] implement-ticket");
  });

  test("forwards the width it is given, so the block fits the pane it draws into", async () => {
    const root = fixtureTree();
    seedEffort(root, "alpha");
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "alpha" },
      { directory: root },
    )) as {
      text: string;
      details: Record<string, unknown>;
    };
    const renderer = tools.tw_effort_state.renderResult;
    expect(renderer, "the tool defines a result renderer").toBeDefined();
    if (renderer === undefined) return;
    const input = {
      content: [{ type: "text", text: result.text }],
      details: result.details,
    };

    const narrow = renderer(input).render(10);
    for (const line of narrow) expect(line.length).toBeLessThanOrEqual(10);
    expect(narrow.some((line) => line.endsWith("…"))).toBe(true);
  });
});

// ─── The refusal: the command's own wording, as an error result ─────────────

/** The tool result as the family record hands it back. */
interface ToolOutcomeLike {
  text: string;
  details: { candidates?: string[] };
  isError?: boolean;
}

describe("the effort-state tool's refusal", () => {
  test("an ambiguous name returns the command's refusal as an error result, naming the candidates", async () => {
    const root = fixtureTree();
    seedEffort(root, "alpha-one");
    seedEffort(root, "alpha-two", { archived: true });
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "alpha" },
      { directory: root },
    )) as ToolOutcomeLike;

    const view = effortStatusView(root, "alpha");
    expect(view.kind).toBe("refused");
    if (view.kind !== "refused") return;

    // The same refusal, word for word: one resolver, one wording.
    expect(result.text).toBe(view.reason);
    expect(result.isError).toBe(true);
    expect([...(result.details.candidates ?? [])].sort()).toEqual([
      "alpha-one",
      "alpha-two",
    ]);
  });

  test("a name that matches nothing is refused, naming the efforts that exist", async () => {
    const root = fixtureTree();
    seedEffort(root, "beta-effort");
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "nope" },
      { directory: root },
    )) as ToolOutcomeLike;
    expect(result.isError).toBe(true);
    expect(result.text).toContain("beta-effort");
    expect(result.details.candidates).toEqual(["beta-effort"]);
  });
});

// ─── The refusal through a real session: it is an error result there too ────

describe("the effort-state tool through a session", () => {
  const sessions: TaskSession[] = [];
  afterAll(() => {
    while (sessions.length) sessions.pop()?.dispose();
  });

  test("a refused name ends the tool call as an error, with the candidates in its text", async () => {
    const s = await createTaskSession({
      extensions: [taskWorkflow],
      tools: ["tw_effort_state"],
      projectFiles: {
        "docs/tasks/known-effort/map.md": doc({
          type: "map",
          title: "Map",
          status: "stable",
        }),
      },
    });
    sessions.push(s);
    s.setResponses([
      reply([call("tw_effort_state", { effort: "wrong-name" })]),
    ]);
    await s.session.prompt("where does wrong-name stand?");

    const end = s.events.find(
      (event): event is Extract<typeof event, { type: "tool_execution_end" }> =>
        event.type === "tool_execution_end" &&
        event.toolName === "tw_effort_state",
    );
    expect(end, "the tool result reaches the session").toBeDefined();
    expect(end?.isError).toBe(true);
    const text = (end?.result.content ?? [])
      .map((part: { text?: string }) => part.text ?? "")
      .join(" ");
    expect(text).toContain("known-effort");
    // The candidates travel as data too, so a caller needs no prose parsing.
    expect(
      (end?.result.details as { candidates?: string[] } | undefined)
        ?.candidates,
    ).toEqual(["known-effort"]);
  });
});

// ─── An archived effort: every phase through ────────────────────────────────

describe("an archived effort", () => {
  test("renders as fully through, in the line and in the block", async () => {
    const root = fixtureTree();
    seedEffort(root, "closed", { archived: true, tickets: 2, done: 2 });
    const tools = createTools();
    const result = (await tools.tw_effort_state.execute(
      { effort: "closed" },
      { directory: root },
    )) as {
      text: string;
      details: { state?: EffortPhaseState };
    };

    const state = result.details.state;
    expect(state?.archived).toBe(true);
    expect(state?.through).toBe(true);
    expect(state?.phases.every((row) => row.status === "through")).toBe(true);
    expect(result.text).toContain("closed");
    expect(result.text).toContain("through");

    const renderer = tools.tw_effort_state.renderResult!;
    const block = renderer({
      content: [{ type: "text", text: result.text }],
      details: result.details,
    })
      .render(120)
      .join("\n");
    expect(block).toContain("archived");
    expect(block).not.toContain("[~]");
    expect(block).not.toContain("[ ]");
  });
});

// ─── The package's surface and documentation ────────────────────────────────

describe("the tool's place in the package surface", () => {
  test("is registered, declared in every state, and described by when to call it", () => {
    const tools = createTools();
    const tool = tools.tw_effort_state;
    expect(tool, "tw_effort_state is part of the tool record").toBeDefined();
    const description = tool!.description;
    // A description that says when to call it, not only what it does: the
    // model reaches for it instead of reconstructing progress by hand.
    expect(description).toMatch(/call it when/i);
    expect(description).toMatch(/phase/);
    expect(description).toMatch(/effort/i);
    // The view answers in every state, so no phase's opener gates it.
    expect(ALWAYS_DECLARED).toContain("tw_effort_state");
    expect(tool!.activeByDefault).toBe(true);
  });

  test("is documented where the operator and the skill author read the surfaces", () => {
    const read = (path: string): string =>
      readFileSync(join(process.cwd(), path), "utf-8");
    expect(read("README.md")).toContain("tw_effort_state");
    expect(
      read("skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md"),
    ).toContain("tw_effort_state");
  });
});
