---
type: ticket
subtype: feature
title: Shared settings map reader and delegation model/skill passthrough
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

One settings reader for map-valued keys under `taskWorkflow` (the shape both
`taskWorkflow.commands` and `taskWorkflow.models` use): it returns the entries in
the file's key order, lets project settings beat global settings with no guard,
and reports a diagnostic for a key whose name would not keep its order
(integer-like names) or whose value is malformed. Reading it for a repository
that sets neither key changes nothing.

The sub-agent delegation request type carries an optional `model` and an
optional `skill` from its caller to the peer, omitted from the request when
absent. Today's dispatches send neither and behave as before.

## Acceptance criteria

- [ ] Map-valued settings read in file key order; project settings win over global settings.
- [ ] An integer-like key name is diagnosed, with the diagnostic naming the key.
- [ ] A malformed entry is diagnosed and skipped without failing the read.
- [ ] A repository that sets neither key behaves exactly as today.
- [ ] A delegation request forwards `model` and `skill` when set and omits them when not.

## Blocked by

- None (can start immediately)

## Implementation notes

Settled shape, now named in the architecture:
- `readSettingsMap(cwd, key, deps = {})` in `src/core/repo-gate.ts` returns `{ entries: { name, value: unknown }[], diagnostics: string[] }`; `value` is raw (a string, `null`, or a plain object) and entries carry no line number. `key` is the bare name; a `taskWorkflow.<key>` prefix is trimmed and reads the same.
- Merge order: project entries first in the project file's key order, then the entries only the global file names in the global file's key order; a name both files name appears once, at the project's position.
- An integer-like name is a canonical array index (0 to 4294967294); `01`, `-1`, and `1.5` are ordinary names.
- `DispatchableRequest` carries the same `model?: string` and `skill?: string | string[]` as `DelegateRequest`; `delegate` and `dispatchStep` forward each only when present.

Two fixes to make before the deviation step is rerun:
- `taskWorkflow.<key>: null` must be diagnosed as not an object and read as absent, like the sibling block readers (`git`, `loop`, `status`): drop the silent null exemption in `settingsMapBlockOf`.
- A malformed project entry must shadow the global entry of the same name: diagnose and skip the project entry, and still record the name as seen so the global entry is not appended (the first scope that carries the key decides, as `pickSetting` does for every other key).

Landed `readSettingsMap(cwd, key, deps)` in `src/core/repo-gate.ts` (with exported `SettingsMapEntry`/`SettingsMap`, a `taskWorkflow.<key>` prefix trimmed) and optional `model`/`skill` on `DelegateRequest` and `DispatchableRequest`, spread onto the wire request only when set. Entries come back in file key order, project before global-only, and a canonical array index name (`0` to `4294967294`; `01`, `-1`, `1.5` are ordinary) is diagnosed because `JSON.parse` reorders it; a malformed entry is diagnosed with `UNKNOWN_VALUE_MARKER`, skipped, and still shadows the global entry of the same name. A `null` or non-object block is diagnosed as not an object and reads as absent, like the sibling block readers. Tickets 4 and 6 read both keys through this one reader, and ticket 16 still owns the settings documentation for them, so no `docs/` page names them yet. Two conventions went into `docs/testing.md`: settings tests inject both settings paths through `ReadGateConfigDeps` (and prove opt-in by the sibling readers staying diagnostics-empty), and optional delegation fields are asserted omitted (`"model" in request` false) rather than nulled.
