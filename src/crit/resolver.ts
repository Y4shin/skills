/**
 * The crit binary resolver: locate a crit binary, verify it is really crit,
 * check its version against the accepted range, and when it is missing or
 * unusable, download the matching release into the per-platform user cache.
 *
 * Crit (https://github.com/tomasz-tomczyk/crit) shares its name with the CRIU
 * image tool, which answers `--version` with `4.1.1` rather than a `crit`
 * line; a binary that does not identify as crit is rejected and never used.
 * The accepted range is measured on crit 0.25.1: the floor is the release
 * whose assets the downloads pin, the ceiling is the first 1.x release, whose
 * CLI may differ.
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import type { CritDeps } from "./deps.js";

export const CRIT_MIN_VERSION = "0.25.1";
export const CRIT_MAX_VERSION_EXCLUSIVE = "1.0.0";
/** The release whose assets a download fetches: the accepted range floor. */
export const CRIT_RELEASE_VERSION = CRIT_MIN_VERSION;
export const CRIT_RELEASES_URL =
  "https://github.com/tomasz-tomczyk/crit/releases/download";

/** The settled abort message when the operator refuses the download. */
export const CRIT_DOWNLOAD_REFUSED_MESSAGE =
  "crit was not downloaded: the user rejected the download. Abort this run and report that it cannot continue without crit. The user can install crit themselves, or tell you to retry and approve the download.";

/** A crit binary that passed the identity and version checks. */
export interface ResolvedCrit {
  binaryPath: string;
  version: string;
}

type CandidateVerdict =
  | { kind: "usable"; version: string }
  | { kind: "not-crit"; detail: string }
  | { kind: "out-of-range"; detail: string };

function compareVersions(a: string, b: string): number {
  const left = a.split(".").map((part) => Number(part));
  const right = b.split(".").map((part) => Number(part));
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function inAcceptedRange(version: string): boolean {
  return (
    compareVersions(version, CRIT_MIN_VERSION) >= 0 &&
    compareVersions(version, CRIT_MAX_VERSION_EXCLUSIVE) < 0
  );
}

/** The canonical per-platform user cache holding the managed crit binary. */
function managedCritDir(deps: CritDeps): string {
  switch (deps.platform) {
    case "darwin":
      return join(
        deps.homeDir(),
        "Library",
        "Caches",
        "pi-task-workflow",
        "crit",
      );
    case "win32":
      return join(
        deps.env("LOCALAPPDATA") ?? join(deps.homeDir(), "AppData", "Local"),
        "pi-task-workflow",
        "crit",
      );
    default:
      return join(
        deps.env("XDG_CACHE_HOME") ?? join(deps.homeDir(), ".cache"),
        "pi-task-workflow",
        "crit",
      );
  }
}

function managedCritPath(deps: CritDeps): string {
  return join(
    managedCritDir(deps),
    deps.platform === "win32" ? "crit.exe" : "crit",
  );
}

/** The published release asset for a platform and architecture, or null. */
export function critAssetName(platform: string, arch: string): string | null {
  const archName = arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : null;
  if (archName === null) return null;
  if (platform === "linux") return `crit-linux-${archName}`;
  if (platform === "darwin") return `crit-darwin-${archName}`;
  if (platform === "win32") return `crit-windows-${archName}.exe`;
  return null;
}

async function probe(
  deps: CritDeps,
  binaryPath: string,
): Promise<CandidateVerdict> {
  const result = await deps.run(binaryPath, ["--version"]);
  const text = `${result.stdout}\n${result.stderr}`.trim();
  const firstLine = text.split(/\r?\n/)[0]?.trim() ?? "";
  if (result.code !== 0 || !/^crit\s+\S+/.test(firstLine)) {
    return {
      kind: "not-crit",
      detail: `${binaryPath} is not crit: its --version printed ${JSON.stringify(firstLine)}`,
    };
  }
  const match = /^crit\s+v?(\d+\.\d+\.\d+)\b/.exec(firstLine);
  if (!match) {
    return {
      kind: "out-of-range",
      detail: `${binaryPath} reports ${JSON.stringify(firstLine)}, outside the accepted range >=${CRIT_MIN_VERSION} <${CRIT_MAX_VERSION_EXCLUSIVE}`,
    };
  }
  const version = match[1];
  if (!inAcceptedRange(version)) {
    return {
      kind: "out-of-range",
      detail: `${binaryPath} is crit ${version}, outside the accepted range >=${CRIT_MIN_VERSION} <${CRIT_MAX_VERSION_EXCLUSIVE}`,
    };
  }
  return { kind: "usable", version };
}

function parseChecksums(text: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/.exec(line);
    if (match) checksums.set(match[2], match[1].toLowerCase());
  }
  return checksums;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function downloadCrit(deps: CritDeps): Promise<ResolvedCrit> {
  const asset = critAssetName(deps.platform, deps.arch);
  if (asset === null) {
    throw new Error(
      `no published crit binary for ${deps.platform}/${deps.arch}`,
    );
  }
  const allowed = await deps.confirm(
    "Download crit",
    `The task workflow is trying to download crit ${CRIT_RELEASE_VERSION} for review workflows; allow?`,
  );
  if (!allowed) throw new Error(CRIT_DOWNLOAD_REFUSED_MESSAGE);

  const release = `${CRIT_RELEASES_URL}/v${CRIT_RELEASE_VERSION}`;
  const checksums = parseChecksums(
    await deps.fetchText(`${release}/checksums.txt`),
  );
  const expected = checksums.get(asset);
  if (expected === undefined) {
    throw new Error(
      `the published crit ${CRIT_RELEASE_VERSION} checksums do not list ${asset}`,
    );
  }
  const bytes = await deps.fetchBytes(`${release}/${asset}`);
  const actual = sha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(
      `the downloaded ${asset} does not match the published checksum: expected ${expected}, got ${actual}`,
    );
  }

  const target = managedCritPath(deps);
  deps.fs.writeBytes(target, bytes, 0o755);
  return { binaryPath: target, version: CRIT_RELEASE_VERSION };
}

/**
 * Resolve the crit binary every crit-backed call runs through: the first
 * usable binary on PATH or in the managed cache, otherwise a verified
 * download into the managed cache.
 */
export async function resolveCrit(deps: CritDeps): Promise<ResolvedCrit> {
  const managed = managedCritPath(deps);
  const candidates: string[] = [];
  const onPath = deps.which("crit");
  if (onPath !== null) candidates.push(onPath);
  if (!candidates.includes(managed) && deps.fs.exists(managed)) {
    candidates.push(managed);
  }

  const refusals: string[] = [];
  for (const candidate of candidates) {
    const verdict = await probe(deps, candidate);
    if (verdict.kind === "usable") {
      return { binaryPath: candidate, version: verdict.version };
    }
    refusals.push(verdict.detail);
  }

  try {
    return await downloadCrit(deps);
  } catch (error) {
    // The consent refusal is the settled abort message verbatim: the caller
    // reports it rather than wrapping it in resolver detail.
    if (
      error instanceof Error &&
      error.message === CRIT_DOWNLOAD_REFUSED_MESSAGE
    ) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    const why = refusals.length > 0 ? `${refusals.join("; ")}; ` : "";
    throw new Error(`cannot resolve crit: ${why}download failed: ${reason}`);
  }
}
