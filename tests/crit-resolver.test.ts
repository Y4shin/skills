/**
 * The crit binary resolver: a binary that is not crit is rejected, a version
 * outside the accepted range is refused, and a download verifies against the
 * published checksums and lands in the per-platform user cache after consent.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  CRIT_DOWNLOAD_REFUSED_MESSAGE,
  resolveCrit,
} from "../src/crit/index.js";
import { fakeCrit } from "./lib/crit-fakes.js";

const MANAGED_LINUX = join(
  "/home/tester",
  ".cache",
  "pi-task-workflow",
  "crit",
  "crit",
);

describe("resolveCrit: identity and version", () => {
  test("accepts the recorded crit 0.25.1 version output with its tagline line", async () => {
    const version = readFileSync(
      join(process.cwd(), "tests", "fixtures", "crit", "version.txt"),
      "utf-8",
    );
    const fake = fakeCrit({
      onPath: "/usr/local/bin/crit",
      versions: { "/usr/local/bin/crit": version },
    });

    await expect(resolveCrit(fake.deps)).resolves.toEqual({
      binaryPath: "/usr/local/bin/crit",
      version: "0.25.1",
    });
  });

  test("rejects a binary that is not crit and uses the managed copy instead", async () => {
    const fake = fakeCrit({
      onPath: "/usr/bin/crit",
      disk: { [MANAGED_LINUX]: "managed crit" },
      versions: {
        "/usr/bin/crit": "4.1.1",
        [MANAGED_LINUX]: "crit 0.25.1 (2026-12-24, 357ff03)",
      },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved).toEqual({
      binaryPath: MANAGED_LINUX,
      version: "0.25.1",
    });
    expect(fake.confirms).toHaveLength(0);
    expect(fake.fetches).toHaveLength(0);
  });

  test("rejects a non-crit binary with no usable alternative and names the rejection", async () => {
    const fake = fakeCrit({
      onPath: "/usr/bin/crit",
      versions: { "/usr/bin/crit": "4.1.1" },
      allowDownload: true,
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /\/usr\/bin\/crit is not crit.*download failed/s,
    );
  });

  test("refuses a crit binary older than the accepted range", async () => {
    const fake = fakeCrit({
      onPath: "/usr/bin/crit",
      versions: { "/usr/bin/crit": "crit 0.20.0 (2025-01-01, abc1234)" },
      allowDownload: true,
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /crit 0\.20\.0, outside the accepted range >=0\.25\.1 <1\.0\.0/,
    );
  });

  test("refuses a crit binary newer than the accepted range", async () => {
    const fake = fakeCrit({
      onPath: "/opt/crit/crit",
      versions: { "/opt/crit/crit": "crit 1.0.0" },
      allowDownload: true,
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /outside the accepted range >=0\.25\.1 <1\.0\.0/,
    );
  });

  test("a dev build is not a release version in the accepted range", async () => {
    const fake = fakeCrit({
      onPath: "/opt/crit/crit",
      versions: { "/opt/crit/crit": "crit dev" },
      allowDownload: true,
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /outside the accepted range >=0\.25\.1 <1\.0\.0/,
    );
  });

  test("uses a crit binary on PATH whose version is in the accepted range without downloading", async () => {
    const fake = fakeCrit({
      onPath: "/usr/local/bin/crit",
      versions: { "/usr/local/bin/crit": "crit v0.25.1 (2026-12-24, 357ff03)" },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved).toEqual({
      binaryPath: "/usr/local/bin/crit",
      version: "0.25.1",
    });
    expect(fake.confirms).toHaveLength(0);
    expect(fake.fetches).toHaveLength(0);
  });

  test("a binary that fails its version probe is rejected as not crit", async () => {
    const fake = fakeCrit({ onPath: "/usr/bin/crit", allowDownload: true });
    const originalRun = fake.deps.run;
    fake.deps.run = async (command, args, options) => {
      const result = await originalRun(command, args, options);
      if (command === "/usr/bin/crit") {
        return { code: 2, stdout: "", stderr: "not a program" };
      }
      return result;
    };

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /\/usr\/bin\/crit is not crit/,
    );
  });
});

const LINUX_ASSET = new TextEncoder().encode("crit-linux-amd64 binary");
const DARWIN_ASSET = new TextEncoder().encode("crit-darwin-arm64 binary");
const WINDOWS_ASSET = new TextEncoder().encode("crit-windows-amd64 binary");

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function checksumsFor(entries: Record<string, Uint8Array>): string {
  return (
    Object.entries(entries)
      .map(([name, bytes]) => `${sha256Hex(bytes)}  ${name}`)
      .join("\n") + "\n"
  );
}

describe("resolveCrit: download and verification", () => {
  test("verifies the release asset against the published checksums and stores it in the user cache", async () => {
    const fake = fakeCrit({
      platform: "linux",
      arch: "x64",
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved).toEqual({
      binaryPath: MANAGED_LINUX,
      version: "0.25.1",
    });
    expect(fake.confirms).toHaveLength(1);
    expect(fake.confirms[0].message).toMatch(/download crit/i);
    expect(fake.fetches).toEqual([
      "https://github.com/tomasz-tomczyk/crit/releases/download/v0.25.1/checksums.txt",
      "https://github.com/tomasz-tomczyk/crit/releases/download/v0.25.1/crit-linux-amd64",
    ]);
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0].path).toBe(MANAGED_LINUX);
    expect(fake.writes[0].mode).toBe(0o755);
    expect(Array.from(fake.writes[0].data)).toEqual(Array.from(LINUX_ASSET));
    // Nothing was added to PATH, and nothing on PATH was ever invoked bare.
    expect(fake.calls.every((call) => call.command !== "crit")).toBe(true);
  });

  test("asks for consent before fetching anything", async () => {
    const fake = fakeCrit({
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    await resolveCrit(fake.deps);

    expect(fake.confirms).toHaveLength(1);
    expect(fake.fetches).toHaveLength(2);
  });

  test("refuses a download whose bytes do not match the published checksum and writes nothing", async () => {
    const tampered = new TextEncoder().encode("tampered binary");
    const fake = fakeCrit({
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": tampered },
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /does not match the published checksum/,
    );
    expect(fake.writes).toHaveLength(0);
  });

  test("a download with no published checksum entry for the asset fails and writes nothing", async () => {
    const fake = fakeCrit({
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-arm64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /checksums do not list crit-linux-amd64/,
    );
    expect(fake.writes).toHaveLength(0);
  });

  test("re-downloads over a managed copy whose version fell out of the accepted range", async () => {
    const fake = fakeCrit({
      disk: { [MANAGED_LINUX]: "old managed crit" },
      versions: { [MANAGED_LINUX]: "crit 0.20.0" },
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved).toEqual({
      binaryPath: MANAGED_LINUX,
      version: "0.25.1",
    });
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0].path).toBe(MANAGED_LINUX);
  });

  test("replaces an out-of-range binary with the downloaded accepted release", async () => {
    const fake = fakeCrit({
      onPath: "/usr/bin/crit",
      versions: { "/usr/bin/crit": "crit 0.20.0" },
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved).toEqual({
      binaryPath: MANAGED_LINUX,
      version: "0.25.1",
    });
  });

  test("stores the macOS asset under the Caches directory", async () => {
    const expected = join(
      "/Users/tester",
      "Library",
      "Caches",
      "pi-task-workflow",
      "crit",
      "crit",
    );
    const fake = fakeCrit({
      platform: "darwin",
      arch: "arm64",
      homeDir: "/Users/tester",
      allowDownload: true,
      checksums: checksumsFor({ "crit-darwin-arm64": DARWIN_ASSET }),
      assets: { "crit-darwin-arm64": DARWIN_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved.binaryPath).toBe(expected);
    expect(fake.writes[0].path).toBe(expected);
    expect(fake.fetches[1]).toBe(
      "https://github.com/tomasz-tomczyk/crit/releases/download/v0.25.1/crit-darwin-arm64",
    );
  });

  test("stores the Windows asset under LOCALAPPDATA with the .exe name", async () => {
    const expected = join(
      "D:\\LocalAppData",
      "pi-task-workflow",
      "crit",
      "crit.exe",
    );
    const fake = fakeCrit({
      platform: "win32",
      arch: "x64",
      homeDir: "C:\\Users\\tester",
      env: { LOCALAPPDATA: "D:\\LocalAppData" },
      allowDownload: true,
      checksums: checksumsFor({ "crit-windows-amd64.exe": WINDOWS_ASSET }),
      assets: { "crit-windows-amd64.exe": WINDOWS_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved.binaryPath).toBe(expected);
    expect(fake.writes[0].path).toBe(expected);
    expect(fake.fetches[1]).toBe(
      "https://github.com/tomasz-tomczyk/crit/releases/download/v0.25.1/crit-windows-amd64.exe",
    );
  });

  test("honours XDG_CACHE_HOME on Linux and adds nothing to PATH", async () => {
    const env = { XDG_CACHE_HOME: "/xdg/cache", PATH: "/usr/bin:/bin" };
    const fake = fakeCrit({
      env,
      allowDownload: true,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    const resolved = await resolveCrit(fake.deps);

    expect(resolved.binaryPath).toBe(
      join("/xdg/cache", "pi-task-workflow", "crit", "crit"),
    );
    expect(env).toEqual({
      XDG_CACHE_HOME: "/xdg/cache",
      PATH: "/usr/bin:/bin",
    });
  });

  test("refuses a platform with no published crit binary", async () => {
    const fake = fakeCrit({
      platform: "plan9",
      arch: "x64",
      allowDownload: true,
    });

    await expect(resolveCrit(fake.deps)).rejects.toThrow(
      /no published crit binary for plan9\/x64/,
    );
    expect(fake.confirms).toHaveLength(0);
  });
});

describe("resolveCrit: download consent", () => {
  test("declining the download confirmation fails the call with the settled abort message", async () => {
    const fake = fakeCrit({
      onPath: "/usr/bin/crit",
      versions: { "/usr/bin/crit": "4.1.1" },
      allowDownload: false,
      checksums: checksumsFor({ "crit-linux-amd64": LINUX_ASSET }),
      assets: { "crit-linux-amd64": LINUX_ASSET },
    });

    let thrown: unknown;
    try {
      await resolveCrit(fake.deps);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toBe(CRIT_DOWNLOAD_REFUSED_MESSAGE);
    expect(message).toMatch(/rejected the download/);
    expect(message).toMatch(/abort this run/i);
    expect(message).toMatch(/cannot continue without crit/);
    expect(message).toMatch(/install crit/);
    expect(message).toMatch(/retry and approve/);
    expect(fake.confirms).toHaveLength(1);
    expect(fake.fetches).toHaveLength(0);
    expect(fake.writes).toHaveLength(0);
  });
});
