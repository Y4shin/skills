/**
 * The dependency seams of the crit integration module.
 *
 * Every file-system, process, platform and network access the module makes
 * comes through one `CritDeps` bundle, so the binary resolver, the session
 * lifecycle and the comment functions are testable against a fake crit
 * process. `nodeCritDeps` is the production bundle: the one place real node
 * modules and the host platform are touched.
 */

import { execFile, spawn as spawnChild } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { decodeText } from "../core/encoding.js";
import type { WarningMessage, WarningMessageOptions } from "../warning.js";

/** What one crit command run to completion reported. */
export interface CritRunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * One long-lived crit process. A review round blocks in the foreground until
 * the reviewer finishes it, so the module holds the process open in the
 * background and watches its stderr for the started line and the approved
 * line.
 */
export interface CritProcess {
  /** Resolves once the process exits. */
  readonly exit: Promise<CritRunResult>;
  /** The stderr text the process has written so far. */
  stderr(): string;
  /**
   * Subscribe to stderr output. The handler is called with the text already
   * written, then with each new chunk, so a subscriber never misses a line
   * that raced the subscription.
   */
  onStderr(handler: (chunk: string) => void): void;
  /** Stop the process. */
  kill(): void;
}

export interface CritSpawnOptions {
  cwd?: string;
}

/** Run one argv command to completion. */
export type CritRun = (
  command: string,
  args: string[],
  options?: { cwd?: string },
) => Promise<CritRunResult>;

/** Start one long-lived process. */
export type CritSpawn = (
  command: string,
  args: string[],
  options?: CritSpawnOptions,
) => CritProcess;

/** The file-system seam: every read and write the module makes goes through it. */
export interface CritFs {
  exists(path: string): boolean;
  readText(path: string): string;
  /** Write bytes to a file, creating its parent directory; `mode` sets the permission bits. */
  writeBytes(path: string, data: Uint8Array, mode?: number): void;
  mkdirp(path: string): void;
}

/** Every seam the crit integration module reads the host through. */
export interface CritDeps {
  run: CritRun;
  spawn: CritSpawn;
  /** Locate a program on PATH; null when it is not there. */
  which(name: string): string | null;
  fs: CritFs;
  /** The host platform, as node's `process.platform`. */
  platform: string;
  /** The host architecture, as node's `process.arch`. */
  arch: string;
  /** One environment variable's value. */
  env(name: string): string | undefined;
  homeDir(): string;
  /** Fetch one text resource from the network. */
  fetchText(url: string): Promise<string>;
  /** Fetch one binary resource from the network. */
  fetchBytes(url: string): Promise<Uint8Array>;
  /** Ask the operator a yes/no question. */
  confirm(title: string, message: string): Promise<boolean>;
  /** The session's message seam; the round-finish report goes through it in a live session. */
  sendMessage?: (
    message: WarningMessage,
    options?: WarningMessageOptions,
  ) => void | Promise<void>;
  /** True in a live session; absent or false sends no message. */
  live?: boolean;
}

// ─── The production bundle ────────────────────────────────────────────────────

function nodeRun(
  command: string,
  args: string[],
  options?: { cwd?: string },
): Promise<CritRunResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd: options?.cwd, encoding: "utf-8", maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ code: 0, stdout: stdout ?? "", stderr: stderr ?? "" });
          return;
        }
        const rawCode = (error as { code?: unknown }).code;
        const code = typeof rawCode === "number" ? rawCode : 1;
        const detail = typeof rawCode === "string" ? `${error.message}\n` : "";
        resolve({
          code,
          stdout: stdout ?? "",
          stderr: `${detail}${stderr ?? ""}`,
        });
      },
    );
  });
}

function nodeSpawn(
  command: string,
  args: string[],
  options?: CritSpawnOptions,
): CritProcess {
  const child = spawnChild(command, args, {
    cwd: options?.cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderrText = "";
  let stdoutText = "";
  const handlers: Array<(chunk: string) => void> = [];
  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf-8");
    stderrText += text;
    for (const handler of handlers) handler(text);
  });
  child.stdout?.on("data", (chunk: Buffer) => {
    stdoutText += chunk.toString("utf-8");
  });
  const exit = new Promise<CritRunResult>((resolve) => {
    child.on("error", (error) => {
      resolve({
        code: 1,
        stdout: stdoutText,
        stderr: `${stderrText}${error.message}`,
      });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout: stdoutText, stderr: stderrText });
    });
  });
  return {
    exit,
    stderr: () => stderrText,
    onStderr(handler) {
      handlers.push(handler);
      if (stderrText !== "") handler(stderrText);
    },
    kill() {
      child.kill();
    },
  };
}

function nodeWhich(name: string): string | null {
  const pathValue = process.env.PATH ?? "";
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
          .split(";")
          .filter((ext) => ext !== "")
      : [""];
  for (const dir of pathValue.split(delimiter)) {
    if (dir === "") continue;
    for (const extension of extensions) {
      const candidate = join(dir, name + extension);
      try {
        if (!statSync(candidate).isFile()) continue;
        if (process.platform !== "win32") {
          accessSync(candidate, fsConstants.X_OK);
        }
        return candidate;
      } catch {
        /* keep looking */
      }
    }
  }
  return null;
}

const nodeFs: CritFs = {
  exists: (path) => existsSync(path),
  readText: (path) => decodeText(readFileSync(path)),
  writeBytes: (path, data, mode) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, mode !== undefined ? { mode } : undefined);
    if (mode !== undefined) chmodSync(path, mode);
  },
  mkdirp: (path) => {
    mkdirSync(path, { recursive: true });
  },
};

/** The host-facing seams the tool layer owns and hands to the production bundle. */
export interface CritHostSeams {
  confirm(title: string, message: string): Promise<boolean>;
  sendMessage?: CritDeps["sendMessage"];
  live?: boolean;
}

async function nodeFetch(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`GET ${url} answered ${response.status}`);
  }
  return response;
}

/** Build the production dependency bundle over real node modules and the network. */
export function nodeCritDeps(seams: CritHostSeams): CritDeps {
  return {
    run: nodeRun,
    spawn: nodeSpawn,
    which: nodeWhich,
    fs: nodeFs,
    platform: process.platform,
    arch: process.arch,
    env: (name) => process.env[name],
    homeDir: () => homedir(),
    fetchText: async (url) => (await nodeFetch(url)).text(),
    fetchBytes: async (url) =>
      new Uint8Array(await (await nodeFetch(url)).arrayBuffer()),
    confirm: seams.confirm,
    ...(seams.sendMessage !== undefined
      ? { sendMessage: seams.sendMessage }
      : {}),
    ...(seams.live !== undefined ? { live: seams.live } : {}),
  };
}
