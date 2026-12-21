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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const PROJECT = process.cwd();
const WAYFINDER_PAGE = "docs/engineering/wayfinder.md";

function readFile(relativePath: string): string {
  return readFileSync(join(PROJECT, relativePath), "utf-8");
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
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
