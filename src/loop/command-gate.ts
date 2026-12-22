/**
 * The repository's mechanical command gate: the `taskWorkflow.commands` config
 * reader, the one command runner seam the chain and the close-out CI gate both
 * use, the gate record the rest of the loop briefs from, and the absent-config
 * stop.
 *
 * Config entries are read through the shared map-valued settings reader, so
 * the file's key order, project-over-global precedence, and the integer-like
 * name diagnostic are the reader's, not a second copy. A string entry is a
 * command line; an object entry is `{ command, timeout? }` with the timeout in
 * seconds; `null` marks a conventional name deliberately absent so its warning
 * is silenced.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { readSettingsMap, type ReadGateConfigDeps } from "../core/repo-gate.js";
import { messageOf } from "../core/err.js";
import { cutTo, isObject, oneLine } from "../core/shape.js";

// ─── The conventional names and the recommendation ────────────────────────────

/** The command names whose absence produces a one-line warning. */
export const CONVENTIONAL_COMMANDS = [
  "typecheck",
  "lint",
  "test",
  "format",
] as const;

/** The recommended command lines named by the absent-config stop. */
export const RECOMMENDED_COMMANDS: Readonly<Record<string, string>> = {
  typecheck: "npm run typecheck",
  lint: "npm run lint",
  test: "npm test",
  format: "npm run format",
};

/** The recommended commands as an ordered name/command list. */
export function recommendedCommands(): Array<{
  name: string;
  command: string;
}> {
  return Object.entries(RECOMMENDED_COMMANDS).map(([name, command]) => ({
    name,
    command,
  }));
}

/** The reason the loop stops when the repository declares no command config. */
export function absentCommandConfigReason(): string {
  const recommendations = recommendedCommands()
    .map(({ name, command }) => `${name}: ${command}`)
    .join(", ");
  return (
    "no taskWorkflow.commands config in the project settings; the command gate needs commands, " +
    `for example: ${recommendations}. Add taskWorkflow.commands to .pi/settings.json; the loop does not write it.`
  );
}

// ─── The config reader ────────────────────────────────────────────────────────

/** One runnable command entry, in the settings file's key order. */
export interface CommandConfigEntry {
  name: string;
  /** The command line to run. */
  line: string;
  /** The per-command timeout in milliseconds, when the entry names one. */
  timeoutMs?: number;
}

/** The command config the gate reads: runnable entries, warnings, and diagnostics. */
export interface CommandConfig {
  entries: CommandConfigEntry[];
  /** One-line warnings for missing conventional names. */
  warnings: string[];
  /** Malformed entries and the shared reader's diagnostics. */
  diagnostics: string[];
}

interface ParsedEntry {
  entry?: CommandConfigEntry;
  diagnostic?: string;
}

function parseEntry(name: string, value: unknown): ParsedEntry {
  if (value === null) return {};
  if (typeof value === "string") {
    const line = value.trim();
    if (line === "") {
      return {
        diagnostic: `taskWorkflow.commands.${name} is an empty command line, skipping the entry`,
      };
    }
    return { entry: { name, line } };
  }
  if (isObject(value)) {
    const command = value.command;
    if (typeof command !== "string" || command.trim() === "") {
      return {
        diagnostic: `taskWorkflow.commands.${name}.command must be a non-empty string, skipping the entry`,
      };
    }
    const timeout = value.timeout;
    if (timeout === undefined) {
      return { entry: { name, line: command.trim() } };
    }
    if (
      typeof timeout !== "number" ||
      !Number.isFinite(timeout) ||
      timeout <= 0
    ) {
      return {
        diagnostic: `taskWorkflow.commands.${name}.timeout must be a positive number of seconds, skipping the entry`,
      };
    }
    return {
      entry: {
        name,
        line: command.trim(),
        timeoutMs: Math.round(timeout * 1000),
      },
    };
  }
  return {
    diagnostic: `taskWorkflow.commands.${name} has an unsupported value, skipping the entry`,
  };
}

/**
 * Read `taskWorkflow.commands` through the shared settings map reader and turn
 * its entries into runnable command lines in the file's key order. A `null`
 * value keeps its conventional name present without running anything, which is
 * how a missing-name warning is silenced. Never throws.
 */
export function readCommandConfig(
  cwd: string,
  deps: ReadGateConfigDeps = {},
): CommandConfig {
  const map = readSettingsMap(cwd, "commands", deps);
  const entries: CommandConfigEntry[] = [];
  const diagnostics: string[] = [...map.diagnostics];
  const present = new Set<string>();
  for (const { name, value } of map.entries) {
    const parsed = parseEntry(name, value);
    if (parsed.diagnostic !== undefined) diagnostics.push(parsed.diagnostic);
    if (parsed.entry !== undefined) {
      entries.push(parsed.entry);
      present.add(name);
    } else if (value === null) {
      // Assigning null is the explicit way to silence a name's warning.
      present.add(name);
    }
  }
  const warnings: string[] = [];
  for (const name of CONVENTIONAL_COMMANDS) {
    if (present.has(name)) continue;
    warnings.push(
      `taskWorkflow.commands is missing '${name}'; the gate may be incomplete ` +
        `(assign null to silence this warning)`,
    );
  }
  return { entries, warnings, diagnostics };
}

// ─── The command runner seam ──────────────────────────────────────────────────

/** What one command run reports: exit status, combined output, duration, and an optional written file. */
export interface CommandOutcome {
  code: number;
  output: string;
  durationMs: number;
  /** A file the runner wrote the long output to, when it shaped one itself. */
  outputFile?: string;
}

/**
 * The one command runner seam: the chain's gate and the close-out CI gate both
 * run through it. `timeoutMs` is the wall-clock bound the caller grants the
 * command.
 */
export type CommandRun = (
  command: string,
  timeoutMs: number,
) => Promise<CommandOutcome>;

// ─── Output shaping and the gate record ───────────────────────────────────────

/** Output at or below this many characters rides inline in the brief. */
export const GATE_SHORT_OUTPUT_LIMIT = 1200;

/** How many leading lines a long output keeps in the brief. */
export const GATE_HEAD_LINES = 12;

/** How many characters the kept head of a long output may carry. */
export const GATE_HEAD_LIMIT = 800;

function safeSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned === "" ? "command" : cleaned;
}

/** Where the gate writes a command's full output when the output is long. */
export function gateOutputFilePath(
  effort: string,
  ticket: string,
  name: string,
): string {
  return join(
    tmpdir(),
    "task-workflow-gate",
    safeSegment(effort),
    safeSegment(ticket),
    `${safeSegment(name)}.log`,
  );
}

function headOf(output: string): string {
  const head = output.split(/\r?\n/).slice(0, GATE_HEAD_LINES).join("\n");
  return cutTo(head, GATE_HEAD_LIMIT);
}

function shapeOutput(
  output: string,
  suppliedFile: string | undefined,
  effort: string,
  ticket: string,
  name: string,
): { output?: string; outputFile?: string } {
  if (output === "") {
    return suppliedFile === undefined ? {} : { outputFile: suppliedFile };
  }
  if (output.length <= GATE_SHORT_OUTPUT_LIMIT) {
    return {
      output,
      ...(suppliedFile !== undefined ? { outputFile: suppliedFile } : {}),
    };
  }
  if (suppliedFile !== undefined)
    return { output: headOf(output), outputFile: suppliedFile };
  const path = gateOutputFilePath(effort, ticket, name);
  const head = headOf(output);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, output, "utf-8");
  } catch {
    // A temp directory that cannot be created or written must not throw out of
    // the gate: the shaped head still carries the command's name, status and
    // first lines, and the missing file is simply omitted from the record.
    return { output: head };
  }
  return { output: head, outputFile: path };
}

/** One declared command's result in the gate record. */
export interface GateCommandRecord {
  name: string;
  ok: boolean;
  exitCode: number;
  /** Inline output when short, or the first lines when long. */
  output?: string;
  /** The file the gate wrote the full long output to. */
  outputFile?: string;
}

/** The gate's record of one run: every command it ran and the one-line status summary. */
export interface GateRecord {
  commands: GateCommandRecord[];
  line: string;
}

function commandStatus(command: GateCommandRecord): string {
  return command.ok ? "ok" : `failed (exit ${command.exitCode})`;
}

function gateLine(
  commands: readonly GateCommandRecord[],
  stoppedForBudget: boolean,
): string {
  const statuses = commands
    .map((command) => `${command.name} ${commandStatus(command)}`)
    .join(", ");
  if (commands.length === 0) {
    return stoppedForBudget
      ? "commands ran: none (the remaining budget was spent before the gate ran)"
      : "commands ran: none";
  }
  const ran = `commands ran: ${statuses}`;
  // A failed gate whose budget ran out mid-list says so on the line itself: the
  // remaining commands never ran, so the statuses alone would read as a pass.
  return stoppedForBudget
    ? `${ran} (the remaining budget was spent before the remaining commands ran)`
    : ran;
}

/** The per-command detail lines of the gate record: status plus output or its path. */
export function gateDetailLines(record: GateRecord): string[] {
  return record.commands.map((command) => {
    let line = `${command.name}: ${commandStatus(command)}`;
    if (command.outputFile !== undefined) {
      const head = oneLine(command.output ?? "");
      if (head !== "") line += `; first lines: ${head}`;
      line += `; full output: ${command.outputFile}`;
    } else if (command.output !== undefined && command.output !== "") {
      line += `; output: ${command.output}`;
    }
    return line;
  });
}

/**
 * The gate record as one brief string: the one-line status summary first, then
 * the per-command detail, then any warnings or diagnostics. One line is enough
 * for the task-layer pointer renderer, which collapses whitespace.
 */
export function gateBrief(
  record: GateRecord,
  warnings: readonly string[] = [],
): string {
  return [
    record.line,
    ...gateDetailLines(record),
    ...warnings.map((warning) => `warning: ${warning}`),
  ].join("; ");
}

// ─── The gate runner ──────────────────────────────────────────────────────────

/** The inputs of one gate run over the declared commands. */
export interface GateRunInput {
  effort: string;
  ticket: string;
  config: CommandConfig;
  run: CommandRun;
  /** The wall-clock budget remaining for this ticket, in milliseconds. */
  remainingMs: number;
}

/** What one gate run leaves behind: pass or fail, the record, and the budget left. */
export interface GateRunResult {
  ok: boolean;
  record: GateRecord;
  remainingMs: number;
}

/**
 * Run the declared commands in their config order, through the command runner
 * seam, against the remaining wall-clock budget. The run stops at the first
 * failing command, so the cheapest check fails first. A command that adds
 * nothing to the budget when the entry names no timeout is bounded by the
 * remaining budget. Never throws.
 */
export async function runCommandGate(
  input: GateRunInput,
): Promise<GateRunResult> {
  const { effort, ticket, config, run } = input;
  let remainingMs = Math.max(0, input.remainingMs);
  const commands: GateCommandRecord[] = [];
  let ok = true;
  let stoppedForBudget = false;

  for (const entry of config.entries) {
    if (remainingMs <= 0) {
      ok = false;
      stoppedForBudget = true;
      break;
    }
    const bounded = Math.max(
      1,
      Math.min(entry.timeoutMs ?? remainingMs, remainingMs),
    );
    const started = Date.now();
    let outcome: CommandOutcome;
    try {
      outcome = await run(entry.line, bounded);
    } catch (error) {
      outcome = {
        code: 1,
        output: messageOf(error),
        durationMs: Date.now() - started,
      };
    }
    const measured = Date.now() - started;
    const duration =
      typeof outcome.durationMs === "number" &&
      Number.isFinite(outcome.durationMs) &&
      outcome.durationMs >= 0
        ? outcome.durationMs
        : measured;
    remainingMs = Math.max(0, remainingMs - duration);
    const exitCode =
      typeof outcome.code === "number" && Number.isFinite(outcome.code)
        ? outcome.code
        : 1;
    const output = typeof outcome.output === "string" ? outcome.output : "";
    const shaped = shapeOutput(
      output,
      outcome.outputFile,
      effort,
      ticket,
      entry.name,
    );
    const commandOk = exitCode === 0;
    commands.push({
      name: entry.name,
      ok: commandOk,
      exitCode,
      ...(shaped.output !== undefined ? { output: shaped.output } : {}),
      ...(shaped.outputFile !== undefined
        ? { outputFile: shaped.outputFile }
        : {}),
    });
    if (!commandOk) {
      ok = false;
      break;
    }
  }

  return {
    ok,
    record: { commands, line: gateLine(commands, stoppedForBudget) },
    remainingMs,
  };
}
