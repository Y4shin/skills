---
type: deviation report
title: Deviation report for per-role-model-map
status: stable
---

## Deviation report: per-role-model-map

Reviewed at `ticket/per-role-model-map` against `effort/effort-loop-followup`
(2 commits, 7 files, +321 / -7; 4 source files, +45 / -5) against the
architecture document's per-ticket contract 6 ("Per-role model map"), the
"Per-role model settings" section of the inlined specification, the
`src/loop/delegation.ts` entry of the module layout, the settings-seam and
dispatch-request entries of "Seams and their contracts", and the ticket's six
acceptance criteria. `npx vitest run` is 2319 tests passing across 61 files
(19 of them in the three touched test files), and `npx tsc --noEmit` and
`npx tsc -p tsconfig.test.json` are both clean.

### API surface changes

- **Planned (contract 6):** "Exports the role-to-model lookup used by
  `dispatchStep`; ticket 12 and the ladder's new roles resolve through it."
  The architecture names no module, no export name and no signature for the
  lookup.
  - **Actual:** `roleModelFor(cwd, role, deps = {})` and the constant
    `MODELS_SETTINGS_KEY` (`"models"`) are exported from
    `src/loop/delegation.ts`, the module the layout already makes the owner of
    `dispatchStep`. `roleModelFor` returns `string | undefined`: it trims the
    role, reads `readSettingsMap(cwd, "models", deps)`, finds the first entry
    whose `name` matches the trimmed role, and returns the trimmed string when
    the value is a non-blank string, otherwise `undefined`.
  - **Impact:** ticket 12 (`loop-pr-writer`) and the ladder's new roles
    (`loop-diagnostic`, `loop-split`) resolve through `roleModelFor` by agent
    name with no argument other than a `cwd`; nothing they build against is
    shaped in a way the architecture constrains.

- **Planned (spec, "the twelve roles the loop dispatches itself, keyed by the
  exact agent names it already uses"):** resolution happens at the dispatch.
  - **Actual:** `dispatchStep` resolves the model once per dispatch, as
    `composed.model ?? roleModelFor(deps.cwd, composed.agent, deps.settingsDeps ?? {})`,
    and omits `model` from the wire request when it resolves to `undefined`.
    The key is `composed.agent`, which is the agent preset name, so no role
    table, no alias and no second map exists. The twelve names in
    `src/loop/` are `loop-tdd-worker`, `loop-slice-verifier`,
    `loop-deviation-reporter`, `loop-land-worker`, `loop-ci-fixer`,
    `loop-harvest-worker`, `loop-architecture-reconciler`,
    `loop-advisory-reviewer`, `loop-coherence-refactorer`, `loop-test-runner`,
    `loop-effort-reviewer` and `loop-triage`, and the new test pins all
    twelve.
  - **Impact:** every loop dispatch goes through `dispatchStep` (closed out by
    grepping `src/loop/` for `delegate(`: the only call is inside
    `dispatchStep`), so the map reaches all twelve roles with no per-caller
    wiring. A future role gets the map for free once it dispatches through
    `dispatchStep`.

- **Divergence not covered by the architecture:** an explicit `model` on the
  composed request wins over the map entry. The architecture states only that
  a map entry wins over the operator's per-agent override
  (`subagents.agentOverrides.<name>.model`); it says nothing about a composer
  supplying its own `model`, which ticket 1's `DispatchableRequest.model` makes
  possible field-wise.
  - **Actual:** `composed.model ?? roleModelFor(...)`. A `null`ish or bad map
    entry cannot shadow the composer's value, and a composer's value cannot be
    overridden by the map. No composer in `src/loop/steps.ts` sets `model`
    today (grepped: no occurrence of `model` in that file), so the precedence
    is inert in production and is exercised only by one test.
  - **Impact:** none today. If a later ticket composes a per-role `model`
    itself, the map will silently lose to it for that role, which is the
    opposite of the "no default models, the map names the model" intent. Worth
    a deliberate decision if any composer ever sets `model`.

- **Divergence not covered by the architecture:** `settingsDeps` is added to
  three existing dep interfaces. The architecture's delegation entry records
  only that `DelegateRequest` gains `model` and `skill` and that `dispatchStep`
  gains the resolution; it does not mention a settings seam on the dispatchers.
  - **Actual:** `settingsDeps?: ReadGateConfigDeps` (the optional test seam the
    drive already carries) is added to `DelegateDeps` in
    `src/loop/delegation.ts`, `EffortPassDeps` in `src/loop/effort-pass.ts` and
    `LevelReconcileDeps` in `src/loop/closeout.ts`. `src/loop/drive.ts` threads
    it into `runEndOfEffortPass` and `reconcileLevel`, as it already did into
    `runTicketChain`, `closeOutTicket` and the review loop.
  - **Impact:** additive and optional, so no caller breaks and production reads
    the default settings seam. Without it the end-of-effort pass and the level
    reconcile would be the only two dispatch sites reading settings from the
    real home directory, which would make them untestable and unauditable. The
    review loop already carried the field before this ticket, so the four
    dispatch-bearing dep types are now consistent.

- **Planned (spec, "an entry is the model id string alone, with no thinking
  level"):** how a non-string entry is handled is not stated.
  - **Actual:** `readSettingsMap` accepts a string, `null`, or a plain object
    as a well-formed entry value (the shape `taskWorkflow.commands` needs for
    its timeout block). `roleModelFor` then ignores every value that is not a
    non-blank string. So `null`, a blank string and an entry object
    (`{ "model": "x" }`) all resolve as no entry, and `roleModelFor` drops the
    diagnostics array `readSettingsMap` returned.
  - **Impact:** a `taskWorkflow.models` block that is not an object, an
    integer-like role name, or a malformed entry (`42`) is diagnosed by the
    shared reader and the diagnostic is discarded, so the operator sees nothing
    and the role silently dispatches as it does today. The commands path
    surfaces its diagnostics through the chain result and the report; the
    models path has no equivalent. Ticket 16 documents the key and should not
    promise a warning that nothing emits. If the settings docs are to say that
    a non-string model entry is a mistake, the surface for that has to be added
    somewhere.

- **Observation, not a divergence:** `roleModelFor` reads the settings files on
  every dispatch, with no caching, so one ticket chain does two synchronous
  file reads per dispatch across the twelve roles. The architecture asks the
  key to go through the shared reader and prescribes no cache; the reads are in
  the existing seam, not new I/O machinery. Worth knowing if a later measurement
  shows the read on the dispatch path matters.

### Abstraction usage

- Used/was specified: **yes**. The map is read through `readSettingsMap` in
  `src/core/repo-gate.ts` with `ReadGateConfigDeps` passed straight through;
  no second settings reader, no direct file read, and no `JSON.parse` of
  settings in the new code. The precedence rule (project entries first, project
  beats global, a malformed project entry still shadowing the global one) is
  the shared reader's, and two tests pin it here rather than re-implementing
  it.
- The dispatch identity is untouched: `delegationNodeId` still builds the node
  id and `model` is not part of it. `dispatchStep` keeps its never-throws
  contract: `roleModelFor` returns `undefined` on any absence and
  `readSettingsMap` itself never throws, so no new failure path was introduced.
- The `model` passthrough is ticket 1's (`DelegateRequest.model`, omitted from
  the wire request when absent); this ticket only supplies the value. Nothing
  in pi-subagents is touched, per "Do not reimplement". The map-entry-beats-
  override criterion holds there: pi-subagents' documented resolution order in
  `node_modules/pi-subagents/docs/models.md` is "per-run override -> provider-
  scoped role override -> `agentOverrides.<name>.model` -> agent frontmatter ->
  `subagents.defaultModel` -> the parent session model", so the `model` the
  loop now sends on the request is the strongest step of that order.
- No default model ids ship: the new test walks every `agents/*.md` preset,
  asserts no `model:` line in any frontmatter, and also asserts each of the
  twelve roles dispatches with no `model` key at all when the map is empty.

### Out-of-scope changes

- `src/loop/closeout.ts` (+2) and `src/loop/effort-pass.ts` (+3): the
  `settingsDeps` field and its docstring on `LevelReconcileDeps` and
  `EffortPassDeps`. Required to thread the seam into two of the twelve roles'
  dispatch sites; no behaviour changes for a caller that passes nothing.
- `src/loop/drive.ts` (+2 / -2): the two call sites that now pass the seam on.
- Tests: 3 files, +278 / -2. `tests/loop-delegation.test.ts` gains a
  `per-role model map` describe of 10 tests plus the `roleModelFor` and
  `settingsDeps` imports (and its shared `depsOf` helper now points at
  nonexistent settings paths, so no existing test reads the machine's real
  settings). `tests/loop-effort-pass.test.ts` gains 1 end-to-end test and
  `model?` on its captured-request interface; `tests/loop-closeout.test.ts`
  gains 1 end-to-end test through the drive, covering the chain's tdd dispatch
  and the level-close reconcile dispatch, and the same interface field.
- Nothing removed. No skill, docs page, `README.md`, `CHANGELOG.md` or settings
  documentation changed: the settings docs for `taskWorkflow.models` are ticket
  16's, and this ticket ships no user-facing skill behaviour.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: per-role-model-map`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: the lookup is
`roleModelFor(cwd, role, deps)` exported from `src/loop/delegation.ts` beside
`MODELS_SETTINGS_KEY` (`"models"`), and `dispatchStep` applies it as
`composed.model ?? roleModelFor(deps.cwd, composed.agent, deps.settingsDeps ?? {})`,
so the map is keyed by the agent preset name and an explicit composed `model`
(no composer sets one today) wins over the map; the request omits `model`
entirely when nothing resolves, so pi-subagents' own
`agentOverrides.<name>.model`, frontmatter and `subagents.defaultModel` chain
is unchanged for an unconfigured role; `settingsDeps?: ReadGateConfigDeps` is
now on `DelegateDeps`, `EffortPassDeps` and `LevelReconcileDeps` and threaded
from the drive; non-string entries (`null`, blank, an entry object) resolve as
no entry and the shared reader's diagnostics for the `models` key are dropped
rather than surfaced; and settings are read per dispatch with no cache.

### User attention needed?

no. Scope is unchanged and all six acceptance criteria hold on this checkout: a
configured role's dispatch carries its `model` (two tests, one through
`dispatchStep` and one end to end through the drive for `loop-tdd-worker` and
`loop-architecture-reconciler`); a role with no entry dispatches with no
`model` key at all, identical to today's wire request (two tests, one across
all twelve roles with an empty map); a map entry wins over
`subagents.agentOverrides.<name>.model` (one test plus the peer's documented
resolution order); a project entry wins over a global one and a global-only
entry still applies (three tests, including the malformed-project-entry shadow
case); the key is read through `readSettingsMap` with no new reader (one test
names the reader's shadowing rule explicitly); and no default model ids ship
(two tests: no role dispatches a model on an empty map, and no `agents/*.md`
preset carries a `model:` line). `npx vitest run` is 2319 passing and both
typecheck projects are clean.

Two forward notes, neither blocking. The `models` diagnostics are silently
dropped, which is the one place this key is weaker than `taskWorkflow.commands`;
ticket 16 should word the settings documentation accordingly, or the surface
should be added before the docs claim a warning. And the
composed-model-beats-map precedence is unreachable today but would invert the
map's intent if any later composer starts setting `model` itself.
