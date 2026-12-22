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
  return (
    match[1].split("\n").find((line) => line.startsWith("description:")) ?? ""
  );
}

/** The first paragraph after the H1 title, frontmatter stripped. */
function firstBodyParagraph(content: string): string {
  const body = content
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/^\s*# .*\n+/, "");
  const match = body.match(/^\s*([\s\S]*?)(?:\n\s*\n|$)/);
  return match ? match[1].trim() : "";
}

/** The text before `## What it does`, where a docs page's note sits at the top. */
function pageTop(content: string): string {
  const at = content.indexOf("## What it does");
  return at === -1 ? content : content.slice(0, at);
}

interface PromotedSkill {
  /** The skill's directory name, its basename in the manifest. */
  skill: string;
  /** The repo-relative manifest directory, for example `skills/engineering/implement-ticket`. */
  dir: string;
  /** The human-facing docs page, derived from the promoted bucket layout. */
  page: string;
}

/** The promoted skill set, derived from `package.json` `pi.skills`. */
function promotedSkills(): PromotedSkill[] {
  const pkg = JSON.parse(readFile("package.json"));
  return (pkg.pi.skills as string[]).map((entry) => {
    const dir = entry.replace(/^\.\//, "");
    const skill = dir.split("/").pop() ?? dir;
    return { skill, dir, page: `docs/${dir.replace(/^skills\//, "")}.md` };
  });
}

// The settled literal pin: only these two promoted skills may mark themselves
// deprecated. The manifest-derived set must equal it, so a third deprecated
// skill or a stale removed entry fails loudly.
const EXPECTED_DEPRECATED_SKILLS = ["implement-ticket", "finalize-effort"];

const PROMOTED_SKILLS = promotedSkills();

function marksDeprecated(entry: PromotedSkill): boolean {
  const content = readFile(`${entry.dir}/SKILL.md`);
  return /^description:\s*"Deprecated\b/.test(descriptionLine(content));
}

const DEPRECATED_SKILLS = PROMOTED_SKILLS.filter(marksDeprecated);

// ─── Criterion 1: every deprecated skill carries the deprecation note ──────

describe("criterion 1: manifest-deprecated skills' descriptions and docs pages carry the deprecation note", () => {
  test("the manifest-derived deprecated set equals the settled two-skill pin", () => {
    const derived = DEPRECATED_SKILLS.map(({ skill }) => skill).sort();
    expect(derived).toEqual([...EXPECTED_DEPRECATED_SKILLS].sort());
  });

  test.each(DEPRECATED_SKILLS)(
    "$skill description prefix marks it deprecated and names /effort-loop as preferred",
    ({ dir }) => {
      const content = readFile(`${dir}/SKILL.md`);
      const description = descriptionLine(content);
      expect(description).toMatch(/^description:\s*"Deprecated\b/);
      expect(description).toContain("/effort-loop");
      expect(description).toMatch(/preferred/i);
      expect(description).toMatch(/fallback/i);
    },
  );

  test.each(DEPRECATED_SKILLS)(
    "$skill first body paragraph marks it deprecated and names /effort-loop as preferred",
    ({ dir }) => {
      const content = readFile(`${dir}/SKILL.md`);
      const paragraph = firstBodyParagraph(content);
      expect(paragraph).toMatch(/deprecat/i);
      expect(paragraph).toContain("/effort-loop");
      expect(paragraph).toMatch(/preferred/i);
      expect(paragraph).toMatch(/fallback/i);
    },
  );

  test.each(DEPRECATED_SKILLS)(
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
    for (const skill of EXPECTED_DEPRECATED_SKILLS) {
      expect(pkg.pi.skills).toContain(`./skills/engineering/${skill}`);
    }
    expect(pkg.pi.skills.length).toBe(34);
  });

  test.each(DEPRECATED_SKILLS)(
    "$skill stays model-invoked and reachable as a shipped skill",
    ({ skill, dir, page }) => {
      const content = readFile(`${dir}/SKILL.md`);
      const frontmatter = content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
      expect(frontmatter).toContain(`name: ${skill}`);
      expect(frontmatter).not.toContain("disable-model-invocation");
      expect(existsSync(join(PROJECT, page))).toBe(true);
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
    expect(
      section,
      "README is missing the '## The effort loop' section",
    ).not.toBe("");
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

  test("the stop list names the worker's out-of-scope or API-surface change beside the coherence refactor", () => {
    const flat = readmeLoopSection(readme).replace(/\s+/g, " ");
    const stopList =
      /The loop stops and hands the effort back[^.]*\./.exec(flat)?.[0] ?? "";
    expect(stopList, "README is missing the loop's stop list").not.toBe("");
    expect(stopList).toMatch(/out-of-scope/i);
    expect(stopList).toMatch(/API surface/i);
    expect(stopList).toMatch(/coherence refactor/i);
  });

  test("the stop list names planning work discovered mid-implementation and points at Wayfinder", () => {
    const flat = readmeLoopSection(readme).replace(/\s+/g, " ");
    const stopList =
      /The loop stops and hands the effort back[^.]*\./.exec(flat)?.[0] ?? "";
    expect(stopList, "README is missing the loop's stop list").not.toBe("");
    expect(stopList).toMatch(/planning work/i);
    expect(stopList).toContain("`/wayfinder`");
  });

  test("describes the uncertainty stop as an ask-and-resume rather than a bare file path", () => {
    const flat = readmeLoopSection(readme).replace(/\s+/g, " ");
    expect(flat).toContain("tw_resolve_uncertainty");
    expect(flat).toMatch(/uncertainty file/i);
    expect(flat).toMatch(/contents/i);
    expect(flat).toMatch(/resumes? the chain/i);
    expect(flat).toMatch(/extra context/i);
    // The report channel carries the contents when no live session can answer.
    expect(flat).toMatch(/report carries the contents/i);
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
        .find((line) =>
          line.includes(`[${skill}](./skills/engineering/${skill}/SKILL.md)`),
        );
      expect(
        entry,
        `${skill} is missing from the README skill list`,
      ).toBeDefined();
      expect(entry).toMatch(/deprecat/i);
      expect(entry).toMatch(/fallback/i);
      expect(entry).toContain("/effort-loop");
    },
  );
});

// ─── Criterion 4: the overview router points at the loop first ─────────────

describe("criterion 4: the overview router points at /effort-loop first and the two skills as fallback", () => {
  const overview = readFile(
    "skills/engineering/task-workflow-overview/SKILL.md",
  );
  const flat = overview.replace(/\s+/g, " ");

  test("names /effort-loop as the preferred implementation and close path", () => {
    expect(overview).toContain("/effort-loop");
    expect(flat).toMatch(
      /\/effort-loop`? is the preferred implementation and close path/i,
    );
  });

  test("routes to the two old skills only as the deprecated fallback, after the loop", () => {
    expect(flat).toMatch(
      /\/skill:implement-ticket`? and `\/skill:finalize-effort`? stay reachable as the deprecated fallback/i,
    );
    expect(overview.indexOf("/effort-loop")).toBeLessThan(
      overview.indexOf("deprecated fallback"),
    );
  });

  test.each(DEPRECATED_SKILLS)(
    "$skill is named in the overview only after /effort-loop",
    ({ skill }) => {
      const mention = overview.indexOf(`/skill:${skill}`);
      expect(mention, `overview is missing /skill:${skill}`).toBeGreaterThan(
        -1,
      );
      expect(overview.indexOf("/effort-loop")).toBeLessThan(mention);
    },
  );

  test("the docs page carries the same preferred loop path", () => {
    const page = readFile("docs/engineering/task-workflow-overview.md");
    expect(page).toContain("/effort-loop");
    expect(page.replace(/\s+/g, " ")).toMatch(
      /\/effort-loop`? is the preferred implementation and close path/i,
    );
  });
});

// ─── Criterion 5: prose checks (no em-dashes, glossary vocabulary) ──────────

describe("criterion 5: the prose checks pass", () => {
  const TOUCHED_PROSE = [
    "skills/engineering/implement-ticket/SKILL.md",
    "skills/engineering/finalize-effort/SKILL.md",
    "docs/engineering/implement-ticket.md",
    "docs/engineering/finalize-effort.md",
    "docs/engineering/task-workflow-overview.md",
    "skills/engineering/task-workflow-overview/SKILL.md",
    "skills/engineering/README.md",
    "README.md",
  ];

  // The retired-term patterns the live-language suite enforces (never the
  // ordinary English word "slice", and never the `slice-verifier` agent name).
  // The deleted slices tool name is left to the existing live-language suite,
  // because this test file must not carry a dead-surface identifier itself.
  const RETIRED_PATTERNS: Array<[string, RegExp]> = [
    ["the retired slices/ directory", /(^|[^-\w])slices\//],
    ["per-slice", /per-slice/i],
    [
      "a slice in the artifact sense",
      /\bslice (doc|field|directory|substrate)s?\b/i,
    ],
    ["mode: hitl/afk", /mode:\s*(hitl|afk)\b/i],
    [
      "the retired triage skill",
      /\/skill:triage\b|skills\/engineering\/triage\b/,
    ],
    [
      "the retired implement-task skill",
      /\/skill:implement-task\b|skills\/engineering\/implement-task\b/,
    ],
    [
      "the retired finalize-task skill",
      /\/skill:finalize-task\b|skills\/engineering\/finalize-task\b/,
    ],
    ["the retired docs/tasks/maps/ tree", /docs\/tasks\/maps\//],
  ];

  const AVOID_WORDS: Array<[string, RegExp]> = [
    ["epic", /\bepic\b/i],
    ["sprint", /\bsprint\b/i],
    ["backlog", /\bbacklog\b/i],
    ["story", /\bstory\b/i],
    ["work item", /\bwork items?\b/i],
  ];

  test("no touched prose file or this test file carries an em-dash", () => {
    for (const rel of [...TOUCHED_PROSE, "tests/deprecation-docs.test.ts"]) {
      expect(readFile(rel), `${rel} carries an em-dash`).not.toContain(
        "\u2014",
      );
    }
  });

  test("no touched prose file carries retired vocabulary", () => {
    for (const rel of TOUCHED_PROSE) {
      const content = readFile(rel);
      for (const [label, pattern] of RETIRED_PATTERNS) {
        expect(content, `${rel} carries ${label}`).not.toMatch(pattern);
      }
    }
  });

  test("the new loop prose uses the glossary vocabulary and keeps its avoid-words out", () => {
    const loopSection = readmeLoopSection(readFile("README.md"));
    const flatLoop = loopSection.replace(/\s+/g, " ");
    expect(flatLoop).toContain("effort");
    expect(flatLoop).toMatch(/implementation ticket/i);
    expect(flatLoop).toMatch(/review artifact/i);
    expect(flatLoop).toMatch(/archive/i);
    for (const [label, pattern] of AVOID_WORDS) {
      expect(flatLoop, `README loop section says ${label}`).not.toMatch(
        pattern,
      );
    }
    expect(flatLoop).not.toMatch(/\bissues?\b/i);

    for (const { skill, dir, page } of DEPRECATED_SKILLS) {
      const note = `${firstBodyParagraph(readFile(`${dir}/SKILL.md`))}\n${pageTop(
        readFile(page),
      )}`;
      for (const [label, pattern] of AVOID_WORDS) {
        expect(note, `${skill} deprecation note says ${label}`).not.toMatch(
          pattern,
        );
      }
    }

    const overview = readFile(
      "skills/engineering/task-workflow-overview/SKILL.md",
    );
    for (const [label, pattern] of AVOID_WORDS) {
      expect(overview, `overview router says ${label}`).not.toMatch(pattern);
    }
  });
});

// ─── loop-prose-names-effort-loop-as-the-path ──────────────────────────────
//
// The route prose points at `/effort-loop` as the intended path and at the two
// old skills only as the marked deprecated fallback, in the README's numbered
// route, the overview router, and its docs page.

describe("loop-prose-names-effort-loop-as-the-path: the route prose points at /effort-loop", () => {
  const readme = readFile("README.md");
  const overview = readFile(
    "skills/engineering/task-workflow-overview/SKILL.md",
  );
  const page = readFile("docs/engineering/task-workflow-overview.md");

  /** The README's numbered steps under `## How a request moves`, flattened. */
  function readmeSteps(): string[] {
    const at = readme.indexOf("## How a request moves");
    const section = readme.slice(at, readme.indexOf("## The effort loop", at));
    return [...section.matchAll(/^\d+\.\s+([\s\S]*?)(?=\n\d+\.\s|\n\n)/gm)].map(
      (match) => match[1].replace(/\s+/g, " ").trim(),
    );
  }

  function readmeRouteSection(): string {
    const at = readme.indexOf("## How a request moves");
    return readme.slice(at, readme.indexOf("## The effort loop", at));
  }

  test("README steps 5 and 6 name /effort-loop as the implementation and close path", () => {
    const steps = readmeSteps();
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps[4]).toContain("/effort-loop");
    expect(steps[4]).toMatch(/implementation and close path/i);
    expect(steps[4]).toMatch(/accepted for archival|archive/i);
  });

  test("README names implement-ticket and finalize-effort only in the step marked deprecated fallback", () => {
    const oldSkillSteps = readmeSteps().filter((step) =>
      /\/skill:(implement-ticket|finalize-effort)/.test(step),
    );
    expect(oldSkillSteps).toHaveLength(1);
    expect(oldSkillSteps[0]).toContain("/skill:implement-ticket");
    expect(oldSkillSteps[0]).toContain("/skill:finalize-effort");
    expect(oldSkillSteps[0]).toMatch(/deprecated/i);
    expect(oldSkillSteps[0]).toMatch(/fallback/i);
  });

  test("the README's context-hygiene sentence names /effort-loop, not the deprecated skill", () => {
    const sentence =
      /Keep the planning phases[\s\S]*?new context\./.exec(
        readmeRouteSection(),
      )?.[0] ?? "";
    expect(sentence).not.toBe("");
    expect(sentence).toContain("/effort-loop");
    expect(sentence).not.toContain("/skill:implement-ticket");
  });
  test("the overview's context-hygiene paragraph names /effort-loop", () => {
    const paragraph =
      /### Context hygiene([\s\S]*?)(?=\n## )/.exec(overview)?.[1] ?? "";
    expect(paragraph).not.toBe("");
    expect(paragraph).toContain("/effort-loop");
    expect(paragraph).not.toContain("/skill:implement-ticket");
  });

  test("every overview query-table row naming an old skill marks it deprecated", () => {
    const at = overview.indexOf("## Read-only queries");
    const table = overview.slice(at, overview.indexOf("## Actions", at));
    const rows = table
      .split("\n")
      .filter(
        (line) =>
          line.startsWith("|") &&
          /\/skill:(implement-ticket|finalize-effort)/.test(line),
      );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toMatch(/deprecated/i);
  });

  test("the docs page's context-hygiene answer names /effort-loop", () => {
    const answer =
      /\*\*Do I keep one context window[\s\S]*?(?=\n\*\*|\n## )/.exec(
        page,
      )?.[0] ?? "";
    expect(answer).not.toBe("");
    expect(answer).toContain("/effort-loop");
    expect(answer).not.toContain("/skill:implement-ticket");
  });

  test("the docs page's query-table claim marks the old skills deprecated", () => {
    const bullet =
      /- Its query table routes[\s\S]*?(?=\n- )/.exec(page)?.[0] ?? "";
    expect(bullet).not.toBe("");
    expect(bullet).toMatch(/deprecated/i);
  });
});
