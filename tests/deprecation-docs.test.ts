/**
 * Structural prose pins for deprecate-old-skills-and-docs.
 *
 * The two old phase skills, `implement-ticket` and `finalize-effort`, stay
 * shipped and reachable as the non-preferred fallback, marked deprecated in
 * their descriptions, their opening paragraphs, and their docs pages, with
 * `/effort-loop` named as the preferred path. The README documents the
 * command and the overview router points at it first.
 *
 * The seam is the prose itself, the same one the rest of the suite pins.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const PROJECT = process.cwd();

function readFile(relativePath: string): string {
  return readFileSync(join(PROJECT, relativePath), "utf-8");
}

/** The raw `description:` line from a SKILL.md's frontmatter. */
function descriptionLine(content: string): string {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return "";
  return match[1].split("\n").find((line) => line.startsWith("description:")) ?? "";
}

/** The first paragraph after the H1 title, frontmatter stripped. */
function firstBodyParagraph(content: string): string {
  const body = content.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*# .*\n+/, "");
  const match = body.match(/^\s*([\s\S]*?)(?:\n\s*\n|$)/);
  return match ? match[1].trim() : "";
}

/** The text before `## What it does`, where a docs page's note sits at the top. */
function pageTop(content: string): string {
  const at = content.indexOf("## What it does");
  return at === -1 ? content : content.slice(0, at);
}

const OLD_SKILLS = [
  { skill: "implement-ticket", page: "docs/engineering/implement-ticket.md" },
  { skill: "finalize-effort", page: "docs/engineering/finalize-effort.md" },
];

// ─── Criterion 1: both skills carry the deprecation note and name the loop ──

describe("criterion 1: both skills' descriptions and docs pages carry the deprecation note", () => {
  test.each(OLD_SKILLS)(
    "$skill description prefix marks it deprecated and names /effort-loop as preferred",
    ({ skill }) => {
      const content = readFile(`skills/engineering/${skill}/SKILL.md`);
      const description = descriptionLine(content);
      expect(description).toMatch(/^description:\s*"Deprecated\b/);
      expect(description).toContain("/effort-loop");
      expect(description).toMatch(/preferred/i);
      expect(description).toMatch(/fallback/i);
    },
  );

  test.each(OLD_SKILLS)(
    "$skill first body paragraph marks it deprecated and names /effort-loop as preferred",
    ({ skill }) => {
      const content = readFile(`skills/engineering/${skill}/SKILL.md`);
      const paragraph = firstBodyParagraph(content);
      expect(paragraph).toMatch(/deprecat/i);
      expect(paragraph).toContain("/effort-loop");
      expect(paragraph).toMatch(/preferred/i);
      expect(paragraph).toMatch(/fallback/i);
    },
  );

  test.each(OLD_SKILLS)(
    "$page opens with a deprecation note naming /effort-loop as preferred",
    ({ page }) => {
      const content = readFile(page);
      const top = pageTop(content);
      expect(top).toMatch(/deprecat/i);
      expect(top).toContain("/effort-loop");
      expect(top).toMatch(/preferred/i);
      expect(top).toMatch(/fallback/i);
    },
  );
});

// ─── Criterion 2: both skills stay shipped and reachable ───────────────────

describe("criterion 2: both skills remain in the package manifest and keep their structure", () => {
  test("both skills stay registered in package.json pi.skills", () => {
    const pkg = JSON.parse(readFile("package.json"));
    expect(pkg.pi.skills).toContain("./skills/engineering/implement-ticket");
    expect(pkg.pi.skills).toContain("./skills/engineering/finalize-effort");
    expect(pkg.pi.skills.length).toBe(34);
  });

  test.each(["implement-ticket", "finalize-effort"])(
    "%s stays model-invoked and reachable as a shipped skill",
    (skill) => {
      const content = readFile(`skills/engineering/${skill}/SKILL.md`);
      const frontmatter = content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
      expect(frontmatter).toContain(`name: ${skill}`);
      expect(frontmatter).not.toContain("disable-model-invocation");
      expect(existsSync(join(PROJECT, `docs/engineering/${skill}.md`))).toBe(true);
    },
  );
});

// ─── Criterion 3: the README documents the loop and marks the old skills ───

/** The body of the README's loop section, or the whole file when absent. */
function readmeLoopSection(readme: string): string {
  const at = readme.indexOf("## The effort loop");
  if (at === -1) return "";
  const rest = readme.slice(at + "## The effort loop".length);
  const next = rest.search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe("criterion 3: the README documents /effort-loop and marks the two skills deprecated", () => {
  const readme = readFile("README.md");

  test("documents the /effort-loop command: what it does and when to run it", () => {
    const section = readmeLoopSection(readme);
    expect(section, "README is missing the '## The effort loop' section").not.toBe("");
    expect(section).toContain("/effort-loop");
    // What it does: works the tickets, runs the review and triage, loops back.
    expect(section).toMatch(/implementation ticket/i);
    expect(section).toMatch(/review/i);
    expect(section).toMatch(/triage/i);
    expect(section).toMatch(/loops? back|repeats?/i);
    // When to run it: a live session once to-tickets wrote the ticket graph.
    expect(section).toMatch(/Run `?\/effort-loop`?/i);
    expect(section).toMatch(/live session/i);
    expect(section).toContain("/skill:to-tickets");
  });

  test("states that archive, changesets, and landing stay with the operator's yes after hand-back", () => {
    const section = readmeLoopSection(readme);
    expect(section).toMatch(/hands? (the effort )?back/i);
    expect(section).toMatch(/archive/i);
    expect(section).toMatch(/changesets?/i);
    expect(section).toMatch(/landing|lands? the effort branch/i);
    expect(section).toMatch(/operator'?s? yes|your yes/i);
  });

  test.each(["implement-ticket", "finalize-effort"])(
    "marks %s deprecated in its README entry, naming the loop as preferred",
    (skill) => {
      const entry = readme
        .split("\n")
        .find((line) => line.includes(`[${skill}](./skills/engineering/${skill}/SKILL.md)`));
      expect(entry, `${skill} is missing from the README skill list`).toBeDefined();
      expect(entry).toMatch(/deprecat/i);
      expect(entry).toMatch(/fallback/i);
      expect(entry).toContain("/effort-loop");
    },
  );
});

// ─── Criterion 4: the overview router points at the loop first ─────────────

describe("criterion 4: the overview router points at /effort-loop first and the two skills as fallback", () => {
  const overview = readFile("skills/engineering/task-workflow-overview/SKILL.md");
  const flat = overview.replace(/\s+/g, " ");

  test("names /effort-loop as the preferred implementation and close path", () => {
    expect(overview).toContain("/effort-loop");
    expect(flat).toMatch(/\/effort-loop`? is the preferred implementation and close path/i);
  });

  test("routes to the two old skills only as the deprecated fallback, after the loop", () => {
    expect(flat).toMatch(
      /\/skill:implement-ticket`? and `\/skill:finalize-effort`? stay reachable as the deprecated fallback/i,
    );
    expect(overview.indexOf("/effort-loop")).toBeLessThan(overview.indexOf("deprecated fallback"));
  });

  test("the docs page carries the same preferred loop path", () => {
    const page = readFile("docs/engineering/task-workflow-overview.md");
    expect(page).toContain("/effort-loop");
    expect(page.replace(/\s+/g, " ")).toMatch(
      /\/effort-loop`? is the preferred implementation and close path/i,
    );
  });
});
