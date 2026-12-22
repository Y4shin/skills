/**
 * Pins for wayfinder-reconcile-resource: the reconcile instructions live in
 * skills/engineering/wayfinder/resources/reconcile.md, the skill points at
 * them and keeps its behaviour, the skill names the /wayfinder command as the
 * other entry point, and the wayfinder resources stay internally consistent
 * with no broken pointer.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, test } from "vitest";

const PROJECT = process.cwd();
const SKILL_PATH = "skills/engineering/wayfinder/SKILL.md";
const RESOURCES_DIR = "skills/engineering/wayfinder/resources";
const RECONCILE_PATH = `${RESOURCES_DIR}/reconcile.md`;

function readFile(relativePath: string): string {
  return readFileSync(join(PROJECT, relativePath), "utf-8");
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

// ─── Criterion 1: the reconcile instructions live in the resource file ──────

describe("criterion 1: the reconcile instructions live in the resource file", () => {
  test("resources/reconcile.md exists and is the reconcile instruction resource", () => {
    expect(existsSync(join(PROJECT, RECONCILE_PATH))).toBe(true);
    expect(readFile(RECONCILE_PATH)).toMatch(
      /^# Wayfinder Planning Resource, Reconcile$/m,
    );
  });

  test("it carries the reconcile step the skill used to spell out", () => {
    const content = flat(readFile(RECONCILE_PATH));
    // Verify each done task's recorded results against the map, never
    // re-synthesizing from task bodies.
    expect(content).toMatch(
      /Read each done planning task's recorded results against the map\./i,
    );
    expect(content).toMatch(/Verify; never re-synthesize from task bodies\./i);
    // Repair what is missing through the named writer.
    expect(content).toMatch(
      /Fix what is missing through `tw_write_section`\./i,
    );
    // The one setter of the ready flag, and it sets it last.
    expect(content).toMatch(
      /Set the ready flag to true through `tw_finalize_map`: the only setter of the flag, and it sets it last\./i,
    );
    // Every precondition the tool enforces.
    expect(content).toMatch(
      /`tw_finalize_map` runs every precondition itself and refuses, naming every missing item,/i,
    );
    expect(content).toMatch(/until the planning frontier is empty/i);
    expect(content).toMatch(/`## Non-goals` exists and is non-empty/i);
    expect(content).toMatch(
      /`## Non-negotiable facts` exists, is non-empty, and opens with the bolded effort-level success-test line/i,
    );
    expect(content).toMatch(/`## Fog` is empty/i);
    // The fog check and the literal-empty rule.
    expect(content).toMatch(
      /fog check is the one that keeps the hand-off honest/i,
    );
    expect(content).toMatch(
      /Leave the section literally empty when there is nothing left/i,
    );
    expect(content).toMatch(
      /placeholding sentence such as "Nothing open\." counts as an open question/i,
    );
    // The fog promotion routes.
    expect(content).toMatch(
      /Before finalizing, promote each fog line into a planning task, fold it into a canonical section, or record it through `tw_record_out_of_scope`\./i,
    );
    // Refusal recovery and the downstream refusal.
    expect(content).toMatch(
      /When the tool refuses, fix what it names and call it again\./i,
    );
    expect(content).toMatch(
      /Never set the flag any other way: `to-spec` checks only the ready flag/i,
    );
    expect(content).toMatch(/refused there with a pointer back to Wayfinder/i);
  });
});

// ─── Criterion 2: the skill points at the resource and behaves as before ────

describe("criterion 2: the wayfinder skill points at the resource and behaves as before", () => {
  const skill = readFile(SKILL_PATH);

  test("points at resources/reconcile.md for the reconcile step", () => {
    expect(skill).toContain("resources/reconcile.md");
    expect(skill).toMatch(
      /\[resources\/reconcile\.md\]\(resources\/reconcile\.md\)/,
    );
  });

  test("keeps the wayfinder sections and the empty-frontier reconcile trigger", () => {
    for (const heading of [
      "## Open first",
      "## Plan, don't do",
      "## The map",
      "## The bounded pass",
      "## Write back, then mark done",
      "## The reconcile pass",
      "## Hand off, don't build",
      "## Resuming",
      "## Report",
    ]) {
      expect(skill, heading).toContain(heading);
    }
    expect(skill).toMatch(/when the snapshot's ready frontier is empty/i);
    expect(skill).toMatch(/the pass runs the reconcile step/i);
    expect(skill).toMatch(/tw_finalize_map/);
    expect(skill).toMatch(/only setter of/i);
    expect(skill).toMatch(/Never set the flag any other way/i);
    expect(skill).toMatch(/naming\s+every\s+missing\s+item/i);
    expect(skill).toMatch(/never re-synthesizes decisions from task bodies/i);
  });
});

// ─── Criterion 3: the skill names /wayfinder as the other entry point ──────

describe("criterion 3: the skill names the /wayfinder command as the other entry point", () => {
  const skill = flat(readFile(SKILL_PATH));

  test("names the /wayfinder command beside the /skill:wayfinder route", () => {
    // The command token, not the skill invocation (`/skill:wayfinder`).
    expect(skill).toMatch(/`\/wayfinder`/);
    expect(skill).toMatch(/`\/wayfinder`[^.]*other entry point/i);
    expect(skill).toContain("/skill:wayfinder");
  });

  test("says which rule applies to which entry point", () => {
    // The command drives the pass automatically; the skill stays the manual
    // route where the model works the pass itself.
    expect(skill).toMatch(/manual route/i);
    expect(skill).toMatch(
      /`\/wayfinder`[^.]*automatic|`\/wayfinder`[^.]*drives/i,
    );
  });
});

// ─── Criterion 4: resource directory docs and references stay consistent ────

describe("criterion 4: the resource directory's docs and references stay consistent", () => {
  const MARKDOWN_LINK = /\[[^\]]*\]\(([^)]+)\)/g;

  function markdownFiles(): string[] {
    return [
      SKILL_PATH,
      ...readdirSync(join(PROJECT, RESOURCES_DIR))
        .filter((name) => name.endsWith(".md"))
        .sort()
        .map((name) => `${RESOURCES_DIR}/${name}`),
    ];
  }

  test("every relative markdown link in the skill and its resources resolves", () => {
    const broken: string[] = [];
    for (const rel of markdownFiles()) {
      const text = readFile(rel);
      for (const match of text.matchAll(MARKDOWN_LINK)) {
        const target = match[1]!.split("#")[0]!;
        if (target === "" || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        const base = dirname(join(PROJECT, rel));
        if (!existsSync(resolve(base, target)))
          broken.push(`${rel} -> ${target}`);
      }
    }
    expect(broken).toEqual([]);
  });

  test("every resource file is reachable from the skill", () => {
    const skill = readFile(SKILL_PATH);
    const planningSubtypes = new Set([
      "research.md",
      "prototype.md",
      "grilling.md",
      "manual.md",
    ]);
    const orphans = readdirSync(join(PROJECT, RESOURCES_DIR))
      .filter((name) => name.endsWith(".md"))
      .filter((name) => !planningSubtypes.has(name))
      .filter((name) => !skill.includes(`resources/${name}`));
    expect(orphans).toEqual([]);
  });

  test("every planning resource carries the wayfinder resource heading", () => {
    for (const name of readdirSync(join(PROJECT, RESOURCES_DIR))) {
      if (!name.endsWith(".md") || name === "report.md") continue;
      expect(readFile(`${RESOURCES_DIR}/${name}`), name).toMatch(
        /^# Wayfinder Planning Resource, [A-Z][a-z]+$/m,
      );
    }
  });

  test("every resource path the wayfinder docs page names exists", () => {
    const page = readFile("docs/engineering/wayfinder.md");
    const paths = [...page.matchAll(/resources\/[a-z-]+\.md/g)].map(
      (match) => match[0],
    );
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(
        existsSync(join(PROJECT, "skills/engineering/wayfinder", path)),
        path,
      ).toBe(true);
    }
  });
});
