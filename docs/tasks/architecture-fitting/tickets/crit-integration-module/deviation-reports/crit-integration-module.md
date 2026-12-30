---
type: deviation report
title: Deviation report for crit-integration-module
status: stable
---

## Deviation report: crit-integration-module

Implementation: `ticket/crit-integration-module`, seven commits from `c0cb3958`
(non-crit binary and out-of-range version refused) to `70e9b1d1` (resolver
coverage for in-range PATH and stale managed copy), diffed against
`effort/architecture-fitting` (`5ad5c373`). The change is confined to
`src/crit/` and its three vitest suites plus the fake crit in
`tests/lib/crit-fakes.ts`.

### API surface changes

- **Planned:** exports from `src/crit/`: `resolveCrit(deps): Promise<{ binaryPath, version }>`;
  `startOrResumeSession(deps): Promise<{ sessionId, url, reviewFile }>` in
  working-tree mode; `watchRound(session, deps): Promise<RoundResult { approved, round, unresolved }>`;
  `seedComments(session, comments: AnchorComment[])`,
  `readComments(session, { includeResolved })`,
  `replyToComments(session, replies)`, with no function taking a resolve flag.
- **Actual:** every named export exists and is re-exported from
  `src/crit/index.ts`, with three additive differences:
  1. `startOrResumeSession(request, deps)` takes a request object first
     (`binaryPath`, `cwd`, optional `files`, `dataDir`, `sessionId`,
     `reviewFile`, `resume`) and resolves to a `CritSession` carrying
     `binaryPath`, `cwd` and the background `process` beyond
     `{ sessionId, url, reviewFile }`. The contract line omits the inputs the
     ticket itself requires (the file set and the stored session id), so the
     first parameter is a widening, not a reshape of the return contract.
  2. `seedComments`, `readComments` and `replyToComments` each take a trailing
     `deps` argument the contract signatures do not list, and
     `seedComments` returns the seeded ids as `SeededComment[]`.
  3. `src/crit/deps.ts` is a fifth module inside `src/crit/`, exporting
     `CritDeps`, `CritFs`, `CritProcess`, `CritRun`, `CritSpawn`,
     `CritHostSeams` and the production bundle `nodeCritDeps(seams)`, plus the
     constants `CRIT_MIN_VERSION`, `CRIT_MAX_VERSION_EXCLUSIVE`,
     `CRIT_RELEASE_VERSION`, `CRIT_RELEASES_URL`,
     `CRIT_DOWNLOAD_REFUSED_MESSAGE`, `CRIT_ROUND_MESSAGE`,
     `DEFAULT_COMMENT_AUTHOR` and the helper `critAssetName`. The architecture
     names `src/crit/` as a directory, not its files, so this stays inside the
     module map but is an export surface the architecture text did not spell
     out.
- **Impact:** `architecture-review-tool` (level 1) is the only dependent and
  consumes the module through `src/crit/index.ts`; it should build against the
  request-object and `deps` shapes as built, not the shorthand contract lines.
  The module is not yet wired into `src/pi.ts` or `src/disclosure.ts`, which
  belongs to `architecture-review-tool`.

### Specification deviations

1. **The download release is pinned to the accepted-range floor.** Planned:
   download the matching release asset from the project's GitHub releases,
   re-downloading when a newer version is required. Actual: the release is
   the constant `CRIT_RELEASE_VERSION` (`0.25.1`, the floor of
   `>=0.25.1 <1.0.0`), fetched as
   `.../releases/download/v0.25.1/checksums.txt` and the platform asset; no
   release index is consulted, so `CRIT_MAX_VERSION_EXCLUSIVE` acts only as a
   refusal ceiling and a newer accepted release is used only when it is
   already on `PATH`. A managed copy that fell out of range is replaced by a
   download, which is the "re-download" case the contract names. Impact: none
   for dependent tickets; the architecture left the exact range and floor to
   implementation, and one constant moves the pin if the operator wants the
   newest release.
2. **Managed cache directory name and asset naming are chosen.** Linux uses
   `${XDG_CACHE_HOME:-~/.cache}/pi-task-workflow/crit/crit`, macOS
   `~/Library/Caches/pi-task-workflow/crit/crit`, Windows
   `%LOCALAPPDATA%\pi-task-workflow\crit\crit.exe`, and assets are
   `crit-{linux,darwin}-{amd64,arm64}` and `crit-windows-{amd64,arm64}.exe`.
   The architecture left the directory name and the no-published-binary
   fallback to implementation; an unsupported platform or architecture throws
   before any consent prompt. Impact: none.
3. **Comment ids and anchors are parsed from crit's CLI text.** `seedComments`
   reads the seeded id out of `crit comment` stdout with
   `/([cr]_[0-9a-f]{6,})/`, and `readComments` passes `--all` for
   `includeResolved`. Both are measured against the fake crit, not against a
   real 0.25.1 binary in this ticket. Impact: `architecture-review-tool` and
   any live run are the first place the real output shape is exercised.
4. **A dev build of crit is refused as out of range.** `crit dev` fails the
   version regex and is reported as outside the accepted range rather than as
   not-crit. This is a reasonable reading of the identity check but is not
   stated in the ticket doc. Impact: none.
5. **`watchRound` blocks until the process exits.** The contract says it runs
   in the background; the module provides the waiting function and leaves
   running it in the background to the caller (`architecture-review-tool`
   starts it without awaiting). The finish message goes through `sendMessage`
   only when `live === true` and a message seam is present, matching the
   `warn` seam's gating. Impact: the tool ticket must not await `watchRound`
   in the call it returns from.

### Abstraction usage

- Used/was specified: **yes**.
  - Every file-system, process, platform and network access goes through the
    injected `CritDeps` seam; `nodeCritDeps` in `src/crit/deps.ts` is the one
    place real node modules are touched, and `CritHostSeams` hands it the
    tool layer's `confirm` and `sendMessage`/`live` seams.
  - The finished-round message reuses the `WarningMessage` and
    `WarningMessageOptions` types and the `triggerTurn: true` option from
    `src/warning.ts` with its own `CRIT_ROUND_MESSAGE` custom type, as the
    architecture asks. It calls `sendMessage` directly rather than `warn()`,
    because the round finish is not a warning and must not raise an
    operator-level notification; the gating (`live === true`) mirrors the
    `warn` seam.
  - Consent goes through `deps.confirm(title, message)`, the same signature
    the gates and the loop command use.
  - Tests drive the module through `tests/lib/crit-fakes.ts`, an in-memory
    crit CLI and blocking daemon that follows the fake-process pattern of
    `tests/loop-command.test.ts`; no test touches a real binary, the network,
    the user's home or `PATH`.
  - The module keeps to `node:crypto` and `node:path` for hashing and path
    joins; errors are plain `Error`s with the detail in the message (the
    inline `error instanceof Error ? error.message : String(error)` in
    `resolver.ts` and `session.ts` could use `messageOf` from
    `src/core/err.ts`, a cosmetic point).
  - No crit is ever run bare from `PATH` (the resolved absolute path is
    always passed), nothing is added to `PATH`, and no code path passes
    `--resolve` or `--resolved` to crit.

### Out-of-scope changes

- None in the implementation: the diff from `effort/architecture-fitting`
  touches only `src/crit/deps.ts`, `src/crit/resolver.ts`,
  `src/crit/session.ts`, `src/crit/comments.ts`, `src/crit/index.ts`,
  `tests/crit-resolver.test.ts`, `tests/crit-session.test.ts`,
  `tests/crit-comments.test.ts` and `tests/lib/crit-fakes.ts`.
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: `startOrResumeSession` takes a request object and returns a
  wider `CritSession` than the contract line writes; the comment functions
  take a trailing `deps`; `src/crit/deps.ts` and its `nodeCritDeps` bundle
  are exports the architecture text does not name.
- spec: the download release is pinned to the accepted-range floor rather
  than matched against the published releases, so the ceiling is a refusal
  check only.

### Ticket doc update needed?

Yes. Append to `## Implementation notes` (which does not exist yet on this
ticket doc, so create it): the module landed as `src/crit/deps.ts`,
`resolver.ts`, `session.ts`, `comments.ts` and `index.ts`; every host access
goes through the injected `CritDeps` seam and `nodeCritDeps` is the
production bundle; `startOrResumeSession(request, deps)` takes a request
object (binary path, cwd, optional file set, data dir, stored session id,
stored review file, `resume`) and resolves to a `CritSession` with
`binaryPath`, `cwd` and the background `process`; the comment functions take
a trailing `deps` and `seedComments` returns the seeded ids; the accepted
range is `>=0.25.1 <1.0.0` with the download pinned to `0.25.1`; the managed
cache is `pi-task-workflow/crit` under the platform cache directory; the
round-finish message uses custom type `task-workflow.crit-round` and is sent
only in a live session; `watchRound` resolves the round result and the caller
runs it in the background; the comment id and `--all` shapes were measured
against the fake crit only and should be re-checked against a real 0.25.1
binary when `arch_review` lands.

### User attention needed?

Yes. The module's exported shapes differ from the architecture's per-ticket
contract lines (`startOrResumeSession` takes a request object, the comment
functions take `deps`, and `src/crit/deps.ts` adds `nodeCritDeps` and the
crit constants), and the accepted crit range together with the pinned
download release (`0.25.1`) is now a fixed choice the operator may want to
confirm before `architecture-review-tool` builds on it. No code repair is
warranted: the differences are additive and the pinned release sits inside
the latitude the architecture left to implementation.
