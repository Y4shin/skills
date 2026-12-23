/**
 * The one source the agent definitions' generated parts are rendered from.
 *
 * `src/loop/steps.ts` owns each step's fields schema. This module maps each
 * `agents/loop-*.md` definition to its step schema and renders the frontmatter
 * `outputSchema` block through `envelopeSchema()`. It also renders the shared
 * procedure block of each shadowing pair from the one fragment under
 * `src/agents/procedures/`. `npm run agents:sync` writes both into the agent
 * files, and the pins in `tests/loop-agents.test.ts` fail on any drift rather
 * than leaving the literals maintained by hand.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEVIATION_PLANNED_MARKER,
  DEVIATION_SECTIONS,
} from "../core/deviation-report.js";
import { envelopeSchema, type JsonSchema } from "../loop/delegation.js";
import {
  ADVISORY_REVIEW_FIELDS_SCHEMA,
  CI_FIX_FIELDS_SCHEMA,
  COHERENCE_FIELDS_SCHEMA,
  DEVIATION_FIELDS_SCHEMA,
  DIAGNOSTIC_FIELDS_SCHEMA,
  EFFORT_REVIEW_FIELDS_SCHEMA,
  HARVEST_FIELDS_SCHEMA,
  LAND_FIELDS_SCHEMA,
  PR_WRITER_FIELDS_SCHEMA,
  RECONCILE_FIELDS_SCHEMA,
  REPAIR_FIELDS_SCHEMA,
  SPLIT_FIELDS_SCHEMA,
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
  {
    name: "loop-architecture-reconciler",
    fieldsSchema: RECONCILE_FIELDS_SCHEMA,
  },
  {
    name: "loop-advisory-reviewer",
    fieldsSchema: ADVISORY_REVIEW_FIELDS_SCHEMA,
  },
  { name: "loop-coherence-refactorer", fieldsSchema: COHERENCE_FIELDS_SCHEMA },
  { name: "loop-test-runner", fieldsSchema: SUITE_GATE_FIELDS_SCHEMA },
  { name: "loop-effort-reviewer", fieldsSchema: EFFORT_REVIEW_FIELDS_SCHEMA },
  { name: "loop-triage", fieldsSchema: TRIAGE_FIELDS_SCHEMA },
  { name: "loop-pr-writer", fieldsSchema: PR_WRITER_FIELDS_SCHEMA },
  { name: "loop-diagnostic", fieldsSchema: DIAGNOSTIC_FIELDS_SCHEMA },
  { name: "loop-split", fieldsSchema: SPLIT_FIELDS_SCHEMA },
  { name: "loop-repairer", fieldsSchema: REPAIR_FIELDS_SCHEMA },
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
  return [
    "outputSchema: |",
    ...json.split("\n").map((line) => `  ${line}`),
  ].join("\n");
}

/** Replace the frontmatter `outputSchema` block with the rendered one. */
function replaceOutputSchema(
  frontmatter: string,
  fieldsSchema: JsonSchema,
): string {
  const lines = frontmatter.split("\n");
  const start = lines.findIndex((line) => line.startsWith("outputSchema:"));
  if (start === -1)
    throw new Error("the agent frontmatter declares no outputSchema");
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

// ─── The shared procedures ────────────────────────────────────────────────────

/**
 * The procedures the six shadowing loop agents share with the roles they
 * shadow. Each fragment lives once under `src/agents/procedures/` and is
 * rendered into both agents' bodies between the shared markers.
 */
export const SHARED_PROCEDURE_IDS = [
  "tdd-procedure",
  "verify-procedure",
  "deviation-procedure",
  "land-procedure",
  "coherence-procedure",
  "test-runner-procedure",
] as const;

export type SharedProcedureId = (typeof SHARED_PROCEDURE_IDS)[number];

/** Which agents carry which shared procedure block, role and loop agent alike. */
export const AGENT_SHARED_PROCEDURES: Readonly<
  Record<string, SharedProcedureId>
> = {
  "tdd-worker": "tdd-procedure",
  "loop-tdd-worker": "tdd-procedure",
  "slice-verifier": "verify-procedure",
  "loop-slice-verifier": "verify-procedure",
  "deviation-reporter": "deviation-procedure",
  "loop-deviation-reporter": "deviation-procedure",
  "land-worker": "land-procedure",
  "loop-land-worker": "land-procedure",
  "coherence-refactorer": "coherence-procedure",
  "loop-coherence-refactorer": "coherence-procedure",
  "test-runner": "test-runner-procedure",
  "loop-test-runner": "test-runner-procedure",
};

const procedureFragments = new Map<SharedProcedureId, string>();

/** The deviation report's shared prose tokens, filled from its one vocabulary. */
const DEVIATION_PROCEDURE_TOKENS: Readonly<Record<string, string>> = {
  "{{DEVIATION_SECTION_API_SURFACE}}": DEVIATION_SECTIONS.apiSurface,
  "{{DEVIATION_SECTION_SPEC}}": DEVIATION_SECTIONS.spec,
  "{{DEVIATION_SECTION_ABSTRACTION_USAGE}}":
    DEVIATION_SECTIONS.abstractionUsage,
  "{{DEVIATION_SECTION_OUT_OF_SCOPE}}": DEVIATION_SECTIONS.outOfScope,
  "{{DEVIATION_PLANNED_MARKER}}": DEVIATION_PLANNED_MARKER,
};

/** Fill the reported headings and marker into the deviation procedure template. */
function renderProcedure(id: SharedProcedureId, text: string): string {
  if (id !== "deviation-procedure") return text;
  return text.replace(
    /\{\{[A-Z_]+\}\}/g,
    (token) => DEVIATION_PROCEDURE_TOKENS[token] ?? token,
  );
}

/** Read one shared procedure fragment from its single source file. */
export function readSharedProcedure(id: SharedProcedureId): string {
  const cached = procedureFragments.get(id);
  if (cached !== undefined) return cached;
  const path = fileURLToPath(new URL(`./procedures/${id}.md`, import.meta.url));
  const text = renderProcedure(id, readFileSync(path, "utf-8"));
  procedureFragments.set(id, text);
  return text;
}

/** Replace the marked shared procedure block with the one source's text. */
function replaceSharedProcedure(
  body: string,
  name: string,
  id: SharedProcedureId,
): string {
  const startMarker = `<!-- shared:${id}:start -->`;
  const endMarker = `<!-- shared:${id}:end -->`;
  const start = body.indexOf(startMarker);
  const end = body.indexOf(endMarker);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`${name}.md is missing the shared ${id} block`);
  }
  const before = body.slice(0, start + startMarker.length);
  const after = body.slice(end);
  return `${before}\n${readSharedProcedure(id).trim()}\n${after}`;
}

/**
 * The agent file as the one source renders it: the frontmatter outputSchema
 * block regenerated for a loop agent, and the shared procedure block
 * regenerated for every agent that carries one. Any other agent is returned
 * unchanged.
 */
export function renderAgentFile(content: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) return content;
  const frontmatter = match[1];
  const name = frontmatterName(frontmatter);
  const source = loopAgentByName(name);
  const renderedFrontmatter =
    source === undefined
      ? frontmatter
      : replaceOutputSchema(frontmatter, source.fieldsSchema);
  let body = content.slice(match[0].length);
  const procedure = AGENT_SHARED_PROCEDURES[name];
  if (procedure !== undefined)
    body = replaceSharedProcedure(body, name, procedure);
  return `---\n${renderedFrontmatter}\n---\n${body}`;
}

/** The agent names the one source renders files for. */
function generatedAgentNames(): string[] {
  return [
    ...new Set([
      ...LOOP_AGENTS.map((agent) => agent.name),
      ...Object.keys(AGENT_SHARED_PROCEDURES),
    ]),
  ];
}

/** Rewrite every generated agent file under `root`; returns the paths written. */
export function syncAgentFiles(root = process.cwd()): string[] {
  const changed: string[] = [];
  for (const name of generatedAgentNames()) {
    const path = join(root, "agents", `${name}.md`);
    const before = readFileSync(path, "utf-8");
    const after = renderAgentFile(before);
    if (after === before) continue;
    writeFileSync(path, after, "utf-8");
    changed.push(`agents/${name}.md`);
  }
  return changed;
}
