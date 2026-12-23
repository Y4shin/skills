/**
 * The status tool family: the model-facing surfaces of the live line.
 *
 * Two tools, and they answer different halves of the same question: where the
 * work stands. `tw_effort_state` is the effort view: `/effort-status` draws the
 * timeline as a custom entry so it never enters context, while the model needs
 * the same facts and pays a different price, so this tool answers with one line
 * of text and draws the block through its result renderer. Both read the same
 * phase state through the same pure renderer, so the two surfaces cannot
 * disagree. `tw_status_note` writes the footer's last segment, the one part of
 * the line a model authors; the note is held in this process's memory and never
 * written to disk.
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
import { STATUS_NOTE_BOUND, setStatusNote } from "../status-note.js";
import {
  defStructured,
  findRoot,
  outcome,
  type Tool,
  type ToolRenderInput,
  type ToolResultComponent,
} from "./support.js";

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
 * cannot drift. The width the component is drawn at is forwarded, so the block
 * fits the pane instead of relying on the host to wrap it. An error result has
 * no phase state to draw: its text is the refusal the command would have
 * printed, so the renderer shows that and nothing else.
 */
export function renderEffortStateResult(
  result: ToolRenderInput,
): ToolResultComponent {
  const details = result.details as Partial<EffortStateDetails> | undefined;
  const state = result.isError === true ? undefined : details?.state;
  const refusal = result.content
    .map((part) => part.text ?? "")
    .filter((text) => text !== "");
  return {
    render: (width: number) =>
      state === undefined ? refusal : renderEffortBlock(state, width),
    invalidate: () => {},
  };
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
          description:
            "The effort slug, exactly as it appears under docs/tasks/ (live before archive)",
        }),
      }),
      async (p, ctx) => {
        const root = findRoot(ctx.directory);
        const view = effortStatusView(root, String(p.effort ?? ""));
        if (view.kind === "refused") {
          // The refusal is an error result, not a throw: the command's own
          // wording reaches the model, and the candidates stay readable as
          // data beside it instead of being re-parsed out of the sentence.
          return {
            text: view.reason,
            details: { candidates: view.candidates },
            isError: true,
          };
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

    /**
     * The manual note: the last segment of the live line, and the only segment
     * a model writes.
     *
     * Deliberately off by default. It is registered (a codemode script reaches
     * it by name) but never declared, so a model doing unrelated work does not
     * see it and does not reach for it; `tw_open` grants it beside every
     * phase's toolset so a workflow skill can call it directly, and `tw_close`
     * takes it back with the phase. It carries no toolset membership, so
     * granting it can never make a closed skill derive as open.
     *
     * It writes nothing: the note lives in `src/status-note.ts`'s own memory
     * for this process only, which is what keeps two agents in one directory
     * from colliding and a repo with no workflow from needing any setup.
     */
    tw_status_note: defStructured(
      "Write one short note onto the live status line, or clear it. The note is the last segment of the " +
        "footer, after the derived phase and the running children, so it can never displace a fact the " +
        "extension derived. Inside a workflow it sets that segment; outside one it is the whole line, so a " +
        "session in a repository without the workflow still has a status surface. The note is cleared on a " +
        "phase change, so it never outlives the phase it was written for. It is held in memory " +
        `only and never written to disk. Text is stripped to one line and cut at ${STATUS_NOTE_BOUND} ` +
        "characters. Say what you are doing or waiting on, in the operator's terms; do not restate the phase, " +
        "the counts, or the running children, which the line already derives, and do not narrate routine " +
        "steps. Pass an empty note to clear the line.",
      Type.Object({
        note: Type.String({
          description:
            "The note, one short line. An empty string clears it. Restating a derived fact (the phase, " +
            "the position, the running children) is not a note.",
        }),
      }),
      async (p) => {
        const written = setStatusNote(p.note);
        if (written === "") {
          return outcome(
            "Cleared the status note: the line carries only what the extension derives.",
            {
              note: null,
            },
          );
        }
        return outcome(`Status note: ${written}`, { note: written });
      },
    ),
  };
}
