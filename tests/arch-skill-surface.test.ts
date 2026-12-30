import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { GATED_SKILL_NAMES, SKILL_REGISTRY } from "../src/disclosure.js";

const PROJECT = process.cwd();

function read(rel: string): string {
  return readFileSync(join(PROJECT, rel), "utf-8");
}

function frontmatter(content: string): string {
  return content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
}

const DOC_SECTIONS = [
  "## What it does",
  "## When to reach for it",
  "## Common questions",
  "## It's working if",
];

describe("architecture skill surface", () => {
  test("architecture and architecture-core exist as skills with the right invocation split", () => {
    const architecture = read("skills/engineering/architecture/SKILL.md");
    const core = read("skills/engineering/architecture-core/SKILL.md");
    expect(frontmatter(architecture)).toContain("name: architecture");
    expect(frontmatter(architecture)).toContain(
      "disable-model-invocation: true",
    );
    expect(architecture).toMatch(/fit/i);
    expect(architecture).toMatch(/update/i);
    expect(architecture).toMatch(/review/i);
    expect(frontmatter(core)).toContain("name: architecture-core");
    expect(frontmatter(core)).not.toContain("disable-model-invocation");
    expect(core).toMatch(/schema|vocabulary|selector/i);
  });

  test("architecture states the tool surface it discloses", () => {
    const architecture = read("skills/engineering/architecture/SKILL.md");
    for (const tool of [
      "arch_fit",
      "arch_update",
      "arch_validate",
      "arch_review",
      "arch_promote",
    ]) {
      expect(architecture, tool).toContain(`\`${tool}`);
    }
    expect(architecture).toMatch(/arch_fit[^\n]*destination/);
    expect(architecture).toMatch(/arch_update[^\n]*source_dir/);
    expect(architecture).toMatch(/arch_promote[^\n]*confirm/);
    expect(architecture).toMatch(/request_review/);
    expect(architecture).toMatch(/collect/);
    expect(architecture).toMatch(/reply/);
  });

  test("architecture states the finished flows, hard blockers, and refusal handling", () => {
    const architecture = read("skills/engineering/architecture/SKILL.md");
    expect(architecture).toMatch(/\/skill:architecture fit/);
    expect(architecture).toMatch(/\/skill:architecture update/);
    expect(architecture).toMatch(/review loop/i);
    expect(architecture).toMatch(/revise/i);
    expect(architecture).toMatch(/approve click/i);
    expect(architecture).toMatch(/replacement_history/);
    expect(architecture).toMatch(/base_commit/);
    expect(architecture).toMatch(/hard blocker/i);
    expect(architecture).toMatch(/missing or unreadable/i);
    expect(architecture).toMatch(/base commit/i);
    expect(architecture).toMatch(/conflicting files/i);
    expect(architecture).toMatch(/tool or (?:fact )?provider/i);
    expect(architecture).toMatch(/rejected\s+the\s+download/i);
    expect(architecture).toMatch(/cannot\s+continue without crit/i);
  });

  test("both skills point at the other instead of duplicating its steps", () => {
    const architecture = read("skills/engineering/architecture/SKILL.md");
    const core = read("skills/engineering/architecture-core/SKILL.md");
    expect(architecture).toMatch(/delegate[\s\S]{0,40}`architecture-core`/i);
    expect(core).toMatch(/tell the user to run[^\n]*\/skill:architecture/i);
    expect(core).toMatch(/do not reproduce those steps/i);
  });

  test("each operative instruction names one skill", () => {
    const skillNames = [
      "architecture",
      "architecture-core",
      "operator-communication",
      "workflow-failure",
    ];
    for (const rel of [
      "skills/engineering/architecture/SKILL.md",
      "skills/engineering/architecture-core/SKILL.md",
    ]) {
      const body = read(rel).replace(/^---\n[\s\S]*?\n---\n/, "");
      for (const sentence of body.split(/(?<=[.!?])\s+/)) {
        if (
          !/\b(load|invoke|delegate|tell the user to run|use)\b/i.test(sentence)
        ) {
          continue;
        }
        const mentions = skillNames.filter(
          (name) =>
            sentence.includes(`\`${name}\``) ||
            new RegExp(`/skill:${name}(?![a-z-])`).test(sentence),
        );
        expect(mentions.length, `${rel}: ${sentence}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test("both are in the package skill list and the migration target", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.pi.skills).toContain("./skills/engineering/architecture");
    expect(pkg.pi.skills).toContain("./skills/engineering/architecture-core");
    const target = read("docs/migration-target.yaml");
    expect(target).toMatch(/^\s*- architecture\b/m);
    expect(target).toMatch(/^\s*- architecture-core\b/m);
  });

  test("docs pages agree with the tools as built", () => {
    const page = read("docs/engineering/architecture.md");
    for (const tool of [
      "arch_fit",
      "arch_update",
      "arch_validate",
      "arch_review",
      "arch_promote",
    ]) {
      expect(page, tool).toContain(tool);
    }
    expect(page).toMatch(/confirm: true/);
    expect(page).toMatch(/confirm: false/);
    expect(page).toMatch(/replacement_history/);
    expect(page).toMatch(/base_commit/);
    expect(page).toMatch(/request_review/);
    expect(page).toMatch(/collect/);
    expect(page).toMatch(/reply/);
    const core = read("docs/engineering/architecture-core.md");
    expect(core).toContain("arch_validate");
    expect(core).toMatch(/no review/i);
    expect(core).toMatch(/\/skill:architecture/);
  });

  test("both appear in the top-level README under the right heading", () => {
    const readme = read("README.md");
    const userAt = readme.indexOf("### User-invoked");
    const modelAt = readme.indexOf("### Model-invoked");
    const archAt = readme.indexOf(
      "[architecture](./skills/engineering/architecture/SKILL.md)",
    );
    const coreAt = readme.indexOf(
      "[architecture-core](./skills/engineering/architecture-core/SKILL.md)",
    );
    expect(userAt).toBeGreaterThan(-1);
    expect(archAt).toBeGreaterThan(userAt);
    expect(archAt).toBeLessThan(modelAt);
    expect(coreAt).toBeGreaterThan(modelAt);

    const engineering = read("skills/engineering/README.md");
    expect(engineering).toContain("[architecture](./architecture/SKILL.md)");
    expect(engineering).toContain(
      "[architecture-core](./architecture-core/SKILL.md)",
    );
  });

  test("each has a docs page carrying the four sections", () => {
    for (const name of ["architecture", "architecture-core"]) {
      const page = `docs/engineering/${name}.md`;
      expect(existsSync(join(PROJECT, page)), page).toBe(true);
      const content = read(page);
      const headings = content.match(/^## .+$/gm) ?? [];
      expect(headings).toEqual(DOC_SECTIONS);
    }
  });

  test("architecture sits in the gated manifest and the registry with the none gate", () => {
    expect(GATED_SKILL_NAMES).toContain("architecture");
    const entry = SKILL_REGISTRY.find((item) => item.name === "architecture");
    expect(entry).toBeDefined();
    expect(entry!.gate).toBe("none");
    expect(entry!.takesTarget).toBe(false);
    expect(entry!.toolset).toContain("arch_validate");
  });

  test("the workflow overview router names both architecture skills", () => {
    const overview = read("skills/engineering/task-workflow-overview/SKILL.md");
    expect(overview).toContain("/skill:architecture");
    expect(overview).toContain("/skill:architecture-core");
  });

  test("the router states the relation to the two existing architecture skills", () => {
    const overview = read("skills/engineering/task-workflow-overview/SKILL.md");
    const at = overview.indexOf("## Architecture");
    expect(at).toBeGreaterThan(-1);
    const next = overview.indexOf("\n## ", at + 1);
    const section = next === -1 ? overview.slice(at) : overview.slice(at, next);
    expect(section).toContain("/skill:architecture");
    expect(section).toContain("/skill:architecture-core");
    expect(section).toContain("/skill:codebase-design");
    expect(section).toContain("/skill:improve-codebase-architecture");
    expect(section).toMatch(/stay\s+unchanged/);
    expect(section).toMatch(/retire|replac/i);
  });

  test("gated skill counts and the opener effort rule agree across the docs", () => {
    const readme = read("README.md");
    expect(readme).toMatch(/eleven gated workflow\s+skills/);
    expect(readme).not.toMatch(/ten gated workflow\s+skills/);
    expect(readme).not.toMatch(/those ten/);
    const targetPi = read(
      "skills/engineering/skill-creator/references/target-pi.md",
    );
    expect(targetPi).toMatch(/eleven gated workflow\s+skills/);
    expect(targetPi).toMatch(/manifest of eleven workflow skill names/);
    expect(targetPi).not.toMatch(/ten workflow skill/);
    const internals = read(
      "skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md",
    );
    expect(internals).not.toMatch(/an open needs a\s+non-empty effort/);
    expect(internals).toMatch(/gate: "none"/);
    const gating = read("docs/repo-gating.md");
    expect(gating).not.toMatch(/every writer stay\s+the dispatcher/);
    expect(gating).toMatch(/unregistered along with the dispatcher/);
  });

  test("the new prose carries no em-dash", () => {
    for (const rel of [
      "skills/engineering/architecture/SKILL.md",
      "skills/engineering/architecture-core/SKILL.md",
      "docs/engineering/architecture.md",
      "docs/engineering/architecture-core.md",
      "skills/engineering/task-workflow-overview/SKILL.md",
      "skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md",
      "skills/engineering/skill-creator/references/target-pi.md",
      "README.md",
      "docs/repo-gating.md",
    ]) {
      expect(read(rel), rel).not.toContain("\u2014");
    }
  });
});
