/**
 * Regenerate the generated parts of the loop agent definitions from their one
 * source: the frontmatter `outputSchema` blocks from `src/loop/steps.ts` and
 * the shared procedure blocks from `src/agents/procedures/`.
 *
 * Run through `npm run agents:sync`. The drift pin in
 * `tests/loop-agents.test.ts` fails when a committed agent file does not match
 * what this script writes.
 */

import { createViteServer } from "vitest/node";

const root = process.cwd();
const server = await createViteServer({
  root,
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

try {
  const sources = await server.ssrLoadModule(
    "/src/agents/loop-agent-sources.ts",
  );
  const changed = sources.syncAgentFiles(root);
  console.log(
    changed.length === 0
      ? "loop agents are in sync"
      : `updated ${changed.join(", ")}`,
  );
} finally {
  await server.close();
}
