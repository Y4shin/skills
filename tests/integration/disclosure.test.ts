/**
 * Integration tests for the disclosure core: the three-way flip, telemetry
 * absorption, nested opens, and transcript persistence.
 *
 * Spins up a real AgentSession on the faux provider with the real extension,
 * drives tw_open/tw_close/tw_next through canned model turns, and inspects
 * the declared tool set, tool_search reachability, and the transcript.
 *
 * The prototype's O1-O3 is the model here: before open the gated tools are
 * absent, inactive, and unsearchable; after open they are declared and
 * callable; after close they are absent and unsearchable again.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { Type } from "typebox";

import {
  SessionManager,
  createToolSearchExtension,
} from "@earendil-works/pi-coding-agent";

import taskWorkflow from "../../src/pi.js";
import {
  call,
  createTaskSession,
  latestToolResultText,
  reply,
  toolCallNames,
  toolResultTexts,
  type TaskSession,
} from "./harness.js";

const sessions: TaskSession[] = [];
afterEach(() => {
  while (sessions.length) sessions.pop()?.dispose();
});

/** The workflow tools that stay closed until an opener activates them. */
const GATED_WORKFLOW_TOOLS = [
  "tw_show",
  "tw_get",
  "tw_list",
  "tw_finalizable",
  "tw_dependency_levels",
  "tw_frontier",
  "tw_map_finalizable",
  "tw_resolve_uncertainty",
  "tw_state",
  "tw_state_set",
  "tw_context",
  "tw_migrate",
];

/** The declared set idle: exactly the dispatcher pair on the workflow surface. */
// The closer is idle-declared too, so a lost open set is diagnosable.
const IDLE_WORKFLOW = ["tw_open", "tw_next", "tw_close"];

/**
 * A fixture effort the opener's gate can resolve: map with the flag set, a
 * stable spec, a stable architecture document, and a ready plus a done
 * ticket, so every phase open (including the target-carrying ticket open)
 * passes.
 */
function fixtureFiles(): Record<string, string> {
  const fm = (data: Record<string, unknown>): string =>
    `---\n${Object.entries(data)
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join("\n")}\n---\n`;
  return {
    "docs/tasks/some-effort/map.md": fm({
      type: "map",
      title: "Some effort",
      ready_for_spec: true,
    }),
    "docs/tasks/some-effort/spec.md": fm({
      type: "spec",
      title: "Some effort spec",
      status: "stable",
    }),
    "docs/tasks/some-effort/arch-spec.md": fm({
      type: "arch spec",
      title: "Some effort architecture",
      status: "stable",
    }),
    "docs/tasks/some-effort/tickets/a-ticket/ticket.md": fm({
      type: "ticket",
      subtype: "feature",
      title: "A ticket",
      status: "stable",
      workflow_state: "ready",
      blocked_by: [],
    }),
    "docs/tasks/some-effort/tickets/a-done-ticket/ticket.md": fm({
      type: "ticket",
      subtype: "feature",
      title: "A done ticket",
      status: "stable",
      workflow_state: "done",
      blocked_by: [],
    }),
  };
}

function disclosureSession(): Promise<TaskSession> {
  return createTaskSession({
    extensions: [taskWorkflow, createToolSearchExtension()],
    projectFiles: fixtureFiles(),
  });
}

describe("disclosure core: the three-way flip", () => {
  test("before open the gated tools are absent, inactive, and unsearchable", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    const active = s.session.getActiveToolNames();
    for (const name of IDLE_WORKFLOW) {
      expect(active, `${name} is declared idle`).toContain(name);
    }
    for (const name of GATED_WORKFLOW_TOOLS) {
      expect(active, `${name} must be inactive before open`).not.toContain(
        name,
      );
      expect(
        s.session.systemPrompt,
        `${name} must not be declared before open`,
      ).not.toContain(name);
    }

    // Unsearchable before open: tool_search cannot reach a direct gated tool
    // that has never been activated, so the search bypass finds nothing.
    s.setResponses([
      reply([
        call("tool_search", { query: "show artifact frontmatter selector" }),
      ]),
    ]);
    await s.session.prompt("Search for the show tool before opening anything.");
    const searchBeforeOpen =
      latestToolResultText(s.session, "tool_search") ?? "";
    expect(searchBeforeOpen).not.toContain("tw_show");
    expect(s.session.getActiveToolNames()).not.toContain("tw_show");
  });

  test("after open the gated tools are declared and callable; after close they are gone and unsearchable again", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");

    const opened = s.session.getActiveToolNames();
    for (const name of [
      "tw_close",
      "tw_frontier",
      "tw_list",
      "tw_write_section",
      "tw_get",
    ]) {
      expect(
        opened,
        `${name} must be declared once wayfinder is open`,
      ).toContain(name);
    }
    for (const name of [
      "tw_context",
      "tw_write_spec",
      "tw_write_architecture",
    ]) {
      expect(opened, `${name} belongs to no open skill`).not.toContain(name);
    }

    // Callable: a gated tool really executes once it is declared.
    s.setResponses([
      reply([call("tw_frontier", { selector: "whatever-effort" })]),
    ]);
    await s.session.prompt("Show the frontier.");
    expect(toolCallNames(s.events)).toContain("tw_frontier");
    expect(toolResultTexts(s.session, "tw_frontier").length).toBeGreaterThan(0);

    // Unsearchable while closed: tool_search cannot reach a direct gated
    // tool, before open and after close alike. tw_write_spec belongs to a
    // phase that is not open here.
    s.setResponses([
      reply([call("tool_search", { query: "write the specification body" })]),
    ]);
    await s.session.prompt("Search for the spec writer.");
    const searchResult = latestToolResultText(s.session, "tool_search") ?? "";
    expect(searchResult).not.toContain("tw_write_spec");
    expect(s.session.getActiveToolNames()).not.toContain("tw_write_spec");

    s.setResponses([reply([call("tw_close", { skill: "wayfinder" })])]);
    await s.session.prompt("Close wayfinder.");

    const closed = s.session.getActiveToolNames();
    for (const name of GATED_WORKFLOW_TOOLS) {
      expect(closed, `${name} must be absent after close`).not.toContain(name);
    }
    for (const name of IDLE_WORKFLOW) {
      expect(closed, `${name} is declared idle again`).toContain(name);
    }

    s.setResponses([
      reply([
        call("tool_search", { query: "show artifact frontmatter selector" }),
      ]),
    ]);
    await s.session.prompt("Search again after closing.");
    const searchAfterClose =
      latestToolResultText(s.session, "tool_search") ?? "";
    expect(searchAfterClose).not.toContain("tw_show");
    expect(s.session.getActiveToolNames()).not.toContain("tw_show");
  });
});

describe("disclosure core: nested opens", () => {
  test("a phase open nests skill-creator, closes it, and the phase stays open with its tools intact", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    // Open a phase.
    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");
    const phaseSet = new Set(s.session.getActiveToolNames());

    // Nest skill-creator inside the phase.
    s.setResponses([
      reply([
        call("tw_open", { skill: "skill-creator", effort: "some-effort" }),
      ]),
    ]);
    await s.session.prompt("Nest skill-creator.");

    // The declared set is the union of both toolsets plus the dispatcher trio.
    const nested = new Set(s.session.getActiveToolNames());
    for (const tool of phaseSet) {
      expect(nested.has(tool), `${tool} must survive the nested open`).toBe(
        true,
      );
    }
    expect(
      nested.has("skill_validate"),
      "the nested skill's own tool is declared",
    ).toBe(true);
    for (const tool of ["tw_open", "tw_next", "tw_close"]) {
      expect(
        nested.has(tool),
        `${tool} is declared while skills are open`,
      ).toBe(true);
    }

    // Close the nested skill: the phase is still open with its own tools.
    s.setResponses([reply([call("tw_close", { skill: "skill-creator" })])]);
    await s.session.prompt("Close skill-creator.");

    const afterClose = new Set(s.session.getActiveToolNames());
    expect(
      afterClose.has("skill_validate"),
      "the closed skill's tool is gone",
    ).toBe(false);
    for (const tool of phaseSet) {
      expect(
        afterClose.has(tool),
        `${tool} keeps the phase open with its own tools intact`,
      ).toBe(true);
    }
  });

  test("nesting skill-creator discloses its script tools and closing keeps the phase intact", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    // Open a phase.
    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");
    const phaseSet = new Set(s.session.getActiveToolNames());

    // Nest skill-creator: the declared set is the union of both toolsets, so
    // the discipline's own script tools join the phase's tools.
    s.setResponses([
      reply([
        call("tw_open", { skill: "skill-creator", effort: "some-effort" }),
      ]),
    ]);
    await s.session.prompt("Nest skill-creator.");

    const nested = new Set(s.session.getActiveToolNames());
    for (const tool of ["skill_validate", "skill_scaffold", "skill_discover"]) {
      expect(
        nested.has(tool),
        `the script tool ${tool} joins the declared set`,
      ).toBe(true);
    }

    // Close the nested skill: the phase is still open with its own tools,
    // and the script tools leave the declared set.
    s.setResponses([reply([call("tw_close", { skill: "skill-creator" })])]);
    await s.session.prompt("Close skill-creator.");

    const afterClose = new Set(s.session.getActiveToolNames());
    for (const tool of ["skill_validate", "skill_scaffold", "skill_discover"]) {
      expect(afterClose.has(tool), `${tool} leaves with skill-creator`).toBe(
        false,
      );
    }
    for (const tool of phaseSet) {
      expect(
        afterClose.has(tool),
        `${tool} keeps the phase open with its own tools intact`,
      ).toBe(true);
    }
  });

  test("the opener refuses a duplicate and a conflicting skill without disturbing the set", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");
    const opened = [...s.session.getActiveToolNames()];

    // Duplicate.
    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder again.");
    const duplicateResult = latestToolResultText(s.session, "tw_open") ?? "";
    expect(duplicateResult).toContain("already open");
    expect(s.session.getActiveToolNames()).toEqual(opened);

    // Conflicting phase.
    s.setResponses([
      reply([call("tw_open", { skill: "to-spec", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Try to open to-spec.");
    const conflictResult = latestToolResultText(s.session, "tw_open") ?? "";
    expect(conflictResult).toContain("conflicts");
    expect(s.session.getActiveToolNames()).toEqual(opened);
  });
});

describe("disclosure core: transcript persistence", () => {
  test("open state survives /tree navigation via the transcript restore path", async () => {
    const s = await createTaskSession({
      extensions: [taskWorkflow],
      persisted: true,
      projectFiles: fixtureFiles(),
    });
    sessions.push(s);

    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");
    const working = new Set(s.session.getActiveToolNames());
    expect(working.has("tw_close")).toBe(true);

    // Branch to the leading system message, the last pre-open entry on the
    // branch: the declared set reverts to what that message declared (idle).
    const leaf = s.sessionManager.getLeafId();
    const entries = s.sessionManager.getEntries();
    const preOpen = entries.find(
      (e) =>
        e.type === "message" &&
        (e as { message?: { role?: string } }).message?.role === "system",
    );
    expect(
      preOpen,
      "the transcript records a leading system message",
    ).toBeTruthy();
    if (preOpen!.id !== leaf) await s.session.navigateTree(preOpen!.id);
    const branched = s.session.getActiveToolNames();
    expect(branched).toContain("tw_close");
    expect(branched).not.toContain("tw_frontier");

    // Back to the leaf where tw_open ran: the working set is restored.
    if (leaf && leaf !== s.sessionManager.getLeafId())
      await s.session.navigateTree(leaf);
    const restored = s.session.getActiveToolNames();
    for (const name of working) {
      expect(restored, `${name} must be restored on the open branch`).toContain(
        name,
      );
    }
  });

  test("open state survives resume via the transcript restore path", async () => {
    const s1 = await createTaskSession({
      extensions: [taskWorkflow],
      persisted: true,
      projectFiles: fixtureFiles(),
    });
    s1.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s1.session.prompt("Open wayfinder.");
    const file = s1.session.sessionFile;
    expect(file).toBeTruthy();
    // Keep the directory; only drop the faux provider registration.
    s1.faux.unregister();

    // A fresh process state: a new session on the same session file, the way
    // the CLI reopens it (session_start with reason "resume").
    const s2 = await createTaskSession({
      extensions: [taskWorkflow],
      sessionManager: SessionManager.open(file!),
      sessionStartReason: "resume",
    });
    sessions.push(s2);

    const resumed = s2.session.getActiveToolNames();
    for (const name of [
      "tw_close",
      "tw_frontier",
      "tw_list",
      "tw_write_section",
      "tw_get",
    ]) {
      expect(
        resumed,
        `${name} must be restored from the transcript on resume`,
      ).toContain(name);
    }
    // And the restored set is live: a gated tool really executes.
    s2.setResponses([
      reply([call("tw_frontier", { selector: "whatever-effort" })]),
    ]);
    await s2.session.prompt("Show the frontier.");
    expect(toolCallNames(s2.events)).toContain("tw_frontier");
  });
});

describe("disclosure core: telemetry absorption", () => {
  test("the opener records telemetry; the model never calls telemetry_skill_context", async () => {
    const telemetryCalls: Array<Record<string, unknown>> = [];
    const fakeTelemetry = {
      name: "telemetry_skill_context",
      label: "Telemetry Skill Context",
      description: "Fake telemetry capture for the absorption test.",
      parameters: Type.Object({
        skill_name: Type.String(),
        target: Type.Optional(Type.String()),
      }),
      execute: async (_id: string, args: Record<string, unknown>) => {
        telemetryCalls.push(args);
        return {
          content: [{ type: "text" as const, text: "recorded" }],
          details: {},
        };
      },
    };
    const s = await createTaskSession({
      extensions: [taskWorkflow],
      customTools: [fakeTelemetry],
      // This fixture session gates no branch: the harness offers no git seam to
      // fake, and the guard now refuses a checkout it cannot read, so the
      // fixture selects the profile that requires none. The gate itself is
      // covered by tests/branch-gate.test.ts and tests/spawn-guard.test.ts.
      projectFiles: {
        ...fixtureFiles(),
        ".pi/settings.json": JSON.stringify({
          taskWorkflow: { git: { profile: "flat" } },
        }),
      },
    });
    sessions.push(s);

    s.setResponses([
      reply([
        call("tw_open", {
          skill: "implement-ticket",
          effort: "some-effort",
          target: "a-ticket",
        }),
      ]),
    ]);
    await s.session.prompt("Open the ticket phase.");

    // The opener recorded the skill, effort, and target through the nested
    // call, so the model never had to call the telemetry tool itself.
    expect(telemetryCalls).toEqual([
      { skill_name: "implement-ticket", target: "a-ticket" },
    ]);
    // Every telemetry execution is the opener's nested call, none is a
    // model-initiated one (nested calls carry a parentToolCallId).
    const telemetryStarts = s.events.filter(
      (e): e is Extract<typeof e, { type: "tool_execution_start" }> =>
        e.type === "tool_execution_start" &&
        e.toolName === "telemetry_skill_context",
    );
    expect(telemetryStarts.length).toBe(1);
    expect(telemetryStarts[0]!.parentToolCallId).toBeTruthy();
  });

  test("a phase open without a target records the effort as the target", async () => {
    const telemetryCalls: Array<Record<string, unknown>> = [];
    const fakeTelemetry = {
      name: "telemetry_skill_context",
      label: "Telemetry Skill Context",
      description: "Fake telemetry capture for the absorption test.",
      parameters: Type.Object({
        skill_name: Type.String(),
        target: Type.Optional(Type.String()),
      }),
      execute: async (_id: string, args: Record<string, unknown>) => {
        telemetryCalls.push(args);
        return {
          content: [{ type: "text" as const, text: "recorded" }],
          details: {},
        };
      },
    };
    const s = await createTaskSession({
      extensions: [taskWorkflow],
      customTools: [fakeTelemetry],
      projectFiles: fixtureFiles(),
    });
    sessions.push(s);

    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");

    expect(telemetryCalls).toEqual([
      { skill_name: "wayfinder", target: "some-effort" },
    ]);
  });

  test("an absent telemetry tool fails open: the open still succeeds", async () => {
    const s = await disclosureSession();
    sessions.push(s);

    s.setResponses([
      reply([call("tw_open", { skill: "wayfinder", effort: "some-effort" })]),
    ]);
    await s.session.prompt("Open wayfinder.");

    expect(s.session.getActiveToolNames()).toContain("tw_frontier");
  });
});

// ─── A named declarable tool activates through a session's tool allowlist ────
//
// pi core activates a declarable tool that a session's allowlist names, even
// when it is `defaultActive: false`, with no opener in play. This is pinned
// because it is the mechanism a future feature would use for a session that
// must write one artifact and open nothing.
//
// An agent reaches such a tool only when the extension that registers it is
// loadable in the child: an allowlisted name never loads extension code
// (`pi-subagents` docs, "Tool and extension selection"). A background child
// loads ambient extensions so an installed package's tools resolve, but a
// foreground child loads none, and a path given only by the parent's `-e` flag
// is not replayed into either. This repo keeps every `docs/tasks/**` write in
// the phase that owns the named writer, so no agent depends on child extension
// loading for a write; `tests/skills.test.ts` pins the agent side. The one gated
// tool an agent does allowlist is `tw_feedback`, which writes telemetry rather
// than the tree, and every shipped chain dispatches with `async: true`, so its
// children are the background kind that load ambient extensions.

describe("disclosure core: a session's tool allowlist activates a gated writer", () => {
  let sessions: TaskSession[] = [];
  afterEach(() => {
    for (const s of sessions) s.dispose();
    sessions = [];
  });

  test("naming tw_write_ticket_note in the allowlist declares it, with no opener", async () => {
    const s = await createTaskSession({
      extensions: [taskWorkflow],
      tools: ["read", "tw_write_ticket_note"],
      projectFiles: fixtureFiles(),
    });
    sessions.push(s);

    const active = s.session.getActiveToolNames();
    expect(active, "the allowlist declares the gated writer").toContain(
      "tw_write_ticket_note",
    );
    expect(active, "the allowlist is the whole declared set").not.toContain(
      "tw_open",
    );

    // Callable: the writer really runs in this session, with no phase open.
    s.setResponses([
      reply([
        call("tw_write_ticket_note", {
          selector: "a-ticket",
          note: "The landing note.",
        }),
      ]),
    ]);
    await s.session.prompt("Write the landing note.");
    expect(toolCallNames(s.events)).toContain("tw_write_ticket_note");
    const result =
      latestToolResultText(s.session, "tw_write_ticket_note") ?? "";
    expect(result).toContain("Implementation notes");
    // The write really landed on the ticket doc, in the land-worker's shape.
    const ticket = readFileSync(
      join(s.cwd, "docs/tasks/some-effort/tickets/a-ticket/ticket.md"),
      "utf-8",
    );
    expect(ticket).toContain("## Implementation notes");
    expect(ticket).toContain("The landing note.");
    expect(ticket, "the frontmatter survives the note").toContain(
      "workflow_state: ready",
    );
  });
});
