---
type: deviation report
title: Deviation report for settings-map-and-delegation-passthrough
status: stable
---

## Deviation report: settings-map-and-delegation-passthrough

### API surface changes

- **Planned (architecture, per-ticket contract 1 and the settings seam):**
  `readSettingsMap(cwd, key, deps = {})` in `src/core/repo-gate.ts` returning
  `{ entries: { name, value: unknown }[], diagnostics: string[] }`, with the
  bare key or a `taskWorkflow.<key>` prefix reading the same; `model?` and
  `skill?: string | string[]` on both `DelegateRequest` and
  `DispatchableRequest`, forwarded by `delegate` and `dispatchStep`, omitted
  from the wire request when absent.
  - **Actual:** exactly that. `readSettingsMap` is exported from
    `src/core/repo-gate.ts` with the specified signature and return shape, and
    the shape is also named in two additive exported interfaces,
    `SettingsMapEntry` and `SettingsMap`, so tickets 4 and 6 can name the
    return type instead of restating it. `taskWorkflowKey` trims a
    `taskWorkflow.` prefix, `isIntegerLikeKey` tests a canonical array index
    (`/^(0|[1-9]\d*)$/` within `0..4294967294`), `isSettingsMapValue` accepts a
    string, `null`, or a plain object and rejects arrays, numbers, and
    booleans. `src/loop/delegation.ts` adds optional `model` and `skill` to
    `DelegateRequest` and `DispatchableRequest`; `delegate` spreads each onto
    the `prompt-template:subagent:request` payload only when it is not
    `undefined`, and `dispatchStep` forwards each from the composed request.
  - **Impact:** none on dependent tickets; the contract is met and nothing is
    renamed or removed. Tickets 4 and 6 may import the two new type names or
    keep the inline shape; both compile.

- **Planned (architecture, settings seam):** merge order is the project
  file's entries in the project's key order, then the entries only the global
  file names in the global file's order; a name both files name appears once,
  at the project's position, with the project's value; a malformed project
  entry is diagnosed and skipped while still shadowing the global entry of the
  same name; a block that is not an object, `null` included, is diagnosed as
  not an object and reads as absent.
  - **Actual:** `append("project", ...)` runs before `append("global", ...)`
    over one `seen` set. A value failing `isSettingsMapValue` pushes one
    diagnostic carrying `UNKNOWN_VALUE_MARKER` and the offending JSON, adds the
    name to `seen`, and skips the entry, so the global entry of the same name
    is dropped. `settingsMapBlockOf` has no `null` exemption: a `null`,
    array, or scalar block is one `taskWorkflow.<key> is not an object in
    <scope> settings, ignoring` diagnostic and an empty block. Both fixes the
    ticket doc named before the rerun are in.
  - **Impact:** none. `UNKNOWN_VALUE_MARKER` is reused rather than respelled,
    so the live line's diagnostic parsers see the same shape.

- **One wording difference from the sibling block readers:** `gitBlockOf`,
  `statusBlockOf`, and `loopBlockOf` end their not-an-object diagnostic with
  `using defaults`; `settingsMapBlockOf` ends with `ignoring`, because a
  map-valued key has no default to fall back to. The prefix
  (`taskWorkflow.<key> is not an object in <scope> settings, ...`) is the same
  shape, and no consumer parses this message (the live line splits only at
  `UNKNOWN_VALUE_MARKER`). **Impact:** none.

### Abstraction usage

- Used/was specified: **yes**. Both new keys go through the repo gate's
  existing seam: `settingsPaths`, `readSettingsJson`, `getTaskWorkflow`, and
  `ReadGateConfigDeps`, with no second JSON reader and no direct settings
  access. Entry diagnostics reuse the exported `UNKNOWN_VALUE_MARKER` rather
  than new wording. The delegation change only extends the existing
  `DelegateRequest` / `DispatchableRequest` types and the existing
  `prompt-template:subagent:request` payload; the peer's request already
  accepts `model` and `skill`, and nothing in pi-subagents, no peer resolution
  order, and no wire type was touched. `isPlainObject` is defined locally in
  `repo-gate.ts` instead of importing `isObject` from `src/core/shape.ts`, which
  is the guard style all four sibling block readers in that file already use
  (`typeof x === "object" && !Array.isArray(x)`); it was kept consistent with
  its neighbours rather than introducing the module's first `shape.ts` import.

### Out-of-scope changes

- None. The diff from `effort/effort-loop-followup` is
  `src/core/repo-gate.ts` (the two interfaces, four local helpers, and
  `readSettingsMap`), `src/loop/delegation.ts` (two optional fields on each of
  the two request types, one spread each in `delegate` and `dispatchStep`),
  plus the new `tests/settings-map.test.ts` and 84 added lines in
  `tests/loop-delegation.test.ts`. Nothing was removed, renamed, or reworded
  elsewhere, and no shipped `model` or `skill` value is sent by any existing
  dispatch, so today's runs behave as before.
- No docs page, README, skill prose, agent preset, or CHANGELOG entry is
  touched; ticket 16 owns the settings documentation for the two new keys, and
  nothing here changes a skill's behaviour. No changeset was added (none of
  this effort's tickets carry one).
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: settings-map-and-delegation-passthrough`) and the pre-existing
  untracked `prototypes/` directory; this ticket committed neither. This report
  file is also left uncommitted.

### Ticket doc update needed?

yes. The `## Implementation notes` section already carries the settled shape
and the two pre-rerun fixes, so append briefly: both fixes landed
(`settingsMapBlockOf` diagnoses a `null` block as not an object rather than
exempting it, and `seen` records a malformed project entry so the global entry
of the same name is dropped); the return shape is exported as the named
interfaces `SettingsMapEntry` and `SettingsMap` for tickets 4 and 6; the
not-an-object diagnostic reads `... is not an object in <scope> settings,
ignoring` (the siblings' `using defaults` does not apply); and the read emits
the project block's diagnostics before the global block's, the reverse of the
sibling readers' order, which nothing depends on.

### User attention needed?

no. Scope is unchanged and all five acceptance criteria are covered: 12 tests
in the new `tests/settings-map.test.ts` (key order, project precedence with
global-only entries following, integer-like diagnosis naming the key,
`01` / `-1` / `1.5` not diagnosed, malformed entries diagnosed and skipped,
`null` and entry-object values kept, a non-object block and a `null` block
diagnosed as absent, a malformed project entry shadowing the global entry,
neither key set reading as an empty map with no diagnostic and leaving
`readLoopSettings` / `readGitSettings` diagnostics-empty, and the `models` key
through the same reader) and 3 new tests in `tests/loop-delegation.test.ts`
(`delegate` forwarding `model` and `skill`, `delegate` omitting both,
`dispatchStep` carrying them from the composed request and omitting them when
absent). Verified on this checkout: `tests/settings-map.test.ts` and
`tests/loop-delegation.test.ts` pass 48/48, and `npm run typecheck` and
`npm run typecheck:tests` are clean.
