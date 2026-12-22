/**
 * Unit tests for repo-gate: pure gate-detection logic.
 *
 * These tests cover normalizeRemote, readOriginRemote, isWorkRepo,
 * readGateConfig, and resolveGate. No pi runtime, no real git repo required
 * for the unit cases; resolveGate integration uses temp .git/config fixtures.
 */

import { describe, expect, test } from "vitest";
import {
  normalizeRemote,
  readOriginRemote,
  isWorkRepo,
  walkToGitRoot,
  readGateConfig,
  resolveGate,
} from "../src/core/repo-gate.js";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

describe("normalizeRemote", () => {
  test("normalizes SSH github URL", () => {
    expect(normalizeRemote("git@github.com:QNCGmbH/openai.git")).toBe(
      "github.com/QNCGmbH/openai",
    );
  });

  test("normalizes HTTPS github URL", () => {
    expect(normalizeRemote("https://github.com/QNCGmbH/openai.git")).toBe(
      "github.com/QNCGmbH/openai",
    );
  });

  test("normalizes SSH bitbucket URL", () => {
    expect(normalizeRemote("git@bitbucket.org:anwaltde/plai-api.git")).toBe(
      "bitbucket.org/anwaltde/plai-api",
    );
  });

  test("normalizes HTTPS bitbucket URL", () => {
    expect(normalizeRemote("https://bitbucket.org/anwaltde/plai-api")).toBe(
      "bitbucket.org/anwaltde/plai-api",
    );
  });

  test("strips trailing slash", () => {
    expect(normalizeRemote("https://github.com/QNCGmbH/openai/")).toBe(
      "github.com/QNCGmbH/openai",
    );
  });

  test("handles URL with a port", () => {
    expect(normalizeRemote("ssh://git@github.com:22/QNCGmbH/x.git")).toBe(
      "github.com/QNCGmbH/x",
    );
  });

  test("lowercases host", () => {
    expect(normalizeRemote("GIT@GitHub.com:QNCGmbH/x.git")).toBe(
      "github.com/QNCGmbH/x",
    );
  });

  test("handles .git-less URL", () => {
    expect(normalizeRemote("https://github.com/QNCGmbH/openai")).toBe(
      "github.com/QNCGmbH/openai",
    );
  });

  test("handles empty origin", () => {
    expect(normalizeRemote("")).toBe("");
  });
});

// A host-shaped absolute path: `walkToGitRoot` resolves its argument, so a fake
// tree keyed on POSIX literals ("/repo/.git") only matches on POSIX hosts.
// These fakes are keyed on the resolved path instead, which is what the walker
// actually asks about on every platform.
const FAKE_REPO = resolve(join("tests", "fixtures", "repo"));
const FAKE_GIT = join(FAKE_REPO, ".git");
const FAKE_CONFIG = join(FAKE_GIT, "config");

/** Keyed exactly as the walker resolves and joins: host separators, host drive. */
const onlyFakeGit = (p: string): boolean => p === FAKE_GIT;

describe("walkToGitRoot", () => {
  test("returns null when no .git exists", () => {
    const existsSync = () => false;
    expect(
      walkToGitRoot(join(FAKE_REPO, "nowhere"), { existsSync }),
    ).toBeNull();
  });

  test("finds .git in the starting directory", () => {
    expect(walkToGitRoot(FAKE_REPO, { existsSync: onlyFakeGit })).toBe(
      FAKE_REPO,
    );
  });

  test("walks up to find .git in a parent directory", () => {
    expect(
      walkToGitRoot(join(FAKE_REPO, "src", "core"), {
        existsSync: onlyFakeGit,
      }),
    ).toBe(FAKE_REPO);
  });
});

describe("readOriginRemote", () => {
  test("returns null when no .git directory exists", () => {
    const existsSync = () => false;
    expect(
      readOriginRemote(join(FAKE_REPO, "nowhere"), { existsSync }),
    ).toBeNull();
  });

  test("reads origin URL from synthetic .git/config", () => {
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (p === FAKE_CONFIG) {
        return '[remote "origin"]\n\turl = git@github.com:QNCGmbH/openai.git\n';
      }
      throw new Error(`unexpected read: ${p}`);
    };
    expect(
      readOriginRemote(FAKE_REPO, {
        existsSync: onlyFakeGit,
        isDir: () => true,
        readFileSync,
      }),
    ).toBe("git@github.com:QNCGmbH/openai.git");
  });

  test("returns null when .git directory has no origin remote", () => {
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (p === FAKE_CONFIG) {
        return '[remote "upstream"]\n\turl = git@github.com:QNCGmbH/openai.git\n';
      }
      throw new Error(`unexpected read: ${p}`);
    };
    expect(
      readOriginRemote(FAKE_REPO, {
        existsSync: onlyFakeGit,
        isDir: () => true,
        readFileSync,
      }),
    ).toBeNull();
  });

  test("falls back to git CLI for gitfile-style .git", () => {
    const execSync = (cmd: string, opts?: { cwd?: string }) => {
      if (cmd === "git remote get-url origin" && opts?.cwd === FAKE_REPO) {
        return "git@github.com:QNCGmbH/openai.git\n";
      }
      throw new Error(`unexpected exec: ${cmd}`);
    };
    expect(
      readOriginRemote(FAKE_REPO, {
        existsSync: onlyFakeGit,
        isDir: () => false,
        execSync,
      }),
    ).toBe("git@github.com:QNCGmbH/openai.git");
  });

  test("returns null when git CLI fallback fails", () => {
    const execSync = () => {
      throw new Error("git not found");
    };
    expect(
      readOriginRemote(FAKE_REPO, {
        existsSync: onlyFakeGit,
        isDir: () => false,
        execSync,
      }),
    ).toBeNull();
  });
});

describe("readGateConfig", () => {
  function notFound(): never {
    const err = new Error("ENOENT") as NodeJS.ErrnoException;
    err.code = "ENOENT";
    throw err;
  }

  test("missing settings files returns defaults with no diagnostics", () => {
    const readFileSync = (): string => notFound();
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual([]);
    expect(result.enable).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  test("reads global disableOnRepo; ignores a global enable", () => {
    const files: Record<string, string> = {
      "/global/settings.json": JSON.stringify({
        taskWorkflow: {
          disableOnRepo: ["^github\\.com/QNCGmbH/.*$"],
          enable: false,
        },
      }),
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual(["^github\\.com/QNCGmbH/.*$"]);
    expect(result.enable).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  test("project enable is the local override", () => {
    const files: Record<string, string> = {
      "/global/settings.json": JSON.stringify({
        taskWorkflow: {
          disableOnRepo: ["^github\\.com/QNCGmbH/.*$"],
        },
      }),
      "/project/.pi/settings.json": JSON.stringify({
        taskWorkflow: { enable: false },
      }),
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual(["^github\\.com/QNCGmbH/.*$"]);
    expect(result.enable).toBe(false);
    expect(result.diagnostics).toEqual([]);
  });

  test("coerces non-array disableOnRepo to [] with diagnostic", () => {
    const files: Record<string, string> = {
      "/global/settings.json": JSON.stringify({
        taskWorkflow: { disableOnRepo: "oops" },
      }),
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual([]);
    expect(result.enable).toBeUndefined();
    expect(result.diagnostics.length).toBe(1);
    expect(result.diagnostics[0]).toContain("not an array");
  });

  test("ignores a non-boolean project enable with a diagnostic", () => {
    const files: Record<string, string> = {
      "/project/.pi/settings.json": JSON.stringify({
        taskWorkflow: { enable: "no" },
      }),
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.enable).toBeUndefined();
    expect(result.diagnostics.length).toBe(1);
    expect(result.diagnostics[0]).toContain("not a boolean");
  });

  test("skips invalid regex entries and keeps the rest", () => {
    const files: Record<string, string> = {
      "/global/settings.json": JSON.stringify({
        taskWorkflow: { disableOnRepo: ["[", "^github\\.com/QNCGmbH/.*$"] },
      }),
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual(["^github\\.com/QNCGmbH/.*$"]);
    expect(result.diagnostics.length).toBe(1);
    expect(result.diagnostics[0]).toContain("invalid regex");
  });

  test("reports malformed JSON as a diagnostic", () => {
    const files: Record<string, string> = {
      "/global/settings.json": "not json",
    };
    const readFileSync = (p: string, _encoding: "utf-8" = "utf-8"): string => {
      if (files[p]) return files[p];
      return notFound();
    };
    const result = readGateConfig("/repo", {
      readFileSync,
      globalSettingsPath: "/global/settings.json",
      projectSettingsPath: "/project/.pi/settings.json",
    });
    expect(result.disableOnRepo).toEqual([]);
    expect(result.enable).toBeUndefined();
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics[0]).toContain("failed to read settings");
  });
});

describe("resolveGate integration", () => {
  function makeRepo(
    originUrl: string,
    projectSettings?: Record<string, unknown>,
  ): string {
    const dir = mkdtempSync(join(tmpdir(), "repo-gate-repo-"));
    mkdirSync(join(dir, ".git"), { recursive: true });
    writeFileSync(
      join(dir, ".git", "config"),
      `[remote "origin"]\n\turl = ${originUrl}\n`,
    );
    if (projectSettings) {
      mkdirSync(join(dir, ".pi"), { recursive: true });
      writeFileSync(
        join(dir, ".pi", "settings.json"),
        JSON.stringify(projectSettings),
      );
    }
    return dir;
  }

  function makeGlobalSettings(disableOnRepo: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "repo-gate-global-"));
    const path = join(dir, "settings.json");
    const settings: Record<string, unknown> = {
      taskWorkflow: { disableOnRepo },
    };
    writeFileSync(path, JSON.stringify(settings));
    return path;
  }

  test("QNCGmbH SSH origin is active with global work pattern", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^github\\.com[:/]QNCGmbH/.*$",
    ]);
    const repo = makeRepo("git@github.com:QNCGmbH/openai.git");
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(true);
    expect(result.reason).toContain("work repo matched");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });

  test("personal HTTPS origin is not active with the same work pattern", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^github\\.com[:/]QNCGmbH/.*$",
    ]);
    const repo = makeRepo("https://github.com/Y4shin/skills.git");
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(false);
    expect(result.reason).toContain("personal");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });

  test("project enable:true forces a work repo on", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^github\\.com[:/]QNCGmbH/.*$",
    ]);
    const repo = makeRepo("git@github.com:QNCGmbH/openai.git", {
      taskWorkflow: { enable: true },
    });
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(false);
    expect(result.reason).toContain("forced on locally");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });

  test("anwaltde Bitbucket SSH origin is active with its work pattern", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^bitbucket\\.org[:/]anwaltde/.*$",
    ]);
    const repo = makeRepo("git@bitbucket.org:anwaltde/plai-api.git");
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(true);
    expect(result.reason).toContain("work repo matched");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });

  test("project enable:false forces a Bitbucket work repo off", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^bitbucket\\.org[:/]anwaltde/.*$",
    ]);
    const repo = makeRepo("git@bitbucket.org:anwaltde/plai-api.git", {
      taskWorkflow: { enable: false },
    });
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(true);
    expect(result.reason).toContain("forced off locally");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });

  test("project enable:false forces a personal repo off", () => {
    const globalSettingsPath = makeGlobalSettings([
      "^bitbucket\\.org[:/]anwaltde/.*$",
    ]);
    const repo = makeRepo("https://github.com/Y4shin/skills.git", {
      taskWorkflow: { enable: false },
    });
    const result = resolveGate(repo, { globalSettingsPath });
    expect(result.active).toBe(true);
    expect(result.reason).toContain("forced off locally");
    rmSync(globalSettingsPath.replace(/settings\.json$/, ""), {
      recursive: true,
      force: true,
    });
    rmSync(repo, { recursive: true, force: true });
  });
});

describe("isWorkRepo", () => {
  test("empty patterns disable the gate", () => {
    const result = isWorkRepo("github.com/QNCGmbH/openai", []);
    expect(result.active).toBe(false);
    expect(result.reason).toBe("no disableOnRepo patterns");
  });

  test("enable:true forces on regardless of a pattern match", () => {
    const result = isWorkRepo(
      "github.com/QNCGmbH/openai",
      ["github.com/QNCGmbH"],
      true,
    );
    expect(result.active).toBe(false);
    expect(result.reason).toContain("forced on");
  });

  test("enable:false forces off regardless of a pattern match", () => {
    const result = isWorkRepo(
      "github.com/QNCGmbH/openai",
      ["github.com/QNCGmbH"],
      false,
    );
    expect(result.active).toBe(true);
    expect(result.reason).toContain("forced off");
  });

  test("enable:false forces off even for a personal repo", () => {
    const result = isWorkRepo(
      "github.com/other/org",
      ["github.com/QNCGmbH"],
      false,
    );
    expect(result.active).toBe(true);
    expect(result.reason).toContain("forced off");
  });

  test("no local enable + match -> active=true (work repo)", () => {
    const result = isWorkRepo("github.com/QNCGmbH/openai", [
      "github.com/QNCGmbH",
    ]);
    expect(result.active).toBe(true);
  });

  test("no local enable + no match -> personal (active=false)", () => {
    const result = isWorkRepo("github.com/other/org", ["github.com/QNCGmbH"]);
    expect(result.active).toBe(false);
  });

  test("no origin -> personal", () => {
    const result = isWorkRepo(null, ["github.com/QNCGmbH"]);
    expect(result.active).toBe(false);
    expect(result.reason).toContain("personal");
  });

  test("empty string origin -> personal", () => {
    const result = isWorkRepo("", ["github.com/QNCGmbH"]);
    expect(result.active).toBe(false);
    expect(result.reason).toContain("personal");
  });

  test("invalid regex is skipped and produces a diagnostic", () => {
    const result = isWorkRepo("github.com/QNCGmbH/openai", [
      "[",
      "github.com/QNCGmbH",
    ]);
    expect(result.active).toBe(true);
    expect(result.diagnostics).toBeDefined();
    expect(result.diagnostics!.length).toBeGreaterThan(0);
    expect(result.diagnostics![0]).toContain("invalid regex");
  });

  test("prefix pattern matches", () => {
    const result = isWorkRepo("github.com/QNCGmbH/openai", [
      "^github\\.com/QNCGmbH",
    ]);
    expect(result.active).toBe(true);
  });

  test("full normalized string must match the pattern", () => {
    const result = isWorkRepo("github.com/QNCGmbH/openai", [
      "^github\\.com/QNCGmbH$",
    ]);
    expect(result.active).toBe(false);
    expect(result.reason).toContain("personal");
  });

  test("origin with trailing slash normalizes before matching", () => {
    const result = isWorkRepo("https://github.com/QNCGmbH/openai/", [
      "github.com/QNCGmbH",
    ]);
    expect(result.active).toBe(true);
  });
});
