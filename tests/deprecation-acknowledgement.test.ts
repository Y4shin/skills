/**
 * Deprecation acknowledgement at open time: `tw_open` asks a yes/no question
 * when the phase being opened is `wayfinder`, `implement-ticket` or
 * `finalize-effort`, naming the command that is the normal route.
 *
 * Driven through `createTools().tw_open` against a real fixture tree, with
 * stub session seams for the operator's answer and the sibling
 * `submit_feedback` tool. Each test resets the per-session answered memory, so
 * no test depends on another's ordering.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { ALWAYS_DECLARED } from "../src/disclosure.js";
import { createTools } from "../src/pi.js";
import { resetDeprecationAnswers } from "../src/tools/deprecation.js";

// ─── Fixture tree ─────────────────────────────────────────────────────────────

const roots: string[] = [];

afterAll(() => {
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

function frontmatter(data: Record<string, unknown>): string {
  return (
    "---\n" +
    Object.entries(data)
      .map(
        ([key, value]) =>
          `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
      )
      .join("\n") +
    "\n---\n"
  );
}

/**
 * A live effort ready for every gated phase the deprecation question guards:
 * a reconciled map, a stable spec, a stable architecture document, and one
 * ready ticket.
 */
function fixtureRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "deprecation-ack-"));
  roots.push(root);
  const base = join(root, "docs", "tasks", "demo");
  writeFile(
    join(base, "map.md"),
    frontmatter({ type: "map", title: "Demo", ready_for_spec: true }),
  );
  writeFile(
    join(base, "spec.md"),
    frontmatter({ type: "spec", title: "Demo spec", status: "stable" }),
  );
  writeFile(
    join(base, "architecture.md"),
    frontmatter({
      type: "architecture",
      title: "Demo architecture",
      status: "stable",
    }),
  );
  writeFile(
    join(base, "tickets", "one", "ticket.md"),
    frontmatter({
      type: "ticket",
      subtype: "feature",
      title: "One",
      status: "stable",
      workflow_state: "ready",
      blocked_by: [],
    }),
  );
  return root;
}

// ─── Stub seams ───────────────────────────────────────────────────────────────

interface OpenDetails {
  opened?: boolean;
  reason?: string;
  legal_next?: string[];
  skill?: string;
  active?: string[];
}

interface OpenResult {
  text: string;
  details: OpenDetails;
}

interface FakeFeedback {
  calls: Array<{ name: string; args: Record<string, unknown> }>;
}

interface FakeTools {
  tw_open: {
    execute: (args: Record<string, unknown>, ctx: any) => Promise<OpenResult>;
  };
  tw_close: {
    execute: (args: Record<string, unknown>, ctx: any) => Promise<OpenResult>;
  };
}

function tools(): FakeTools {
  return createTools() as unknown as FakeTools;
}

/** The git seam: a checkout on the effort branch the fixture resolves. */
async function effortBranch(gitArgs: string[]): Promise<string> {
  if (gitArgs.join(" ") === "rev-parse --abbrev-ref HEAD")
    return "effort/demo\n";
  throw new Error(`unexpected git command: ${gitArgs.join(" ")}`);
}

interface CtxOptions {
  active?: string[];
  answer?: boolean | undefined;
  feedback?: FakeFeedback;
}

/** A live interactive session context: UI present, operator answers. */
function interactiveCtx(root: string, options: CtxOptions = {}) {
  const active: string[] = options.active ?? [...ALWAYS_DECLARED];
  const questions: Array<{ title: string; message: string }> = [];
  const executed = options.feedback?.calls ?? [];
  const ctx = {
    directory: root,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
    git: effortBranch,
    hasUI: true,
    confirm: async (title: string, message: string) => {
      questions.push({ title, message });
      return options.answer as boolean;
    },
    executeTool: async (name: string, args: unknown) => {
      executed.push({ name, args: (args ?? {}) as Record<string, unknown> });
      return { isError: false };
    },
    tools: [
      {
        name: "submit_feedback",
        parameters: { properties: { source: {}, kind: {}, data: {} } },
      },
    ],
  };
  return { ctx, active, questions, executed };
}

/** A session with no operator able to answer: print mode, no UI, a sub-agent. */
function headlessCtx(root: string, options: CtxOptions = {}) {
  const active: string[] = options.active ?? [...ALWAYS_DECLARED];
  const executed = options.feedback?.calls ?? [];
  const ctx = {
    directory: root,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
    git: effortBranch,
    hasUI: false,
    executeTool: async (name: string, args: unknown) => {
      executed.push({ name, args: (args ?? {}) as Record<string, unknown> });
      return { isError: false };
    },
    tools: [
      {
        name: "submit_feedback",
        parameters: { properties: { source: {}, kind: {}, data: {} } },
      },
    ],
  };
  return { ctx, active, executed };
}

/** The in-process context the `/wayfinder` command builds: no UI, no executor. */
function commandCtx(root: string, options: { active?: string[] } = {}) {
  const active: string[] = options.active ?? [...ALWAYS_DECLARED];
  const ctx = {
    directory: root,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
    git: effortBranch,
  };
  return { ctx, active };
}

const OPEN_ARGS: Record<string, Record<string, unknown>> = {
  wayfinder: { skill: "wayfinder", effort: "demo" },
  "implement-ticket": {
    skill: "implement-ticket",
    effort: "demo",
    target: "one",
  },
  "finalize-effort": { skill: "finalize-effort", effort: "demo" },
};

const EXPECTED_COMMAND: Record<string, string> = {
  wayfinder: "/wayfinder",
  "implement-ticket": "/effort-loop",
  "finalize-effort": "/effort-loop",
};

const DEPRECATED_SKILLS = Object.keys(OPEN_ARGS) as Array<
  keyof typeof OPEN_ARGS
>;

beforeEach(() => {
  resetDeprecationAnswers();
});

// ─── Criterion 1: the question is asked for the three skills, right command ──

describe("criterion 1: the question is asked for the three skills and names the right command for each", () => {
  for (const skill of DEPRECATED_SKILLS) {
    test(`${skill} asks once, asking whether to continue on the skill route and naming ${EXPECTED_COMMAND[skill]}`, async () => {
      const root = fixtureRepo();
      const { ctx, questions } = interactiveCtx(root, { answer: true });

      const result = await tools().tw_open.execute(OPEN_ARGS[skill], ctx);

      expect(result.details.opened).toBe(true);
      expect(questions).toHaveLength(1);
      const asked = `${questions[0]!.title}\n${questions[0]!.message}`;
      expect(asked).toContain(skill);
      expect(asked).toContain(EXPECTED_COMMAND[skill]);
      expect(asked).toMatch(/skill route/i);
      expect(asked).toMatch(/continue/i);
      const otherCommand =
        skill === "wayfinder" ? "/effort-loop" : "/wayfinder";
      expect(asked).not.toContain(otherCommand);
    });
  }

  test("a skill with no command successor asks no question", async () => {
    const root = fixtureRepo();
    const { ctx, questions } = interactiveCtx(root, { answer: true });

    const result = await tools().tw_open.execute(
      { skill: "intake", effort: "demo" },
      ctx,
    );

    expect(result.details.opened).toBe(true);
    expect(questions).toHaveLength(0);
  });
});

// ─── Criterion 2: yes opens and records; no refuses and names the command ────

describe("criterion 2: yes opens and records; no refuses and names the command as the legal next call", () => {
  for (const skill of DEPRECATED_SKILLS) {
    test(`${skill}: yes opens the phase and records the choice`, async () => {
      const root = fixtureRepo();
      const feedback: FakeFeedback = { calls: [] };
      const { ctx, active } = interactiveCtx(root, { answer: true, feedback });

      const result = await tools().tw_open.execute(OPEN_ARGS[skill], ctx);

      expect(result.details.opened).toBe(true);
      expect(active).toContain("tw_close");
      const rows = feedback.calls.filter(
        (call) => call.name === "submit_feedback",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.args.source).toBe("workflow");
      expect(JSON.stringify(rows[0]!.args.data)).toContain(skill);
      expect(JSON.stringify(rows[0]!.args.data)).toContain("continued");
    });

    test(`${skill}: no refuses the open and names ${EXPECTED_COMMAND[skill]} as the legal next call`, async () => {
      const root = fixtureRepo();
      const feedback: FakeFeedback = { calls: [] };
      const { ctx, active } = interactiveCtx(root, { answer: false, feedback });

      const result = await tools().tw_open.execute(OPEN_ARGS[skill], ctx);

      expect(result.details.opened).toBe(false);
      expect(active).toEqual([...ALWAYS_DECLARED]);
      expect(result.details.legal_next).toContain(EXPECTED_COMMAND[skill]);
      expect(result.text).toMatch(/^Refused:/);
      expect(result.text).toContain(EXPECTED_COMMAND[skill]);
      const rows = feedback.calls.filter(
        (call) => call.name === "submit_feedback",
      );
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows[0]!.args.data)).toContain(skill);
      expect(JSON.stringify(rows[0]!.args.data)).toContain("refused");
    });
  }
});

// ─── Criterion 3: no operator able to answer proceeds and records unanswered ─

describe("criterion 3: with no operator able to answer, the open proceeds and the outcome is recorded as unanswered", () => {
  test("print mode (no UI) opens the phase and records the outcome as unanswered", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const { ctx, active } = headlessCtx(root, { feedback });

    const result = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);

    expect(result.details.opened).toBe(true);
    expect(active).toContain("tw_close");
    const rows = feedback.calls.filter(
      (call) => call.name === "submit_feedback",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.args.data)).toContain("wayfinder");
    expect(JSON.stringify(rows[0]!.args.data)).toContain("unanswered");
  });

  test("a sub-agent context with no hasUI at all opens and records unanswered", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const active: string[] = [...ALWAYS_DECLARED];
    const executed = feedback.calls;
    const ctx = {
      directory: root,
      getActiveTools: () => [...active],
      setActiveTools: (names: string[]) => {
        active.splice(0, active.length, ...names);
      },
      git: effortBranch,
      executeTool: async (name: string, args: unknown) => {
        executed.push({ name, args: (args ?? {}) as Record<string, unknown> });
        return { isError: false };
      },
      tools: [
        {
          name: "submit_feedback",
          parameters: { properties: { source: {}, kind: {}, data: {} } },
        },
      ],
    };

    const result = await tools().tw_open.execute(
      OPEN_ARGS["implement-ticket"]!,
      ctx,
    );

    expect(result.details.opened).toBe(true);
    const rows = feedback.calls.filter(
      (call) => call.name === "submit_feedback",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.args.data)).toContain("implement-ticket");
    expect(JSON.stringify(rows[0]!.args.data)).toContain("unanswered");
  });

  test("a confirm that returns no answer opens and records unanswered instead of refusing", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const { ctx, active } = interactiveCtx(root, {
      answer: undefined,
      feedback,
    });

    const result = await tools().tw_open.execute(
      OPEN_ARGS["finalize-effort"]!,
      ctx,
    );

    expect(result.details.opened).toBe(true);
    expect(active).toContain("tw_close");
    const rows = feedback.calls.filter(
      (call) => call.name === "submit_feedback",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.args.data)).toContain("finalize-effort");
    expect(JSON.stringify(rows[0]!.args.data)).toContain("unanswered");
  });

  test("a command-route open with no UI and no executor opens without asking", async () => {
    const root = fixtureRepo();
    const { ctx, active } = commandCtx(root);

    const result = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);

    expect(result.details.opened).toBe(true);
    expect(active).toContain("tw_close");
  });
});

// ─── Criterion 4: once per session per skill; a fresh session asks ────────────

describe("criterion 4: a reopened skill in the same session is not asked again; a fresh session asks", () => {
  test("closing and reopening the same skill in one session asks once and records once", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const { ctx, questions } = interactiveCtx(root, { answer: true, feedback });

    const first = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);
    expect(first.details.opened).toBe(true);
    await tools().tw_close.execute({ skill: "wayfinder" }, ctx);
    const reopened = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);

    expect(reopened.details.opened).toBe(true);
    expect(questions).toHaveLength(1);
    const rows = feedback.calls.filter(
      (call) => call.name === "submit_feedback",
    );
    expect(rows).toHaveLength(1);
  });

  test("the question is asked once per skill, not once per session", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const first = interactiveCtx(root, { answer: true, feedback });

    await tools().tw_open.execute(OPEN_ARGS.wayfinder!, first.ctx);
    await tools().tw_close.execute({ skill: "wayfinder" }, first.ctx);
    const second = interactiveCtx(root, { answer: true, feedback });
    second.active.splice(0, second.active.length, ...first.active);
    const other = await tools().tw_open.execute(
      OPEN_ARGS["implement-ticket"]!,
      second.ctx,
    );

    expect(other.details.opened).toBe(true);
    expect(second.questions).toHaveLength(1);
    expect(
      `${second.questions[0]!.title}\n${second.questions[0]!.message}`,
    ).toContain("implement-ticket");
  });

  test("a fresh session asks again", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const first = interactiveCtx(root, { answer: true, feedback });
    await tools().tw_open.execute(OPEN_ARGS.wayfinder!, first.ctx);
    expect(first.questions).toHaveLength(1);

    resetDeprecationAnswers();

    const second = interactiveCtx(root, { answer: true, feedback });
    const reopened = await tools().tw_open.execute(
      OPEN_ARGS.wayfinder!,
      second.ctx,
    );
    expect(reopened.details.opened).toBe(true);
    expect(second.questions).toHaveLength(1);
    expect(
      feedback.calls.filter((call) => call.name === "submit_feedback"),
    ).toHaveLength(2);
  });

  test("a command-route open does not consume the session's answer for the skill route", async () => {
    const root = fixtureRepo();
    const route = commandCtx(root);
    await tools().tw_open.execute(OPEN_ARGS.wayfinder!, route.ctx);

    const interactive = interactiveCtx(root, { answer: true });
    const opened = await tools().tw_open.execute(
      OPEN_ARGS.wayfinder!,
      interactive.ctx,
    );

    expect(opened.details.opened).toBe(true);
    expect(interactive.questions).toHaveLength(1);
  });

  test("a remembered no refuses again without asking or recording a second row", async () => {
    const root = fixtureRepo();
    const feedback: FakeFeedback = { calls: [] };
    const { ctx, questions } = interactiveCtx(root, {
      answer: false,
      feedback,
    });

    const first = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);
    expect(first.details.opened).toBe(false);
    const retry = await tools().tw_open.execute(OPEN_ARGS.wayfinder!, ctx);

    expect(retry.details.opened).toBe(false);
    expect(retry.details.legal_next).toContain("/wayfinder");
    expect(questions).toHaveLength(1);
    expect(
      feedback.calls.filter((call) => call.name === "submit_feedback"),
    ).toHaveLength(1);
  });
});

// ─── Criterion 5: each outcome writes one workflow feedback row ───────────────

describe("criterion 5: each outcome writes one workflow feedback row naming the skill", () => {
  const OUTCOMES: Array<{
    outcome: string;
    makeCtx: (root: string, feedback: FakeFeedback) => { ctx: any };
  }> = [
    {
      outcome: "continued",
      makeCtx: (root, feedback) =>
        interactiveCtx(root, { answer: true, feedback }),
    },
    {
      outcome: "refused",
      makeCtx: (root, feedback) =>
        interactiveCtx(root, { answer: false, feedback }),
    },
    {
      outcome: "unanswered",
      makeCtx: (root, feedback) => headlessCtx(root, { feedback }),
    },
  ];

  for (const skill of DEPRECATED_SKILLS) {
    for (const { outcome, makeCtx } of OUTCOMES) {
      test(`${skill}: a ${outcome} outcome writes exactly one row naming the skill`, async () => {
        const root = fixtureRepo();
        const feedback: FakeFeedback = { calls: [] };
        const { ctx } = makeCtx(root, feedback);

        await tools().tw_open.execute(OPEN_ARGS[skill], ctx);

        const rows = feedback.calls.filter(
          (call) => call.name === "submit_feedback",
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]!.args.source).toBe("workflow");
        expect(rows[0]!.args.kind).toBe("friction");
        expect(rows[0]!.args.data).toMatchObject({
          event: "deprecation-acknowledgement",
          skill,
          command: EXPECTED_COMMAND[skill],
          outcome,
        });
      });
    }
  }
});
