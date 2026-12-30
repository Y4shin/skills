/**
 * Provider selection and the extraction entry point: one shared fact schema
 * behind every provider, a native adapter chosen where one supports the
 * language and the fallback otherwise, and both selection and provenance
 * visible in the result. Language variation stays in the adapters.
 */

import type { GitRun } from "../../core/git-profile.js";
import {
  assembleFactSet,
  type FactPart,
  type FactSet,
  type FactSetPart,
  type Provenance,
  type ProviderRecord,
  type Tier,
} from "../fact.js";
import { withCleanCommit, type Workspace } from "../workspace.js";

/** The extraction contract every adapter implements. */
export interface FactAdapter {
  /** The language this adapter extracts, or "*" for a language-agnostic fallback. */
  language: string;
  /** The evidence tier its facts claim. */
  tier: Tier;
  /** The adapter's producer name, carried in every fact's provenance. */
  producer: string;
  /** The adapter's version. */
  version: string;
  /** True when this is a test double rather than real analysis. */
  synthetic?: boolean;
  /** The languages a language-agnostic fallback covers, when it names them. */
  languages?: string[];
  /** Extract the facts this adapter can prove for a clean workspace. */
  extract(workspace: Workspace): Promise<FactSetPart> | FactSetPart;
}

/** The adapters offered to provider selection. */
export interface SelectProvidersOptions {
  /** Native adapters, consulted before the fallback. */
  natives?: FactAdapter[];
  /** The language-agnostic fallback used when no native adapter supports a language. */
  fallback?: FactAdapter;
}

/** One adapter chosen for one language, with its provenance. */
export interface SelectedProvider {
  language: string;
  adapter: FactAdapter;
  /** Whether the adapter was chosen as the native provider or the fallback. */
  role: "native" | "fallback";
  provenance: Provenance;
}

/** The provenance an adapter stamps on every fact it produces. */
export function provenanceOf(adapter: FactAdapter): Provenance {
  const provenance: Provenance = {
    producer: adapter.producer,
    tier: adapter.tier,
    version: adapter.version,
  };
  if (adapter.synthetic === true) provenance.synthetic = true;
  return provenance;
}

/**
 * Choose a provider for each language.
 *
 * A language a native adapter supports selects that native adapter; every
 * other language selects the fallback. A language no adapter supports is a
 * hard blocker and is refused rather than silently left out.
 */
export function selectProviders(
  languages: string[],
  opts: SelectProvidersOptions = {},
): SelectedProvider[] {
  const natives = opts.natives ?? [];
  const chosen: SelectedProvider[] = [];
  for (const language of [...new Set(languages)]) {
    const native = natives.find((adapter) => adapter.language === language);
    if (native !== undefined) {
      chosen.push({
        language,
        adapter: native,
        role: "native",
        provenance: provenanceOf(native),
      });
      continue;
    }
    if (opts.fallback !== undefined) {
      chosen.push({
        language,
        adapter: opts.fallback,
        role: "fallback",
        provenance: provenanceOf(opts.fallback),
      });
      continue;
    }
    throw new Error(`no fact provider supports language '${language}'`);
  }
  return chosen;
}

/** The options `extractFacts` reads. */
export interface ExtractFactsOptions extends SelectProvidersOptions {
  /** The git seam the workspace runs its commands through. */
  git: GitRun;
  /** The languages to analyze; defaults to the ones the given adapters declare. */
  languages?: string[];
  /** The commit to analyze; defaults to HEAD. */
  commit?: string;
}

function declaredLanguages(opts: ExtractFactsOptions): string[] {
  const languages = new Set<string>();
  for (const adapter of opts.natives ?? []) languages.add(adapter.language);
  const fallback = opts.fallback;
  if (fallback !== undefined) {
    for (const language of fallback.languages ?? []) {
      if (language !== "*") languages.add(language);
    }
    if (fallback.language !== "*") languages.add(fallback.language);
  }
  return [...languages].sort();
}

/**
 * Extract the whole fact set for a repository at clean HEAD.
 *
 * This is the one entry point fitting and updating both call: it analyzes a
 * clean workspace through the chosen providers and assembles one fact set.
 */
export async function extractFacts(
  repoRoot: string,
  opts: ExtractFactsOptions,
): Promise<FactSet> {
  return withCleanCommit(repoRoot, opts.git, opts.commit, async (workspace) => {
    const languages = opts.languages ?? declaredLanguages(opts);
    const chosen = selectProviders(languages, opts);
    const grouped = new Map<FactAdapter, SelectedProvider[]>();
    for (const choice of chosen) {
      const group = grouped.get(choice.adapter) ?? [];
      group.push(choice);
      grouped.set(choice.adapter, group);
    }
    const parts: FactPart[] = [];
    for (const [adapter, group] of grouped) {
      const extracted = await adapter.extract({
        ...workspace,
        languages: group.map((choice) => choice.language),
      });
      const providers: ProviderRecord[] = group.map((choice) => ({
        ...choice.provenance,
        language: choice.language,
        role: choice.role,
      }));
      parts.push({ providers, part: extracted });
    }
    return assembleFactSet(workspace.commit, parts);
  });
}

export { typescriptAdapter } from "./typescript/index.js";
export type { TypeScriptAdapterOptions } from "./typescript/index.js";
