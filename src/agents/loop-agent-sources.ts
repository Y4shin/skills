/**
 * The one source the loop agent definitions' output schemas are rendered from.
 *
 * `src/loop/steps.ts` owns each step's fields schema. This module maps each
 * `agents/loop-*.md` definition to its step schema and renders the frontmatter
 * `outputSchema` block through `envelopeSchema()`. `npm run agents:sync` writes
 * the rendered block into the agent files, and the pin in
 * `tests/loop-agents.test.ts` fails on any drift between a step schema and the
 * agent definition rather than leaving the literal maintained by hand.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envelopeSchema, type JsonSchema } from "../loop/delegation.js";
import {
  ADVISORY_REVIEW_FIELDS_SCHEMA,
  CI_FIX_FIELDS_SCHEMA,
  COHERENCE_FIELDS_SCHEMA,
  DEVIATION_FIELDS_SCHEMA,
  EFFORT_REVIEW_FIELDS_SCHEMA,
  HARVEST_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  SUITE_GATE_FIELDS_SCHEMA,
  TDD_FIELDS_SCHEMA,
  TRIAGE_FIELDS_SCHEMA,
  VERIFY_FIELDS_SCHEMA,
} from "../loop/steps.js";

/** One loop agent definition and the step fields schema its envelope wraps. */
export interface LoopAgentSource {
  readonly name: string;
  readonly fieldsSchema: JsonSchema;
}

/** Every loop agent, in the order the architecture document names them. */
export const LOOP_AGENTS: readonly LoopAgentSource[] = [
  { name: "loop-tdd-worker", fieldsSchema: TDD_FIELDS_SCHEMA },
  { name: "loop-slice-verifier", fieldsSchema: VERIFY_FIELDS_SCHEMA },
  { name: "loop-deviation-reporter", fieldsSchema: DEVIATION_FIELDS_SCHEMA },
  { name: "loop-land-worker", fieldsSchema: LAND_FIELDS_SCHEMA },
  { name: "loop-ci-fixer", fieldsSchema: CI_FIX_FIELDS_SCHEMA },
  { name: "loop-harvest-worker", fieldsSchema: HARVEST_FIELDS_SCHEMA },
  { name: "loop-architecture-reconciler", fieldsSchema: RECONCILE_FIELDS_SCHEMA },
  { name: "loop-advisory-reviewer", fieldsSchema: ADVISORY_REVIEW_FIELDS_SCHEMA },
  { name: "loop-coherence-refactorer", fieldsSchema: COHERENCE_FIELDS_SCHEMA },
  { name: "loop-test-runner", fieldsSchema: SUITE_GATE_FIELDS_SCHEMA },
  { name: "loop-effort-reviewer", fieldsSchema: EFFORT_REVIEW_FIELDS_SCHEMA },
  { name: "loop-triage", fieldsSchema: TRIAGE_FIELDS_SCHEMA },
];

function loopAgentByName(name: string): LoopAgentSource | undefined {
  return LOOP_AGENTS.find((agent) => agent.name === name);
}

/**
 * The frontmatter `outputSchema: |` block for one step: the envelope wrapped
 * around the step's fields schema, serialized as the literal YAML block.
 */
export function renderOutputSchema(fieldsSchema: JsonSchema): string {
  const json = JSON.stringify(envelopeSchema(fieldsSchema), null, 2);
  return ["outputSchema: |", ...json.split("\n").map((line) => `  ${line}`)].join("\n");
}

/** Replace the frontmatter `outputSchema` block with the rendered one. */
function replaceOutputSchema(frontmatter: string, fieldsSchema: JsonSchema): string {
  const lines = frontmatter.split("\n");
  const start = lines.findIndex((line) => line.startsWith("outputSchema:"));
  if (start === -1) throw new Error("the agent frontmatter declares no outputSchema");
  let end = start + 1;
  while (end < lines.length && /^[ \t]/.test(lines[end])) end++;
  return [
    ...lines.slice(0, start),
    ...renderOutputSchema(fieldsSchema).split("\n"),
    ...lines.slice(end),
  ].join("\n");
}

/** The agent name declared in the frontmatter, or "" when it declares none. */
function frontmatterName(frontmatter: string): string {
  const match = /^name:[ \t]*(.+)$/m.exec(frontmatter);
  return match === null ? "" : match[1].trim();
}

/**
 * The agent file as the one source renders it: the frontmatter outputSchema
 * block regenerated for a loop agent. An agent that is not a loop agent is
 * returned unchanged.
 */
export function renderAgentFile(content: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) return content;
  const frontmatter = match[1];
  const name = frontmatterName(frontmatter);
  const source = loopAgentByName(name);
  if (source === undefined) return content;
  const rendered = replaceOutputSchema(frontmatter, source.fieldsSchema);
  return `---\n${rendered}\n---\n${content.slice(match[0].length)}`;
}

/** Rewrite every generated agent file under `root`; returns the paths written. */
export function syncAgentFiles(root = process.cwd()): string[] {
  const changed: string[] = [];
  for (const agent of LOOP_AGENTS) {
    const path = join(root, "agents", `${agent.name}.md`);
    const before = readFileSync(path, "utf-8");
    const after = renderAgentFile(before);
    if (after === before) continue;
    writeFileSync(path, after, "utf-8");
    changed.push(`agents/${agent.name}.md`);
  }
  return changed;
}
