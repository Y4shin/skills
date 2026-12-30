/**
 * Shared plumbing for the language syntax extractors: lexical scopes, the
 * aggregated usage collector, and small node helpers. Language variation
 * lives in the extractors; nothing here knows a language.
 */

import { posix } from "node:path";
import type { Node as SyntaxNode } from "web-tree-sitter";
import type {
  DeclarationFact,
  GapFact,
  ImportFact,
  PackageFact,
  Provenance,
  UsageFact,
} from "../../fact.js";

/** One file handed to a language extractor. */
export interface FileContext {
  /** The language being extracted. */
  language: string;
  /** The file's workspace-relative POSIX path. */
  path: string;
  /** The file's source text. */
  text: string;
  /** Every workspace-relative file path the extractor may resolve against. */
  files: Set<string>;
  /** Read a workspace-relative file, or null when it is absent. */
  readFile(path: string): string | null;
  /** The fact provenance at the adapter's exact-syntax tier. */
  provenance: Provenance;
  /** The fact provenance at a given tier. */
  provenanceFor(tier: "E2" | "E3"): Provenance;
}

/** What one extractor proves for one parsed file. */
export interface ExtractedFile {
  declarations: DeclarationFact[];
  imports: ImportFact[];
  usages: UsageCollector;
  packages: PackageFact[];
  gaps: GapFact[];
  /** The package name the file declares, when the language has one. */
  packageName?: string;
}

/** One lexical binding a usage may resolve against. */
export interface Binding {
  kind: "declaration" | "import";
  /** The declaration identity the binding points at, e.g. `path#name`. */
  identity: string;
  name: string;
}

/** One lexical scope: module, function, or class. */
export interface Scope {
  kind: "module" | "function" | "class";
  /** The dotted chain of enclosing named scopes, e.g. "Greeter.greet". */
  chain: string;
  parent: Scope | null;
  bindings: Map<string, Binding>;
}

/** Join a parent scope chain with a child declaration name. */
export function joinChain(parent: string, name: string): string {
  return parent === "" ? name : `${parent}.${name}`;
}

/** Create a scope under an optional parent. */
export function createScope(
  parent: Scope | null,
  kind: Scope["kind"],
  chain: string,
): Scope {
  return { kind, chain, parent, bindings: new Map() };
}

/** Look a name up through the scope chain; the nearest binding wins. */
export function lookup(scope: Scope | null, name: string): Binding | undefined {
  for (let current = scope; current !== null; current = current.parent) {
    const binding = current.bindings.get(name);
    if (binding !== undefined) return binding;
  }
  return undefined;
}

/** The declaration identity a resolved usage points at. */
export function identityOf(
  path: string,
  containing: string | undefined,
  name: string,
): string {
  const local = containing === undefined ? name : `${containing}.${name}`;
  return `${path}#${local}`;
}

/** Aggregates identical usages and caps the evidence emitted per file. */
export class UsageCollector {
  private readonly records = new Map<string, UsageFact>();

  /** Add one syntactic usage, merging it with an identical aggregated one. */
  add(usage: UsageFact): void {
    const line = usage.line;
    const key = [
      usage.symbol,
      usage.containing ?? "",
      usage.resolution,
      usage.resolved ?? "",
      usage.reason ?? "",
    ].join("\u0000");
    const existing = this.records.get(key);
    if (existing === undefined) {
      this.records.set(key, { ...usage });
      return;
    }
    existing.count = (existing.count ?? 1) + 1;
    if (
      line !== undefined &&
      (existing.line === undefined || line < existing.line)
    ) {
      existing.line = line;
    }
  }

  /**
   * The aggregated usages, sampled to `max` records when there are more.
   * Sampling is deterministic: earliest line, then symbol, then scope.
   */
  take(max: number): {
    usages: UsageFact[];
    sampled?: { total: number; kept: number };
  } {
    const all = [...this.records.values()].sort(
      (a, b) =>
        (a.line ?? 0) - (b.line ?? 0) ||
        a.symbol.localeCompare(b.symbol, "en") ||
        (a.containing ?? "").localeCompare(b.containing ?? "", "en"),
    );
    if (all.length <= max) return { usages: all };
    return {
      usages: all.slice(0, max),
      sampled: { total: all.length, kept: max },
    };
  }
}

/** The 1-based start line of a node. */
export function startLine(node: SyntaxNode): number {
  return node.startPosition.row + 1;
}

/** The 1-based end line of a node. */
export function endLine(node: SyntaxNode): number {
  return node.endPosition.row + 1;
}

/** Normalise a workspace-relative POSIX path. */
export function normalizePath(path: string): string {
  const normalized = posix.normalize(path);
  return normalized.startsWith("./") ? normalized.slice(2) : normalized;
}

/** A package name extracted from a bare specifier, scoped names kept whole. */
export function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@") && parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}
