/**
 * The shared fact schema: evidence tiers, provenance, coverage records, and
 * the fact set every extraction provider fills. Every fact record carries its
 * producer, evidence tier and version, so native semantic facts, exact syntax
 * facts and path-derived inference stay distinguishable.
 */

/** The evidence tiers, strongest first: semantic, exact syntax, path inference. */
export type Tier = "E1" | "E2" | "E3";

const TIERS: readonly Tier[] = ["E1", "E2", "E3"];

/** Where one fact came from: its producer, tier, version and synthetic mark. */
export interface Provenance {
  /** The adapter or tool that produced the fact. */
  producer: string;
  /** The evidence tier of the fact. */
  tier: Tier;
  /** The producer's version. */
  version: string;
  /** The grammar artifact that shaped the syntax, e.g. "typescript@0.23.2". */
  grammar?: string;
  /** True when a test double produced the fact rather than real analysis. */
  synthetic?: boolean;
}

/** A gap in the analysis: what was skipped, failed or stayed unresolved. */
export interface GapFact {
  language: string;
  /** The kind of gap, such as a parse error or partial analysis. */
  kind: string;
  /** The file the gap belongs to, when one file is responsible. */
  path?: string;
  detail: string;
  provenance: Provenance;
}

/** Coverage for one language: how much was seen, how much was analyzed. */
export interface Coverage {
  language: string;
  /** True only when the whole language scope was analyzed without gaps. */
  complete: boolean;
  filesSeen: number;
  filesAnalyzed: number;
  gaps: GapFact[];
  provenance: Provenance;
}

/** Per-file coverage: one file seen in the workspace and whether it was covered. */
export interface FileFact {
  /** The path relative to the analyzed root, in POSIX form. */
  path: string;
  language: string;
  complete: boolean;
  /** True when the file is generated rather than hand-written. */
  generated?: boolean;
  gaps: GapFact[];
  provenance: Provenance;
}

/** One declaration a source file makes visible. */
export interface DeclarationFact {
  language: string;
  path: string;
  name: string;
  /** The declaration kind: function, class, method, variable, type, and so on. */
  kind: string;
  /** True when the declaration is exported from its file or package. */
  exported?: boolean;
  /** The declaration's visibility, or "unknown" when the adapter cannot prove it. */
  visibility?: string;
  /** The containing function or method, when the declaration is nested. */
  containing?: string;
  line?: number;
  /** The last line of the declaration's exact source range, 1-based. */
  endLine?: number;
  provenance: Provenance;
}

/** How an import's source resolved. */
export type ImportResolution =
  "resolved" | "unresolved" | "external" | "builtin";

/** One import a source file makes. */
export interface ImportFact {
  language: string;
  path: string;
  /** The raw specifier as written in the source. */
  specifier: string;
  resolution: ImportResolution;
  /** The resolved target, when the adapter proved one. */
  resolved?: string;
  /** The imported names, when the adapter can name them. */
  names?: string[];
  /** The local-to-imported alias bindings, e.g. { renamed: "helper" }. */
  aliases?: Record<string, string>;
  /** The import form: static, dynamic or reexport. */
  kind?: string;
  /** Why the resolution stayed unresolved, when it did. */
  reason?: string;
  /** Set when the resolution or reachability is path-derived inference. */
  derivedFrom?: "path";
  line?: number;
  provenance: Provenance;
}

/** Whether a usage's symbol binding was proven or stayed unresolved. */
export type UsageResolution = "resolved" | "unresolved";

/** One usage of a symbol from a source file. */
export interface UsageFact {
  language: string;
  path: string;
  symbol: string;
  resolution: UsageResolution;
  /** The resolved declaration identity, when the adapter proved one. */
  resolved?: string;
  /** Why the usage stayed unresolved, when it did. */
  reason?: string;
  /** The containing function or method, when one surrounds the usage. */
  containing?: string;
  line?: number;
  /** How many occurrences this aggregated usage record covers. */
  count?: number;
  provenance: Provenance;
}

/** One package or module path the workspace contains or imports. */
export interface PackageFact {
  language: string;
  name: string;
  /** The package's path in the workspace, when it has one. */
  path?: string;
  /** The package kind: module, package, namespace, directory, and so on. */
  kind?: string;
  /** True when the package is external to the analyzed root. */
  external?: boolean;
  /** Set when the package path or reachability is path-derived inference. */
  derivedFrom?: "path";
  provenance: Provenance;
}

/** A provider chosen for one language, with its selection role and provenance. */
export interface ProviderRecord extends Provenance {
  language: string;
  /** Whether the adapter was chosen as the native provider or the fallback. */
  role: "native" | "fallback";
}

/** The whole fact set for one analyzed commit. */
export interface FactSet {
  commit: string;
  providers: ProviderRecord[];
  /** Per-language coverage. */
  languages: Coverage[];
  /** Per-file coverage. */
  files: FileFact[];
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageFact[];
  packages: PackageFact[];
  gaps: GapFact[];
}

/** The part of a fact set one adapter extracts. */
export interface FactSetPart {
  languages?: Coverage[];
  files?: FileFact[];
  declarations?: DeclarationFact[];
  imports?: ImportFact[];
  usages?: UsageFact[];
  packages?: PackageFact[];
  gaps?: GapFact[];
}

/** One adapter's extraction together with the providers that supplied it. */
export interface FactPart {
  providers: ProviderRecord[];
  part: FactSetPart;
}

/**
 * Whether the facts can claim that an absent edge means no dependency.
 *
 * A scope is complete only when every relevant language coverage is complete
 * and no gap is recorded for it. Everything else is reported as a gap.
 */
export interface DependencyClaim {
  complete: boolean;
  claim: "complete" | "gap";
  gaps: GapFact[];
}

/** An empty fact set for a commit, with no providers, coverage or facts. */
export function emptyFactSet(commit: string): FactSet {
  return {
    commit,
    providers: [],
    languages: [],
    files: [],
    declarations: [],
    imports: [],
    usages: [],
    packages: [],
    gaps: [],
  };
}

function assertProvenance(
  value: unknown,
  where: string,
): asserts value is Provenance {
  if (value === null || typeof value !== "object") {
    throw new Error(`${where} carries no provenance`);
  }
  const provenance = value as Partial<Provenance>;
  if (
    typeof provenance.producer !== "string" ||
    provenance.producer.trim() === ""
  ) {
    throw new Error(`${where} carries no provenance producer`);
  }
  if (!TIERS.includes(provenance.tier as Tier)) {
    throw new Error(
      `${where} carries provenance tier '${String(provenance.tier)}', outside E1, E2, E3`,
    );
  }
  if (
    typeof provenance.version !== "string" ||
    provenance.version.trim() === ""
  ) {
    throw new Error(`${where} carries no provenance version`);
  }
}

function synthetic(provenance: Provenance): Provenance {
  return provenance.synthetic === true
    ? provenance
    : { ...provenance, synthetic: true };
}

function labelSynthetic<T extends { provenance: Provenance }>(
  record: T,
  makeSynthetic: boolean,
): T {
  if (!makeSynthetic) return record;
  return { ...record, provenance: synthetic(record.provenance) };
}

function compareText(a: string | undefined, b: string | undefined): number {
  return (a ?? "").localeCompare(b ?? "", "en");
}

function compareNumbers(a: number | undefined, b: number | undefined): number {
  return (a ?? 0) - (b ?? 0);
}

function uniqueGaps(gaps: GapFact[]): GapFact[] {
  const seen = new Set<string>();
  const out: GapFact[] = [];
  for (const gap of gaps) {
    const key = JSON.stringify([
      gap.language,
      gap.kind,
      gap.path,
      gap.detail,
      gap.provenance.producer,
      gap.provenance.tier,
      gap.provenance.version,
      gap.provenance.synthetic === true,
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(gap);
  }
  return out.sort(
    (a, b) =>
      compareText(a.language, b.language) ||
      compareText(a.path, b.path) ||
      compareText(a.kind, b.kind) ||
      compareText(a.detail, b.detail),
  );
}

/**
 * Assemble adapter extractions into one fact set for a commit.
 *
 * Every record must carry a valid provenance. A part supplied by a synthetic
 * provider has its records stamped synthetic even when the adapter forgot, so
 * a test double is never presented as real analysis. An incomplete coverage
 * record with no gap is given an explicit partial-analysis gap, so a partial
 * analysis can never read as a complete one.
 */
export function assembleFactSet(commit: string, parts: FactPart[]): FactSet {
  const providers: ProviderRecord[] = [];
  const languages: Coverage[] = [];
  const files: FileFact[] = [];
  const declarations: DeclarationFact[] = [];
  const imports: ImportFact[] = [];
  const usages: UsageFact[] = [];
  const packages: PackageFact[] = [];
  const extraGaps: GapFact[] = [];

  for (const input of parts) {
    for (const provider of input.providers) {
      assertProvenance(provider, "a provider record");
      providers.push(provider);
    }
    const makeSynthetic = input.providers.some(
      (provider) => provider.synthetic === true,
    );
    const part = input.part;

    for (const coverage of part.languages ?? []) {
      assertProvenance(coverage.provenance, "a coverage record");
      const record = labelSynthetic(coverage, makeSynthetic);
      for (const gap of record.gaps) {
        assertProvenance(gap.provenance, "a gap record");
      }
      const coverageGaps = record.gaps.map((gap) =>
        labelSynthetic(gap, makeSynthetic),
      );
      const complete =
        record.complete &&
        record.filesAnalyzed >= record.filesSeen &&
        !coverageGaps.some((gap) => gap.kind === "parse-error");
      if (!complete && coverageGaps.length === 0) {
        coverageGaps.push({
          language: record.language,
          kind: "partial-analysis",
          detail: `analysis incomplete: ${record.filesAnalyzed} of ${record.filesSeen} files analyzed`,
          provenance: synthetic(record.provenance),
        });
      }
      languages.push({ ...record, complete, gaps: coverageGaps });
    }

    for (const file of part.files ?? []) {
      assertProvenance(file.provenance, "a file record");
      const record = labelSynthetic(file, makeSynthetic);
      for (const gap of record.gaps) {
        assertProvenance(gap.provenance, "a gap record");
      }
      let complete = record.complete;
      let fileGaps = record.gaps.map((gap) =>
        labelSynthetic(gap, makeSynthetic),
      );
      if (!complete && fileGaps.length === 0) {
        fileGaps = [
          {
            language: record.language,
            kind: "partial-analysis",
            path: record.path,
            detail: `file ${record.path} was not fully analyzed`,
            provenance: synthetic(record.provenance),
          },
        ];
      }
      files.push({ ...record, complete, gaps: fileGaps });
    }

    for (const declaration of part.declarations ?? []) {
      assertProvenance(declaration.provenance, "a declaration record");
      declarations.push(labelSynthetic(declaration, makeSynthetic));
    }
    for (const imported of part.imports ?? []) {
      assertProvenance(imported.provenance, "an import record");
      imports.push(labelSynthetic(imported, makeSynthetic));
    }
    for (const usage of part.usages ?? []) {
      assertProvenance(usage.provenance, "a usage record");
      usages.push(labelSynthetic(usage, makeSynthetic));
    }
    for (const pkg of part.packages ?? []) {
      assertProvenance(pkg.provenance, "a package record");
      packages.push(labelSynthetic(pkg, makeSynthetic));
    }
    for (const gap of part.gaps ?? []) {
      assertProvenance(gap.provenance, "a gap record");
      extraGaps.push(labelSynthetic(gap, makeSynthetic));
    }
  }

  // A language cannot be complete while any file in it is incomplete.
  const incompleteFilesByLanguage = new Map<string, string[]>();
  for (const file of files) {
    if (file.complete) continue;
    const list = incompleteFilesByLanguage.get(file.language) ?? [];
    list.push(file.path);
    incompleteFilesByLanguage.set(file.language, list);
  }
  const normalizedLanguages = languages.map((coverage) => {
    const incomplete = incompleteFilesByLanguage.get(coverage.language) ?? [];
    if (coverage.complete && incomplete.length === 0) return coverage;
    const coverageGaps = [...coverage.gaps];
    if (coverageGaps.length === 0) {
      coverageGaps.push({
        language: coverage.language,
        kind: "partial-analysis",
        detail: `analysis incomplete: uncovered files in '${coverage.language}' (${incomplete.join(", ") || "none reported"})`,
        provenance: coverage.provenance,
      });
    }
    return { ...coverage, complete: false, gaps: coverageGaps };
  });

  const gaps = uniqueGaps([
    ...extraGaps,
    ...normalizedLanguages.flatMap((coverage) => coverage.gaps),
    ...files.flatMap((file) => file.gaps),
  ]);

  const seenProviders = new Set<string>();
  const uniqueProviders = providers.filter((provider) => {
    const key = [
      provider.language,
      provider.role,
      provider.producer,
      provider.tier,
      provider.version,
      provider.synthetic === true,
    ].join("\u0000");
    if (seenProviders.has(key)) return false;
    seenProviders.add(key);
    return true;
  });

  return {
    commit,
    providers: uniqueProviders.sort(
      (a, b) =>
        compareText(a.language, b.language) ||
        compareText(a.role, b.role) ||
        compareText(a.producer, b.producer),
    ),
    languages: normalizedLanguages.sort(
      (a, b) =>
        compareText(a.language, b.language) ||
        compareText(a.provenance.producer, b.provenance.producer),
    ),
    files: files.sort((a, b) => compareText(a.path, b.path)),
    declarations: declarations.sort(
      (a, b) =>
        compareText(a.path, b.path) ||
        compareNumbers(a.line, b.line) ||
        compareText(a.name, b.name) ||
        compareText(a.kind, b.kind),
    ),
    imports: imports.sort(
      (a, b) =>
        compareText(a.path, b.path) ||
        compareNumbers(a.line, b.line) ||
        compareText(a.specifier, b.specifier),
    ),
    usages: usages.sort(
      (a, b) =>
        compareText(a.path, b.path) ||
        compareNumbers(a.line, b.line) ||
        compareText(a.symbol, b.symbol),
    ),
    packages: packages.sort(
      (a, b) =>
        compareText(a.language, b.language) ||
        compareText(a.name, b.name) ||
        compareText(a.path, b.path),
    ),
    gaps,
  };
}

/**
 * Whether a fact set can claim an absent edge means no dependency.
 *
 * When the coverage for the relevant languages is incomplete (or none is
 * recorded), an empty edge list is reported as a gap and never as a complete
 * statement that no dependency exists.
 */
export function dependencyClaim(
  facts: FactSet,
  languages?: string[],
): DependencyClaim {
  const wanted =
    languages !== undefined && languages.length > 0
      ? [...new Set(languages)].sort()
      : [
          ...new Set(facts.languages.map((coverage) => coverage.language)),
        ].sort();
  const coverages = wanted.map((language) =>
    facts.languages.find((coverage) => coverage.language === language),
  );
  const gaps = uniqueGaps([
    ...coverages.flatMap((coverage) => coverage?.gaps ?? []),
    ...facts.gaps.filter((gap) => wanted.includes(gap.language)),
  ]);
  const complete =
    wanted.length > 0 &&
    coverages.every((coverage) => coverage?.complete === true) &&
    gaps.length === 0;
  return { complete, claim: complete ? "complete" : "gap", gaps };
}
