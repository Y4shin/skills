/**
 * The Tree-sitter WASM runtime: one process-wide parser initialization, the
 * pinned grammar artifacts loaded once per language, and parse-problem
 * detection so a parse failure becomes a coverage gap rather than an empty
 * result.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Language, Parser } from "web-tree-sitter";
import type { Node as SyntaxNode } from "web-tree-sitter";
import { TREE_SITTER_GRAMMARS } from "./grammars.js";

let initialization: Promise<void> | null = null;
const grammars = new Map<string, Promise<Language>>();

function grammarFile(file: string): string {
  return fileURLToPath(new URL(`./grammars/${file}`, import.meta.url));
}

async function ensureRuntime(): Promise<void> {
  initialization ??= Parser.init();
  await initialization;
}

/** Load the pinned grammar for a language, once per process. */
export async function loadGrammar(language: string): Promise<Language> {
  const spec = TREE_SITTER_GRAMMARS[language];
  if (spec === undefined) {
    throw new Error(`no pinned tree-sitter grammar for language '${language}'`);
  }
  await ensureRuntime();
  let pending = grammars.get(language);
  if (pending === undefined) {
    pending = Language.load(readFileSync(grammarFile(spec.file)));
    grammars.set(language, pending);
  }
  return pending;
}

/** One syntax problem the parser reported for a file. */
export interface ParseProblem {
  line: number;
  column: number;
  kind: "error" | "missing";
}

/** Walk a parsed tree for error and missing nodes, in source order. */
export function parseProblems(root: SyntaxNode): ParseProblem[] {
  if (!root.hasError) return [];
  const problems: ParseProblem[] = [];
  const walk = (node: SyntaxNode): void => {
    if (node.isError || node.isMissing) {
      problems.push({
        line: node.startPosition.row + 1,
        column: node.startPosition.column + 1,
        kind: node.isMissing ? "missing" : "error",
      });
      return;
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return problems;
}

/** Parse one source text with a loaded grammar. */
export async function parseSource(
  language: string,
  text: string,
): Promise<SyntaxNode> {
  const grammar = await loadGrammar(language);
  const parser = new Parser();
  parser.setLanguage(grammar);
  try {
    const tree = parser.parse(text);
    if (tree === null) {
      throw new Error(`tree-sitter could not parse ${language} source`);
    }
    return tree.rootNode;
  } finally {
    parser.delete();
  }
}
