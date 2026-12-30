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

  test("both are in the package skill list and the migration target", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.pi.skills).toContain("./skills/engineering/architecture");
    expect(pkg.pi.skills).toContain("./skills/engineering/architecture-core");
    const target = read("docs/migration-target.yaml");
    expect(target).toMatch(/^\s*- architecture\b/m);
    expect(target).toMatch(/^\s*- architecture-core\b/m);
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

  test("the new prose carries no em-dash", () => {
    for (const rel of [
      "skills/engineering/architecture/SKILL.md",
      "skills/engineering/architecture-core/SKILL.md",
      "docs/engineering/architecture.md",
      "docs/engineering/architecture-core.md",
    ]) {
      expect(read(rel), rel).not.toContain("\u2014");
    }
  });
});
