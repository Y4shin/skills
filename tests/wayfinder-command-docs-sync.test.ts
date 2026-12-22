/**
 * Documentation sync pins for the wayfinder command, the new settings keys and
 * the open-time deprecation acknowledgement.
 *
 * The seam is the shipped prose: the wayfinder docs page describes the
 * `/wayfinder` command and the reconcile resource, the settings page names
 * `taskWorkflow.commands`, `taskWorkflow.models` and the ladder settings, and
 * every affected skill and docs page names its command and the
 * acknowledgement.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { LOOP_AGENTS } from "../src/agents/loop-agent-sources.js";

const PROJECT = process.cwd();
const WAYFINDER_PAGE = "docs/engineering/wayfinder.md";
const SETTINGS_PAGE = "docs/workflow-settings.md";

function readFile(relativePath: string): string {
  return readFileSync(join(PROJECT, relativePath), "utf-8");
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** One `## ` section of a markdown page, found by a marker inside it. */
function sectionOf(page: string, marker: string): string {
  return (
    page
      .split(/^## /m)
      .slice(1)
      .find((section) => section.includes(marker)) ?? ""
  );
}

// ─── Criterion 1: the wayfinder docs page covers the command and resource ────

describe("criterion 1: the wayfinder docs page covers the /wayfinder command and the reconcile resource", () => {
  const page = readFile(WAYFINDER_PAGE);
  const text = flat(page);

  test("names the /wayfinder command and its argument form", () => {
    expect(page).toContain("/wayfinder <effort> [argument]");
    expect(text).toMatch(/`\/wayfinder`|`\/wayfinder <effort> \[argument\]`/);
  });

  test("describes the automatic pass: parallel children and one human-facing task", () => {
    expect(text).toMatch(/research and prototype/i);
    expect(text).toMatch(/background child/i);
    expect(text).toMatch(/in parallel/i);
    expect(text).toMatch(/grilling/i);
    expect(text).toMatch(/manual/i);
    expect(text).toMatch(/main thread/i);
  });

  test("describes the command's write-back through the named writers", () => {
    expect(text).toMatch(/map write-back sentence/i);
    expect(page).toContain("tw_write_task_note");
    expect(page).toContain("tw_write_section");
    expect(page).toContain("tw_mark_done");
  });

  test("covers the ready-map no-op and the argument feeding reconcile", () => {
    expect(text).toMatch(/no-op/i);
    expect(text).toMatch(/argument/i);
    expect(text).toMatch(/reconciliation pass/i);
  });

  test("covers the phase open, no journal and no .work directory", () => {
    expect(page).toContain("tw_open");
    expect(text).toMatch(/wayfinder phase/i);
    expect(text).toMatch(/no journal/i);
    expect(text).toMatch(/\.work\//);
  });

  test("names the reconcile resource as the single copy both entry points read", () => {
    expect(page).toContain("resources/reconcile.md");
    expect(text).toMatch(/single copy/i);
    expect(text).toMatch(/both entry points/i);
  });

  test("covers the open-time acknowledgement on the skill route", () => {
    expect(text).toMatch(/yes\/no question/i);
    expect(text).toMatch(/skill route/i);
    expect(text).toMatch(/once per session/i);
  });
});

// ─── Criterion 2: the settings documentation names the new keys ──────────────

describe("criterion 2: the settings documentation names both new keys, the conventional command names, and the ladder settings", () => {
  const exists = existsSync(join(PROJECT, SETTINGS_PAGE));
  const page = exists ? readFile(SETTINGS_PAGE) : "";
  const text = flat(page);

  test("the settings page exists, is shipped and is linked from the README", () => {
    expect(exists, `${SETTINGS_PAGE} is missing`).toBe(true);
    const pkg = JSON.parse(readFile("package.json"));
    expect(pkg.files).toContain(SETTINGS_PAGE);
    expect(readFile("README.md")).toContain("docs/workflow-settings.md");
  });

  test("names both new keys and the loop block beside the ticket budget", () => {
    for (const key of [
      "taskWorkflow.commands",
      "taskWorkflow.models",
      "taskWorkflow.loop.ticketBudget",
      "taskWorkflow.loop.ladder",
    ]) {
      expect(page, `${SETTINGS_PAGE} never names ${key}`).toContain(key);
    }
  });

  test("the command config names the conventional commands and their warning", () => {
    const commands = sectionOf(page, "taskWorkflow.commands");
    expect(commands).not.toBe("");
    for (const name of ["typecheck", "lint", "test", "format"]) {
      expect(commands, `the command config never names ${name}`).toContain(
        name,
      );
    }
    const commandsText = flat(commands);
    expect(commandsText).toMatch(/one-line warning/i);
    expect(commandsText).toMatch(/null/i);
    expect(commandsText).toMatch(/silences?/i);
    expect(commandsText).toMatch(/seconds/i);
    expect(commandsText).toMatch(/key order/i);
    // The shared reader merges global entries in; the doc must say so.
    expect(commandsText).toMatch(/global/i);
  });

  test("the command config states the absent-config stop and its recommended commands", () => {
    const commandsText = flat(sectionOf(page, "taskWorkflow.commands"));
    expect(commandsText).toMatch(/recommended commands/i);
    expect(commandsText).toMatch(/stops? the (loop|ticket chain)/i);
    expect(commandsText).toMatch(/never writes/i);
    // Every recommended command line is named.
    for (const line of [
      "npm run typecheck",
      "npm run lint",
      "npm test",
      "npm run format",
    ]) {
      expect(commandsText).toContain(line);
    }
  });

  test("the per-role model map names all fifteen loop agents and the wayfinder worker", () => {
    const models = sectionOf(page, "taskWorkflow.models");
    expect(models).not.toBe("");
    const roles = LOOP_AGENTS.map((agent) => agent.name);
    expect(roles).toHaveLength(15);
    for (const role of roles) {
      expect(models, `the model map never names ${role}`).toContain(role);
    }
    expect(models).toContain("worker");
    expect(flat(models)).toMatch(/no default model ids/i);
    // The models diagnostics are dropped by roleModelFor: no warning promise.
    expect(flat(models)).toMatch(
      /not shown to the operator|without a warning|silently/i,
    );
  });

  test("the ladder settings sit nested beside the ticket budget with their defaults", () => {
    const loop = sectionOf(page, "taskWorkflow.loop.ladder");
    expect(loop).not.toBe("");
    const loopText = flat(loop);
    expect(loopText).toMatch(/beside\s+`?taskWorkflow\.loop\.ticketBudget`?/i);
    for (const key of [
      "rungTwoMultiplier",
      "redeployMinPercent",
      "redeployMaxPercent",
      "sizeMinutes",
    ]) {
      expect(loop, `the ladder section never names ${key}`).toContain(key);
    }
    expect(loopText).toMatch(/`redeployMinPercent` 100/);
    expect(loopText).toMatch(/`redeployMaxPercent` 150/);
    expect(loopText).toMatch(/`rungTwoMultiplier` 1\.5/);
    expect(loopText).toMatch(/"s": 15/);
    expect(loopText).toMatch(/"m": 30/);
    expect(loopText).toMatch(/"l": 45/);
    expect(loopText).toMatch(/"xl": 60/);
    expect(loopText).toMatch(/falls back to (its |the )?default/i);
    expect(loopText).toMatch(/diagnos/i);
  });

  test("the ladder section states the rungs and what does not climb", () => {
    const loopText = flat(sectionOf(page, "taskWorkflow.loop.ladder"));
    for (const rung of ["rung 1", "rung 2", "rung 3", "rung 4"]) {
      expect(loopText, `the ladder section never states ${rung}`).toMatch(
        new RegExp(rung, "i"),
      );
    }
    expect(loopText).toMatch(/diagnostic/i);
    expect(loopText).toMatch(/redeploy/i);
    expect(loopText).toMatch(/split/i);
    expect(loopText).toMatch(/verifier refusal/i);
    expect(loopText).toMatch(/scope stop/i);
    expect(loopText).toMatch(/every dispatch in the attempt/i);
  });
});

// ─── Criterion 3: affected skills name the command and the acknowledgement ────

const AFFECTED = [
  {
    skill: "wayfinder",
    command: "/wayfinder",
    skillFile: "skills/engineering/wayfinder/SKILL.md",
    docsPage: "docs/engineering/wayfinder.md",
  },
  {
    skill: "implement-ticket",
    command: "/effort-loop",
    skillFile: "skills/engineering/implement-ticket/SKILL.md",
    docsPage: "docs/engineering/implement-ticket.md",
  },
  {
    skill: "finalize-effort",
    command: "/effort-loop",
    skillFile: "skills/engineering/finalize-effort/SKILL.md",
    docsPage: "docs/engineering/finalize-effort.md",
  },
] as const;

describe("criterion 3: the affected skills' prose and docs pages name the command and the acknowledgement", () => {
  test.each(AFFECTED)(
    "$skill's skill prose names $command and the open-time acknowledgement",
    ({ command, skillFile }) => {
      const text = flat(readFile(skillFile));
      expect(text).toContain(command);
      expect(text).toMatch(
        new RegExp(
          `${command}[^.]*normal route|normal route[^.]*${command}`,
          "i",
        ),
      );
      expect(text).toContain("tw_open");
      expect(text).toMatch(/yes\/no question/i);
      expect(text).toMatch(/skill route/i);
      expect(text).toMatch(/once per session/i);
      expect(text).toMatch(/workflow feedback row/i);
    },
  );

  test.each(AFFECTED)(
    "$skill's docs page names $command and the open-time acknowledgement",
    ({ command, docsPage }) => {
      const text = flat(readFile(docsPage));
      expect(text).toContain(command);
      expect(text).toMatch(
        new RegExp(
          `${command}[^.]*normal route|normal route[^.]*${command}`,
          "i",
        ),
      );
      expect(text).toContain("tw_open");
      expect(text).toMatch(/yes\/no question/i);
      expect(text).toMatch(/skill route/i);
      expect(text).toMatch(/once per session/i);
      expect(text).toMatch(/workflow feedback row/i);
    },
  );

  test("the router skill and its docs page name the /wayfinder command", () => {
    for (const rel of [
      "skills/engineering/task-workflow-overview/SKILL.md",
      "docs/engineering/task-workflow-overview.md",
    ]) {
      const text = flat(readFile(rel));
      expect(text, `${rel} never names the /wayfinder command`).toMatch(
        /`\/wayfinder`/,
      );
    }
  });
});

// ─── Criterion 4: docs structure with the new pages and references ──────────

describe("criterion 4: the docs structure holds with the new pages and references", () => {
  const TOUCHED = [
    "README.md",
    SETTINGS_PAGE,
    "docs/engineering/wayfinder.md",
    "docs/engineering/implement-ticket.md",
    "docs/engineering/finalize-effort.md",
    "docs/engineering/task-workflow-overview.md",
    "skills/engineering/task-workflow-overview/SKILL.md",
    "skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md",
    "skills/engineering/wayfinder/SKILL.md",
    "skills/engineering/implement-ticket/SKILL.md",
    "skills/engineering/finalize-effort/SKILL.md",
  ];

  test("every relative markdown link in the touched pages resolves", () => {
    const broken: string[] = [];
    for (const rel of TOUCHED) {
      const text = readFile(rel);
      for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
        const target = match[1]!.split("#")[0]!.trim();
        if (target === "" || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        const resolved = join(PROJECT, rel, "..", target);
        if (!existsSync(resolved)) broken.push(`${rel} -> ${target}`);
      }
    }
    expect(broken).toEqual([]);
  });

  test("every touched skill docs page keeps the four sections in order", () => {
    const sections = [
      "## What it does",
      "## When to reach for it",
      "## Common questions",
      "## It's working if",
    ];
    for (const name of [
      "wayfinder",
      "implement-ticket",
      "finalize-effort",
      "task-workflow-overview",
    ]) {
      const page = readFile(`docs/engineering/${name}.md`);
      expect(
        page.match(/^## .+$/gm) ?? [],
        `docs/engineering/${name}.md`,
      ).toEqual(sections);
    }
  });

  test("the internals reference names the operator commands and the landing tool", () => {
    const internals = readFile(
      "skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md",
    );
    expect(internals).toContain("/effort-loop");
    expect(internals).toContain("/wayfinder");
    expect(internals).toContain("tw_land_effort");
  });

  test("the wayfinder docs page names only resources that exist", () => {
    const page = readFile(WAYFINDER_PAGE);
    const named = [...page.matchAll(/resources\/[a-z-]+\.md/g)].map(
      (match) => match[0],
    );
    expect(named.length).toBeGreaterThan(0);
    for (const resource of named) {
      expect(
        existsSync(join(PROJECT, "skills/engineering/wayfinder", resource)),
        resource,
      ).toBe(true);
    }
  });
});
