/**
 * Repo-gate detection core.
 *
 * Pure module that decides whether the current repository is a "work" repo
 * (gate active) or a "personal" repo (gate inactive) based on the remote
 * origin and configured disableOnRepo patterns.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import {
  DEFAULT_LIVE_DETAIL,
  isLiveDetail,
  type LiveDetail,
} from "./status-line.js";
import { isObject } from "./shape.js";
import { homedir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { execSync } from "node:child_process";

export interface GateResult {
  active: boolean;
  reason: string;
  diagnostics?: string[];
}

export interface WalkDeps {
  existsSync?: (p: string) => boolean;
}

export interface ReadOriginDeps extends WalkDeps {
  isDir?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: "utf-8") => string;
  execSync?: (
    command: string,
    options?: { cwd?: string; encoding?: "utf-8" },
  ) => string;
}

export interface GateConfig {
  disableOnRepo: string[];
  /**
   * Local enable override. `true` forces the package on, `false` forces it
   * off, and `undefined` means no local override, fall back to disableOnRepo
   * patterns. Only read from the project settings file; a global `enable` is
   * ignored (the global side configures patterns, not a default switch).
   */
  enable?: boolean;
  diagnostics: string[];
}

export interface ReadGateConfigDeps extends WalkDeps {
  globalSettingsPath?: string;
  projectSettingsPath?: string;
  readFileSync?: (p: string, encoding: "utf-8") => string;
}

export interface ResolveGateDeps extends ReadOriginDeps, ReadGateConfigDeps {}

export interface ResolveGateResult extends GateResult {
  diagnostics: string[];
}

/**
 * The trunk a repository configures. `develop` is the one key that says both
 * whether there is a develop branch and what it is called: `false` means the
 * repository has no develop branch, a string is that branch's name. The
 * resolved trunk is `trunkName()` below.
 */
export interface TrunkSettings {
  develop: false | string;
  main: string;
}

/** The normalized `taskWorkflow.git` block plus the diagnostics reading it produced. */
export interface GitSettings {
  profile: string;
  trunk: TrunkSettings;
  trunkMerge: TrunkMergeMode;
  diagnostics: string[];
}

/** How close-out lands the effort branch: locally, or as a pull-request handoff. */
export const TRUNK_MERGE_MODES = ["local", "handoff"] as const;
export type TrunkMergeMode = (typeof TRUNK_MERGE_MODES)[number];

/**
 * The built-in git settings, read last: a repository that configures nothing
 * runs `default` on a single `main` trunk that close-out merges into locally.
 */
export const GIT_SETTINGS_DEFAULTS: Omit<GitSettings, "diagnostics"> = {
  profile: "default",
  trunk: { develop: false, main: "main" },
  trunkMerge: "local",
};

/**
 * The branch the effort branch is created off and merged back into: the
 * develop branch when the repository has one, the main branch otherwise.
 */
export function trunkName(trunk: TrunkSettings): string {
  return trunk.develop === false ? trunk.main : trunk.develop;
}

/** Cache origin URL lookups per repo root for the process lifetime. */
const originCache = new Map<string, string | null>();

/**
 * Walk up from `start` to the first directory containing `.git`.
 * Returns the repo root path, or null if no `.git` is found.
 */
export function walkToGitRoot(
  start: string,
  deps: WalkDeps = {},
): string | null {
  const exists = deps.existsSync ?? existsSync;
  let dir = resolvePath(start);
  while (true) {
    if (exists(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Normalize a git remote URL to a lowercased `host/org/repo` string.
 *
 * Handles:
 * - SSH:  git@github.com:QNCGmbH/openai.git
 * - HTTPS: https://github.com/QNCGmbH/openai.git
 * - SSH with scheme and port: ssh://git@github.com:22/QNCGmbH/x.git
 * - URLs without `.git`
 * - Uppercase hosts
 */
export function normalizeRemote(origin: string): string {
  let rest = origin.trim();

  // Strip scheme:// (e.g. https://, ssh://)
  const schemeIdx = rest.indexOf("://");
  if (schemeIdx !== -1) {
    rest = rest.slice(schemeIdx + 3);
  }

  // Strip user@ prefix
  const atIdx = rest.indexOf("@");
  if (atIdx !== -1) {
    rest = rest.slice(atIdx + 1);
  }

  // Strip port if present (host:port/...). A port is digits only.
  const firstSlash = rest.indexOf("/");
  const portColon = rest.indexOf(":");
  if (portColon !== -1 && (firstSlash === -1 || portColon < firstSlash)) {
    const afterColon =
      firstSlash === -1
        ? rest.slice(portColon + 1)
        : rest.slice(portColon + 1, firstSlash);
    if (/^\d+$/.test(afterColon)) {
      rest =
        rest.slice(0, portColon) +
        (firstSlash === -1 ? "" : rest.slice(firstSlash));
    }
  }

  // Collapse host:path colon (SSH form) to host/path
  const colonIdx = rest.indexOf(":");
  if (colonIdx !== -1) {
    rest = rest.slice(0, colonIdx) + "/" + rest.slice(colonIdx + 1);
  }

  // Strip trailing .git and trailing slashes
  rest = rest.replace(/\.git$/i, "").replace(/\/$/, "");

  // Lowercase host only (first segment)
  const parts = rest.split("/");
  if (parts.length > 0) {
    parts[0] = parts[0].toLowerCase();
  }
  return parts.join("/");
}

/**
 * Read the `origin` remote URL for the repository containing `cwd`.
 *
 * - Walks up to `.git`.
 * - If `.git` is a directory, parses `.git/config` for `[remote "origin"]`.
 * - If `.git` is a gitfile, falls back to `git remote get-url origin`
 *   (not implemented in this slice).
 * - Caches results per repo root.
 * - Returns null if no `.git` or no origin remote.
 */
export function readOriginRemote(
  cwd: string,
  deps: ReadOriginDeps = {},
): string | null {
  const root = walkToGitRoot(cwd, deps);
  if (!root) return null;

  // Avoid cache pollution when callers inject test seams.
  const hasCustomDeps =
    deps.existsSync !== undefined ||
    deps.isDir !== undefined ||
    deps.readFileSync !== undefined ||
    deps.execSync !== undefined;

  if (!hasCustomDeps) {
    const cached = originCache.get(root);
    if (cached !== undefined) return cached;
  }

  const exists = deps.existsSync ?? existsSync;
  const gitPath = join(root, ".git");
  const isDirectory = deps.isDir ?? ((p: string) => statSync(p).isDirectory());

  let origin: string | null = null;

  if (isDirectory(gitPath)) {
    const read = deps.readFileSync ?? readFileSync;
    origin = parseOriginFromConfig(join(gitPath, "config"), read);
  } else {
    // Git worktree: .git is a file pointing elsewhere. Fall back to git CLI.
    const run =
      deps.execSync ??
      ((cmd, opts) =>
        execSync(cmd, opts as Parameters<typeof execSync>[1]) as string);
    origin = readOriginFromGitCli(root, run);
  }

  if (!hasCustomDeps) {
    originCache.set(root, origin);
  }
  return origin;
}

function readOriginFromGitCli(
  root: string,
  execSyncImpl: (
    command: string,
    options?: { cwd?: string; encoding?: "utf-8" },
  ) => string,
): string | null {
  try {
    const out = execSyncImpl("git remote get-url origin", {
      cwd: root,
      encoding: "utf-8",
    });
    const url = out.trim();
    return url.length > 0 ? url : null;
  } catch {
    return null;
  }
}

function parseOriginFromConfig(
  configPath: string,
  readFileSyncImpl: (p: string, encoding: "utf-8") => string,
): string | null {
  try {
    const text = readFileSyncImpl(configPath, "utf-8");
    const lines = text.split(/\r?\n/);
    let inOrigin = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === '[remote "origin"]') {
        inOrigin = true;
        continue;
      }
      if (inOrigin) {
        if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
          // Moved into a new section without finding url
          break;
        }
        const urlMatch = trimmed.match(/^url\s*=\s*(.+)$/);
        if (urlMatch) {
          return urlMatch[1].trim();
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Pi's coding-agent directory: `$PI_CODING_AGENT_DIR`, or `~/.pi/agent` when unset. */
export function codingAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
}

/**
 * The two settings paths every reader uses: the global file beside the agent
 * dir, and the project file under the repository root. One resolution, so the
 * repo gate and the git settings block can never disagree on where settings
 * live.
 */
function settingsPaths(
  cwd: string,
  deps: ReadGateConfigDeps,
  exists: (p: string) => boolean,
): { globalPath: string; projectPath: string } {
  const globalPath =
    deps.globalSettingsPath ?? join(codingAgentDir(), "settings.json");
  const root = walkToGitRoot(cwd, { existsSync: exists });
  const projectPath =
    deps.projectSettingsPath ?? join(root ?? cwd, ".pi", "settings.json");
  return { globalPath, projectPath };
}

/**
 * Read gate configuration from global and project settings files.
 *
 * Reads:
 *   global:  $PI_CODING_AGENT_DIR/settings.json  or  ~/.pi/agent/settings.json
 *   project: <repo-root>/.pi/settings.json
 *
 * disableOnRepo patterns are read from the global file only. The local enable
 * override (force-on / force-off) is read from the project file only. Missing
 * or unreadable files are treated as empty (fail-open). The returned
 * `diagnostics` array records malformed JSON or invalid shape, but this
 * function never throws.
 */
export function readGateConfig(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): GateConfig {
  const diagnostics: string[] = [];
  const readFile = deps.readFileSync ?? readFileSync;
  const exists = deps.existsSync ?? existsSync;

  const { globalPath, projectPath } = settingsPaths(cwd, deps, exists);

  const globalSettings = readSettingsJson(globalPath, readFile, diagnostics);
  const projectSettings = readSettingsJson(projectPath, readFile, diagnostics);

  const globalTaskWorkflow = getTaskWorkflow(globalSettings);
  const projectTaskWorkflow = getTaskWorkflow(projectSettings);

  // disableOnRepo is global-only (patterns live on the personal/global side).
  // enable is project-only (a local override of the global pattern verdict).
  let disableOnRepo: string[] = [];
  if (globalTaskWorkflow && "disableOnRepo" in globalTaskWorkflow) {
    const value = globalTaskWorkflow.disableOnRepo;
    if (Array.isArray(value)) {
      disableOnRepo = validateRegexArray(value, diagnostics);
    } else {
      diagnostics.push(
        `taskWorkflow.disableOnRepo is not an array in global settings, using []`,
      );
    }
  }

  let enable: boolean | undefined;
  if (projectTaskWorkflow && "enable" in projectTaskWorkflow) {
    const value = projectTaskWorkflow.enable;
    if (typeof value === "boolean") {
      enable = value;
    } else {
      diagnostics.push(
        `taskWorkflow.enable is not a boolean in project settings, ignoring`,
      );
    }
  }

  return { disableOnRepo, enable, diagnostics };
}

/**
 * Read the `taskWorkflow.git` block from the global and project settings.
 *
 * The project file overrides the global file key by key (trunk merges per
 * branch name as well), and the built-in defaults come last. An unknown value
 * for any key is a diagnostic that falls back to the default, so a repository
 * with a typo runs the documented behaviour instead of crashing. Never throws.
 */
export function readGitSettings(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): GitSettings {
  const diagnostics: string[] = [];
  const readFile = deps.readFileSync ?? readFileSync;
  const exists = deps.existsSync ?? existsSync;
  const { globalPath, projectPath } = settingsPaths(cwd, deps, exists);

  const globalGit = gitBlockOf(
    readSettingsJson(globalPath, readFile, diagnostics),
    "global",
    diagnostics,
  );
  const projectGit = gitBlockOf(
    readSettingsJson(projectPath, readFile, diagnostics),
    "project",
    diagnostics,
  );

  const profile = pickSetting({
    key: "profile",
    path: "profile",
    project: projectGit,
    global: globalGit,
    fallback: GIT_SETTINGS_DEFAULTS.profile,
    valid: (value) =>
      typeof value === "string" && value.trim() !== "" ? value.trim() : null,
    diagnostics,
  });

  const trunkMerge = pickSetting({
    key: "trunkMerge",
    path: "trunkMerge",
    project: projectGit,
    global: globalGit,
    fallback: GIT_SETTINGS_DEFAULTS.trunkMerge,
    valid: (value) =>
      typeof value === "string" &&
      (TRUNK_MERGE_MODES as readonly string[]).includes(value)
        ? (value as TrunkMergeMode)
        : null,
    diagnostics,
  });

  const projectTrunk = trunkBlockOf(projectGit.trunk, "project", diagnostics);
  const globalTrunk = trunkBlockOf(globalGit.trunk, "global", diagnostics);
  const trunk: TrunkSettings = {
    develop: pickSetting({
      key: "develop",
      path: "trunk.develop",
      project: projectTrunk,
      global: globalTrunk,
      fallback: GIT_SETTINGS_DEFAULTS.trunk.develop,
      // `false` means no develop branch; a non-empty string is that branch's
      // name. `true`, an empty string, or any other type is a diagnostic.
      valid: (value) =>
        value === false
          ? false
          : typeof value === "string" && value.trim() !== ""
            ? value.trim()
            : null,
      diagnostics,
    }),
    main: pickSetting({
      key: "main",
      path: "trunk.main",
      project: projectTrunk,
      global: globalTrunk,
      fallback: GIT_SETTINGS_DEFAULTS.trunk.main,
      valid: (value) =>
        typeof value === "string" && value.trim() !== "" ? value.trim() : null,
      diagnostics,
    }),
  };

  return { profile, trunk, trunkMerge, diagnostics };
}

/**
 * The `git` block of one settings file, or an empty block. A `git` key that is
 * not an object is a diagnostic, not a crash: the block reads as absent.
 */
function gitBlockOf(
  settings: Record<string, unknown> | null,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  const taskWorkflow = getTaskWorkflow(settings);
  if (!taskWorkflow || !("git" in taskWorkflow)) return {};
  const git = taskWorkflow.git;
  if (git && typeof git === "object" && !Array.isArray(git))
    return git as Record<string, unknown>;
  diagnostics.push(
    `taskWorkflow.git is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/** One trunk block of one settings file, or an empty block. */
function trunkBlockOf(
  raw: unknown,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  if (raw === undefined) return {};
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    return raw as Record<string, unknown>;
  diagnostics.push(
    `taskWorkflow.git.trunk is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/**
 * The phrase `pickSetting` puts between a setting's name and the offending
 * value in an unknown-value diagnostic. It is exported because the live line's
 * dedupe splits a diagnostic at it: one template writes the message and one
 * reader parses it, so the phrase is a shared constant rather than a string
 * that two modules have to keep spelling the same way.
 */
export const UNKNOWN_VALUE_MARKER = " has an unknown value ";

/**
 * One settings key, project over global over the built-in default. The first
 * scope that carries the key decides: a valid value wins, an invalid one is a
 * diagnostic and the built-in default, exactly as the repo gate treats a
 * malformed pattern list.
 */
function pickSetting<T>(o: {
  key: string;
  path: string;
  project: Record<string, unknown>;
  global: Record<string, unknown>;
  fallback: T;
  valid: (value: unknown) => T | null;
  diagnostics: string[];
  /** The dotted settings name a diagnostic names; the git block when absent. */
  label?: string;
}): T {
  const scopes: Array<["project" | "global", Record<string, unknown>]> = [
    ["project", o.project],
    ["global", o.global],
  ];
  for (const [scope, block] of scopes) {
    if (!(o.key in block)) continue;
    const value = o.valid(block[o.key]);
    if (value !== null) return value;
    o.diagnostics.push(
      `${o.label ?? `taskWorkflow.git.${o.path}`}${UNKNOWN_VALUE_MARKER}${JSON.stringify(block[o.key])} in ${scope} settings, ` +
        `using ${JSON.stringify(o.fallback)}`,
    );
    return o.fallback;
  }
  return o.fallback;
}

/**
 * The `status` block of one settings file, or an empty block. A `status` key
 * that is not an object is a diagnostic, not a crash: the block reads as absent.
 */
function statusBlockOf(
  settings: Record<string, unknown> | null,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  const taskWorkflow = getTaskWorkflow(settings);
  if (!taskWorkflow || !("status" in taskWorkflow)) return {};
  const status = taskWorkflow.status;
  if (status && typeof status === "object" && !Array.isArray(status))
    return status as Record<string, unknown>;
  diagnostics.push(
    `taskWorkflow.status is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/** The live-line detail level plus the diagnostics reading it produced. */
export interface StatusSettings {
  live: LiveDetail;
  diagnostics: string[];
}

/**
 * Read the `taskWorkflow.status.live` detail level from the global and project
 * settings. The project file overrides the global one, the built-in default
 * comes last, and an unknown value is one diagnostic that falls back to the
 * default, exactly as the git block treats a malformed key. Never throws.
 */
export function readStatusSettings(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): StatusSettings {
  const diagnostics: string[] = [];
  const readFile = deps.readFileSync ?? readFileSync;
  const exists = deps.existsSync ?? existsSync;
  const { globalPath, projectPath } = settingsPaths(cwd, deps, exists);
  const globalStatus = statusBlockOf(
    readSettingsJson(globalPath, readFile, diagnostics),
    "global",
    diagnostics,
  );
  const projectStatus = statusBlockOf(
    readSettingsJson(projectPath, readFile, diagnostics),
    "project",
    diagnostics,
  );
  const live = pickSetting({
    key: "live",
    path: "live",
    label: "taskWorkflow.status.live",
    project: projectStatus,
    global: globalStatus,
    fallback: DEFAULT_LIVE_DETAIL,
    valid: (value) => (isLiveDetail(value) ? value : null),
    diagnostics,
  });
  return { live, diagnostics };
}

/** The escalation ladder's light settings: the rung budgets, multiplier and redeploy bounds. */
export interface LadderSettings {
  /** Rung 2's wall-clock multiplier over the size-derived rung 1 budget. */
  rungTwoMultiplier: number;
  /** The smallest redeploy budget, as a percentage of the original budget. */
  redeployMinPercent: number;
  /** The largest redeploy budget, as a percentage of the original budget. */
  redeployMaxPercent: number;
  /** The rung 1 wall-clock budget in minutes by ticket size. */
  sizeMinutes: { s: number; m: number; l: number; xl: number };
}

/** The built-in ladder settings: rung 1 s 15/m 30/l 45/xl 60 minutes, rung 2 at 1.5x, redeploy 100-150%. */
export const LADDER_SETTINGS_DEFAULTS: LadderSettings = {
  rungTwoMultiplier: 1.5,
  redeployMinPercent: 100,
  redeployMaxPercent: 150,
  sizeMinutes: { s: 15, m: 30, l: 45, xl: 60 },
};

/** The loop's settings block, read through the same seam as the git block. */
export interface LoopSettings {
  ticketBudget: number;
  ladder: LadderSettings;
  diagnostics: string[];
}

/** The built-in loop settings: five extra tickets beyond the first review, and the ladder defaults. */
export const LOOP_SETTINGS_DEFAULTS: Omit<LoopSettings, "diagnostics"> = {
  ticketBudget: 5,
  ladder: LADDER_SETTINGS_DEFAULTS,
};

/**
 * The `loop` block of one settings file, or an empty block. A `loop` key that
 * is not an object is a diagnostic, not a crash: the block reads as absent.
 */
function loopBlockOf(
  settings: Record<string, unknown> | null,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  const taskWorkflow = getTaskWorkflow(settings);
  if (!taskWorkflow || !("loop" in taskWorkflow)) return {};
  const loop = taskWorkflow.loop;
  if (loop && typeof loop === "object" && !Array.isArray(loop))
    return loop as Record<string, unknown>;
  diagnostics.push(
    `taskWorkflow.loop is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/**
 * Read the `taskWorkflow.loop` block from the global and project settings.
 * The project file overrides the global file, the built-in default comes last,
 * and a malformed value is one diagnostic that falls back to the default,
 * exactly as the git block treats a malformed key. Never throws.
 */
export function readLoopSettings(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): LoopSettings {
  const diagnostics: string[] = [];
  const readFile = deps.readFileSync ?? readFileSync;
  const exists = deps.existsSync ?? existsSync;
  const { globalPath, projectPath } = settingsPaths(cwd, deps, exists);
  const globalLoop = loopBlockOf(
    readSettingsJson(globalPath, readFile, diagnostics),
    "global",
    diagnostics,
  );
  const projectLoop = loopBlockOf(
    readSettingsJson(projectPath, readFile, diagnostics),
    "project",
    diagnostics,
  );
  const ticketBudget = pickSetting({
    key: "ticketBudget",
    path: "ticketBudget",
    label: "taskWorkflow.loop.ticketBudget",
    project: projectLoop,
    global: globalLoop,
    fallback: LOOP_SETTINGS_DEFAULTS.ticketBudget,
    valid: (value) =>
      typeof value === "number" && Number.isInteger(value) && value >= 0
        ? value
        : null,
    diagnostics,
  });
  const ladder = readLadderBlock(projectLoop, globalLoop, diagnostics);
  return { ticketBudget, ladder, diagnostics };
}

/** The `ladder` block of one settings file's loop block, or an empty block. */
function ladderBlockOf(
  loop: Record<string, unknown>,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  if (!("ladder" in loop)) return {};
  const ladder = loop.ladder;
  if (isObject(ladder)) return ladder;
  diagnostics.push(
    `taskWorkflow.loop.ladder is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/** One `sizeMinutes` block out of a ladder block, or an empty block. */
function sizeMinutesBlockOf(
  ladder: Record<string, unknown>,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  if (!("sizeMinutes" in ladder)) return {};
  const block = ladder.sizeMinutes;
  if (isObject(block)) return block;
  diagnostics.push(
    `taskWorkflow.loop.ladder.sizeMinutes is not an object in ${scope} settings, using defaults`,
  );
  return {};
}

/** Read the ladder's light settings from the already-read loop blocks. */
function readLadderBlock(
  projectLoop: Record<string, unknown>,
  globalLoop: Record<string, unknown>,
  diagnostics: string[],
): LadderSettings {
  const projectLadder = ladderBlockOf(projectLoop, "project", diagnostics);
  const globalLadder = ladderBlockOf(globalLoop, "global", diagnostics);
  const positive = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : null;
  const rungTwoMultiplier = pickSetting({
    key: "rungTwoMultiplier",
    path: "rungTwoMultiplier",
    project: projectLadder,
    global: globalLadder,
    fallback: LADDER_SETTINGS_DEFAULTS.rungTwoMultiplier,
    valid: positive,
    diagnostics,
    label: "taskWorkflow.loop.ladder.rungTwoMultiplier",
  });
  let redeployMinPercent = pickSetting({
    key: "redeployMinPercent",
    path: "redeployMinPercent",
    project: projectLadder,
    global: globalLadder,
    fallback: LADDER_SETTINGS_DEFAULTS.redeployMinPercent,
    valid: positive,
    diagnostics,
    label: "taskWorkflow.loop.ladder.redeployMinPercent",
  });
  let redeployMaxPercent = pickSetting({
    key: "redeployMaxPercent",
    path: "redeployMaxPercent",
    project: projectLadder,
    global: globalLadder,
    fallback: LADDER_SETTINGS_DEFAULTS.redeployMaxPercent,
    valid: positive,
    diagnostics,
    label: "taskWorkflow.loop.ladder.redeployMaxPercent",
  });
  if (redeployMinPercent > redeployMaxPercent) {
    diagnostics.push(
      `taskWorkflow.loop.ladder.redeployMinPercent (${redeployMinPercent}) exceeds ` +
        `taskWorkflow.loop.ladder.redeployMaxPercent (${redeployMaxPercent}), using defaults`,
    );
    redeployMinPercent = LADDER_SETTINGS_DEFAULTS.redeployMinPercent;
    redeployMaxPercent = LADDER_SETTINGS_DEFAULTS.redeployMaxPercent;
  }
  const projectSizes = sizeMinutesBlockOf(
    projectLadder,
    "project",
    diagnostics,
  );
  const globalSizes = sizeMinutesBlockOf(globalLadder, "global", diagnostics);
  const sizeMinutes = { ...LADDER_SETTINGS_DEFAULTS.sizeMinutes };
  for (const size of ["s", "m", "l", "xl"] as const) {
    sizeMinutes[size] = pickSetting({
      key: size,
      path: `sizeMinutes.${size}`,
      project: projectSizes,
      global: globalSizes,
      fallback: LADDER_SETTINGS_DEFAULTS.sizeMinutes[size],
      valid: positive,
      diagnostics,
      label: `taskWorkflow.loop.ladder.sizeMinutes.${size}`,
    });
  }
  return {
    rungTwoMultiplier,
    redeployMinPercent,
    redeployMaxPercent,
    sizeMinutes,
  };
}

/**
 * Read just the escalation ladder settings through the shared settings seam,
 * beside the ticket budget. Never throws.
 */
export function readLadderSettings(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): LadderSettings {
  return readLoopSettings(cwd, deps).ladder;
}

/** One entry of a map-valued settings key, in the settings file's key order. */
export interface SettingsMapEntry {
  /** The key as written in the settings file. */
  name: string;
  /** The entry's raw value: a string, null, or an entry object such as a timeout block. */
  value: unknown;
}

/** One map-valued settings key's entries plus the diagnostics reading it produced. */
export interface SettingsMap {
  entries: SettingsMapEntry[];
  diagnostics: string[];
}

/** The bare key under `taskWorkflow`; a dotted `taskWorkflow.<key>` reads the same. */
function taskWorkflowKey(key: string): string {
  const trimmed = key.trim();
  const prefix = "taskWorkflow.";
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

/**
 * Whether a key name is a canonical array index. `JSON.parse` moves such keys
 * to the front of the object in numeric order, so a map entry named this way
 * does not keep the file's key order. Names like `01`, `-1`, and `1.5` are
 * ordinary string keys and keep their place.
 */
function isIntegerLikeKey(name: string): boolean {
  if (!/^(0|[1-9]\d*)$/.test(name)) return false;
  const value = Number(name);
  return value >= 0 && value <= 4294967294;
}

/**
 * Whether a map entry value is one the shared shape accepts: a string, `null`
 * (which explicitly silences a key's meaning, such as a missing command
 * warning), or an entry object (such as a command with a timeout). Every other
 * value is malformed and the entry is skipped.
 */
function isSettingsMapValue(value: unknown): boolean {
  return value === null || typeof value === "string" || isObject(value);
}

/**
 * The map block of one settings file for `key` under `taskWorkflow`, or an
 * empty block. A block that is not an object is a diagnostic, not a crash: the
 * block reads as absent, through the same failure shape the other blocks use.
 */
function settingsMapBlockOf(
  settings: Record<string, unknown> | null,
  key: string,
  scope: "global" | "project",
  diagnostics: string[],
): Record<string, unknown> {
  const taskWorkflow = getTaskWorkflow(settings);
  if (!taskWorkflow || !(key in taskWorkflow)) return {};
  const block = taskWorkflow[key];
  if (isObject(block)) return block;
  diagnostics.push(
    `taskWorkflow.${key} is not an object in ${scope} settings, ignoring`,
  );
  return {};
}

/**
 * Read one map-valued settings key under `taskWorkflow` from the global and
 * project settings files: the shape both `taskWorkflow.commands` and
 * `taskWorkflow.models` use. Entries come back in the settings file's key
 * order; a name the project file names is the project's entry and keeps its
 * place, and a name only the global file names follows in the global file's
 * order. Project settings win with no guard. Never throws.
 */
export function readSettingsMap(
  cwd: string,
  key: string,
  deps: ReadGateConfigDeps = {},
): SettingsMap {
  const diagnostics: string[] = [];
  const readFile = deps.readFileSync ?? readFileSync;
  const exists = deps.existsSync ?? existsSync;
  const { globalPath, projectPath } = settingsPaths(cwd, deps, exists);
  const name = taskWorkflowKey(key);
  const project = settingsMapBlockOf(
    readSettingsJson(projectPath, readFile, diagnostics),
    name,
    "project",
    diagnostics,
  );
  const global = settingsMapBlockOf(
    readSettingsJson(globalPath, readFile, diagnostics),
    name,
    "global",
    diagnostics,
  );

  const entries: SettingsMapEntry[] = [];
  const seen = new Set<string>();
  const label = `taskWorkflow.${name}`;
  const append = (
    scope: "project" | "global",
    block: Record<string, unknown>,
  ): void => {
    for (const [entryName, value] of Object.entries(block)) {
      if (scope === "global" && seen.has(entryName)) continue;
      if (!isSettingsMapValue(value)) {
        diagnostics.push(
          `${label}.${entryName}${UNKNOWN_VALUE_MARKER}${JSON.stringify(value)} in ${scope} settings, ` +
            `skipping the entry`,
        );
        // The first scope that carries the key decides: a malformed project
        // entry still shadows the global entry of the same name.
        seen.add(entryName);
        continue;
      }
      if (isIntegerLikeKey(entryName)) {
        diagnostics.push(
          `${label}.${entryName} is an integer-like key name in ${scope} settings, ` +
            `so the file's key order is not preserved for it`,
        );
      }
      entries.push({ name: entryName, value });
      seen.add(entryName);
    }
  };
  append("project", project);
  append("global", global);
  return { entries, diagnostics };
}

function readSettingsJson(
  path: string,
  readFile: (p: string, encoding: "utf-8") => string,
  diagnostics: string[],
): Record<string, unknown> | null {
  try {
    const content = readFile(path, "utf-8");
    return JSON.parse(content) as Record<string, unknown>;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      diagnostics.push(
        `failed to read settings ${path}: ${(e as Error).message}`,
      );
    }
    return null;
  }
}

function getTaskWorkflow(
  settings: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!settings) return null;
  const taskWorkflow = settings.taskWorkflow;
  if (
    taskWorkflow &&
    typeof taskWorkflow === "object" &&
    !Array.isArray(taskWorkflow)
  ) {
    return taskWorkflow as Record<string, unknown>;
  }
  return null;
}

function validateRegexArray(
  patterns: unknown[],
  diagnostics: string[],
): string[] {
  const valid: string[] = [];
  for (const pattern of patterns) {
    if (typeof pattern !== "string") {
      diagnostics.push(
        `non-string disableOnRepo entry skipped: ${JSON.stringify(pattern)}`,
      );
      continue;
    }
    try {
      new RegExp(pattern);
      valid.push(pattern);
    } catch (e) {
      diagnostics.push(
        `invalid regex skipped: "${pattern}": ${(e as Error).message}`,
      );
    }
  }
  return valid;
}

/**
 * Convenience entry point: read origin and config, then apply the gate
 * truth table.
 *
 * Returns `{ active, reason, diagnostics }`, merging any config diagnostics
 * with diagnostics from `isWorkRepo`. Never throws.
 */
export function resolveGate(
  cwd: string,
  deps: ResolveGateDeps = {},
): ResolveGateResult {
  const origin = readOriginRemote(cwd, deps);
  const config = readGateConfig(cwd, deps);
  const decision = isWorkRepo(origin, config.disableOnRepo, config.enable);
  const diagnostics = [
    ...(config.diagnostics ?? []),
    ...(decision.diagnostics ?? []),
  ];
  return {
    active: decision.active,
    reason: decision.reason,
    diagnostics,
  };
}

/**
 * Decide whether the gate is active for the given normalized origin,
 * disableOnRepo patterns, and local enable override.
 *
 * `enable` is authoritative and means what it says:
 *   - `true`  -> gate inactive (package forced on), patterns ignored
 *   - `false` -> gate active (package forced off), patterns ignored
 *   - undefined -> fall back to disableOnRepo patterns: a match gates the
 *     repo (work repo), a non-match loads it (personal repo).
 *
 * Truth table:
 *
 * | enable     | patterns match | active | meaning                       |
 * | ---------- | ------------- | ------ | ----------------------------- |
 * | true       | *             | false  | forced on locally             |
 * | false      | *             | true   | forced off locally            |
 * | undefined  | yes           | true   | work repo (auto-gated)        |
 * | undefined  | no            | false  | personal repo (auto-loaded)  |
 * | undefined  | (empty)       | false  | gate disabled globally        |
 */
export function isWorkRepo(
  origin: string | null,
  patterns: string[],
  enable?: boolean,
): GateResult {
  if (enable === true) {
    return { active: false, reason: "forced on locally (project.enable=true)" };
  }
  if (enable === false) {
    return {
      active: true,
      reason: "forced off locally (project.enable=false)",
    };
  }

  if (patterns.length === 0) {
    return { active: false, reason: "no disableOnRepo patterns" };
  }

  const diagnostics: string[] = [];
  let normalized: string | null = null;
  if (origin && origin.trim().length > 0) {
    normalized = normalizeRemote(origin);
  }

  let matches = false;
  for (const pattern of patterns) {
    try {
      const re = new RegExp(pattern);
      if (normalized !== null && re.test(normalized)) {
        matches = true;
        break;
      }
    } catch (e) {
      diagnostics.push(
        `invalid regex skipped: "${pattern}": ${(e as Error).message}`,
      );
    }
  }

  if (matches) {
    return {
      active: true,
      reason: "work repo matched disableOnRepo pattern",
      diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
    };
  }

  return {
    active: false,
    reason: "personal repo (no disableOnRepo match)",
    diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
  };
}
