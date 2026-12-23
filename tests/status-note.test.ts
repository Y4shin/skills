/**
 * The status note: one short line a model writes onto the live line, held in
 * process memory and cleared when the phase changes.
 *
 * Four seams, in the order the ticket builds them:
 *
 * - the note tool, for the bound and the single-line strip;
 * - the refresh, which draws the note last inside an open phase and as the
 *   whole line outside one;
 * - the disclosure registry, where `tw_open` grants the tool to every phase
 *   without any skill's toolset naming it, and `tw_close` takes it back;
 * - the skill and documentation surface, which the repository's own structure
 *   tests hold to the promoted-set rules.
 *
 * The composition module is not retested here: ticket 4 already pins the note
 * as the last segment of `composeLiveLine`, so these tests assert the line the
 * footer is handed.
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
import { afterEach, describe, expect, test } from "vitest";

import {
  ALWAYS_DECLARED,
  CLOSER,
  PHASE_GRANTED_TOOLS,
  SKILL_REGISTRY,
  openSkillsIn,
} from "../src/disclosure.js";
import { LIVE_STATUS_KEY, refreshLiveLine } from "../src/live-line.js";
import { createTools } from "../src/pi.js";
import { STATUS_NOTE_BOUND, currentStatusNote } from "../src/status-note.js";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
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
  line: () => string | undefined;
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
    line: () => calls.at(-1)?.[1],
  };
}

type Tools = Record<
  string,
  { execute: (args: any, ctx: any) => Promise<any>; activeByDefault?: boolean }
>;

function tools(): Tools {
  return createTools() as unknown as Tools;
}

/**
 * A tool context over a mutable active set, the opener's own seam. `branch`
 * answers the branch gates without a repository, exactly as the session's own
 * exec would: a phase the profile gives a branch reads its checkout.
 */
function ctx(directory: string, active: string[], branch?: string) {
  return {
    directory,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
    ...(branch === undefined
      ? {}
      : {
          git: async (gitArgs: string[]): Promise<string> => {
            if (gitArgs.join(" ") !== "rev-parse --abbrev-ref HEAD") {
              throw new Error(`unexpected git command: ${gitArgs.join(" ")}`);
            }
            return `${branch}\n`;
          },
        }),
  };
}

// ─── Criterion 6: the bound and the single-line strip ───────────────────────

describe("the note tool's text", () => {
  test("a multi-line note collapses to one line", async () => {
    const root = fixtureRoot("note-strip");
    seedEffort(root);
    const out = await tools().tw_status_note.execute(
      { note: "reading the   map\nand then\n  settling the spec" },
      { directory: root },
    );
    expect(currentStatusNote()).toBe(
      "reading the map and then settling the spec",
    );
    expect(out.text).toContain("reading the map and then settling the spec");
  });

  test("text longer than the bound is truncated to the bound", async () => {
    const root = fixtureRoot("note-bound");
    seedEffort(root);
    const long = "x".repeat(STATUS_NOTE_BOUND + 40);
    await tools().tw_status_note.execute({ note: long }, { directory: root });
    const note = currentStatusNote();
    expect(note).not.toBeNull();
    expect(note!.length).toBe(STATUS_NOTE_BOUND);
    expect(note).toBe(long.slice(0, STATUS_NOTE_BOUND));
  });

  test("an empty note clears it", async () => {
    const root = fixtureRoot("note-clear");
    seedEffort(root);
    const t = tools();
    await t.tw_status_note.execute(
      { note: "in the middle of something" },
      { directory: root },
    );
    expect(currentStatusNote()).toBe("in the middle of something");
    const out = await t.tw_status_note.execute(
      { note: "" },
      { directory: root },
    );
    expect(currentStatusNote()).toBeNull();
    expect(out.text).toMatch(/clear/i);
  });
});

// ─── Criterion 4: hidden from the model by default ──────────────────────────

describe("the note tool is not declared by default", () => {
  test("it is registered, but no state activates it", () => {
    const tool = tools().tw_status_note;
    expect(
      tool,
      "the note tool is part of the registered surface",
    ).toBeDefined();
    expect(tool.activeByDefault ?? false).toBe(false);
    expect(ALWAYS_DECLARED).not.toContain("tw_status_note");
  });
});

// ─── Criterion 3: outside a workflow the note is the whole line ─────────────

describe("the note outside any workflow skill", () => {
  test("a note becomes the whole line, and clearing it clears the line", async () => {
    const root = fixtureRoot("note-outside");
    seedEffort(root);
    const t = tools();
    const ui = surface();
    await t.tw_status_note.execute(
      { note: "sorting the changelog" },
      { directory: root },
    );
    refreshLiveLine(root, [], ui);
    expect(ui.calls.at(-1)).toEqual([LIVE_STATUS_KEY, "sorting the changelog"]);

    await t.tw_status_note.execute({ note: "" }, { directory: root });
    refreshLiveLine(root, [], ui);
    expect(ui.calls.at(-1)).toEqual([LIVE_STATUS_KEY, undefined]);
  });

  test("a repository with no workflow tree still has a status surface", async () => {
    const root = fixtureRoot("note-no-tree");
    const t = tools();
    const ui = surface();
    await t.tw_status_note.execute(
      { note: "reading the repo" },
      { directory: root },
    );
    refreshLiveLine(root, [], ui);
    expect(ui.line()).toBe("reading the repo");
  });
});

// ─── Criteria 1 and 2: last segment inside a phase, cleared on open/close ───

describe("the note inside an open phase", () => {
  test("the note is drawn after the derived segment", async () => {
    const root = fixtureRoot("note-inside");
    seedEffort(root);
    const active = [
      ...SKILL_REGISTRY.find((e) => e.name === "implement-ticket")!.toolset,
      CLOSER,
    ];
    await tools().tw_status_note.execute(
      { note: "reading the ticket doc" },
      { directory: root },
    );
    const ui = surface();
    refreshLiveLine(root, active, ui);
    const line = ui.line()!;
    expect(line.startsWith("implement-ticket")).toBe(true);
    expect(line.endsWith("reading the ticket doc")).toBe(true);
    expect(line).toContain("beta");
  });

  test("the note source is one seam, so a caller supplies the note instead of the store", () => {
    const root = fixtureRoot("note-source");
    seedEffort(root);
    const active = [
      ...SKILL_REGISTRY.find((e) => e.name === "implement-ticket")!.toolset,
      CLOSER,
    ];
    const ui = surface();
    refreshLiveLine(root, active, ui, { note: () => "from a source" });
    expect(ui.line()!.endsWith("from a source")).toBe(true);
    // A source that throws loses the note segment alone, exactly as a throwing
    // child source loses only the child segment.
    refreshLiveLine(root, active, ui, {
      note: () => {
        throw new Error("store gone");
      },
      children: () => "1 child: tdd-worker (implement beta)",
    });
    expect(ui.line()).toContain("implement-ticket");
    expect(ui.line()).toContain("1 child: tdd-worker (implement beta)");
    expect(ui.line()).not.toContain("store gone");
  });

  test("closing the phase clears the note", async () => {
    const root = fixtureRoot("note-close");
    seedEffort(root);
    const active = [
      ...SKILL_REGISTRY.find((e) => e.name === "implement-ticket")!.toolset,
      CLOSER,
    ];
    const t = tools();
    await t.tw_status_note.execute(
      { note: "reading the ticket doc" },
      { directory: root },
    );
    await t.tw_close.execute(
      { skill: "implement-ticket", effort: "demo-effort" },
      ctx(root, active, "effort/demo-effort"),
    );
    expect(currentStatusNote()).toBeNull();
    const ui = surface();
    refreshLiveLine(root, active, ui);
    expect(ui.line()).toBeUndefined();
  });

  test("a nested discipline opening or closing under an open phase leaves the note alone", async () => {
    const root = fixtureRoot("note-nested");
    seedEffort(root);
    const active = ["tw_open", "tw_close"];
    const t = tools();
    await t.tw_open.execute(
      { skill: "wayfinder", effort: "demo-effort" },
      ctx(root, active),
    );
    await t.tw_status_note.execute(
      { note: "grilling the non-negotiables" },
      { directory: root },
    );
    // skill-creator rides the open phase: the derived phase does not change, so
    // the note written for that phase is still the note that applies.
    const nested = await t.tw_open.execute(
      { skill: "skill-creator", effort: "demo-effort" },
      ctx(root, active),
    );
    expect(nested.details.opened, nested.text).toBe(true);
    expect(currentStatusNote()).toBe("grilling the non-negotiables");
    const closed = await t.tw_close.execute(
      { skill: "skill-creator" },
      ctx(root, active, "effort/demo-effort"),
    );
    expect(closed.details.closed, closed.text).toBe(true);
    expect(openSkillsIn(active)).toContain("wayfinder");
    expect(currentStatusNote()).toBe("grilling the non-negotiables");
    // The phase itself closing is a real phase change, so the note goes.
    await t.tw_close.execute(
      { skill: "wayfinder", effort: "demo-effort" },
      ctx(root, active),
    );
    expect(openSkillsIn(active)).not.toContain("wayfinder");
    expect(currentStatusNote()).toBeNull();
  });

  test("opening a different phase clears the note", async () => {
    const root = fixtureRoot("note-open");
    seedEffort(root);
    const active = [
      ...SKILL_REGISTRY.find((e) => e.name === "implement-ticket")!.toolset,
      CLOSER,
    ];
    const t = tools();
    await t.tw_status_note.execute(
      { note: "reading the ticket doc" },
      { directory: root },
    );
    // The phases conflict, so a different one opens after the first closes.
    await t.tw_close.execute(
      { skill: "implement-ticket", effort: "demo-effort" },
      ctx(root, active, "effort/demo-effort"),
    );
    await t.tw_status_note.execute(
      { note: "back at the planning frontier" },
      { directory: root },
    );
    await t.tw_open.execute(
      { skill: "wayfinder", effort: "demo-effort" },
      ctx(root, active),
    );
    expect(currentStatusNote()).toBeNull();
  });
});

// ─── Criterion 7: nothing the note writes reaches the filesystem ────────────

/** Every file under a directory, with its bytes, keyed by relative path. */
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

describe("the note is held in memory only", () => {
  test("setting, changing and clearing a note leaves the tree byte-identical", async () => {
    const root = fixtureRoot("note-nowrite");
    seedEffort(root);
    const before = snapshot(root);
    const t = tools();
    await t.tw_status_note.execute({ note: "first note" }, { directory: root });
    await t.tw_status_note.execute(
      { note: "a second, longer note\nover two lines" },
      { directory: root },
    );
    await t.tw_status_note.execute({ note: "" }, { directory: root });
    expect(snapshot(root)).toEqual(before);
    // No file anywhere under the repo carries the text either: a note that
    // leaked into some log would be a second, undeclared store.
    for (const content of Object.values(snapshot(root))) {
      expect(content).not.toContain("a second, longer note");
    }
  });

  test("the note module reads and writes no file", () => {
    // The store is a module-level string. A file-system import would be the
    // only way to persist it, so the absence of one is the property that makes
    // "two agents in one directory cannot collide" true rather than hoped for.
    const source = readFileSync(
      join(process.cwd(), "src", "status-note.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/node:fs|from "fs"|require\(|process\.env/);
  });

  test("two stores do not collide: the note is this process's, not the directory's", async () => {
    // The same directory read by a second session sees the same in-memory note
    // only because it is the same process. Nothing on disk carries it, so a
    // separate process starts with no note at all.
    const root = fixtureRoot("note-process");
    seedEffort(root);
    await tools().tw_status_note.execute(
      { note: "one process's note" },
      { directory: root },
    );
    const files = Object.values(snapshot(root));
    expect(
      files.some((content) => content.includes("one process's note")),
    ).toBe(false);
    // And the note survives a folder that holds no workflow at all: no setup.
    const bare = fixtureRoot("note-bare");
    await tools().tw_status_note.execute(
      { note: "still here" },
      { directory: bare },
    );
    expect(currentStatusNote()).toBe("still here");
  });
});

// ─── Criterion 5: the opener grants it, a script can call it ────────────────

describe("how the note tool is reached", () => {
  test("an open phase activates it, and the close takes it away again", async () => {
    const root = fixtureRoot("note-grant");
    seedEffort(root);
    const active = ["tw_open", "tw_close"];
    const t = tools();
    const opened = await t.tw_open.execute(
      { skill: "wayfinder", effort: "demo-effort" },
      ctx(root, active),
    );
    expect(active).toContain("tw_status_note");
    expect(opened.text).toContain("tw_status_note");
    await t.tw_close.execute(
      { skill: "wayfinder", effort: "demo-effort" },
      ctx(root, active),
    );
    expect(active).not.toContain("tw_status_note");
  });

  test("a script can call it with no session-bound tool set", async () => {
    const root = fixtureRoot("note-script");
    seedEffort(root);
    // No getActiveTools/setActiveTools: a codemode script reaches the tool
    // without an open-set machine anywhere.
    const out = await tools().tw_status_note.execute(
      { note: "from a script" },
      { directory: root },
    );
    expect(out.text).toContain("from a script");
    expect(currentStatusNote()).toBe("from a script");
  });

  test("granting it changes no phase's derived open state", () => {
    for (const entry of SKILL_REGISTRY) {
      const active = [...ALWAYS_DECLARED, ...entry.toolset, CLOSER];
      const before = [...openSkillsIn(active)].sort();
      const after = [...openSkillsIn([...active, "tw_status_note"])].sort();
      expect(
        after,
        `granting the note changes how '${entry.name}' derives`,
      ).toEqual(before);
      expect(before).toContain(entry.name);
    }
  });

  test("every tool an open grants is a registered tool", () => {
    // A grant that names an unregistered tool is the "kept in name only"
    // failure: the phase believes it can call it and the harness has nothing
    // to call. The gated registration set is pinned in the gate-factory suite,
    // which registers exactly this surface in a work repo.
    for (const name of PHASE_GRANTED_TOOLS) {
      expect(
        tools()[name],
        `${name} is granted by every open and must exist`,
      ).toBeDefined();
    }
  });
});
