/**
 * `/effort-loop`: the operator's command that derives an effort's loop state
 * from the artifact tree and hands the effort to the loop's drive.
 *
 * The command resolves the effort (the argument, defaulting to the state
 * file's map pointer), builds the loop facts from one scan, derives the
 * three-state loop state, runs the mechanical preflight, reads the ticket
 * budget, and reports. When the delegation seams are present it hands the
 * report to the drive (`src/loop/drive.ts`), which works the tickets and runs
 * the effort's reviews; on acceptance the hand-back (`src/loop/handback.ts`)
 * returns control to the main thread. The report's shape and text live in
 * `src/loop/report.ts`.
 *
 * This module keeps the command registration and the handler, and re-exports
 * the report, hand-back, drive, and chain-position names the command's own
 * callers and tests reach for.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  readLoopSettings,
  type ReadGateConfigDeps,
} from "../core/repo-gate.js";
import {
  loopFacts,
  loopRoot,
  loopStateHolds,
  loopStateOf,
  nextTicket,
  preflightHolds,
} from "../core/loop-state.js";
import {
  findRoot,
  loadState,
  resolveEffort,
  scanMemo,
} from "../tools/support.js";
import type { NotifyLevel } from "../warning.js";
import type { UncertaintyQuestion } from "./chain.js";
import type { CommandRun } from "./closeout.js";
import {
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "./delegation.js";
import { deviationRows } from "./deviations.js";
import { repairRows } from "./repair.js";
import { driveEffort, stopRequested, type DriveDeps } from "./drive.js";
import {
  handBack,
  stopHandOff,
  type HandBackDeps,
  type HandBackMessage,
  type HandBackMessageOptions,
} from "./handback.js";
import {
  emptyReport,
  markStopped,
  preflightLine,
  refuseReport,
  renderReport,
  type LoopReport,
} from "./report.js";
import { progressLine } from "./progress.js";
import type { FollowUpProposal } from "./review-loop.js";
import { recordStopFeedback } from "./stop-feedback.js";

export type { LoopReport } from "./report.js";
export { OPERATOR_STOP_REASON } from "./report.js";
export {
  EFFORT_LOOP_ENTRY,
  EFFORT_LOOP_STOP_MESSAGE,
  EFFORT_LOOP_SUMMARY_MESSAGE,
  STOP_HAND_OFF_INSTRUCTION,
  type EffortLoopEntryData,
  type HandBackMessage,
  type HandBackMessageOptions,
} from "./handback.js";
export {
  chainBriefFor,
  currentChainPosition,
  type ChainPosition,
} from "./drive.js";

export const LOOP_COMMAND = "effort-loop";

/** Everything the command reads: the drive's seams, the hand-back's, and the session UI. */
export interface LoopCommandDeps extends DriveDeps, HandBackDeps {
  /** Where the report is sent; the session UI's notify in production. */
  notify?: (message: string, level?: NotifyLevel) => void;
  /** Whether the session is live (dialog-capable UI); absent or false is print mode. */
  hasUI?: boolean;
}

/**
 * Run the command's read-only derivation and build the report. Nothing is
 * written and nothing is dispatched; the handler hands the report to the drive
 * afterwards when an eligible ticket and the delegation seams are present.
 */
export function runLoopCommand(
  deps: LoopCommandDeps,
  args: string,
): LoopReport {
  const root = findRoot(deps.cwd);
  const state = loadState(root);
  const schemaVersion =
    typeof state.rest.schema_version === "number"
      ? state.rest.schema_version
      : null;
  const budget = readLoopSettings(root, deps.settingsDeps ?? {});
  // The report is built once per run and refused through the one helper, so a
  // refusal path never repeats the literal for the renderer and the return.
  const report = emptyReport({
    ticketBudget: budget.ticketBudget,
    budgetDiagnostics: budget.diagnostics,
  });

  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const selector = tokens[0] ?? state.map ?? "";
  const explicitTicket = tokens[1];

  const resolution = resolveEffort(root, selector);
  if (resolution.kind === "refused")
    return refuseReport(report, resolution.reason);

  const index = scanMemo(root)();
  const facts = loopFacts(index, resolution.dir, resolution.archived);
  const loopState = loopStateOf(facts);
  const holds = loopStateHolds(facts);
  const next = nextTicket(facts);
  const eligible = next?.slug ?? null;
  const targetTicket = explicitTicket ?? eligible ?? undefined;
  const preflight = preflightHolds(
    loopRoot(index, schemaVersion),
    resolution.effort,
    targetTicket,
  );

  report.effort = resolution.effort;
  report.deviations = deviationRows(resolution.effort, root);
  report.repairs = repairRows(resolution.effort, root);
  report.state = loopState;
  report.stateHolds = holds;
  report.preflightHolds = preflight;
  report.eligible = eligible;
  if (preflight.length > 0) {
    return refuseReport(report, preflight.map(preflightLine).join("; "));
  }
  report.ok = true;
  report.text = renderReport(report);
  return report;
}

/**
 * The handler over one deps object: tests call it without a live Pi session,
 * and the registered command wraps it with the session's own UI and cwd.
 */
export function createLoopCommandHandler(
  deps: LoopCommandDeps,
): (args: string, ctx?: unknown) => Promise<LoopReport> {
  return async (args: string, ctx?: unknown) => {
    resetDelegationNodeIds();
    const context = ctx as
      | {
          hasUI?: unknown;
          signal?: AbortSignal;
          ui?: { notify?: (message: string, level?: NotifyLevel) => void };
        }
      | undefined;
    const stop = deps.stop ?? context?.signal;
    const notify = deps.notify ?? context?.ui?.notify;
    const baseDeps: LoopCommandDeps =
      stop !== undefined && stop !== deps.stop ? { ...deps, stop } : deps;
    const effectiveDeps: LoopCommandDeps =
      typeof notify === "function" && notify !== baseDeps.notify
        ? { ...baseDeps, notify }
        : baseDeps;
    // The operator sees one info-level line per transition through the same
    // notify seam the hand-back uses; a caller's own progress seam wins and a
    // session without notify keeps the loop silent.
    const withProgress: LoopCommandDeps =
      effectiveDeps.progress !== undefined || typeof notify !== "function"
        ? effectiveDeps
        : {
            ...effectiveDeps,
            progress: (event) => notify(progressLine(event), "info"),
          };
    const report = runLoopCommand(withProgress, args);
    if (
      report.ok &&
      report.effort !== null &&
      withProgress.events !== undefined &&
      withProgress.git !== undefined
    ) {
      await driveEffort(withProgress, report);
    }
    if (stopRequested(withProgress) && !report.stopped) markStopped(report);
    const live = withProgress.hasUI ?? context?.hasUI === true;
    if (
      report.ok &&
      !report.stopped &&
      report.state === "accepted-for-archival" &&
      report.effort !== null
    ) {
      report.summary = await handBack(withProgress, report, live);
      report.text = renderReport(report);
      notify?.(report.text, "info");
    } else {
      report.text = renderReport(report);
      recordStopFeedback(withProgress.events, report);
      // The stop hand-off routes a warning through the warning seam, which
      // notifies the operator and hands it to the model in a live session; an
      // operator stop is not a warning to hand to the model.
      await stopHandOff(withProgress, report, live);
    }
    return report;
  };
}

/** The exit status a command reports when its timeout killed it (the shell's convention). */
const TIMEOUT_EXIT_CODE = 124;

/**
 * The command runner over the session's exec seam: the command gate and the
 * close-out CI gate both run a command line through the platform's shell in the
 * repository root, bounded by the timeout the caller grants. A process the exec
 * seam killed on the timeout resolves with exit code zero when it died by
 * signal, so a killed process is reported as the timeout exit code instead of
 * reading as a pass. Exported for the seam's test.
 */
export function shellRunner(
  exec: NonNullable<LoopCommandApi["exec"]>,
  cwd: string,
): CommandRun {
  return async (command, timeoutMs) => {
    const [shell, args] =
      process.platform === "win32"
        ? ["cmd", ["/c", command]]
        : ["sh", ["-lc", command]];
    const started = Date.now();
    const ran = await exec(shell, args, { cwd, timeout: timeoutMs });
    const parts = [ran.stderr, ran.stdout]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter((part) => part !== "");
    if (ran.killed)
      parts.push(`command killed after its ${timeoutMs}ms timeout`);
    const code = ran.killed && ran.code === 0 ? TIMEOUT_EXIT_CODE : ran.code;
    return { code, output: parts.join("\n"), durationMs: Date.now() - started };
  };
}

/** The extension surface the command registration reads: command registration plus the seams. */
export type LoopCommandApi = Pick<ExtensionAPI, "registerCommand"> &
  Partial<
    Pick<
      ExtensionAPI,
      | "events"
      | "exec"
      | "getActiveTools"
      | "setActiveTools"
      | "sendMessage"
      | "appendEntry"
    >
  >;

/**
 * Register `/effort-loop` on the extension API. The command registers in every
 * gate state, like the operator's effort view, so a gated repository still
 * registers it; the loop reads the artifact tree and acts only on a work repo.
 */
export function registerLoopCommand(pi: LoopCommandApi): void {
  pi.registerCommand(LOOP_COMMAND, {
    description:
      "Work an effort through the loop: report its loop state and preflight, or work the next ready ticket through its chain and close-out",
    handler: async (args, ctx) => {
      const exec = pi.exec;
      const getActive = pi.getActiveTools;
      const setActive = pi.setActiveTools;
      const appendEntry = pi.appendEntry;
      const sendMessage = pi.sendMessage;
      const activeSeams =
        typeof getActive === "function" && typeof setActive === "function"
          ? {
              getActiveTools: () => getActive(),
              setActiveTools: (names: string[]) => setActive(names),
            }
          : {};
      const entrySeam =
        typeof appendEntry === "function"
          ? {
              appendEntry: (customType: string, data?: unknown) =>
                appendEntry(customType, data),
            }
          : {};
      const messageSeam =
        typeof sendMessage === "function"
          ? {
              sendMessage: (
                message: HandBackMessage,
                options?: HandBackMessageOptions,
              ) => sendMessage(message, options),
            }
          : {};
      const handler = createLoopCommandHandler({
        cwd: ctx.cwd,
        hasUI: ctx.hasUI,
        ...(ctx.signal !== undefined ? { stop: ctx.signal } : {}),
        ...activeSeams,
        ...entrySeam,
        ...messageSeam,
        ...(pi.events !== undefined ? { events: pi.events } : {}),
        ...(typeof exec === "function"
          ? {
              git: async (gitArgs: string[]) => {
                const ran = await exec("git", gitArgs, { cwd: ctx.cwd });
                if (ran.code !== 0) {
                  throw new Error(
                    ran.stderr.trim() ||
                      `git ${gitArgs.join(" ")} exited ${ran.code}`,
                  );
                }
                return ran.stdout;
              },
              run: shellRunner(exec, findRoot(ctx.cwd)),
            }
          : {}),
        ...(ctx.hasUI === true && typeof ctx.ui?.confirm === "function"
          ? {
              operatorYes: (proposal: FollowUpProposal) =>
                ctx.ui.confirm(
                  "Create a follow-up effort?",
                  `The effort review proposes follow-up effort '${proposal.target}': ` +
                    (proposal.reason !== ""
                      ? proposal.reason
                      : proposal.findings.join("; ")),
                ),
            }
          : {}),
        ...(ctx.hasUI === true && typeof ctx.ui?.input === "function"
          ? {
              operatorResolution: async (question: UncertaintyQuestion) => {
                if (typeof ctx.ui?.confirm === "function") {
                  const proceed = await ctx.ui.confirm(
                    `Uncertainty stop in ticket '${question.ticket}' (${question.path})`,
                    `${question.contents}\n\nRecord a resolution and resume the chain?`,
                  );
                  if (!proceed) return null;
                }
                return (
                  (await ctx.ui.input(
                    `Resolution for ticket '${question.ticket}'`,
                    "What was decided; the resumed worker reads this",
                  )) ?? null
                );
              },
            }
          : {}),
        ...(typeof ctx.ui?.notify === "function"
          ? {
              notify: (message: string, level?: NotifyLevel) =>
                ctx.ui.notify(message, level ?? "info"),
            }
          : {}),
      });
      await handler(args, ctx);
    },
  });
}
