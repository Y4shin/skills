/**
 * `/effort-status`: the operator's rendered timeline of one effort.
 *
 * The command reads one effort by name, turns the phase state into the block
 * the renderer draws, and appends that block as a custom entry. A custom entry
 * never joins model context, so the command costs no model turn and no tokens:
 * the operator can call it as often as they like and the block stays in the
 * transcript for later comparison.
 *
 * The entry carries the rendered lines, never the tree: the renderer below the
 * command is a pure function of the phase state, and the effort-state tool
 * draws the same lines from the same function, so the two surfaces cannot
 * disagree. The command itself is one small handler over the shared effort
 * resolver (`resolveEffort`), which is live-before-archive and refuses a
 * missing or ambiguous name by naming the candidates.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { renderEffortBlock } from "./core/effort-view.js";
import {
  effortFacts,
  phaseState,
  type EffortPhaseState,
} from "./core/phase-state.js";
import { findRoot, resolveEffort, scanMemo } from "./tools/support.js";
import { warn } from "./warning.js";

/** The custom entry type the command appends and the renderer draws. */
export const EFFORT_STATUS_ENTRY = "task-workflow.effort-status";

/** What one appended block carries: the effort it names and the lines it drew. */
export interface EffortStatusEntryData {
  effort: string;
  archived: boolean;
  block: string[];
}

/**
 * The answer both reach paths read: a block to draw, its phase state, or the
 * refusal that changed nothing. The phase state travels beside the entry so
 * the tool path needs no second read of the tree, and the two surfaces cannot
 * disagree about which effort they answered for.
 */
export type EffortStatusView =
  | { kind: "view"; entry: EffortStatusEntryData; state: EffortPhaseState }
  | { kind: "refused"; reason: string; candidates: string[] };

/**
 * Read one effort by name and render its phase state.
 *
 * One artifact scan per call, through the memo, so the resolver and the phase
 * state read the same tree. An archived effort is read from under the archive
 * and answers every phase through from the phase-state module itself, never
 * from a special case here.
 */
export function effortStatusView(
  root: string,
  selector: string,
): EffortStatusView {
  const resolution = resolveEffort(root, selector);
  if (resolution.kind === "refused") {
    return {
      kind: "refused",
      reason: resolution.reason,
      candidates: resolution.candidates,
    };
  }
  const facts = effortFacts(
    scanMemo(root)(),
    resolution.dir,
    resolution.archived,
  );
  const state = phaseState(facts);
  return {
    kind: "view",
    entry: {
      effort: state.effort,
      archived: state.archived,
      block: renderEffortBlock(state),
    },
    state,
  };
}

/**
 * Register the surface: the entry renderer that draws an appended block, and
 * the command that appends one. The line list the command stores is exactly
 * what the renderer draws, so a resumed session redraws the block from the
 * transcript without touching the tree again.
 */
export function registerEffortStatus(pi: ExtensionAPI): void {
  pi.registerEntryRenderer<EffortStatusEntryData>(
    EFFORT_STATUS_ENTRY,
    (entry) => ({
      render: () => entry.data?.block ?? [],
      invalidate: () => {},
    }),
  );

  pi.registerCommand("effort-status", {
    description:
      "Render an effort's phase timeline in the transcript, at no context cost",
    handler: async (args, ctx) => {
      const view = effortStatusView(findRoot(ctx.cwd), args);
      if (view.kind === "refused") {
        // A refusal changes nothing: no entry is appended, and the warning seam
        // notifies the operator with the candidates and, in a live session,
        // hands the refusal to the main-thread agent.
        await warn(
          {
            notify: (message, level) => ctx.ui.notify(message, level),
            ...(typeof pi.sendMessage === "function"
              ? {
                  sendMessage: (message, options) =>
                    pi.sendMessage(message, options),
                }
              : {}),
            live: ctx.hasUI === true,
          },
          `effort-status: ${view.reason}`,
        );
        return;
      }
      pi.appendEntry(EFFORT_STATUS_ENTRY, view.entry);
    },
  });
}
