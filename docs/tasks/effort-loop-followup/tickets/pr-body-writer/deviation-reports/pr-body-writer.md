---
type: deviation report
title: Deviation report for pr-body-writer
status: stable
---

## Deviation report: pr-body-writer

Reviewed at `ticket/pr-body-writer` against `effort/effort-loop-followup`
(6 commits, 14 files, +1022 / -14) against the architecture document's
per-ticket contract 12 ("Pull request body writer"), the `loop-pr-writer` and
`src/loop/provider.ts` module-layout entries, the dispatch-request seam in
"Seams and their contracts", and the ticket's five acceptance criteria plus its
two settled addenda (the `pr-title.txt` split and the helper surface).
`npx vitest run` on the six affected test files is 844 tests passing (16 of them
in the new `tests/pr-body-writer.test.ts`), and `npx tsc --noEmit` is clean.

### API surface changes

- **Planned (contract 12):** `src/loop/provider.ts` exports
  `preparePullRequestBody`, `prBodyPath`, `effortBaseDir`,
  `renderPullRequestBody`, `renderPullRequestTitle`, `PR_BODY_FILE_NAME`,
  `PR_TITLE_FILE_NAME`, `PR_DIFF_FILE_NAME`, `PR_WRITER_TIMEOUT_MS`,
  `PrWriterFields`, `PullRequestBodyDeps`, `PullRequestBodyInput`,
  `PullRequestBodyResult` and `PullRequestBodySource`, and the heading-based
  `pullRequestTitleOf` is removed.
  - **Actual:** all thirteen names exist as specified and `pullRequestTitleOf`
    is gone from the tree (only the architecture and ticket prose still name
    it). `renderPullRequestBody(body)` is the trimmed body plus a trailing
    newline and `renderPullRequestTitle(title)` is `oneLine(title)` plus a
    trailing newline, so `gh pr create --body-file pr-body.md` posts the body
    alone. `PullRequestBodySource` is `"reused" | "written" | "fallback"`, and
    `PullRequestBodyResult` adds the inline `body`, `bodyFile`, `reason` and
    `nodeId` fields beside `title` and `source`. Contract 11's fourteen exports
    are untouched, and the module grew no export beyond the two contract lists.
  - **Impact:** none negative. `preparePullRequestBody` never throws: an
    unreadable or unwritable file, an absent events seam and a failed dispatch
    all answer `source: "fallback"` with `bodyFile: null`, so the caller needs
    no `try`.

- **Planned (contract 12, the tool):** `tw_land_effort` keeps `{ effort }`
  alone; the handler in `src/tools/release.ts` derives the path, dispatches the
  writer over `ToolContext.events` only when the landing will open a pull
  request, and passes the written file through `LandEffortInput.bodyFile`.
  - **Actual:** exactly that. The handler computes
    `willOpen = handoff && branch !== null && pushNamesCommand(push) &&
    detectProvider(origin) !== null && (await ghReady(run, root)) === null`,
    dispatches only then, and writes no file and dispatches nothing in `local`
    mode, on an unrecognised host, without a push command or without an
    authenticated `gh`. `bodyFile` wins over the inline `body` inside
    `ghPullRequestArgs`, so `gh` is never handed both (asserted). The tool's
    description string was re-worded to describe the dispatch and the two
    files; the parameter list, the envelope and the `merged: false` /
    `deleted: false` fields are byte-for-byte as ticket 11 left them.
  - **Impact:** none on dependent tickets. `effortBaseDir` prefers
    `docs/tasks/archive/<effort>` and falls back to the live
    `docs/tasks/<effort>` once; the writer's timeout defaults to
    `PR_WRITER_TIMEOUT_MS` (15 minutes) with a `timeoutMs` override on the deps.

- **Planned (contract 12, the preset and composer):** the `loop-pr-writer`
  preset with its title-and-body output schema, the `prWriterRequest` composer
  with `skill: pr` and the `changesets` and `diff` task pointers.
  - **Actual:** `agents/loop-pr-writer.md` carries the `{ status, fields }`
    envelope over `{ title, body }` (both `minLength: 1`, both required), runs
    `defaultContext: fresh` with `tools: read, bash`, holds no `tw_*` tool, and
    is byte-identical to what `renderAgentFile` produces. `prWriterRequest` in
    `src/loop/steps.ts` composes step `pr-body`, agent `loop-pr-writer`, phase
    `finalize-effort`, role `"pull request writer"` (the thirteenth display
    label), `skill: "pr"`, and the two new `StepPointers` keys `changesets` and
    `diff`; `StepRequest` gained `skill` and `compose` forwards it, which
    `dispatchStep` passes on to `delegate`. The fields schema is exported as
    `PR_WRITER_FIELDS_SCHEMA` and the agent is registered in
    `LOOP_AGENTS`; the architecture did not name the schema symbol, and the
    name follows the eleven siblings' `*_FIELDS_SCHEMA` pattern.
  - **Impact:** the per-role model map resolves `loop-pr-writer` by its agent
    name, and `tests/loop-delegation.test.ts`'s dispatchable-role list grew to
    thirteen.

### Abstraction usage

- Used/was specified: **yes**. The dispatch runs through `dispatchStep` and
  `delegate` over `ToolContext.events` (`pi.events` in `src/pi.ts`) with the
  shared `delegationNodeId` (`pr-body`) and the shared `envelopeSchema`, so no
  second dispatch path, no second id format and no direct event emit. The `pr`
  skill is attached by name only: no skill prose is copied into code. The diff
  is read through the injected git seam (`git diff main...effort/<slug>`, never
  `child_process`), the changeset entries through the existing
  `readWorkspace` / `readStagedEntries`, the title through `oneLine`, the
  fallback body through ticket 11's `shortPullRequestBody` and `LandedTicket`
  (no second short-body composer), and the file path through the shared
  `isDir` / `isFile` / `readText` / `relPosix` helpers. `gh` and the push stay
  on the ticket-11 seams, and the writer holds no `tw_*` tool and writes no
  artifact itself: the code writes both files.

### Out-of-scope changes

- `src/core/shape.ts` docstring and the `shape-docstring-truth` pins in
  `tests/skills.test.ts`: `src/loop/provider.ts` now imports `oneLine` from the
  shape module, and a pinned test asserts the docstring's consumer list equals
  the tree's actual importer list. Required knock-on of using the shared
  one-line helper rather than a hand-rolled trim (which the architecture's "Do
  not reimplement" section forbids).
- Tests: new `tests/pr-body-writer.test.ts` (16 tests in 7 describes); the new
  step added to the shared lists in `tests/loop-steps.test.ts`,
  `tests/prompt-layers.test.ts` (with `changesets` and `diff` in the volatile
  pointer set), `tests/loop-agents.test.ts` and `tests/loop-delegation.test.ts`.
- Nothing removed, no skill or docs page touched (`loop-*` agents are not
  enumerated in any repo doc, so the preset needs no docs entry; the settings
  and wayfinder prose stays ticket 16's).
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: pr-body-writer`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither, and `docs/tasks/effort-loop-followup/architecture.md`
  and `docs/testing.md` still mention no `pr`-body detail, which is correct.
  This report file is left uncommitted.

### Notes on edges the architecture leaves open

- `effortBaseDir` answers the archived path when neither directory exists, so a
  landing for an effort slug with no directory at all would create
  `docs/tasks/archive/<slug>/.work/`. Unreachable in the normal flow (the
  landing runs after the archive), and the contract says only "the archived
  effort's when it exists, else the live one".
- On the dispatch path a whitespace-only title collapses to `""` and falls back
  to `fallbackTitle`; the schema's `minLength: 1` already excludes it, so this
  is belt-and-braces.
- The reuse path keys on `pr-body.md` existing, not on its size: an empty
  written body file is reused with no dispatch. The write order (title first,
  body last, title removed if the body write throws) keeps the body file the
  sign that both were written.
- The tool probes `gh --version` and `gh auth status` in its `willOpen` gate and
  `landEffort` probes them again, so a `handoff` landing on `github.com` makes
  four `gh` calls. The prose "the landing will open a pull request (..., an
  authenticated `gh`)" requires the first probe.

### Ticket doc update needed?

yes. The two settled addenda already cover the `pr-title.txt` split and the
helper surface. Append: `PR_WRITER_FIELDS_SCHEMA` as the exported schema
symbol and its `LOOP_AGENTS` registry entry; the `willOpen` predicate the
handler gates the dispatch on (and that it costs a second `gh` probe);
`effortBaseDir`'s archived-then-live-then-archived resolution; the reuse key
being `pr-body.md`'s existence with `pr-title.txt` optional; and the
`src/core/shape.ts` docstring pin `oneLine` brings with it.

### User attention needed?

no. Scope is unchanged and all five acceptance criteria hold on this checkout:
the preset exists with the title-and-body schema, holds no `tw_*` tool, runs
fresh, is registered, and renders byte-identically from the schema source, and
`prWriterRequest` attaches `skill: "pr"` (five tests); the request carries
`diff: docs/tasks/archive/<effort>/.work/pr-diff.patch` with the diff written
from `git diff main...effort/demo` plus the changeset entries the close wrote
(one test, plus the composer cases in `tests/loop-steps.test.ts` and
`tests/prompt-layers.test.ts`); `pr-body.md` under the archived effort's
`.work/` holds the body alone and `gh pr create` gets `--title` and
`--body-file` with no `--body` (one test); a rerun dispatches nothing and
reuses both files, with a missing or empty title file falling back to the
effort title while the body is still reused (three tests); and a failed
dispatch or an absent events bus falls back to `shortPullRequestBody`'s effort
title and landed ticket list with no file written and a note in the tool's text
(two tests). Nothing was dispatched or written for `local` mode or an
unrecognised host (one test), and no mode merges or deletes.
