/**
 * The live line's spend segment: the effort total and the current ticket's
 * total, drawn from the journal's in-memory spend totals.
 *
 * Four seams, in the order the acceptance criteria name them:
 *
 * - the segment text the source renders from `SpendTotals`;
 * - the update at the next redraw after a dispatch finishes, with no timer;
 * - the absent segment when an effort has no spend yet;
 * - the derived facts staying first and whole beside the new segment.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { skillEntry } from "../src/disclosure.js";
import { LIVE_STATUS_KEY, refreshLiveLine, spendSegment } from "../src/live-line.js";
import { composeLiveLine } from "../src/core/status-line.js";
import {
  appendJournalRow,
  dispatchRow,
  resetSpendTotals,
  spendTotals,
} from "../src/loop/journal.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

const TICKET = (slug: string, workflowState: string) =>
  `---\ntype: ticket\nsubtype: feature\ntitle: ${slug}\nstatus: stable\nworkflow_state: ${workflowState}\nblocked_by: []\n---\n`;

/** One effort with a map, a spec, and two tickets: alpha done, beta ready. */
function seedEffort(root: string, effort = "demo"): void {
  const dir = join(root, "docs", "tasks", effort);
  write(join(dir, "map.md"), "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n");
  write(join(dir, "spec.md"), "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n");
  write(join(dir, "tickets", "alpha", "ticket.md"), TICKET("alpha", "done"));
  write(join(dir, "tickets", "beta", "ticket.md"), TICKET("beta", "ready"));
  write(join(root, "docs", "tasks", "state.yaml"), `schema_version: 5\nmap: ${effort}\ntask: null\n`);
}

function fixtureRoot(prefix: string): string {
  const root = join(tmpdir(), `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "docs", "tasks"), { recursive: true });
  roots.push(root);
  return root;
}

interface RecordingSurface {
  setStatus: (key: string, text: string | undefined) => void;
  calls: Array<[string, string | undefined]>;
  notify: (message: string) => void;
  notifies: string[];
}

function surface(): RecordingSurface {
  const calls: Array<[string, string | undefined]> = [];
  const notifies: string[] = [];
  return { calls, notifies, setStatus: (key, text) => calls.push([key, text]), notify: (message) => notifies.push(message) };
}

function addDispatch(root: string, effort: string, ticket: string | null, cost: number, step = "tdd"): void {
  appendJournalRow(
    effort,
    dispatchRow({
      effort,
      ticket,
      step,
      nodeId: `${step}.${ticket ?? "effort"}`,
      role: "loop-tdd-worker",
      inputTokens: 1,
      outputTokens: 1,
      cost,
      priced: true,
    }),
    root,
  );
}

const POSITION = { done: 1, total: 4, inFlight: { slug: "beta", type: "ticket" } };

beforeEach(() => {
  resetSpendTotals();
});

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

// ─── Criterion 1: both totals as one new segment ─────────────────────────────

describe("the spend segment shows the effort total and the current ticket total", () => {
  test("the source renders both totals from the in-memory spend totals", () => {
    const segment = spendSegment({ effortCost: 1.87, ticketCost: 0.42, currentTicket: "beta" });
    expect(segment).not.toBeNull();
    expect(segment!.text).toBe("$1.87 effort · $0.42 ticket");
    expect(segment!.priority).toBeGreaterThan(0);
  });

  test("the footer shows both totals as one new segment beside the derived facts", () => {
    const root = fixtureRoot("live-spend-refresh");
    seedEffort(root);
    addDispatch(root, "demo", "alpha", 0.5);
    addDispatch(root, "demo", "beta", 0.25);
    addDispatch(root, "demo", "alpha", 0.1);
    expect(spendTotals("demo", root)).toEqual({
      effortCost: expect.closeTo(0.85, 10),
      ticketCost: expect.closeTo(0.6, 10),
      currentTicket: "alpha",
    });

    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    const line = ui.calls.at(-1)![1]!;
    expect(ui.calls.at(-1)![0]).toBe(LIVE_STATUS_KEY);
    expect(line).toContain("$0.85 effort · $0.60 ticket");
  });
});
