/**
 * The shared map-valued settings reader under `taskWorkflow`: the shape both
 * `taskWorkflow.commands` and `taskWorkflow.models` use. Entries come back in
 * the settings file's key order, project entries win over global entries with
 * no guard, an integer-like key name is diagnosed, and a malformed entry is
 * diagnosed and skipped without failing the read.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import {
  readGitSettings,
  readLoopSettings,
  readSettingsMap,
} from "../src/core/repo-gate.js";
import { cleanupTempDirs, tempDir } from "./lib/loop-fixtures.js";

function writeSettings(path: string, settings: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings), "utf-8");
}

function settingsPair(): { globalPath: string; projectPath: string } {
  const dir = tempDir("settings-map");
  return {
    globalPath: join(dir, "global", "settings.json"),
    projectPath: join(dir, "project", ".pi", "settings.json"),
  };
}

function read(key: string, paths: { globalPath: string; projectPath: string }) {
  return readSettingsMap(tempDir("settings-map-cwd"), key, {
    globalSettingsPath: paths.globalPath,
    projectSettingsPath: paths.projectPath,
  });
}

afterAll(cleanupTempDirs);

describe("the shared settings map reader", () => {
  test("entries come back in the settings file's key order", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: { commands: { zeta: "z", alpha: "a", middle: "m" } },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([
      { name: "zeta", value: "z" },
      { name: "alpha", value: "a" },
      { name: "middle", value: "m" },
    ]);
    expect(map.diagnostics).toEqual([]);
  });

  test("project settings win over global settings for the same name", () => {
    const paths = settingsPair();
    writeSettings(paths.globalPath, {
      taskWorkflow: {
        commands: {
          test: "global test",
          lint: "global lint",
          build: "global build",
        },
      },
    });
    writeSettings(paths.projectPath, {
      taskWorkflow: {
        commands: { lint: "project lint", test: "project test" },
      },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([
      { name: "lint", value: "project lint" },
      { name: "test", value: "project test" },
      { name: "build", value: "global build" },
    ]);
    expect(map.diagnostics).toEqual([]);
  });

  test("an integer-like key name is diagnosed, naming the key", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: { commands: { "10": "ten", test: "npm test" } },
    });
    const map = read("commands", paths);
    expect(map.entries.map((entry) => entry.name)).toEqual(["10", "test"]);
    expect(map.diagnostics).toHaveLength(1);
    expect(map.diagnostics[0]).toContain("taskWorkflow.commands.10");
    expect(map.diagnostics[0]).toContain("integer-like");
  });

  test("names that are not integer-like are not diagnosed", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: {
        commands: {
          "01": "leading",
          "1.5": "decimal",
          "-1": "negative",
          test: "npm test",
        },
      },
    });
    const map = read("commands", paths);
    expect(map.entries.map((entry) => entry.name)).toEqual([
      "01",
      "1.5",
      "-1",
      "test",
    ]);
    expect(map.diagnostics).toEqual([]);
  });

  test("a malformed entry is diagnosed and skipped without failing the read", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: {
        commands: {
          test: 42,
          lint: "eslint .",
          build: false,
          list: ["a", "b"],
        },
      },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([{ name: "lint", value: "eslint ." }]);
    expect(map.diagnostics).toHaveLength(3);
    for (const name of ["test", "build", "list"]) {
      expect(map.diagnostics.join("\n")).toContain(
        `taskWorkflow.commands.${name}`,
      );
    }
  });

  test("a null value and an entry object are kept, not diagnosed", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: {
        commands: {
          format: null,
          verify: { command: "npm run verify", timeout: 120 },
        },
      },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([
      { name: "format", value: null },
      { name: "verify", value: { command: "npm run verify", timeout: 120 } },
    ]);
    expect(map.diagnostics).toEqual([]);
  });

  test("a map block that is not an object is diagnosed and reads as absent", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: { commands: ["npm test"] },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([]);
    expect(map.diagnostics).toHaveLength(1);
    expect(map.diagnostics[0]).toContain("taskWorkflow.commands");
  });

  test("a null map block is diagnosed as not an object and reads as absent", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, { taskWorkflow: { commands: null } });
    const map = read("commands", paths);
    expect(map.entries).toEqual([]);
    expect(map.diagnostics).toHaveLength(1);
    expect(map.diagnostics[0]).toContain(
      "taskWorkflow.commands is not an object",
    );
    expect(map.diagnostics[0]).toContain("project");
  });

  test("a malformed project entry shadows the global entry of the same name", () => {
    const paths = settingsPair();
    writeSettings(paths.globalPath, {
      taskWorkflow: { commands: { test: "global test", lint: "global lint" } },
    });
    writeSettings(paths.projectPath, {
      taskWorkflow: { commands: { test: 42 } },
    });
    const map = read("commands", paths);
    expect(map.entries).toEqual([{ name: "lint", value: "global lint" }]);
    expect(map.diagnostics).toHaveLength(1);
    expect(map.diagnostics[0]).toContain("taskWorkflow.commands.test");
    expect(map.diagnostics[0]).toContain("project");
  });

  test("a repository that sets neither key reads as an empty map with no diagnostic", () => {
    const paths = settingsPair();
    const absent = read("commands", paths);
    expect(absent).toEqual({ entries: [], diagnostics: [] });
    expect(read("models", paths)).toEqual({ entries: [], diagnostics: [] });

    writeSettings(paths.projectPath, {
      taskWorkflow: { git: { profile: "default" }, loop: { ticketBudget: 5 } },
    });
    writeSettings(paths.globalPath, {
      taskWorkflow: { status: { live: "off" } },
    });
    expect(read("commands", paths)).toEqual({ entries: [], diagnostics: [] });
    expect(read("models", paths)).toEqual({ entries: [], diagnostics: [] });
  });

  test("an absent settings key leaves the existing readers unchanged", () => {
    const paths = settingsPair();
    writeSettings(paths.projectPath, {
      taskWorkflow: { git: { profile: "default" }, loop: { ticketBudget: 5 } },
    });
    readSettingsMap(tempDir("settings-map-cwd"), "commands", {
      globalSettingsPath: paths.globalPath,
      projectSettingsPath: paths.projectPath,
    });
    const loop = readLoopSettings(tempDir("settings-map-cwd"), {
      globalSettingsPath: paths.globalPath,
      projectSettingsPath: paths.projectPath,
    });
    expect(loop.ticketBudget).toBe(5);
    expect(loop.diagnostics).toEqual([]);
    const git = readGitSettings(tempDir("settings-map-cwd"), {
      globalSettingsPath: paths.globalPath,
      projectSettingsPath: paths.projectPath,
    });
    expect(git.profile).toBe("default");
    expect(git.diagnostics).toEqual([]);
  });

  test("the models key reads through the same reader with the same shape", () => {
    const paths = settingsPair();
    writeSettings(paths.globalPath, {
      taskWorkflow: {
        models: {
          "loop-tdd-worker": "provider/fast",
          "loop-triage": "provider/small",
        },
      },
    });
    const map = read("models", paths);
    expect(map.entries).toEqual([
      { name: "loop-tdd-worker", value: "provider/fast" },
      { name: "loop-triage", value: "provider/small" },
    ]);
    expect(map.diagnostics).toEqual([]);
  });
});
