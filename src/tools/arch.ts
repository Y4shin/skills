/**
 * The architecture tool family: the model-facing surfaces of the standalone
 * architecture capability. The family grows one tool per ticket; this module
 * is the single place the `arch_*` record is assembled.
 *
 * `arch_validate` checks an architecture description directory against the
 * settled schema rules and answers accept or the exact refusals. It works in
 * any repository with no effort tree, and is disclosed only while the
 * `architecture` skill is open.
 */

import { isAbsolute, resolve as resolvePath } from "node:path";
import { Type } from "typebox";
import { validateArchitecture } from "../arch/validate.js";
import {
  defStructured,
  outcome,
  type Tool,
  type ToolContext,
} from "./support.js";

function resolveInputPath(ctx: ToolContext, path: string): string {
  return isAbsolute(path) ? path : resolvePath(ctx.directory, path);
}

export function archTools(): Record<string, Tool> {
  return {
    arch_validate: defStructured(
      "Validate an architecture description directory against the settled schema rules: strict " +
        "partitioning, one owner per source element, supported exceptions, real unit and symbol " +
        "references, unique section headings, relationship prose, and an unmodified prose basis. " +
        "Returns accept or the exact refusals, each with its rule and the offending unit or file. " +
        "Pass source_dir to check a candidate's prose_basis against the source architecture; " +
        "a moved basis is refused. Works in any repository and needs no effort tree.",
      Type.Object({
        architecture_dir: Type.String({
          description:
            "Path to the architecture description directory (absolute or relative to the session directory)",
        }),
        source_dir: Type.Optional(
          Type.String({
            description:
              "Path to the source architecture directory; enables the prose-basis-moved check",
          }),
        ),
      }),
      async (p, ctx) => {
        const dir = resolveInputPath(ctx, String(p.architecture_dir));
        try {
          const result = validateArchitecture(
            dir,
            p.source_dir !== undefined
              ? { sourceDir: resolveInputPath(ctx, String(p.source_dir)) }
              : {},
          );
          if (result.ok) {
            return outcome(
              `Architecture valid: ${dir} breaks no schema rule.`,
              { ok: true, refusals: [] },
            );
          }
          const lines = result.refusals.map((refusal) => {
            const where =
              refusal.unit !== undefined
                ? `unit ${refusal.unit}`
                : refusal.path !== undefined
                  ? refusal.path
                  : "architecture";
            return `${refusal.rule} (${where}): ${refusal.detail}`;
          });
          return outcome(
            `Architecture invalid: ${result.refusals.length} refusal(s).\n${lines.join("\n")}`,
            { ok: false, refusals: result.refusals },
          );
        } catch (error) {
          return {
            text: `Cannot validate architecture: ${(error as Error).message}`,
            details: { ok: false, refusals: [] },
            isError: true,
          };
        }
      },
    ),
  };
}
