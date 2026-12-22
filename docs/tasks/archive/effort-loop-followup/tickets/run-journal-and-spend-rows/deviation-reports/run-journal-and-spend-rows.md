---
type: deviation report
title: Deviation report for run-journal-and-spend-rows
status: stable
---

## Deviation report: run-journal-and-spend-rows

Reviewed at `ticket/run-journal-and-spend-rows` against
`effort/effort-loop-followup` (1 commit, 9 files, +1425 / -18; 6 source files,
+730 / -14) against the architecture document's per-ticket contract 7 ("Run
journal and spend rows"), the "Run journal and resume" and "Local spend record
and live line" sections of the inlined specification, the journal-seam and
live-line-seam entries of "Seams and their contracts", the
`src/loop/delegation.ts`, `src/loop/chain.ts` and `src/loop/steps.ts` entries of
the module layout, and the ticket's six acceptance criteria. `npx vitest run` is
2358 tests passing across 63 files (15 of them new in
`tests/loop-journal.test.ts`), and `npx tsc --noEmit` and
`npx tsc -p tsconfig.test.json` are both clean.

### API surface changes

- **Planned (contract 7):** "Exports the journal writer, reader and the
  dispatch row builder; the `dispatch` row's fields are the settled list.
  Tickets 8, 9 and 10 consume it." The contract names no module and no export
  names; the journal seam does name four: "`appendJournalRow(effort, row)`
  appends one line; `readJournal(effort)` parses it, tolerating a truncated
  final line; `unfinishedTicket(effort)` and `startingRung(effort, ticket)`
  derive the resume state."
  - **Actual:** `src/loop/journal.ts` exports those four with exactly those
    parameter lists plus an optional trailing `root` (defaulting to
    `process.cwd()`), so `appendJournalRow(effort, row, root?)`,
    `readJournal(effort, root?)`, `unfinishedTicket(effort, root?)` and
    `startingRung(effort, ticket, root?)`. Beside them:
    `dispatchRow(input: DispatchRowInput): DispatchRow`, `journalPath(root, effort)`,
    and the constants and row types `JOURNAL_WORK_DIR`, `JOURNAL_FILE_NAME`,
    `JOURNAL_KINDS`, `JournalRowKind`, `JournalUsage`, `DispatchRow`, `RungRow`,
    `NoteRow`, `JournalRow`, `JournalRowInput`, `ModelPricing`,
    `defaultModelsStorePath`.
  - **Impact:** tickets 8, 9 and 10 get the four names the seams promised, with
    the `root` argument as a test seam only. `RungRow` types the `rung` start and
    end rows ticket 9 writes, but no rung-row writer ships here: ticket 9 still
    writes its own rows through `appendJournalRow(effort, { kind: "rung", ... })`.

- **Planned (contract 7, "the `dispatch` row's fields are the settled list"):**
  the spec's list is timestamp, effort, ticket, step, dispatch node id, role,
  provider, model, input tokens, output tokens, cache read tokens, cache write
  tokens, cost, a priced flag, the request id, the ticket's dependency level,
  the ladder rung (null outside the ladder), and the child's run id.
  - **Actual:** `DispatchRow` carries `kind: "dispatch"` plus all eighteen, as
    `timestamp`, `effort`, `ticket`, `step`, `nodeId`, `role`, `provider`,
    `model`, `inputTokens`, `outputTokens`, `cacheReadTokens`,
    `cacheWriteTokens`, `cost`, `priced`, `requestId`, `level`, `rung`, `runId`.
    Every field is always present on the row; the nullable ones are `null` rather
    than omitted, so `rung` is `null` outside the ladder and `runId` is `null`
    when the response carried none.
  - **Impact:** the row's field names are the ones the ticket doc uses in prose
    (`inputTokens` and the rest), not the spec's spaced phrases; tickets 8 and 9
    read `cost` and `rung` by those names. Each row type also carries an index
    signature (`[key: string]: unknown`), so an unlisted key added by a later
    ticket survives a read/write round trip.

- **Divergence from the per-ticket allocation:** the in-memory spend totals and
  the resume decisions of tickets 8 and 10 are also exported from this ticket's
  module. Contract 7 asks for the writer, reader and row builder; the seams
  section puts `unfinishedTicket` and `startingRung` in the journal seam itself,
  and puts the in-memory totals in the live-line seam, where the segment source
  is ticket 8's.
  - **Actual:** `spendTotals(effort, root?)`, `resetSpendTotals()` and
    `interface SpendTotals` (`{ effortCost, ticketCost, currentTicket }`) live
    in `src/loop/journal.ts` beside the append, seeded from the journal on first
    read and updated by every `appendJournalRow` of a `dispatch` row, with no
    timer and no redraw. `unfinishedTicket` and `startingRung` are implemented
    and tested here; nothing calls them yet (`drive.ts` still selects from the
    tree only).
  - **Impact:** ticket 10 gets its resume decision for free; ticket 8 gets totals
    it can either render as-is or reshuffle, which is the one place two tickets
    could end up owning the same seam. The `{ effortCost, ticketCost,
    currentTicket }` shape was not fixed by the architecture, so ticket 8 is free
    to change it.

- **Divergence not covered by the architecture:** `DelegationResult` gained a
  required `meta` field on both its branches. The layout entry for
  `src/loop/delegation.ts` records only that `dispatchStep` "gains the per-role
  model resolution and the journal row on completion", and the dispatch-request
  seam says only that "the response's `model`, `runId` and `usage` are read for
  the journal row"; it does not say how they travel back from `delegate`.
  - **Actual:** `meta: DelegationMeta` (`{ requestId, runId?, model?, usage? }`)
    is on both the `ok: true` and the failure branch, and `DelegationUsage`
    (`{ input, output, cacheRead, cacheWrite, cost? }`) is the usage shape.
    `metaFromResponse` reads `requestId`, `runId`, `model` and `usage` off the
    response, falls back to the request's `model` and the generated `requestId`
    when the response omits them, and coerces each token counter to a
    non-negative finite number or zero. `DelegateDeps` gained
    `modelsStorePath?: string` for the price-lookup fallback.
  - **Impact:** additive but not optional on the type, so a consumer that
    constructs a `DelegationResult` literal breaks; grepping `src/` and `tests/`
    finds none, and `npx tsc -p tsconfig.test.json` is clean. The peer's terminal
    response (`SubagentDelegationTerminalResponse` in
    `node_modules/pi-subagents/src/api/delegation.d.ts`) carries `requestId` and
    `runId` only on the started/terminal shapes, `model?` and a `usage` whose
    `cost` is a required number, so every field read here exists on the wire.

- **Divergence not covered by the architecture:** `provider` is derived from the
  `model` string, because the response carries no provider. The settled field
  list names a provider column but no source for it.
  - **Actual:** `splitModel` splits the response's `model` at the first `/` into
    `provider` and `model` (and strips a matching provider prefix when a provider
    was supplied separately). `deepseek/deepseek-chat` becomes
    `provider: "deepseek"`, `model: "deepseek-chat"`; an id with no slash leaves
    `provider: null`; an id with a nested slash (`openrouter/anthropic/claude-…`)
    keeps `anthropic/claude-…` as the model, which is the id the model store
    indexes under `openrouter`.
  - **Impact:** a response whose `model` arrives without a provider prefix leaves
    `provider: null` and disables the price lookup for that row, so a token-only
    response for such a model records `cost: 0, priced: false`. In practice the
    peer reports `usage.cost` as a required number, so the lookup path is the
    exceptional one and the column is populated on the common path.

- **Divergence not covered by the architecture:** the price lookup reads
  `models-store.json` with a schema of its own. The architecture says only "a
  price lookup in the model store"; the effort's `spend-surface` research settled
  the file name and nothing more.
  - **Actual:** `priceFromStore` accepts either a flat provider map at the top
    level or one wrapped in `providers`, finds the provider block, walks its
    `models` array for a matching `id`, and reads `cost.input`, `cost.output`,
    `cost.cacheRead`, `cost.cacheWrite` as USD per million tokens, defaulting a
    missing cache rate to the input rate. `costFromPricing` sums the four
    products and divides by 1,000,000. Both shapes and the per-million unit were
    checked against the operator's own `~/.pi/agent/models-store.json`: the file
    is a flat map of provider to `{ models: [{ id, cost: { input, output,
    cacheRead, cacheWrite } }] }`, with `deepseek-flash` at
    `{ input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 }` and
    `anthropic/claude-fable-5` under `openrouter`. A model the store does not
    list records `cost: 0, priced: false`.
  - **Impact:** an unpriced row and a mis-shaped store look identical in the
    journal (`cost: 0, priced: false`), which is the intended ambiguity of the
    `priced` flag. `defaultModelsStorePath` repeats the
    `process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent")`
    expression that `settingsPaths` in `src/core/repo-gate.ts` keeps private, so
    the agent directory is now derived in two places. No settings reader was
    duplicated: the model store is not a settings file and has no reader in the
    repository.

- **Observation, not a divergence:** a dispatch row is written even when the
  dispatch failed or timed out, with zero tokens and `cost: 0, priced: false`.
  "One row per finished dispatch" reads as covering a settled failure, and the
  row is a record of a request the provider may still have billed, so this is
  defensible; it is simply not what a reader might assume from `priced: false`.

- **Observation, not a divergence:** the journal path helper prefers the live
  effort directory, falls back to `docs/tasks/archive/<effort>` when the live one
  is gone, and creates the live path when neither exists. So a dispatch that
  finishes after the archive appends to the archived journal instead of
  recreating a live directory. The architecture only says the journal "travels
  into the archive with the effort".

- **Observation, not a divergence:** `readJournal` skips every line that does not
  parse or does not carry a known `kind`, not only a truncated final line, so it
  tolerates more than the criterion asks. `appendJournalRow` also checks whether
  the file ends in a newline and prepends one when it does not, so a row written
  after a truncated line starts on its own line rather than gluing onto the
  partial one.

### Abstraction usage

- Used/was specified: **yes**. The dispatch identity is `delegationNodeId`'s: the
  row's `nodeId` is the id `dispatchStep` already builds (`tdd.one`, with the
  attempt suffix), with no second id format for the journal or the spend row.
- The ticket's dependency level comes from `ticketLevels(facts)` in
  `src/core/loop-state.ts`, read in `src/loop/drive.ts` with the same
  `findIndex((level) => level.includes(slug))` shape `closedLevelOf` already
  uses, so one function defines what a level index is. Nothing recomputes levels
  from `blocked_by`.
- The writers and the tree are untouched: the journal is appended under the
  effort's `.work/`, which the write lockdown already exempts
  (`LOCKDOWN_EXEMPT_SEGMENTS` in `src/pi.ts`), and no `docs/tasks/` artifact is
  written by this code. The archive is unchanged: `tw_archive_effort`'s
  `renameSync` of the effort directory carries `.work/` with it, pinned by a test
  that compares the archived file byte for byte.
- Nothing is written to telemetry: the only event `dispatchStep` emits is
  `prompt-template:subagent:request`, pinned by a test that asserts no emitted
  event name contains `telemetry` or `feedback`.
- No second settings reader, and nothing in pi-subagents touched: the cost comes
  from the response's own `usage.cost` and the fallback reads the model store
  file directly, which has no reader anywhere in the repository.
- The chain's command-runner seam, the gate and the prompt layering are
  untouched by this ticket; no step composer changed its prompt or its pointers.

### Out-of-scope changes

- `src/loop/steps.ts` (+13): `StepRequest` gains a required `effort` and optional
  `level` / `rung`; `StepRequestInput` gains optional `level` / `rung`. `compose`
  populates them, so all thirteen composers carry `effort` and the four
  ticket-level ones carry `level` when the caller states one.
- `src/loop/chain.ts` (+12 / -1): `TicketChainInput` gains `level?` and `rung?`;
  `runTicketChain` builds one `attribution` object and spreads it into the tdd,
  verify, deviation and land requests. `ChainBrief` keeps its four fields.
- `src/loop/closeout.ts` (+4): `CloseoutInput` gains `level?`, threaded into the
  CI-fix and harvest requests. The level-close reconcile dispatch is not given a
  level, since it is an effort-level dispatch rather than a ticket one.
- `src/loop/drive.ts` (+8 / -2): computes the ticket's level from
  `ticketLevels(facts)` and passes it to `runTicketChain` and `closeOutTicket`.
  Nothing passes `rung`, so every row today records `rung: null`, which is what
  "null outside the ladder" asks for until ticket 9 lands.
- `src/loop/delegation.ts` (+131 / -11): the journal row in `dispatchStep`
  (`recordDispatchRow`), the response metadata on `DelegationResult`, and
  `modelsStorePath` on `DelegateDeps`. The row is written through `findRoot(deps.cwd)`
  and any failure to write it is swallowed with an empty catch, so a journal
  write never breaks the dispatch it records.
- Tests: 3 files, +695 / -4. `tests/loop-journal.test.ts` is new with 15 tests
  covering the chain's four rows, a direct `dispatchStep` row, every settled
  field, the three cost paths, the absence of a telemetry event, the truncated
  final line, the missing file, the ignore rule, the archive, the three resume
  cases and the in-memory totals. `tests/lib/loop-fixtures.ts` now writes a
  `.gitignore` holding `.work/` into every loop fixture repository, mirroring
  this repository's own rule. `tests/loop-chain.test.ts` changes two assertions:
  the planning-work stop's `docs/tasks/demo` listing now includes `.work`, and
  the "chain position" test filters `.work/` paths out of its "only `state.yaml`
  changed" comparison. Both follow from a finished dispatch now writing a line;
  the second does loosen that assertion slightly, since a stray file under any
  path containing a `.work/` segment would no longer be caught there.
- Nothing removed. No skill, docs page, `README.md`, `CHANGELOG.md`, settings
  documentation or agent preset changed: the journal's documentation is ticket
  16's, and this ticket ships no user-facing skill behaviour.
- The commit is labelled `wip:`, and the working tree carries the loop's
  unstaged `docs/tasks/state.yaml` (`task: run-journal-and-spend-rows`) and the
  pre-existing untracked `prototypes/`; this ticket committed neither, and this
  report file is left uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: `src/loop/journal.ts` exports
`appendJournalRow(effort, row, root?)`, `readJournal(effort, root?)`,
`dispatchRow(input)`, `journalPath(root, effort)`, the `DispatchRow`, `RungRow`
and `NoteRow` types, and, ahead of tickets 8 and 10, `spendTotals(effort, root?)`,
`resetSpendTotals()`, `unfinishedTicket(effort, root?)` and
`startingRung(effort, ticket, root?)`; the row is written by `dispatchStep` after
`delegate` settles, so a failed or timed-out dispatch still gets a row (zero
tokens, `cost: 0`, `priced: false`), and a composed request without an `effort`
skips the journal (no composer omits it, and `dispatchStep` is the only caller of
`delegate`); `effort`, `level` and `rung` reach the row through
`StepRequest`/`DispatchableRequest`, with `drive.ts` computing the level from
`ticketLevels(facts)` and nothing setting `rung` yet; `DelegationResult` gained a
required `meta` (`{ requestId, runId?, model?, usage? }`) and `DelegateDeps`
gained `modelsStorePath`; `provider` and `model` are split from the response's
`model` at the first `/` because the peer's response has no provider field;
`priced: true` exactly when the response reported `usage.cost`, otherwise the
model-store lookup at USD per million tokens with a missing cache rate falling
back to the input rate, and an unpriced token-only row records `cost: 0`; the
journal appends to `docs/tasks/archive/<effort>/.work/journal.jsonl` when the
live effort directory is gone; and `readJournal` skips any unparseable or
kind-less line, not only a truncated last one.

### User attention needed?

no. Scope is unchanged and all six acceptance criteria hold on this checkout: a
journal line is appended for every finished dispatch in the effort's `.work/`
directory (two tests, one end to end through `runTicketChain` asserting four
lines for tdd, verify, deviation and land, one direct through `dispatchStep`);
a `dispatch` row carries every settled field with `rung: null` outside the
ladder (one test pins all eighteen plus a `null` rung and a child `runId`); a
provider-reported cost wins over the store and a token-only response falls back
to the price lookup with `priced: false` (three tests, including an unpriced
model at zero cost); no telemetry event is emitted (one test); a truncated final
line leaves the earlier rows readable and a later append starts a fresh line
(one test); and the journal is gitignored and travels into the archive with the
effort (two tests). `npx vitest run` is 2358 passing and both typecheck projects
are clean.

Three forward notes, none blocking. First, the `provider` column rests on the
response's `model` carrying a provider prefix; if a real dispatch reports a bare
model id, that row's price lookup silently yields `cost: 0, priced: false`, and
the `priced` flag cannot distinguish that from a model the store does not list.
Second, ticket 8 inherits `spendTotals`' `{ effortCost, ticketCost,
currentTicket }` shape; the architecture fixed no shape for the in-memory
totals, so ticket 8 should either render that shape or replace it here rather
than adding a second set of totals. Third, the "gitignored" criterion is
asserted against this repository's `.gitignore` (a static check that the `.work/`
line exists) and the archive test; the journal inherits the `.work/` convention
from the pre-existing scratch artifacts, so in a target repository whose
`.gitignore` does not ignore `.work/` the journal would be committed like any
other untracked file, and nothing in this ticket changes that.
