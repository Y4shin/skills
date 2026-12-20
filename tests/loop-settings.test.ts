/**
 * The loop settings reader: `taskWorkflow.loop.ticketBudget` on the same
 * settings seam the git profile uses. Project over global over the built-in
 * default of 5, and a malformed value is one diagnostic that falls back.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

import { LOOP_SETTINGS_DEFAULTS, readLoopSettings } from "../src/core/repo-gate.js";

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}-`));
  roots.push(dir);
  return dir;
}

function writeSettings(path: string, settings: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings), "utf-8");
}

function settingsPair(): { globalPath: string; projectPath: string } {
  const dir = tempDir("loop-settings");
  return {
    globalPath: join(dir, "global", "settings.json"),
    projectPath: join(dir, "project", ".pi", "settings.json"),
  };
}

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

describe("loop settings", () => {
  test("a repository that configures nothing gets the default budget of 5 with no diagnostic", () => {
    const { globalPath, projectPath } = settingsPair();
    const settings = readLoopSettings(tempDir("loop-cwd"), {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(5);
    expect(LOOP_SETTINGS_DEFAULTS.ticketBudget).toBe(5);
    expect(settings.diagnostics).toEqual([]);
  });

  test("the project setting wins over the global setting", () => {
    const { globalPath, projectPath } = settingsPair();
    writeSettings(globalPath, { taskWorkflow: { loop: { ticketBudget: 9 } } });
    writeSettings(projectPath, { taskWorkflow: { loop: { ticketBudget: 3 } } });
    const settings = readLoopSettings(tempDir("loop-cwd"), {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(3);
    expect(settings.diagnostics).toEqual([]);
  });

  test("the global setting fills the gap when the project names none", () => {
    const { globalPath, projectPath } = settingsPair();
    writeSettings(globalPath, { taskWorkflow: { loop: { ticketBudget: 7 } } });
    const settings = readLoopSettings(tempDir("loop-cwd"), {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(7);
    expect(settings.diagnostics).toEqual([]);
  });

  test("a malformed value falls back to the default with one diagnostic naming the key", () => {
    const { globalPath, projectPath } = settingsPair();
    writeSettings(projectPath, { taskWorkflow: { loop: { ticketBudget: "many" } } });
    const settings = readLoopSettings(tempDir("loop-cwd"), {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(5);
    expect(settings.diagnostics).toHaveLength(1);
    expect(settings.diagnostics[0]).toContain("taskWorkflow.loop.ticketBudget");
    expect(settings.diagnostics[0]).toContain("many");
  });

  test("a non-integer or negative budget is malformed and falls back", () => {
    for (const bad of [2.5, -1]) {
      const { globalPath, projectPath } = settingsPair();
      writeSettings(projectPath, { taskWorkflow: { loop: { ticketBudget: bad } } });
      const settings = readLoopSettings(tempDir("loop-cwd"), {
        globalSettingsPath: globalPath,
        projectSettingsPath: projectPath,
      });
      expect(settings.ticketBudget, String(bad)).toBe(5);
      expect(settings.diagnostics, String(bad)).toHaveLength(1);
    }
  });

  test("a non-object loop block is a diagnostic and the default stands", () => {
    const { globalPath, projectPath } = settingsPair();
    writeSettings(projectPath, { taskWorkflow: { loop: "five" } });
    const settings = readLoopSettings(tempDir("loop-cwd"), {
      globalSettingsPath: globalPath,
      projectSettingsPath: projectPath,
    });
    expect(settings.ticketBudget).toBe(5);
    expect(settings.diagnostics.join("\n")).toContain("taskWorkflow.loop");
  });
});
