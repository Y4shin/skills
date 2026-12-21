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
    expect(readFile(RECONCILE_PATH)).toMatch(/^# Wayfinder Planning Resource, Reconcile$/m);
  });

  test("it carries the reconcile step the skill used to spell out", () => {
    const content = flat(readFile(RECONCILE_PATH));
    // Verify each done task's recorded results against the map, never
    // re-synthesizing from task bodies.
    expect(content).toMatch(/Read each done planning task's recorded results against the map\./i);
    expect(content).toMatch(/Verify; never re-synthesize from task bodies\./i);
    // Repair what is missing through the named writer.
    expect(content).toMatch(/Fix what is missing through `tw_write_section`\./i);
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
    expect(content).toMatch(/fog check is the one that keeps the hand-off honest/i);
    expect(content).toMatch(/Leave the section literally empty when there is nothing left/i);
    expect(content).toMatch(
      /placeholding sentence such as "Nothing open\." counts as an open question/i,
    );
    // The fog promotion routes.
    expect(content).toMatch(
      /Before finalizing, promote each fog line into a planning task, fold it into a canonical section, or record it through `tw_record_out_of_scope`\./i,
    );
    // Refusal recovery and the downstream refusal.
    expect(content).toMatch(/When the tool refuses, fix what it names and call it again\./i);
    expect(content).toMatch(/Never set the flag any other way: `to-spec` checks only the ready flag/i);
    expect(content).toMatch(/refused there with a pointer back to Wayfinder/i);
  });
});
