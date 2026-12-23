/**
 * The phase-state module: the one place an effort's phase is decided.
 *
 * The module is pure over the artifact tree (the scan index plus the effort
 * directory), so these tests build fixture trees on disk, read them through the
 * module's own facts constructor, and assert the two answers it gives: "is this
 * phase through", and "what is the whole effort's phase state".
 *
 * Every fixture state is one of the states the opener gate already refuses, so
 * a drift between the two shows up as a disagreement rather than as a wrong
 * table.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { dump } from "../src/core/frontmatter.js";
import {
  PHASES,
  effortFacts,
  phaseHolds,
  phaseState,
  phaseThrough,
  type PhaseKind,
} from "../src/core/phase-state.js";
import { scanMemo } from "../src/tools/support.js";
import { ALWAYS_DECLARED } from "../src/disclosure.js";
import { createTools } from "../src/pi.js";

// ─── Fixture tree ─────────────────────────────────────────────────────────────

let repo: string;

/** Write one effort's artifacts, keyed by their path under the effort dir. */
function writeEffort(
  slug: string,
  files: Record<string, { data: Record<string, unknown>; body?: string }>,
): void {
  for (const [name, doc] of Object.entries(files)) {
    const path = join(repo, "docs", "tasks", slug, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      dump({ data: doc.data, body: doc.body ?? "\n" }),
      "utf-8",
    );
  }
}

/** The facts the module is asked about one effort, read the way the tools read them. */
function factsOf(slug: string, archived = false) {
  const dir = archived
    ? join(repo, "docs", "tasks", "archive", slug)
    : join(repo, "docs", "tasks", slug);
  return effortFacts(scanMemo(repo)(), dir, archived);
}

const map = (ready: boolean) => ({
  data: { type: "map", title: "Map", ready_for_spec: ready },
});
const ticket = (
  slug: string,
  workflowState: string,
  extra: Record<string, unknown> = {},
) => ({
  data: {
    type: "ticket",
    subtype: "feature",
    title: slug,
    status: "stable",
    workflow_state: workflowState,
    blocked_by: [],
    ...extra,
  },
});
const doneTickets = (slugs: string[]) =>
  Object.fromEntries(
    slugs.map((slug, i) => [
      `tickets/${slug}/ticket.md`,
      ticket(slug, "done", { blocked_by: i === 0 ? [] : [slugs[i - 1]!] }),
    ]),
  );

beforeAll(() => {
  repo = join(
    tmpdir(),
    `phase-state-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(join(repo, "docs", "tasks"), { recursive: true });

  // Every phase through, the archive move aside.
  writeEffort("finished", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "architecture.md": {
      data: { type: "architecture", title: "Architecture", status: "stable" },
    },
    "review.md": {
      data: {
        type: "review",
        title: "Review",
        dispositioned: true,
        reconcile: "none: fixtures have no architecture",
      },
    },
    ...doneTickets(["first", "second"]),
  });

  // The same effort after the archive move: nothing is re-proved from the tree.
  writeEffort("archive/finished", {
    "map.md": {
      data: {
        type: "map",
        title: "Map",
        status: "deprecated",
        ready_for_spec: true,
      },
    },
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "review.md": { data: { type: "review", title: "Review" } },
    ...doneTickets(["first", "second"]),
  });

  // Intake produced nothing beyond the directory: no map.
  mkdirSync(join(repo, "docs", "tasks", "empty-dir"), { recursive: true });

  // The reconcile never ran: the map carries no ready flag.
  writeEffort("unreconciled", { "map.md": map(false) });

  // A spec exists but was never published.
  writeEffort("draft-spec", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Draft spec", status: "draft" } },
  });

  // Ticket generation has not run.
  writeEffort("spec-only", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
  });

  // Ticket generation ran, the architecture document did not.
  writeEffort("no-arch", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "tickets/only/ticket.md": ticket("only", "ready"),
  });

  // The architecture document exists but was never published.
  writeEffort("draft-arch", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "arch-spec.md": {
      data: { type: "arch spec", title: "Architecture", status: "draft" },
    },
    "tickets/only/ticket.md": ticket("only", "ready"),
  });

  // A bug-only effort carries no architecture document by design.
  writeEffort("bug-only", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "tickets/fix-one/ticket.md": ticket("fix-one", "ready", { subtype: "bug" }),
    "tickets/fix-two/ticket.md": ticket("fix-two", "done", {
      subtype: "bug",
      blocked_by: ["fix-one"],
    }),
  });

  // Implementation in flight: one ticket in progress, one ready, one done.
  writeEffort("implementing", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "architecture.md": {
      data: { type: "architecture", title: "Architecture", status: "stable" },
    },
    "tickets/landed/ticket.md": ticket("landed", "done"),
    "tickets/current/ticket.md": ticket("current", "in-progress", {
      blocked_by: ["landed"],
    }),
    "tickets/next/ticket.md": ticket("next", "ready", {
      blocked_by: ["landed"],
    }),
  });

  // Every ticket done, the review still untriaged.
  writeEffort("review-pending", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "architecture.md": {
      data: { type: "architecture", title: "Architecture", status: "stable" },
    },
    "review.md": { data: { type: "review", title: "Review" } },
    ...doneTickets(["first"]),
  });

  // The advisory review is never a gate, and a superseded one no longer blocks.
  writeEffort("review-advisory", {
    "map.md": map(true),
    "spec.md": { data: { type: "spec", title: "Spec", status: "stable" } },
    "architecture.md": {
      data: { type: "architecture", title: "Architecture", status: "stable" },
    },
    "end-of-effort-review.md": {
      data: { type: "review", title: "Advisory", pass: "end-of-effort" },
    },
    "review.md": {
      data: { type: "review", title: "Superseded", status: "deprecated" },
    },
    ...doneTickets(["first"]),
  });
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

// ─── The two questions ────────────────────────────────────────────────────────

describe("the phase-state module decides a phase from artifacts alone", () => {
  test("every phase of a finished effort is through except the archive move", () => {
    const facts = factsOf("finished");
    for (const phase of PHASES) {
      expect(phaseThrough(facts, phase), `${phase} through`).toBe(
        phase !== "archive",
      );
    }
  });

  test("an archived effort is through every phase, the module's own answer", () => {
    const facts = factsOf("finished", true);
    for (const phase of PHASES) {
      expect(phaseThrough(facts, phase), `${phase} through once archived`).toBe(
        true,
      );
      expect(
        phaseHolds(facts, phase),
        `${phase} holds nothing once archived`,
      ).toEqual([]);
    }
  });

  test("each blocked state names the hold that blocks it", () => {
    const expected: Array<[string, PhaseKind, string]> = [
      ["empty-dir", "intake", "no-map"],
      ["unreconciled", "wayfinder", "map-not-ready"],
      ["draft-spec", "to-spec", "spec-not-stable"],
      ["spec-only", "to-tickets", "no-tickets"],
      ["no-arch", "to-tickets", "no-architecture"],
      ["draft-arch", "to-tickets", "architecture-unstable"],
      ["implementing", "implement-ticket", "tickets-unfinished"],
      ["review-pending", "finalize-effort", "findings-undispositioned"],
      ["finished", "archive", "not-archived"],
    ];
    for (const [slug, phase, hold] of expected) {
      const facts = factsOf(slug);
      // The first hold is the diagnosis the opener renders; a later one is
      // behind it in the same phase's order.
      expect(phaseHolds(facts, phase)[0], `${slug}/${phase}`).toBe(hold);
      expect(
        phaseThrough(facts, phase),
        `${slug}/${phase} is not through`,
      ).toBe(false);
    }
  });

  test("the holds before a phase are through on a state that is blocked later", () => {
    // A blocked state is not a regression: everything upstream of it still
    // reads through, which is what the view draws.
    const facts = factsOf("no-arch");
    for (const phase of ["intake", "wayfinder", "to-spec"] as PhaseKind[]) {
      expect(phaseThrough(facts, phase), `${phase} through`).toBe(true);
    }
  });

  test("a bug-only effort is through to-tickets with no architecture document", () => {
    const facts = factsOf("bug-only");
    expect(phaseThrough(facts, "to-tickets")).toBe(true);
    expect(phaseHolds(facts, "to-tickets")).toEqual([]);
  });

  test("the advisory review is not a gate and a superseded review no longer blocks", () => {
    expect(phaseThrough(factsOf("review-advisory"), "finalize-effort")).toBe(
      true,
    );
    expect(phaseThrough(factsOf("review-pending"), "finalize-effort")).toBe(
      false,
    );
  });
});

// ─── The whole effort ─────────────────────────────────────────────────────────

describe("the whole effort's phase state", () => {
  test("the current phase is the first that is not through, and the rest are not started", () => {
    const state = phaseState(factsOf("implementing"));
    expect(state.phases.map((p) => p.phase)).toEqual([...PHASES]);
    expect(state.phases.map((p) => p.status)).toEqual([
      "through",
      "through",
      "through",
      "through",
      "current",
      "not-started",
      "not-started",
    ]);
    expect(state.through).toBe(false);
    expect(state.effort).toBe("implementing");
    expect(state.archived).toBe(false);
  });

  test("the current phase reports the position inside it and the rows behind it", () => {
    const state = phaseState(factsOf("implementing"));
    const current = state.phases.find((p) => p.status === "current")!;
    expect(current.phase).toBe("implement-ticket");
    // Three tickets, one of them done.
    expect(current.done).toBe(1);
    expect(current.total).toBe(3);
    // The artifact in flight is the ticket being worked, not a finished one.
    expect(current.inFlight?.slug).toBe("current");
    expect(current.artifacts.map((r) => [r.slug, r.done])).toEqual([
      ["current", false],
      ["next", false],
      ["landed", true],
    ]);
    // A row carries where the artifact sits and the state it was read with.
    expect(current.artifacts[0]!.path).toBe(
      join(
        repo,
        "docs",
        "tasks",
        "implementing",
        "tickets",
        "current",
        "ticket.md",
      ),
    );
    expect(current.artifacts[0]!.type).toBe("ticket");
    expect(current.artifacts[0]!.workflowState).toBe("in-progress");
  });

  test("a phase whose required document is missing counts it in the total", () => {
    const toTickets = phaseState(factsOf("no-arch")).phases.find(
      (p) => p.phase === "to-tickets",
    )!;
    // One ticket produced, the architecture document still to write.
    expect([toTickets.done, toTickets.total]).toEqual([1, 2]);
    const intake = phaseState(factsOf("empty-dir")).phases.find(
      (p) => p.phase === "intake",
    )!;
    expect([intake.done, intake.total, intake.inFlight]).toEqual([0, 1, null]);
  });

  test("a finished effort has no current phase and the archive move is the one left", () => {
    const state = phaseState(factsOf("finished"));
    expect(
      state.phases.filter((p) => p.status === "current").map((p) => p.phase),
    ).toEqual(["archive"]);
    expect(state.through).toBe(false);
  });

  test("an archived effort renders fully through", () => {
    const state = phaseState(factsOf("finished", true));
    expect(state.archived).toBe(true);
    expect(state.through).toBe(true);
    expect(state.phases.every((p) => p.status === "through")).toBe(true);
  });

  test("the module reads no files of its own: the facts are handed to it", () => {
    // The purity is the contract: a phase question is answered from the scanned
    // artifacts, never from the in-process phase and never from a file read of
    // the module's own.
    const source = readFileSync(
      join(process.cwd(), "src", "core", "phase-state.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/from "node:fs"/);
    expect(source).not.toMatch(/from "\.\.\/tools\//);
  });
});

// ─── The scan seam the module is handed ──────────────────────────────────────

describe("the facts the module is handed", () => {
  test("an effort's artifacts are grouped out of one scan index", () => {
    const facts = factsOf("implementing");
    expect(facts.slug).toBe("implementing");
    expect(facts.graph.map?.slug).toBe("implementing");
    expect(facts.graph.spec).not.toBeNull();
    expect(facts.architecture?.type).toBe("architecture");
    expect(facts.graph.tickets.map((t) => t.slug).sort()).toEqual([
      "current",
      "landed",
      "next",
    ]);
  });

  test("an archived effort's facts come from the archived directory", () => {
    const facts = factsOf("finished", true);
    expect(facts.archived).toBe(true);
    expect(facts.dir).toBe(join(repo, "docs", "tasks", "archive", "finished"));
    expect(facts.graph.tickets).toHaveLength(2);
  });
});

// ─── Parity: the module and the opener answer the same question ──────────────

/**
 * The parity guard for the extraction: for every phase, "the module says this
 * phase is through" must agree with "the opener lets the effort leave this
 * phase". Both are driven for real (the module through its facts, the opener
 * through tw_open and tw_archive_effort), so a gate that keeps its own copy of
 * a completion check, or a module that drifts from one, fails here.
 */
interface Leaving {
  /** True when the opener lets the effort out of the phase. */
  allowed: boolean;
  /** The refusal the opener gave, for the assertion message. */
  reason: string;
}

/** A checkout seam answering with the branch the profile's phase template names. */
function checkoutOn(effort: string) {
  return async (gitArgs: string[]): Promise<string> => {
    if (gitArgs.join(" ") !== "rev-parse --abbrev-ref HEAD") {
      throw new Error(`unexpected git command: ${gitArgs.join(" ")}`);
    }
    return `effort/${effort}\n`;
  };
}

/** Drive tw_open on a fresh session, and report what the gate decided. */
async function openPhase(
  skill: string,
  effort: string,
  target?: string,
): Promise<{ opened: boolean; reason: string }> {
  const active: string[] = [...ALWAYS_DECLARED];
  const args: Record<string, unknown> = { skill, effort };
  if (target !== undefined) args.target = target;
  const result = (await createTools().tw_open!.execute(args, {
    directory: repo,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
    git: checkoutOn(effort),
  })) as { text: string; details: { opened?: boolean; reason?: string } };
  return {
    opened: result.details.opened === true,
    reason: result.details.reason ?? result.text,
  };
}

/** Drive tw_archive_effort and report its refusal text, or "" when it archived. */
async function archiveRefusal(slug: string): Promise<string> {
  try {
    await createTools().tw_archive_effort!.execute(
      { selector: slug },
      { directory: repo },
    );
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

/** An open's verdict as the phase-leaving question: the gate opened, or it did not. */
function asLeaving(result: { opened: boolean; reason: string }): Leaving {
  return { allowed: result.opened, reason: result.reason };
}

/** The reason the implementation gate gives when the phase is over. */
const EVERY_TICKET_DONE = /every ticket of '.*' is done/;

/**
 * What the opener decides about leaving one phase. Each phase's successor is
 * reached by its own call: an opener for the phases before implementation, the
 * implementation gate's own "no work left" answer for that phase, and the
 * archive tool for finalize-effort. The archive move has no successor at all.
 */
async function openerLeaves(
  phase: PhaseKind,
  slug: string,
  target?: string,
): Promise<Leaving> {
  switch (phase) {
    case "intake":
      return asLeaving(await openPhase("wayfinder", slug));
    case "wayfinder":
      return asLeaving(await openPhase("to-spec", slug));
    case "to-spec":
      return asLeaving(await openPhase("to-tickets", slug));
    case "to-tickets": {
      // The opener either opens the ticket phase, or refuses for the phase
      // after this one ("every ticket is done"): that refusal is implement-ticket
      // speaking, so it does not contradict to-tickets being through.
      const result = await openPhase("implement-ticket", slug, target);
      return EVERY_TICKET_DONE.test(result.reason)
        ? { allowed: true, reason: result.reason }
        : asLeaving(result);
    }
    case "implement-ticket": {
      // The phase is over exactly when the opener says no work is left behind.
      const result = await openPhase("implement-ticket", slug, target);
      return {
        allowed: !result.opened && EVERY_TICKET_DONE.test(result.reason),
        reason: result.reason,
      };
    }
    case "finalize-effort": {
      // The archive precondition is the phase's own gate, and it names the one
      // thing this phase must settle: every finding dispositioned.
      const reason = await archiveRefusal(slug);
      return { allowed: !/undispositioned/.test(reason), reason };
    }
    case "archive":
      // Nothing opens behind the archive move. Its answer is pinned by the
      // state tests above (the archived effort reads through; a live one does
      // not), so there is no opener to compare against here.
      return {
        allowed: phaseThrough(factsOf(slug), "archive"),
        reason: "no successor phase",
      };
  }
}

describe("the module and the opener agree about leaving a phase", () => {
  const CASES: Array<{
    phase: PhaseKind;
    slug: string;
    through: boolean;
    target?: string;
  }> = [
    // intake: the created effort is through, an uncreated one never gets here
    // (the opener refuses at resolution, which is the resolver's question).
    { phase: "intake", slug: "finished", through: true },
    { phase: "intake", slug: "implementing", through: true },
    // wayfinder: the map's ready flag.
    { phase: "wayfinder", slug: "unreconciled", through: false },
    { phase: "wayfinder", slug: "draft-spec", through: true },
    { phase: "wayfinder", slug: "finished", through: true },
    // to-spec: a published specification.
    { phase: "to-spec", slug: "draft-spec", through: false },
    { phase: "to-spec", slug: "spec-only", through: true },
    { phase: "to-spec", slug: "no-arch", through: true },
    // to-tickets: the ticket graph and the architecture document.
    { phase: "to-tickets", slug: "spec-only", through: false },
    { phase: "to-tickets", slug: "no-arch", through: false, target: "only" },
    { phase: "to-tickets", slug: "draft-arch", through: false, target: "only" },
    { phase: "to-tickets", slug: "bug-only", through: true, target: "fix-one" },
    {
      phase: "to-tickets",
      slug: "implementing",
      through: true,
      target: "current",
    },
    { phase: "to-tickets", slug: "finished", through: true, target: "first" },
    // implement-ticket: every ticket done, deprecated counting as done.
    {
      phase: "implement-ticket",
      slug: "implementing",
      through: false,
      target: "current",
    },
    {
      phase: "implement-ticket",
      slug: "bug-only",
      through: false,
      target: "fix-one",
    },
    {
      phase: "implement-ticket",
      slug: "finished",
      through: true,
      target: "first",
    },
    // finalize-effort: every finding dispositioned.
    { phase: "finalize-effort", slug: "review-pending", through: false },
    { phase: "finalize-effort", slug: "review-advisory", through: true },
    { phase: "finalize-effort", slug: "finished", through: true },
    // archive: the effort sits under the archive.
    { phase: "archive", slug: "finished", through: false },
  ];

  for (const { phase, slug, through, target } of CASES) {
    test(`${phase}: '${slug}' is ${through ? "through" : "held"} for both`, async () => {
      const facts = factsOf(slug);
      const leaving = await openerLeaves(phase, slug, target);
      expect(
        phaseThrough(facts, phase),
        `the module says ${phase} is ${through ? "through" : "held"} on '${slug}'; the opener said: ${leaving.reason}`,
      ).toBe(through);
      expect(
        leaving.allowed,
        `the opener ${through ? "must leave" : "must hold"} ${phase} on '${slug}': ${leaving.reason}`,
      ).toBe(through);
    });
  }

  test("the bare directory is the one state the two part on: the opener resolves, the module asks for the map", async () => {
    // tw_create_effort writes the map with the directory, so no tool produces
    // this state; the opener's effort gate is the resolver, which is a
    // different question from intake's, and the extraction changed neither.
    expect(phaseThrough(factsOf("empty-dir"), "intake")).toBe(false);
    expect((await openPhase("wayfinder", "empty-dir")).opened).toBe(true);
  });
});
