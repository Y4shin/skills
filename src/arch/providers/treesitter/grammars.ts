/**
 * The pinned Tree-sitter WASM runtime and grammar manifest.
 *
 * Every grammar artifact ships inside this package under `grammars/`, pinned
 * by version with its licence, byte size, SHA-256 checksum and release URL.
 * The runtime is the exact `web-tree-sitter` dependency version. No compiler
 * or native build toolchain is needed on the host.
 */

import type { Provenance, Tier } from "../../fact.js";

/** One pinned grammar artifact. */
export interface GrammarSpec {
  /** The language the grammar parses. */
  language: string;
  /** The grammar package name. */
  package: string;
  /** The pinned grammar version. */
  version: string;
  /** The grammar licence. */
  license: string;
  /** The bundled WASM file name under `grammars/`. */
  file: string;
  /** The WASM file size in bytes. */
  bytes: number;
  /** The WASM file SHA-256 checksum. */
  sha256: string;
  /** The official release URL the artifact came from. */
  url: string;
  /** File extensions the language claims in a workspace. */
  extensions: string[];
  /** The licence notice bundled beside the artifact. */
  licenseFile: string;
}

/** The pinned runtime the query layer runs on. */
export const TREE_SITTER_RUNTIME = {
  producer: "tree-sitter-wasm",
  package: "web-tree-sitter",
  version: "0.27.2",
  license: "MIT",
  licenseFile: "licenses/web-tree-sitter.LICENSE",
} as const;

/** The three pinned grammars, keyed by language. */
export const TREE_SITTER_GRAMMARS: Record<string, GrammarSpec> = {
  typescript: {
    language: "typescript",
    package: "tree-sitter-typescript",
    version: "0.23.2",
    license: "MIT",
    file: "tree-sitter-typescript.wasm",
    bytes: 1413849,
    sha256: "778025db5a8be0e70f8ccc3671e486dfeddd048c25d9e8a70c26de2e1bf6f97d",
    url: "https://github.com/tree-sitter/tree-sitter-typescript/releases/download/v0.23.2/tree-sitter-typescript.wasm",
    extensions: [".ts"],
    licenseFile: "licenses/tree-sitter-typescript.LICENSE",
  },
  go: {
    language: "go",
    package: "tree-sitter-go",
    version: "0.25.0",
    license: "MIT",
    file: "tree-sitter-go.wasm",
    bytes: 217182,
    sha256: "9504573f352b20be7f2f1911754d710622aedc15afff16d5ed8fb5645681aee7",
    url: "https://github.com/tree-sitter/tree-sitter-go/releases/download/v0.25.0/tree-sitter-go.wasm",
    extensions: [".go"],
    licenseFile: "licenses/tree-sitter-go.LICENSE",
  },
  python: {
    language: "python",
    package: "tree-sitter-python",
    version: "0.25.0",
    license: "MIT",
    file: "tree-sitter-python.wasm",
    bytes: 457883,
    sha256: "16108b50df4ee9a30168794252ab55e7c93bfc5765d7fa0aa3e335752c515f47",
    url: "https://github.com/tree-sitter/tree-sitter-python/releases/download/v0.25.0/tree-sitter-python.wasm",
    extensions: [".py"],
    licenseFile: "licenses/tree-sitter-python.LICENSE",
  },
};

/** The languages the fallback serves when no native adapter claims them. */
export const TREE_SITTER_LANGUAGES: string[] =
  Object.keys(TREE_SITTER_GRAMMARS).sort();

/** The grammar provenance string for one language, e.g. "tree-sitter-go@0.25.0". */
export function grammarProvenance(language: string): string {
  const spec = TREE_SITTER_GRAMMARS[language];
  if (spec === undefined) {
    throw new Error(`no pinned tree-sitter grammar for language '${language}'`);
  }
  return `${spec.package}@${spec.version}`;
}

/** The provenance one fact from a language grammar carries at a given tier. */
export function provenanceFor(language: string, tier: Tier): Provenance {
  return {
    producer: TREE_SITTER_RUNTIME.producer,
    tier,
    version: TREE_SITTER_RUNTIME.version,
    grammar: grammarProvenance(language),
  };
}
