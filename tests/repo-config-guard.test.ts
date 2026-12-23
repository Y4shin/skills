/**
 * Repository configuration guard: the committed project settings file, its
 * command configuration, the repository scripts, CI, and the Prettier formatter
 * stay aligned.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { readLoopSettings } from "../src/core/repo-gate.js";
import { readCommandConfig } from "../src/loop/command-gate.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

const PROJECT = process.cwd();
const SETTINGS_FILE = join(PROJECT, ".pi", "settings.json");
const CI_FILE = join(PROJECT, ".github", "workflows", "ci.yml");
const SETTINGS_PAGE = join(PROJECT, "docs", "workflow-settings.md");

function readFile(path: string): string {
  return readFileSync(path, "utf-8");
}

function readJson<T>(path: string): T {
  return JSON.parse(readFile(path)) as T;
}

function isolatedDeps(): { globalSettingsPath: string } {
  return {
    globalSettingsPath: join(
      tempDir("repo-config-guard"),
      "missing-global-settings.json",
    ),
  };
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** The npm script a command line invokes, when it is an `npm` command. */
function scriptOf(command: string): string | null {
  if (command === "npm test") return "test";
  const run = /^npm run ([A-Za-z0-9:_-]+)$/.exec(command);
  return run === null ? null : run[1]!;
}

afterAll(cleanupTempDirs);

describe("the committed repository command configuration", () => {
  const raw = readJson<{ taskWorkflow?: Record<string, unknown> }>(
    SETTINGS_FILE,
  );
  const commands = (raw.taskWorkflow?.commands ?? {}) as Record<
    string,
    unknown
  >;

  test("the committed project settings file carries the five command entries and nothing personal", () => {
    expect(raw).toEqual({
      taskWorkflow: {
        commands: {
          typecheck: "npm run typecheck",
          "typecheck:tests": "npm run typecheck:tests",
          test: { command: "npm test", timeout: 600 },
          lint: null,
          format: "npm run format:check",
        },
      },
    });
    expect(Object.keys(commands)).toEqual([
      "typecheck",
      "typecheck:tests",
      "test",
      "lint",
      "format",
    ]);
  });

  test("the config reader sees four runnable entries in key order, lint silenced, and no diagnostics", () => {
    const config = readCommandConfig(PROJECT, isolatedDeps());
    expect(config.entries.map((entry) => entry.name)).toEqual([
      "typecheck",
      "typecheck:tests",
      "test",
      "format",
    ]);
    expect(config.entries.map((entry) => entry.line)).toEqual([
      "npm run typecheck",
      "npm run typecheck:tests",
      "npm test",
      "npm run format:check",
    ]);
    expect(
      config.entries.find((entry) => entry.name === "test")?.timeoutMs,
    ).toBe(600_000);
    expect(config.warnings).toEqual([]);
    expect(config.diagnostics).toEqual([]);
  });

  test("every runnable command maps to a repository script", () => {
    const pkg = readJson<{ scripts?: Record<string, string> }>(
      join(PROJECT, "package.json"),
    );
    const scripts = pkg.scripts ?? {};
    for (const [name, value] of Object.entries(commands)) {
      if (value === null) continue;
      const line =
        typeof value === "string"
          ? value
          : String((value as { command?: unknown }).command ?? "");
      const script = scriptOf(line);
      expect(script, `${name} maps to an npm script`).not.toBeNull();
      expect(
        scripts[script!],
        `${name} names missing script ${script}`,
      ).toBeTruthy();
    }
    expect(commands.lint).toBeNull();
    expect(scripts["format"]).toContain("prettier");
    expect(scripts["format"]).toContain("--write");
    expect(scripts["format:check"]).toContain("prettier");
    expect(scripts["format:check"]).toContain("--check");
    expect(scripts["format:check"]).not.toContain("--write");
  });

  test("the committed commands match the CI workflow in key order", () => {
    const ci = readFile(CI_FILE);
    const runLines = [...ci.matchAll(/^\s*-?\s*run:\s*(.+?)\s*$/gm)]
      .map((match) => match[1]!.trim())
      .filter((line) => line !== "npm ci");
    const expected = [
      "npm run typecheck",
      "npm run typecheck:tests",
      "npm test",
      "npm run format:check",
    ];
    expect(runLines).toEqual(expected);
  });
});

describe("the Prettier baseline", () => {
  test("Prettier is a developer dependency with write and check scripts", () => {
    const pkg = readJson<{
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    }>(join(PROJECT, "package.json"));
    expect(pkg.devDependencies?.prettier).toBeTruthy();
    expect(pkg.scripts?.format).toBe("prettier --write .");
    expect(pkg.scripts?.["format:check"]).toBe("prettier --check .");
  });

  test("the formatter config is industry standard and the ignore file excludes Markdown and generated files", () => {
    const configPath = join(PROJECT, ".prettierrc");
    const ignorePath = join(PROJECT, ".prettierignore");
    expect(existsSync(configPath), ".prettierrc is missing").toBe(true);
    expect(existsSync(ignorePath), ".prettierignore is missing").toBe(true);
    const config = readJson<Record<string, unknown>>(configPath);
    expect(config.printWidth).toBe(80);
    expect(config.tabWidth).toBe(2);
    expect(config.useTabs).toBe(false);
    expect(config.semi).toBe(true);
    expect(config.singleQuote).toBe(false);
    expect(config.trailingComma).toBe("all");
    expect(config.bracketSpacing).toBe(true);
    expect(config.arrowParens).toBe("always");
    expect(config.endOfLine).toBe("lf");

    const ignored = readFile(ignorePath)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    expect(ignored).toContain("*.md");
    expect(ignored).toContain("node_modules/");
    expect(ignored).toContain("dist/");
    expect(ignored).toContain("package-lock.json");
  });
});

describe("the local override is gone", () => {
  test("the personal ticket budget of 8 is gone and the default 5 applies", () => {
    const settings = readLoopSettings(PROJECT, isolatedDeps());
    expect(settings.ticketBudget).toBe(5);
    expect(settings.diagnostics).toEqual([]);
  });

  test("the repository does not ignore the committed project settings directory", () => {
    const gitignore = join(PROJECT, ".gitignore");
    if (existsSync(gitignore)) {
      const active = readFile(gitignore)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));
      expect(active.filter((line) => /^\/?\.pi\/?$/.test(line))).toEqual([]);
    }
    const exclude = join(PROJECT, ".git", "info", "exclude");
    if (existsSync(exclude)) {
      const active = readFile(exclude)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));
      expect(active.filter((line) => /^\/?\.pi\/?$/.test(line))).toEqual([]);
    }
  });
});

describe("the package ships no project settings for other repositories", () => {
  test("the published files exclude the project settings directory and any settings file", () => {
    const pkg = readJson<{ files?: string[] }>(join(PROJECT, "package.json"));
    const files = pkg.files ?? [];
    expect(files).not.toContain(".pi");
    expect(
      files.filter((entry) =>
        /(^|\/)\.pi(\/|$)|(^|\/)settings\.json$/.test(entry),
      ),
    ).toEqual([]);
  });
});

describe("the settings documentation explains project commands and personal loop settings", () => {
  const page = flat(readFile(SETTINGS_PAGE));

  test("it covers committed project commands beside a global personal loop setting", () => {
    expect(page).toMatch(
      /committed project file|project file .*committed|committed .*\.pi\/settings\.json/i,
    );
    expect(page).toMatch(/taskWorkflow\.commands/);
    expect(page).toMatch(/taskWorkflow\.loop\.ticketBudget/);
    expect(page).toMatch(/global/i);
    expect(page).toMatch(/personal/i);
    expect(page).toMatch(/coexist|beside/i);
    expect(page).toMatch(/no third local/i);
  });
});
