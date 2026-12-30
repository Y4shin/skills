import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { writeArchitecture, type Architecture } from "../src/arch/model.js";
import { ALWAYS_DECLARED, CLOSER } from "../src/disclosure.js";
import { createTools } from "../src/pi.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "arch-validate-tool-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function oneUnitArchitecture(
  rootDir: string,
  basis = "app-basis",
): Architecture {
  return {
    rootDir,
    describedCommit: "0123456789abcdef0123456789abcdef01234567",
    rootData: {
      type: "architecture",
      version: 1,
      described_commit: "0123456789abcdef0123456789abcdef01234567",
    },
    overview: "One unit.",
    units: {
      app: {
        id: "app",
        name: "app",
        parent: "",
        path: "",
        selectors: [{ form: "path-prefix", value: "src" }],
        declaredRelationships: [],
        intendedApi: ["main"],
        externalRules: { allow: [], forbid: [] },
        exceptions: [],
        undeclaredEdges: [],
        proseBasis: basis,
        extra: {},
        sections: {
          responsibility: "The application.",
          boundary: "No tooling.",
          rationale: "One entry.",
          owns: ["the application code"],
          doesNotOwn: [],
          provides: ["the entry point (main)"],
          relationships: [],
          observed: ["no outgoing dependency on another unit"],
        },
      },
    },
  };
}

function ctx(active: string[], directory: string) {
  return {
    directory,
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      active.splice(0, active.length, ...names);
    },
  };
}

function toolResult(result: unknown): {
  text: string;
  details: { ok: boolean; refusals: Array<{ rule: string; detail: string }> };
} {
  return result as never;
}

describe("arch_validate tool", () => {
  test("validates a description directory and reports accept with no refusals", async () => {
    const repo = tempDir();
    writeArchitecture(
      join(repo, "arch"),
      oneUnitArchitecture(join(repo, "arch")),
    );
    const tools = createTools();
    const result = toolResult(
      await tools.arch_validate.execute(
        { architecture_dir: "arch" },
        ctx([...ALWAYS_DECLARED, CLOSER], repo),
      ),
    );
    expect(result.details).toEqual({ ok: true, refusals: [] });
    expect(result.text.toLowerCase()).toContain("valid");
  });

  test("reports exact refusals for an invalid description", async () => {
    const repo = tempDir();
    const arch = oneUnitArchitecture(join(repo, "arch"));
    delete arch.units.app.proseBasis;
    writeArchitecture(join(repo, "arch"), arch);
    const tools = createTools();
    const result = toolResult(
      await tools.arch_validate.execute(
        { architecture_dir: "arch" },
        ctx([...ALWAYS_DECLARED, CLOSER], repo),
      ),
    );
    expect(result.details.ok).toBe(false);
    expect(
      result.details.refusals.some((r) => r.rule === "missing-prose-basis"),
    ).toBe(true);
  });

  test("source_dir enables the moved prose basis refusal", async () => {
    const repo = tempDir();
    writeArchitecture(
      join(repo, "source"),
      oneUnitArchitecture(join(repo, "source"), "old-basis"),
    );
    writeArchitecture(
      join(repo, "candidate"),
      oneUnitArchitecture(join(repo, "candidate"), "new-basis"),
    );
    const tools = createTools();
    const result = toolResult(
      await tools.arch_validate.execute(
        { architecture_dir: "candidate", source_dir: "source" },
        ctx([...ALWAYS_DECLARED, CLOSER], repo),
      ),
    );
    expect(result.details.ok).toBe(false);
    expect(
      result.details.refusals.some((r) => r.rule === "prose-basis-moved"),
    ).toBe(true);
  });

  test("arch_validate is disclosed by opening the architecture skill and unavailable otherwise", async () => {
    const repo = tempDir();
    const tools = createTools();
    const active = [...ALWAYS_DECLARED, CLOSER];
    expect(active).not.toContain("arch_validate");
    const session = ctx(active, repo);

    // No effort tree in the temp repo, and no effort argument: the none gate
    // opens in any repository.
    const opened = (await tools.tw_open.execute(
      { skill: "architecture" },
      session,
    )) as unknown as { details: { opened: boolean } };
    expect(opened.details.opened).toBe(true);
    expect(active).toContain("arch_validate");

    await tools.tw_close.execute({ skill: "architecture" }, session);
    expect(active).not.toContain("arch_validate");
  });
});
