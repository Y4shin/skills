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
import {
  LIVE_STATUS_KEY,
  refreshLiveLine,
  spendSegment,
} from "../src/live-line.js";
import { composeLiveLine } from "../src/core/status-line.js";
import {
  appendJournalRow,
  dispatchRow,
  resetSpendTotals,
  spendTotals,
} from "../src/loop/journal.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  dispatchStep,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { TDD_FIELDS_SCHEMA, tddRequest } from "../src/loop/steps.js";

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

interface RecordingSurface {
  setStatus: (key: string, text: string | undefined) => void;
  calls: Array<[string, string | undefined]>;
  notify: (message: string) => void;
  notifies: string[];
}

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

function addDispatch(
  root: string,
  effort: string,
  ticket: string | null,
  cost: number,
  step = "tdd",
): void {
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

const POSITION = {
  done: 1,
  total: 4,
  inFlight: { slug: "beta", type: "ticket" },
};

beforeEach(() => {
  resetSpendTotals();
  resetDelegationNodeIds();
});

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

// ─── Criterion 1: both totals as one new segment ─────────────────────────────

describe("the spend segment shows the effort total and the current ticket total", () => {
  test("the source renders both totals from the in-memory spend totals", () => {
    const segment = spendSegment({
      effortCost: 1.87,
      ticketCost: 0.42,
      currentTicket: "beta",
    });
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

// ─── Criterion 2: the next redraw after a dispatch finishes ────────────────────

type Handler = (data: unknown) => void;

function stubBus(answer: Record<string, unknown>): DelegationEventBus {
  const handlers = new Map<string, Set<Handler>>();
  return {
    on(event: string, handler: Handler): () => void {
      const set = handlers.get(event) ?? new Set<Handler>();
      set.add(handler);
      handlers.set(event, set);
      return () => set.delete(handler);
    },
    emit(event: string, data: unknown): void {
      if (event !== DELEGATION_REQUEST_EVENT) return;
      const request = data as Record<string, unknown>;
      for (const handler of [
        ...(handlers.get(DELEGATION_RESPONSE_EVENT) ?? []),
      ]) {
        handler({
          requestId: request.requestId,
          ownerRunId: request.ownerRunId,
          nodeId: request.nodeId,
          ...answer,
        });
      }
    },
  };
}

describe("the spend segment updates at the next redraw after a dispatch finishes", () => {
  test("a journal append changes the segment on the next refresh, with no timer", () => {
    const root = fixtureRoot("live-spend-update");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;
    const ui = surface();

    refreshLiveLine(root, active, ui);
    expect(ui.calls.at(-1)![1]).not.toContain("$");

    const timer = vi.spyOn(globalThis, "setTimeout");
    try {
      addDispatch(root, "demo", "beta", 0.25);
      refreshLiveLine(root, active, ui);
    } finally {
      timer.mockRestore();
    }
    expect(timer).not.toHaveBeenCalled();
    expect(ui.calls.at(-1)![1]).toContain("$0.25 effort · $0.25 ticket");
  });

  test("a finished dispatchStep updates the segment on the next refresh", async () => {
    const root = fixtureRoot("live-spend-dispatch");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;
    const ui = surface();

    refreshLiveLine(root, active, ui);
    expect(ui.calls.at(-1)![1]).not.toContain("$");

    const bus = stubBus({
      status: "completed",
      model: "deepseek/deepseek-chat",
      usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cost: 0.3 },
      result: {
        kind: "structured",
        value: {
          status: "ok",
          fields: {
            changed_paths: [],
            test_files: [],
            uncertainty_stop: false,
            planning_work: "",
          },
        },
      },
    });
    const result = await dispatchStep(
      {
        events: bus,
        cwd: root,
        settingsDeps: {
          globalSettingsPath: join(root, ".missing-global.json"),
          projectSettingsPath: join(root, ".missing-project.json"),
        },
      },
      tddRequest({ effort: "demo", ticket: "beta" }),
      TDD_FIELDS_SCHEMA,
      1000,
    );
    expect(result.ok).toBe(true);

    refreshLiveLine(root, active, ui);
    expect(ui.calls.at(-1)![1]).toContain("$0.30 effort · $0.30 ticket");
  });
});

// ─── Criterion 3: no spend yet means no invented total ───────────────────────

describe("an effort with no spend yet shows no invented total", () => {
  test("the source answers null for empty spend totals", () => {
    expect(
      spendSegment({ effortCost: 0, ticketCost: 0, currentTicket: null }),
    ).toBeNull();
  });

  test("a refresh with no journal draws no spend segment", () => {
    const root = fixtureRoot("live-spend-none");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;
    const ui = surface();
    refreshLiveLine(root, active, ui);
    const line = ui.calls.at(-1)![1]!;
    expect(line).toContain("implement-ticket");
    expect(line).not.toContain("$");
  });

  test("a journal with no dispatch rows draws no spend segment either", () => {
    const root = fixtureRoot("live-spend-nondispatch");
    seedEffort(root);
    appendJournalRow("demo", { kind: "note", note: "nothing spent yet" }, root);
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui);
    const line = ui.calls.at(-1)![1]!;
    expect(line).toContain("implement-ticket");
    expect(line).not.toContain("$");
  });
});

// ─── Criterion 4: the derived facts are never displaced ──────────────────────

describe("the spend segment never displaces the derived facts", () => {
  const base = {
    phase: "implement-ticket" as const,
    effort: "workflow-visibility",
    position: POSITION,
  };

  test("the line starts with the unchanged derived facts at every level", () => {
    for (const detail of ["phase", "position", "detail"] as const) {
      const derived = composeLiveLine({ ...base, detail });
      const withSpend = composeLiveLine({
        ...base,
        detail,
        spend: "$1.87 effort · $0.42 ticket",
      });
      expect(withSpend.startsWith(derived)).toBe(true);
      expect(withSpend).toContain("$1.87 effort · $0.42 ticket");
    }
  });

  test("the spend segment sits after the derived facts and the note stays last", () => {
    const line = composeLiveLine({
      ...base,
      detail: "detail",
      spend: "$1.87 effort · $0.42 ticket",
      children: "1 child: tdd-worker (implement alpha)",
      note: "waiting on review",
    });
    expect(
      line.startsWith(
        "implement-ticket: beta (ticket 2 of 4) · workflow-visibility, 3 remaining",
      ),
    ).toBe(true);
    expect(line.indexOf("$1.87 effort · $0.42 ticket")).toBeLessThan(
      line.indexOf("1 child:"),
    );
    expect(line.endsWith("waiting on review")).toBe(true);
  });

  test("the spend segment never draws a line at the off level", () => {
    expect(
      composeLiveLine({
        ...base,
        detail: "off",
        spend: "$1.87 effort · $0.42 ticket",
      }),
    ).toBe("");
  });

  test("a refreshed line keeps the phase, position and note beside the spend segment", () => {
    const root = fixtureRoot("live-spend-derive");
    seedEffort(root);
    addDispatch(root, "demo", "beta", 0.42);
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui, {
      note: () => "waiting on review",
    });
    const line = ui.calls.at(-1)![1]!;
    expect(line.startsWith("implement-ticket: beta (ticket 2 of 2)")).toBe(
      true,
    );
    expect(line).toContain("$0.42 effort · $0.42 ticket");
    expect(line.endsWith("waiting on review")).toBe(true);
  });
});
