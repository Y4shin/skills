/**
 * The status tool family: the model-facing form of the effort view.
 *
 * One tool, `tw_effort_state`. `/effort-status` draws the timeline as a custom
 * entry so it never enters context; the model needs the same facts and pays a
 * different price, so this tool answers with one line of text and draws the
 * block through its result renderer. Both read the same phase state through
 * the same pure renderer, so the two surfaces cannot disagree.
 *
 * The effort is resolved by the command's resolver (`resolveEffort`), and a
 * refusal is returned as an error result carrying the candidates: the model
 * gets the command's own wording, and the prospective names arrive as data
 * instead of prose to be parsed.
 */

import { Type } from "typebox";
import { renderEffortBlock, renderEffortLine } from "../core/effort-view.js";
import type { EffortPhaseState } from "../core/phase-state.js";
import { effortStatusView } from "../status.js";
import { defStructured, findRoot, outcome, type Tool, type ToolRenderInput, type ToolResultComponent } from "./support.js";

/** The details one successful call carries: the effort, and the phase state the block is drawn from. */
interface EffortStateDetails {
  effort: string;
  archived: boolean;
  state: EffortPhaseState;
}

/**
 * The result renderer: the command's block, drawn from the phase state in the
 * details.
 *
 * The lines come from `renderEffortBlock`, the same pure function
 * `/effort-status` appends through its entry renderer, so the two surfaces
 * cannot drift. An error result has no phase state to draw: its text is the
 * refusal the command would have printed, so the renderer shows that and
 * nothing else.
 */
export function renderEffortStateResult(result: ToolRenderInput): ToolResultComponent {
  const details = result.details as Partial<EffortStateDetails> | undefined;
  const lines =
    result.isError === true || details?.state === undefined
      ? result.content.map((part) => part.text ?? "").filter((text) => text !== "")
      : renderEffortBlock(details.state);
  return { render: () => lines, invalidate: () => {} };
}

export function statusTools(): Record<string, Tool> {
  return {
    tw_effort_state: defStructured(
      "Report where one effort stands: its current phase and the position inside it, and the full " +
        "timeline block in the transcript. Call it when the operator asks where an effort stands, how far " +
        "along it is, or what is left, and instead of reading state.yaml or reconstructing progress from the " +
        "artifact tree: it answers from the same phase state the phase openers gate on. The text result is " +
        "one line (the model's only cost); the block the operator sees is the one /effort-status draws, from " +
        "the same renderer. A missing or ambiguous effort name is refused with the candidates named, exactly " +
        "as the command refuses it.",
      Type.Object({
        effort: Type.String({
          description: "The effort slug, exactly as it appears under docs/tasks/ (live before archive)",
        }),
      }),
      async (p, ctx) => {
        const root = findRoot(ctx.directory);
        const view = effortStatusView(root, String(p.effort ?? ""));
        if (view.kind === "refused") {
          // The refusal is an error result, not a throw: the command's own
          // wording reaches the model, and the candidates stay readable as
          // data beside it instead of being re-parsed out of the sentence.
          return { text: view.reason, details: { candidates: view.candidates }, isError: true };
        }
        return outcome(renderEffortLine(view.state), {
          effort: view.state.effort,
          archived: view.state.archived,
          state: view.state,
        });
      },
      // Declared in every state: the view answers any time, so no phase's
      // opener is its activation path.
      { activeByDefault: true, renderResult: renderEffortStateResult },
    ),
  };
}
