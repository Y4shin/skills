/**
 * The shared fact schema: every fact record carries its producer, evidence
 * tier and version, coverage is recorded per language and per file, and a
 * fact set carries the files, declarations, imports, usages, packages and gaps.
 */

import { describe, expect, test } from "vitest";
import {
  assembleFactSet,
  dependencyClaim,
  emptyFactSet,
  type FactSetPart,
  type Provenance,
  type ProviderRecord,
} from "../src/arch/fact.js";

const NATIVE: Provenance = {
  producer: "native-ts",
  tier: "E1",
  version: "5.9.2",
};

const PROVIDER: ProviderRecord = {
  ...NATIVE,
  language: "typescript",
  role: "native",
};

function fullPart(): FactSetPart {
  return {
    languages: [
      {
        language: "typescript",
        complete: true,
        filesSeen: 1,
        filesAnalyzed: 1,
        gaps: [],
        provenance: NATIVE,
      },
    ],
    files: [
      {
        path: "src/a.ts",
        language: "typescript",
        complete: true,
        gaps: [],
        provenance: NATIVE,
      },
    ],
    declarations: [
      {
        language: "typescript",
        path: "src/a.ts",
        name: "greet",
        kind: "function",
        exported: true,
        visibility: "public",
        line: 1,
        provenance: NATIVE,
      },
    ],
    imports: [
      {
        language: "typescript",
        path: "src/a.ts",
        specifier: "./b.js",
        resolution: "resolved",
        resolved: "src/b.ts",
        line: 2,
        provenance: NATIVE,
      },
    ],
    usages: [
      {
        language: "typescript",
        path: "src/a.ts",
        symbol: "helper",
        resolution: "resolved",
        resolved: "src/b.ts#helper",
        containing: "greet",
        line: 3,
        provenance: NATIVE,
      },
    ],
    packages: [
      {
        language: "typescript",
        name: "a",
        path: "src",
        kind: "module",
        provenance: NATIVE,
      },
    ],
    gaps: [
      {
        language: "typescript",
        kind: "skipped",
        path: "src/generated.ts",
        detail: "generated file",
        provenance: NATIVE,
      },
    ],
  };
}

describe("the shared fact set", () => {
  test("carries files, declarations, imports, usages, packages, coverage and gaps", () => {
    const facts = assembleFactSet("abc123", [
      { providers: [PROVIDER], part: fullPart() },
    ]);

    expect(facts.commit).toBe("abc123");
    expect(facts.providers).toEqual([PROVIDER]);
    expect(facts.languages).toHaveLength(1);
    expect(facts.languages[0]).toMatchObject({
      language: "typescript",
      complete: true,
      filesSeen: 1,
      filesAnalyzed: 1,
    });
    expect(facts.files).toHaveLength(1);
    expect(facts.files[0]).toMatchObject({
      path: "src/a.ts",
      language: "typescript",
      complete: true,
    });
    expect(facts.declarations).toHaveLength(1);
    expect(facts.imports).toHaveLength(1);
    expect(facts.usages).toHaveLength(1);
    expect(facts.packages).toHaveLength(1);
    expect(facts.gaps).toHaveLength(1);
    expect(facts.gaps[0]).toMatchObject({
      path: "src/generated.ts",
      detail: "generated file",
    });
  });

  test("every fact record carries its producer, evidence tier and version", () => {
    const facts = assembleFactSet("abc123", [
      { providers: [PROVIDER], part: fullPart() },
    ]);

    const records = [
      ...facts.languages,
      ...facts.files,
      ...facts.declarations,
      ...facts.imports,
      ...facts.usages,
      ...facts.packages,
      ...facts.gaps,
    ];
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(record.provenance).toEqual({
        producer: "native-ts",
        tier: "E1",
        version: "5.9.2",
      });
    }
  });

  test("coverage gaps and file gaps land in the gap list", () => {
    const coverageGap = {
      language: "typescript",
      kind: "parse-error",
      path: "src/a.ts",
      detail: "unexpected token",
      provenance: NATIVE,
    };
    const fileGap = {
      language: "typescript",
      kind: "not-analyzed",
      path: "src/b.ts",
      detail: "skipped",
      provenance: NATIVE,
    };
    const part: FactSetPart = {
      languages: [
        {
          language: "typescript",
          complete: false,
          filesSeen: 2,
          filesAnalyzed: 1,
          gaps: [coverageGap],
          provenance: NATIVE,
        },
      ],
      files: [
        {
          path: "src/a.ts",
          language: "typescript",
          complete: true,
          gaps: [],
          provenance: NATIVE,
        },
        {
          path: "src/b.ts",
          language: "typescript",
          complete: false,
          gaps: [fileGap],
          provenance: NATIVE,
        },
      ],
    };
    const facts = assembleFactSet("abc123", [{ providers: [PROVIDER], part }]);
    expect(facts.gaps).toEqual(expect.arrayContaining([coverageGap, fileGap]));
  });

  test("refuses a fact record that carries no provenance", () => {
    const part = {
      declarations: [
        {
          language: "typescript",
          path: "src/a.ts",
          name: "greet",
          kind: "function",
        },
      ],
    } as unknown as FactSetPart;
    expect(() =>
      assembleFactSet("abc123", [{ providers: [PROVIDER], part }]),
    ).toThrow(/provenance/i);
  });

  test("refuses a provenance outside the evidence tiers", () => {
    const bad = {
      ...NATIVE,
      tier: "native-semantic",
    } as unknown as Provenance;
    const part: FactSetPart = {
      packages: [
        {
          language: "typescript",
          name: "a",
          provenance: bad,
        },
      ],
    };
    expect(() =>
      assembleFactSet("abc123", [{ providers: [PROVIDER], part }]),
    ).toThrow(/tier/i);
  });

  test("an empty edge list with incomplete coverage is reported as a gap, not as no dependency", () => {
    const facts = assembleFactSet("abc123", [
      {
        providers: [PROVIDER],
        part: {
          languages: [
            {
              language: "typescript",
              complete: false,
              filesSeen: 3,
              filesAnalyzed: 2,
              gaps: [],
              provenance: NATIVE,
            },
          ],
          imports: [],
          usages: [],
        },
      },
    ]);

    expect(facts.imports).toEqual([]);
    expect(facts.usages).toEqual([]);
    expect(facts.gaps.length).toBeGreaterThan(0);
    expect(facts.gaps[0].kind).toBe("partial-analysis");
    const claim = dependencyClaim(facts);
    expect(claim.complete).toBe(false);
    expect(claim.claim).toBe("gap");
    expect(claim.gaps.length).toBeGreaterThan(0);
  });

  test("an empty edge list with complete coverage is claimed as no dependency", () => {
    const facts = assembleFactSet("abc123", [
      {
        providers: [PROVIDER],
        part: {
          languages: [
            {
              language: "typescript",
              complete: true,
              filesSeen: 3,
              filesAnalyzed: 3,
              gaps: [],
              provenance: NATIVE,
            },
          ],
          imports: [],
          usages: [],
        },
      },
    ]);

    const claim = dependencyClaim(facts);
    expect(claim.complete).toBe(true);
    expect(claim.claim).toBe("complete");
    expect(claim.gaps).toEqual([]);
  });

  test("a file left incomplete makes its language incomplete and the claim a gap", () => {
    const facts = assembleFactSet("abc123", [
      {
        providers: [PROVIDER],
        part: {
          languages: [
            {
              language: "typescript",
              complete: true,
              filesSeen: 2,
              filesAnalyzed: 2,
              gaps: [],
              provenance: NATIVE,
            },
          ],
          files: [
            {
              path: "src/a.ts",
              language: "typescript",
              complete: true,
              gaps: [],
              provenance: NATIVE,
            },
            {
              path: "src/b.ts",
              language: "typescript",
              complete: false,
              gaps: [],
              provenance: NATIVE,
            },
          ],
          imports: [],
          usages: [],
        },
      },
    ]);

    expect(facts.languages[0].complete).toBe(false);
    expect(dependencyClaim(facts).claim).toBe("gap");
  });

  test("a parse-error gap makes the coverage incomplete and the claim a gap", () => {
    const facts = assembleFactSet("abc123", [
      {
        providers: [PROVIDER],
        part: {
          languages: [
            {
              language: "typescript",
              complete: true,
              filesSeen: 1,
              filesAnalyzed: 1,
              gaps: [
                {
                  language: "typescript",
                  kind: "parse-error",
                  path: "src/a.ts",
                  detail: "unexpected token",
                  provenance: NATIVE,
                },
              ],
              provenance: NATIVE,
            },
          ],
        },
      },
    ]);
    expect(facts.languages[0].complete).toBe(false);
    expect(dependencyClaim(facts).claim).toBe("gap");
  });

  test("a scope with no recorded coverage is a gap, not a complete claim", () => {
    const facts = emptyFactSet("abc123");
    expect(dependencyClaim(facts).claim).toBe("gap");
    expect(dependencyClaim(facts, ["typescript"]).claim).toBe("gap");
  });

  test("an empty fact set names its commit and carries no facts", () => {
    const facts = emptyFactSet("abc123");
    expect(facts.commit).toBe("abc123");
    expect(facts.providers).toEqual([]);
    expect(facts.languages).toEqual([]);
    expect(facts.files).toEqual([]);
    expect(facts.declarations).toEqual([]);
    expect(facts.imports).toEqual([]);
    expect(facts.usages).toEqual([]);
    expect(facts.packages).toEqual([]);
    expect(facts.gaps).toEqual([]);
  });
});
