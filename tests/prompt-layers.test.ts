/**
 * The three-layer prompt layout and the shared block library.
 *
 * The layers, in order: the effort layer (what relates to the effort and
 * nothing about the phase), the phase-and-role layer (the phase, the role, and
 * the instruction for that role's task type), and the task layer (the ordered
 * pointer lines). Everything above the task layer is stable across the
 * dispatches of one effort for one role, and holds no run-specific value.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  EFFORT_STABLE_POINTERS,
  PHASE_INSTRUCTIONS,
  composePrompt,
  effortBlock,
  phaseRoleBlock,
  subagentPrompt,
  taskBlock,
  type PromptBlock,
  type TaskPointer,
} from "../src/loop/prompt-layers.js";
import {
  advisoryReviewRequest,
  ciFixRequest,
  coherenceRequest,
  deviationRequest,
  effortReviewRequest,
  harvestRequest,
  landRequest,
  prWriterRequest,
  reconcileRequest,
  repairRequest,
  suiteGateRequest,
  tddRequest,
  triageRequest,
  verifyRequest,
  type StepPointers,
  type StepRequest,
} from "../src/loop/steps.js";

// ─── The fixtures ────────────────────────────────────────────────────────────

const ALL_POINTERS: StepPointers = {
  architecture: "docs/tasks/effort-one/architecture.md",
  base: "effort/effort-one",
  branch: "ticket/one",
  budget: 1800000,
  changesets: "pkg-one patch: added a thing",
  conflict_paths: ["src/a.ts", "tests/a.test.ts"],
  context: ["docs/context/a.md", "docs/context/b.md"],
  deviation_reports: [
    "docs/tasks/effort-one/tickets/one/deviation-reports/one.md",
  ],
  deviations:
    "ticket zero: recorded; categories: scope; report: docs/tasks/effort-one/tickets/zero/deviation-reports/zero.md",
  diff: "docs/tasks/effort-one/.work/pr-diff.patch",
  effort_branch: "effort/effort-one",
  failing_tests: ["tests/a.test.ts", "tests/b.test.ts"],
  gate: "commands ran: check ok; check: ok",
  inconsistencies: "docs/tasks/effort-one/.work/inconsistencies.md",
  map: "docs/tasks/effort-one/map.md",
  merge_flag: "--no-ff",
  review: "docs/tasks/effort-one/review.md",
  spec: "docs/tasks/effort-one/spec.md",
  testing_guide: "docs/testing.md",
  ticket_doc: "docs/tasks/effort-one/tickets/one/ticket.md",
};

interface ComposerCase {
  composer: (input: {
    effort: string;
    ticket?: string;
    pointers?: StepPointers;
  }) => StepRequest;
  step: string;
  ticketScoped: boolean;
  phase: string;
}

const COMPOSERS: ComposerCase[] = [
  {
    composer: tddRequest,
    step: "tdd",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: verifyRequest,
    step: "verify",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: deviationRequest,
    step: "deviation",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: landRequest,
    step: "land",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: repairRequest,
    step: "repair",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: ciFixRequest,
    step: "ci-fix",
    ticketScoped: false,
    phase: "implement-ticket",
  },
  {
    composer: harvestRequest,
    step: "harvest",
    ticketScoped: true,
    phase: "implement-ticket",
  },
  {
    composer: advisoryReviewRequest,
    step: "advisory-review",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: reconcileRequest,
    step: "reconcile",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: coherenceRequest,
    step: "coherence",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: suiteGateRequest,
    step: "suite-gate",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: effortReviewRequest,
    step: "effort-review",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: triageRequest,
    step: "triage",
    ticketScoped: false,
    phase: "finalize-effort",
  },
  {
    composer: prWriterRequest,
    step: "pr-body",
    ticketScoped: false,
    phase: "finalize-effort",
  },
];

function composeOf(entry: ComposerCase, ticket = "one"): StepRequest {
  return entry.composer({
    effort: "effort-one",
    ...(entry.ticketScoped ? { ticket } : {}),
    pointers: ALL_POINTERS,
  });
}

/** The last block of a composed prompt: the task layer, and only its lines. */
function taskLayerOf(prompt: string): string {
  return prompt.slice(prompt.lastIndexOf("\n\n") + 2);
}

/** Everything above the task layer: the effort and phase-and-role layers. */
function stableLayersOf(prompt: string, task: string): string {
  return prompt.slice(0, prompt.length - task.length - 2);
}

// ─── AC1: the three layers, in order ─────────────────────────────────────────

describe("the three-layer prompt layout", () => {
  test("the block library composes the effort, phase-and-role and task blocks in that order", () => {
    const pointers: TaskPointer[] = [
      { key: "effort", value: "effort-one" },
      { key: "architecture", value: "docs/tasks/effort-one/architecture.md" },
      { key: "ticket", value: "one" },
      { key: "branch", value: "ticket/one" },
    ];
    const blocks: PromptBlock[] = [
      effortBlock("effort-one"),
      phaseRoleBlock({
        phase: "implement-ticket",
        role: "implementer",
        instruction: "the instruction",
      }),
      taskBlock(pointers),
    ];
    expect(composePrompt(blocks)).toBe(
      blocks.map((block) => block.text).join("\n\n"),
    );

    // The sub-agent builder is stateless and always emits all three layers.
    const input = {
      effort: "effort-one",
      phase: "implement-ticket",
      role: "implementer",
      instruction: "the instruction",
      pointers,
    };
    expect(subagentPrompt(input)).toBe(composePrompt(blocks));
    expect(subagentPrompt(input)).toBe(subagentPrompt(input));
  });

  test("a composed prompt shows the effort layer, then the phase-and-role layer, then the task layer", () => {
    const composed = tddRequest({
      effort: "effort-one",
      ticket: "one",
      pointers: ALL_POINTERS,
    });
    const prompt = composed.task;
    const effort = effortBlock("effort-one").text;

    expect(prompt.startsWith(effort)).toBe(true);
    const phaseStart = prompt.indexOf("## Phase and role");
    const taskStart = prompt.indexOf("\neffort: ");
    expect(phaseStart).toBeGreaterThan(effort.length);
    expect(taskStart).toBeGreaterThan(phaseStart);

    const phaseRole = prompt.slice(phaseStart, taskStart);
    expect(phaseRole).toContain("phase: implement-ticket");
    expect(phaseRole).toContain("role: ");
    expect(phaseRole).toContain(PHASE_INSTRUCTIONS["implement-ticket"]!);
    expect(taskLayerOf(prompt).split("\n")[0]).toBe("effort: effort-one");
  });

  test("every step composer renders the effort layer, the phase-and-role layer and the task layer in order", () => {
    for (const entry of COMPOSERS) {
      const composed = composeOf(entry);
      const prompt = composed.task;
      const effort = effortBlock("effort-one").text;
      expect(prompt.startsWith(effort), entry.step).toBe(true);
      const phaseStart = prompt.indexOf("## Phase and role");
      const taskStart = prompt.indexOf("\neffort: effort-one");
      expect(phaseStart, entry.step).toBeGreaterThan(effort.length);
      expect(taskStart, entry.step).toBeGreaterThan(phaseStart);
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain(
        `phase: ${entry.phase}`,
      );
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain(
        "role: ",
      );
      expect(prompt.slice(phaseStart, taskStart), entry.step).toContain(
        PHASE_INSTRUCTIONS[entry.phase]!,
      );
      expect(
        taskLayerOf(prompt).startsWith("effort: effort-one"),
        entry.step,
      ).toBe(true);
    }
  });
});

// ─── AC2: the task layer's order ─────────────────────────────────────────────

const EFFORT_STABLE_KEYS = new Set([
  "architecture",
  "effort_branch",
  "map",
  "merge_flag",
  "spec",
  "testing_guide",
]);

const VOLATILE_KEYS = new Set([
  "base",
  "branch",
  "budget",
  "changesets",
  "conflict_paths",
  "context",
  "deviation_reports",
  "deviations",
  "diff",
  "failing_tests",
  "gate",
  "inconsistencies",
  "review",
  "ticket_doc",
]);

describe("the task layer's order", () => {
  test("effort: is the first task-layer line, the effort-stable pointers follow, ticket: comes after them, and volatile values are last", () => {
    const tdd = tddRequest({
      effort: "effort-one",
      ticket: "one",
      pointers: ALL_POINTERS,
    });
    expect(taskLayerOf(tdd.task)).toBe(
      [
        "effort: effort-one",
        "architecture: docs/tasks/effort-one/architecture.md",
        "ticket: one",
        "branch: ticket/one",
        "budget: 1800000",
        "context: docs/context/a.md, docs/context/b.md",
        "deviations: ticket zero: recorded; categories: scope; report: docs/tasks/effort-one/tickets/zero/deviation-reports/zero.md",
        "gate: commands ran: check ok; check: ok",
        "ticket_doc: docs/tasks/effort-one/tickets/one/ticket.md",
      ].join("\n"),
    );

    const land = landRequest({
      effort: "effort-one",
      ticket: "one",
      pointers: ALL_POINTERS,
    });
    expect(taskLayerOf(land.task)).toBe(
      [
        "effort: effort-one",
        "effort_branch: effort/effort-one",
        "merge_flag: --no-ff",
        "ticket: one",
        "branch: ticket/one",
        "context: docs/context/a.md, docs/context/b.md",
        "gate: commands ran: check ok; check: ok",
        "ticket_doc: docs/tasks/effort-one/tickets/one/ticket.md",
      ].join("\n"),
    );

    const suite = suiteGateRequest({
      effort: "effort-one",
      pointers: ALL_POINTERS,
    });
    expect(taskLayerOf(suite.task)).toBe(
      [
        "effort: effort-one",
        "testing_guide: docs/testing.md",
        "context: docs/context/a.md, docs/context/b.md",
      ].join("\n"),
    );
  });

  test("the deviations pointer is volatile and stays below the stable architecture and effort pointers", () => {
    expect(EFFORT_STABLE_POINTERS.has("deviations")).toBe(false);
    const keys = taskLayerOf(
      tddRequest({
        effort: "effort-one",
        ticket: "one",
        pointers: ALL_POINTERS,
      }).task,
    )
      .split("\n")
      .map((line) => line.slice(0, line.indexOf(": ")));
    expect(keys.indexOf("deviations")).toBeGreaterThan(
      keys.indexOf("architecture"),
    );
    expect(keys.indexOf("deviations")).toBeGreaterThan(keys.indexOf("ticket"));
  });

  test("every composer keeps its effort-stable pointers before ticket: and its volatile pointers after", () => {
    for (const entry of COMPOSERS) {
      const lines = taskLayerOf(composeOf(entry).task).split("\n");
      const keys = lines.map((line) => line.slice(0, line.indexOf(": ")));
      expect(keys[0], entry.step).toBe("effort");
      const ticketAt = keys.indexOf("ticket");
      expect(ticketAt >= 0, entry.step).toBe(entry.ticketScoped);
      let seenVolatile = false;
      for (const key of keys.slice(1)) {
        if (key === "ticket") {
          expect(seenVolatile, entry.step).toBe(false);
          continue;
        }
        if (EFFORT_STABLE_KEYS.has(key)) {
          expect(
            seenVolatile,
            `${entry.step}: stable ${key} after a volatile pointer`,
          ).toBe(false);
        } else {
          expect(VOLATILE_KEYS.has(key), `${entry.step}: ${key}`).toBe(true);
          seenVolatile = true;
        }
        if (ticketAt >= 0) {
          expect(keys.indexOf(key) < ticketAt, entry.step).toBe(
            EFFORT_STABLE_KEYS.has(key),
          );
        }
      }
      // Every allowlisted key the fixture sets appears exactly once.
      expect(new Set(keys).size, entry.step).toBe(keys.length);
    }
  });
});

// ─── AC3: two tickets of one effort share the prompt up to ticket: ──────────

describe("two tickets of one effort", () => {
  const perTicketPointers = (
    ticket: string,
    branch: string,
    budget: number,
  ): StepPointers => ({
    ...ALL_POINTERS,
    branch,
    budget,
    context: [`docs/tasks/effort-one/tickets/${ticket}/.work/note.md`],
    ticket_doc: `docs/tasks/effort-one/tickets/${ticket}/ticket.md`,
  });

  test("share the whole prompt up to ticket: across every ticket-scoped composer", () => {
    const marker = "\nticket: ";
    for (const entry of COMPOSERS.filter((c) => c.ticketScoped)) {
      const one = entry.composer({
        effort: "effort-one",
        ticket: "one",
        pointers: perTicketPointers("one", "ticket/one", 600000),
      }).task;
      const two = entry.composer({
        effort: "effort-one",
        ticket: "two",
        pointers: perTicketPointers("two", "ticket/two", 900000),
      }).task;

      const atOne = one.indexOf(marker);
      const atTwo = two.indexOf(marker);
      expect(atOne, entry.step).toBeGreaterThan(0);
      expect(atTwo, entry.step).toBe(atOne);
      // Every byte before the ticket line is shared: the effort layer, the
      // phase-and-role layer, the effort line, and the stable pointers.
      expect(one.slice(0, atOne), entry.step).toBe(two.slice(0, atTwo));
      expect(one.slice(0, atOne), entry.step).toContain("## Effort");
      expect(one.slice(0, atOne), entry.step).toContain("## Phase and role");
      expect(one.slice(0, atOne), entry.step).toContain("effort: effort-one");
      expect(one.slice(atOne), entry.step).toMatch(/^\nticket: one\n/);
      expect(two.slice(atTwo), entry.step).toMatch(/^\nticket: two\n/);
    }
  });
});

// ─── AC4: nothing run-specific in the first two layers ──────────────────────

const STEP_KEYS = [
  "tdd",
  "verify",
  "deviation",
  "land",
  "ci-fix",
  "harvest",
  "reconcile",
  "advisory-review",
  "coherence",
  "suite-gate",
  "effort-review",
  "triage",
  "pr-body",
];

describe("the two stable layers", () => {
  const volatilePointers: StepPointers = {
    ...ALL_POINTERS,
    base: "base-branch-424242",
    branch: "ticket/volatile-ticket",
    budget: 987654321,
    context: [
      "2026-05-01T12:00:00Z",
      "request-id-abc123",
      "tdd.volatile-ticket",
      "failed step tdd-2.volatile-ticket: retry 3",
    ],
    deviation_reports: [
      "docs/tasks/effort-one/tickets/volatile-ticket/deviation-reports/volatile.md",
    ],
    deviations:
      "ticket volatile-ticket: recorded; categories: scope; report: docs/tasks/effort-one/tickets/volatile-ticket/deviation-reports/volatile.md",
    failing_tests: ["tests/failing.test.ts"],
    gate: "commands ran: check ok; output: gate-secret-output",
    review: "docs/tasks/effort-one/.work/review-volatile.md",
  };

  test("carry no timestamp, request or node id, step key, budget number, retry count, failing output or deviation report", () => {
    for (const entry of COMPOSERS) {
      const prompt = entry.composer({
        effort: "effort-one",
        ...(entry.ticketScoped ? { ticket: "volatile-ticket" } : {}),
        pointers: volatilePointers,
      }).task;
      const task = taskLayerOf(prompt);
      const stable = stableLayersOf(prompt, task);

      for (const forbidden of [
        "987654321",
        "tests/failing.test.ts",
        "deviation-reports",
        "volatile-ticket",
        "2026-05-01",
        "request-id-abc123",
        "failed step",
        "retry",
        "base-branch-424242",
        "gate-secret-output",
        "commands ran:",
        "review-volatile",
      ]) {
        expect(stable, `${entry.step}: ${forbidden}`).not.toContain(forbidden);
      }
      expect(stable, entry.step).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      for (const stepKey of STEP_KEYS) {
        expect(stable, `${entry.step}: step key ${stepKey}`).not.toContain(
          stepKey,
        );
      }
      expect(stable, `${entry.step}: node id`).not.toContain(`${entry.step}.`);
    }
  });

  test("the gate record sits in the task layer and never in the effort or phase-and-role layers", () => {
    const gateValue =
      "commands ran: check ok; check: ok; output: gate-layer-marker";
    const postGate = COMPOSERS.filter((entry) =>
      [
        "tdd",
        "verify",
        "deviation",
        "repair",
        "land",
        "advisory-review",
        "effort-review",
      ].includes(entry.step),
    );
    expect(postGate).toHaveLength(7);
    for (const entry of postGate) {
      const prompt = entry.composer({
        effort: "effort-one",
        ...(entry.ticketScoped ? { ticket: "one" } : {}),
        pointers: { ...ALL_POINTERS, gate: gateValue },
      }).task;
      const task = taskLayerOf(prompt);
      const stable = stableLayersOf(prompt, task);
      expect(task, entry.step).toContain(`gate: ${gateValue}`);
      expect(stable, entry.step).not.toContain("gate-layer-marker");
      expect(stable, entry.step).not.toContain("commands ran:");
    }
  });
});

// ─── AC5: both builders read their block text from one library ──────────────

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (name.endsWith(".ts")) out.push(path);
  }
  return out;
}

function parseTaskLayer(task: string): TaskPointer[] {
  return task.split("\n").map((line) => {
    const at = line.indexOf(": ");
    return { key: line.slice(0, at), value: line.slice(at + 2) };
  });
}

describe("the shared block library", () => {
  test("each block carries a stable id for a session's sent-block set", () => {
    expect(effortBlock("effort-one").id).toBe("effort:effort-one");
    expect(
      phaseRoleBlock({ phase: "implement-ticket", role: "implementer" }).id,
    ).toBe("phase:implement-ticket:implementer");
    expect(taskBlock([{ key: "effort", value: "effort-one" }]).id).toBe("task");
  });

  test("every step composer renders the library's blocks through the sub-agent builder", () => {
    for (const entry of COMPOSERS) {
      const composed = composeOf(entry);
      const task = taskLayerOf(composed.task);
      const stable = stableLayersOf(composed.task, task);
      const phase = /^phase: (.+)$/m.exec(stable)?.[1] ?? "";
      const role = /^role: (.+)$/m.exec(stable)?.[1] ?? "";
      const rebuilt = subagentPrompt({
        effort: "effort-one",
        phase,
        role,
        instruction: PHASE_INSTRUCTIONS[phase],
        pointers: parseTaskLayer(task),
      });
      expect(rebuilt, entry.step).toBe(composed.task);
      expect(
        composed.task.startsWith(effortBlock("effort-one").text),
        entry.step,
      ).toBe(true);
    }
  });

  test("the block text lives in the library alone, so no second copy can drift", () => {
    const files = sourceFiles(join(process.cwd(), "src"));
    const phrases = [
      "This prompt works the effort",
      "architecture document are the authority",
      "## Phase and role",
      "Carry this dispatch's part of the ticket's chain",
      "Carry this dispatch's part of the effort's close",
    ];
    for (const phrase of phrases) {
      const owners = files
        .filter((file) => readFileSync(file, "utf-8").includes(phrase))
        .map((file) =>
          file.slice(process.cwd().length + 1).replaceAll("\\", "/"),
        );
      expect(owners, phrase).toEqual(["src/loop/prompt-layers.ts"]);
    }
  });
});
