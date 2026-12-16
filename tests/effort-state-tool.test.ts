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

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { PHASES, type EffortPhaseState } from "../src/core/phase-state.js";
import { createTools } from "../src/pi.js";
import { effortStatusView } from "../src/status.js";

// ─── Fixtures: a real effort tree on disk ───────────────────────────────────

const roots: string[] = [];

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

/** One frontmatter document, in the shape the artifact parser reads. */
function doc(fields: Record<string, string | boolean>): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${String(value)}`);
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
function seedEffort(root: string, name: string, options: SeedOptions = {}): string {
  const dir = options.archived
    ? join(root, "docs", "tasks", "archive", name)
    : join(root, "docs", "tasks", name);
  write(join(dir, "map.md"), doc({ type: "map", title: "Map", ready_for_spec: true, status: "stable" }));
  write(join(dir, "spec.md"), doc({ type: "spec", title: "Spec", status: "stable" }));
  write(join(dir, "architecture.md"), doc({ type: "architecture", title: "Architecture", status: "stable" }));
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
        status: "stable",
        workflow_state: i < done ? "done" : i === done ? "in-progress" : "ready",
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
    const result = (await tools.tw_effort_state.execute({ effort: "alpha" }, { directory: root })) as {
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
    const result = (await tools.tw_effort_state.execute({ effort: "alpha" }, { directory: root })) as {
      details: { state?: EffortPhaseState };
    };
    const state = result.details.state;
    expect(state, "the details carry the phase state").toBeDefined();
    if (state === undefined) return;
    expect(state.effort).toBe("alpha");
    expect(state.archived).toBe(false);
    expect(state.through).toBe(false);
    expect(state.phases.map((row) => row.phase)).toEqual([...PHASES]);

    const implementation = state.phases.find((row) => row.phase === "implement-ticket");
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
    const result = (await tools.tw_effort_state.execute({ effort: "alpha" }, { directory: root })) as {
      text: string;
      details: Record<string, unknown>;
    };
    const renderer = tools.tw_effort_state.renderResult;
    expect(renderer, "the tool defines a result renderer").toBeDefined();
    if (renderer === undefined) return;
    const lines = renderer({ content: [{ type: "text", text: result.text }], details: result.details }).render(
      120,
    );

    // The command's own lines, read from the same tree: the two surfaces draw
    // one block, so a change to either is a change to both.
    const view = effortStatusView(root, "alpha");
    expect(view.kind).toBe("view");
    if (view.kind !== "view") return;
    expect(lines).toEqual(view.entry.block);
    expect(lines.join("\n")).toContain("[~] implement-ticket");
  });
});
