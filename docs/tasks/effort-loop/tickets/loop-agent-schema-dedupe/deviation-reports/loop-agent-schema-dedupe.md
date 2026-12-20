---
type: deviation report
title: Deviation report for loop-agent-schema-dedupe
status: stable
---

## Deviation report: loop-agent-schema-dedupe

### API surface changes

- **Planned:** each `agents/loop-*.md` carries an `outputSchema` literal that
  duplicates `envelopeSchema(<fields schema>)` from `src/loop/steps.ts`; one
  source feeds both, and a drift between an agent definition and its step
  schema fails a test rather than being maintained by hand in twelve files.
  - **Actual:** new module `src/agents/loop-agent-sources.ts` exports
    `LOOP_AGENTS` (the twelve agent names mapped to their `*_FIELDS_SCHEMA`),
    `renderOutputSchema(fieldsSchema)` (serializes
    `envelopeSchema(fieldsSchema)` as the frontmatter `outputSchema: |` YAML
    block), `renderAgentFile(content)`, `SHARED_PROCEDURE_IDS`,
    `SharedProcedureId`, `AGENT_SHARED_PROCEDURES`, `readSharedProcedure(id)`,
    and `syncAgentFiles(root?)`. `scripts/sync-loop-agents.mjs`, wired as
    `npm run agents:sync`, loads the module through `vitest/node`'s Vite SSR
    loader and writes every generated agent file. The rendered schemas match
    the twelve existing inline literals byte for byte (the agent diffs contain
    no `outputSchema` lines), so this ticket added the drift guard, not new
    schema text.
  - **Impact:** none on the loop's runtime or on other tickets. The new
    `npm run agents:sync` command is a developer entry point: a step-schema
    change in `src/loop/steps.ts` now requires running it, and the drift pin
    in `tests/loop-agents.test.ts` fails naming that command otherwise.

- **Planned:** the six loop agents that shadow an existing role stop repeating
  its prose; each pair reads from one place, so a procedure change reaches
  both, and the loop agent states plainly where it differs.
  - **Actual:** six fragments under
    `src/agents/procedures/{tdd,verify,deviation,land,coherence,test-runner}-procedure.md`
    are rendered between `<!-- shared:<id>:start -->` and
    `<!-- shared:<id>:end -->` markers into both the role agent and its
    `loop-*` counterpart (`AGENT_SHARED_PROCEDURES` maps the six pairs). Each
    of the six loop agents gains a `## Loop differences` section stating the
    structured envelope, the absence of `tw_*` tools, the loop-owned writes,
    and any loop-only behaviour.
  - **Impact:** those twelve agent files are now generated artifacts for their
    marked blocks. A future edit to one member's shared section must edit the
    fragment and run `npm run agents:sync`; a hand edit fails
    `tests/loop-agents.test.ts`. The HTML comment markers now appear as visible
    text in all twelve agent prompts (cosmetic).

- **Planned:** the agent pins in `tests/loop-agents.test.ts` and the prose
  guards keep holding.
  - **Actual:** the existing pins are unchanged. `tests/loop-agents.test.ts`
    gains 25 tests: 12 rendered-drift pins through the existing `describe.each`
    (each fails with `run npm run agents:sync`), 1 `LOOP_AGENTS` order test
    against the existing `AGENTS` table, and 12 shared-pair tests (6 checking
    each block equals its fragment and both files re-render identically, 6
    checking `## Loop differences`). File now 61 tests.
  - **Impact:** none for dependents.

### Abstraction usage

- Used/was specified: yes, with one layout note. The renderer imports
  `envelopeSchema` and `JsonSchema` from `src/loop/delegation.ts` and the
  twelve `*_FIELDS_SCHEMA` constants from `src/loop/steps.ts`; it declares no
  schema of its own and no second validator. `tests/loop-agents.test.ts`
  imports the same maps it pins. The layout note: the architecture document's
  "Module layout" says new modules live under `src/loop/` except the pure
  `src/core/loop-state.ts`, and this ticket opens a new `src/agents/` source
  tree (`loop-agent-sources.ts` plus `procedures/*.md`) and a new top-level
  script `scripts/sync-loop-agents.mjs`, which the architecture document does
  not name. Nothing in `src/loop/` was touched.

### Out-of-scope changes

- The six role agents (`agents/tdd-worker.md`, `slice-verifier.md`,
  `deviation-reporter.md`, `land-worker.md`, `coherence-refactorer.md`,
  `test-runner.md`) were rewritten, not just given a shared block. The shared
  procedure text speaks in the loop's vocabulary (`ticket_doc`, `architecture`,
  `branch`, `effort_branch`, `merge_flag`, `inconsistencies`, `testing_guide`,
  `findings`, "the branch step created the ticket branch") and now appears
  verbatim in the deprecated skills' role agents, where the dispatcher is a
  phase and several of those names are not task keys. Their local sections bob
  up in slight conflict with the shared text:
  - `slice-verifier`: shared step 5 says "Report every failure in `findings`,
    one line each" while its `## Report` section asks for a one-line prose
    sentence. The heading also now reads `## Report` followed by `Report:
    ...`, a duplicated word.
  - `coherence-refactorer`: its `## Inputs` names "the arch spec pointer",
    while shared step 1 names the `architecture`/`base`/`context` keys; the
    shared rule 3 dropped "do not go looking for extra work" and the "stop and
    fail" wording (the `## Verdict protocol` `STOPPED` still covers it).
  - `test-runner`: shared step 4 lost "report the command, its number (when it
    has one), and the failing output"; its `## Output` still asks for one line
    per command with the failing output.
  - `tdd-worker`: the "Intended, spec'd API change" bullet dropped "record it
    in your `## Divergence from plan` section (and in `uncertainty.md` if you
    need a decision)" for "record it in your output"; the `## Divergence from
    plan` section still exists. Its `## Workflow feedback` paragraph was edited
    with broken wrapping and indentation (`agents/tdd-worker.md:85-89`, the
    inserted uncertainty-stop sentence runs into "Use it\n  autonomously ...
    friction inherent to the pipeline rather\nthan ..."), which reads as a
    botched paste.
  - `deviation-reporter` and its loop counterpart still carry the legacy
    `arch-spec.md` parenthetical, though the loop works on schema-5 trees only.
- Cosmetic: the shared-block HTML comment markers stay in the rendered agent
  prompts.
- Not generated: the other six loop agents (`loop-advisory-reviewer`,
  `loop-architecture-reconciler`, `loop-ci-fixer`, `loop-effort-reviewer`,
  `loop-harvest-worker`, `loop-triage`) carry no shared block because they
  shadow no role; only their `outputSchema` block is rendered, and none
  differed.
- Correctly absent: no changes to `src/loop/`, `skills/`, `docs/engineering/`,
  `README.md`, or `docs/tasks/effort-loop/architecture.md`.
- The working tree still carries the pre-existing unstaged
  `docs/tasks/state.yaml` change and the untracked `prototypes/` directory;
  this ticket staged or committed neither. This report file is likewise left
  unstaged.

### Ticket doc update needed?

yes. Append to `## Implementation notes` (the section does not exist yet;
create it after `## Blocked by`):

- One schema source is `src/agents/loop-agent-sources.ts`: `LOOP_AGENTS` maps
  the twelve `agents/loop-*.md` names to their `*_FIELDS_SCHEMA` in
  `src/loop/steps.ts`; `renderOutputSchema` renders the frontmatter
  `outputSchema: |` block from `envelopeSchema(fieldsSchema)`. The rendered
  blocks are byte-identical to the previous inline literals.
- One procedure source per shadowing pair lives under
  `src/agents/procedures/<id>.md` (`tdd-procedure`, `verify-procedure`,
  `deviation-procedure`, `land-procedure`, `coherence-procedure`,
  `test-runner-procedure`); `AGENT_SHARED_PROCEDURES` maps both the role agent
  and its `loop-*` counterpart to the id. Blocks render between
  `<!-- shared:<id>:start -->` / `<!-- shared:<id>:end -->` markers.
- Regenerate with `npm run agents:sync` (`scripts/sync-loop-agents.mjs`, run
  through `vitest/node`'s Vite SSR loader because plain Node type stripping
  cannot resolve the repo's `.js` TS import specifiers). It rewrites the twelve
  loop agents' `outputSchema` blocks and the twelve agents' shared blocks in
  place; it is idempotent and reports `loop agents are in sync` when unchanged.
- `tests/loop-agents.test.ts` pins the agent files against `renderAgentFile`
  (a drift fails naming `npm run agents:sync`) and pins each shared block
  against its fragment, plus `## Loop differences` on the six loop agents.
- The six role agents' prose changed when their procedures moved into the
  shared fragments; treat the fragments as the place to edit, not the agent
  files.

### User attention needed?

yes, minor: all three ticket bullets are covered and verified green, and the
runtime surface is unchanged, but two things want a human look.

First, the shared procedure text is written for the loop and now reads in the
deprecated skills' role agents too: `slice-verifier`'s shared step names
`findings` while its local report asks for a sentence, `coherence-refactorer`'s
local inputs and the shared pointer names differ, and `tdd-worker` lost parts
of its "record it in `## Divergence from plan` / `uncertainty.md`" guidance.
The deprecated skills are fallback-only, so this is not blocking, but their
agent instructions are now less specific than before. The botched `## Workflow
feedback` wrap in `agents/tdd-worker.md:85-89` and the duplicated `## Report` /
`Report:` heading in `agents/slice-verifier.md` are worth a one-line fix.

Second, the architecture document's "Module layout" does not mention the new
`src/agents/` source tree, `src/agents/procedures/`, `scripts/sync-loop-agents.mjs`,
or the `agents:sync` npm script, so the next architecture reconcile should
record them.

### Verification

- `npm run agents:sync` -> `loop agents are in sync`
- `npm run typecheck` -> clean
- `npm run typecheck:tests` -> clean
- `npx vitest run tests/loop-agents.test.ts tests/workflow-prose.test.ts` ->
  107 passed (2 files); `tests/loop-agents.test.ts` alone is 61 tests
- `npx vitest run tests/skills.test.ts` -> 642 passed
- `npm test` -> 50 files, 2097 tests passed
