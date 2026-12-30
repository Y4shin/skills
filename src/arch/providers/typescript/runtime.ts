/**
 * The pinned TypeScript 5.x runtime the native semantic adapter runs on.
 *
 * The adapter imports TypeScript through the npm alias `typescript5`, separate
 * from the TypeScript version the package itself builds with, so analysis of a
 * target repository never uses that repository's own compiler.
 */

import ts from "typescript5";
import type { Provenance } from "../../fact.js";

export { ts };

/** The language key this adapter serves. */
export const TYPESCRIPT_LANGUAGE = "typescript";

/** The pinned runtime the semantic adapter runs on. */
export const TYPESCRIPT_RUNTIME = {
  producer: "typescript",
  package: "typescript",
  alias: "typescript5",
  version: ts.version,
  license: "Apache-2.0",
} as const;

/** The provenance every native TypeScript fact carries. */
export function typescriptProvenance(): Provenance {
  return {
    producer: TYPESCRIPT_RUNTIME.producer,
    tier: "E1",
    version: TYPESCRIPT_RUNTIME.version,
  };
}
