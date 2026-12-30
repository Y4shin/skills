# Testing

## Framework

- [Vitest](https://vitest.dev/) (`vitest run`), test files under `tests/`.
- Type checking: `tsc --noEmit` for `src/**` (no emitted build;
  `type: module`), and `tsc -p tsconfig.test.json` for the test sources
  (`tsconfig.test.json` extends the base config and adds `tests/**/*.ts`).

## Provider schema validation

The suite drives the `faux` provider, which does not validate tool schemas the
way a real API does, and it injects the extension through
`extensionFactories`, which bypasses both ambient discovery and pi-subagents'
launch resolution. Two classes of defect therefore pass every gate: a schema a
strict provider rejects, and an agent or child that only works when a
particular package happens to be installed. `tw_open`'s bare union shipped
broken on DeepSeek for exactly this reason.

Verify both against a real provider and a real child. List this package in a
throwaway agent directory, which is the only configuration where the agent
definitions and the extension code come from the same tree: an `-e <path>`
argument loads the extension in the parent only, never in a subagent's session.

```bash
mkdir -p /tmp/probe/agent
cat > /tmp/probe/agent/settings.json <<'JSON'
{ "packages": ["npm:pi-subagents", "/abs/path/to/this/package"] }
JSON
cp ~/.pi/agent/auth.json /tmp/probe/agent/
PI_CODING_AGENT_DIR=/tmp/probe/agent pi -p "<a prompt that calls the tool or dispatches the agent>"
```

Run the probe from a throwaway repo holding the fixture tree the tool needs, and
put the agent under test in `/tmp/probe/agent/agents/`. Drop this package from
the list to reproduce a failure that only appears when it is missing.

A consequence for offered-surface narrowing: narrow a parameter **description's
enumerated list** and enforce at runtime, not through a provider-validated
enum. A validated enum rejects a value before the tool runs, so a handler that
must answer with a shaped refusal (`Refused: <reason>. Legal next: <call>.`)
never gets to answer at all. The description keeps the model from seeing a
hopeless value; the runtime refusal keeps the guaranteed response shape
(`tw-open-gated-restriction`).

## Test protocol

The task-workflow `test-runner` agent reads this section. "Run these always"
commands run on every suite gate; a "run if asked" command runs only when
the caller passes its number.

Run these always:

- `npm test` -- the full test suite
- `npm run typecheck` -- type-check `src/**` without emitting
- `npm run typecheck:tests` -- type-check `tests/**` through
  `tsconfig.test.json` (the base config includes `src/**` only)
- `npm run format:check` -- the non-mutating Prettier check
  (`prettier --check .`), the same command the committed gate entry and CI
  run

When the installed `node_modules` desyncs from `package.json` (npm marks the
packages `invalid`), these commands fail with a fixed, pre-existing set:
version-skew crashes in the integration harness, version smoke tests against
the installed package, and corpus scans polluted by a checkout-local `.venv`
(the corpus walker's skip set does not skip `.venv`, so it appears in this
checkout but not in a fresh worktree). The
gate is then relative: diff the failure list, and the `tsc` errors with
positions stripped, against a clean worktree of `main`. Identical sets are
green; any new line is the change's regression. Resync `node_modules` to
the declared versions to clear the baseline.

A ticket that verifies another package's behaviour states the version in
its record and verifies against the lockfile-declared version, not the
installed copy: a desynced `node_modules` can make the record false the
moment the dependencies are resynced, and the record must then be
corrected with the same source-backed method (`subagent-availability-resync`
re-verified the pi-subagents child-tool availability shape for exactly
this reason).

Run if asked (by number):

1. `devenv shell -- npm test` -- the full suite in the reproducible devenv shell

A single test file, for manual use only (not part of the gated protocol):
`npx vitest run <file>`.

## Formatting

Prettier 3 is a developer dependency configured by the committed `.prettierrc`
at Prettier's default style values written out explicitly (80 columns, two
spaces, double quotes, semicolons, trailing commas, LF), not tuned to the
existing code. Two scripts split the write from the check: `npm run format`
(`prettier --write .`) rewrites the tree, and `npm run format:check`
(`prettier --check .`) never mutates it. This repository's committed
`.pi/settings.json` maps the gate's `format` entry to the check, because a
command gate must not touch the working tree; CI runs the check as its last
step, after `npm test`.

Markdown is outside the formatting scope: `.prettierignore` lists `*.md`
alongside the generated, vendored and local trees (`node_modules/`, `dist/`,
`coverage/`, `package-lock.json`, `devenv.lock`, `.playwright-mcp/`, `.devenv/`,
`.pi-subagents/`, `prototypes/`, `evals/out/`, `evals/fixtures/`,
`tests/fixtures/`, `docs/tasks/`, `skills/**/vendor/`, `**/.work/`). A prose
edit needs no formatter run, and Prettier never rewrites a skill or docs page.
A code or configuration edit runs `npm run format` before the gate; a Prettier
upgrade or config change that
reformats files is its own change, because it touches every code file in the
tree and starts a new clean baseline.

## Running on Windows

The suite runs natively on Windows against a real clone; it is not Linux-only.
Three things make that work, and each has a test rather than a convention:

- `tests/lib/repo-paths.ts` derives repo-relative paths in POSIX form. Every
  corpus sweep (retired vocabulary, old tool prefixes, dead surface, em dashes)
  compares against POSIX literals, so a Windows checkout that skipped this would
  report false positives on its own exemption files and enforce nothing.
- `src/core/encoding.ts` decodes UTF-8 with a byte-order mark, UTF-16LE, and
  UTF-16BE, and normalises CRLF at the frontmatter seam. Notepad and Windows
  PowerShell 5.1 write those forms; `tests/platform-compat.test.ts` builds the
  bytes explicitly, so the Windows cases run on a Linux runner too.
- `.gitattributes` pins `eol=lf`, and a test asserts that every tracked file in
  the working tree is LF. It parses `.gitattributes` for every `^*.ext binary$`
  line and skips matching tracked files, because a binary asset can hold a
  CRLF byte pair; a new binary extension needs its `binary` line in
  `.gitattributes` or the invariant reads its bytes as text.

Two reproductions are capability-gated rather than platform-gated, and report
the reason when they skip: the permission-failure restore (needs enforced
directory modes) and the dangling-symlink walk (needs symlink permission). The
restore guarantee itself still runs on Windows, through a file-where-a-directory
belongs failure and through the injected-failure test.

`.github/workflows/ci.yml` runs the protocol above on `ubuntu-latest` and
`windows-latest` for every branch push and pull request. Standard GitHub-hosted
runners are free in public repositories, so the Windows job costs nothing; only
larger runners and private repositories are billed. The two capability-gated
tests skip on Windows, which is why the restore guarantee also has a
reproduction that needs no permissions.

To read files written by the real Windows writers, write them with PowerShell
and pass them to `decodeText`:

```powershell
$text = "---`ntype: map`ntitle: Entwurf`n---`n"
$text | Out-File -Encoding Unicode -FilePath "$env:TEMP\utf16.md"
$text | Set-Content -Encoding UTF8 -Path "$env:TEMP\bom.md"
```

Both decode to the authored text, with no replacement characters and no leading
byte-order mark.

## Mock conventions

- _To be filled in as patterns emerge._
- **Extension factory tests (no pi runtime):** when testing an extension's
  `export default (pi) => …` factory, drive it with a **stub
  `ExtensionAPI`** that records `registerTool`/`on`/`getAllTools` calls, and
  stub the detection/config modules via `vi.mock`. This is cheaper and more
  isolating than the integration harness and works when the harness is
  broken. See `tests/gate-factory.test.ts` (the repo-gate factory tests) for
  the pattern, it asserts which tool names register and which `on(event)`
  handlers fire under different gate decisions._ When the registered surface
  splits by gate state, pin both states as exact sets (no more, no fewer),
  including registration shape (`defaultActive`, `exposure`), so a stray
  registration fails loudly (gated-tool-registration).
- **Iteration-loop seams (function-as-dependency):** when a loop shells out
  to an external process and parses its output, inject the step as a
  `() => Promise<Result>` function so the loop logic (convergence, caps,
  escalation) is unit-testable with a mock, independent of the real
  subprocess. _(The former `scripts/eval/` harness that illustrated this was
  removed with the grilling-with-ui CLI it drove; the pattern stands.)_
- **UI notifications do not survive the recording harness.** pi's extension
  runner spreads the UI context when it builds a command or handler context,
  so `ctx.ui.notify` is lost in the recording harness (`AgentSession`). Assert
  refusal text through a fake `ExtensionAPI` whose `ui` object records calls,
  and assert the context half (appends nothing, starts no turn) through the
  real session. See `tests/effort-status-command.test.ts`.
- **One warning seam, and info-level notifications stay notifications:** every
  warning the package raises goes through `warn(deps, message, options?)` in
  `src/warning.ts`: it notifies the operator at `"warning"` and, only when
  `deps.live === true` and a `sendMessage` seam is present, sends a custom
  message with `{ triggerTurn: true }` to the main-thread agent. A new warning
  call site routes through that seam (`src/pi.ts` has a module-private
  `sessionWarning` wrapper that builds `WarningDeps` from `ctx.ui.notify`,
  `pi.sendMessage` when present, and `ctx.hasUI === true`), never a bare
  `ctx.ui.notify(..., "warning")`. Info-level and error-level notifications
  stay plain `ctx.ui.notify` calls and send no model message: the spawn-guard
  pass-through diagnostics are the case that slipped through once and needed a
  follow-up fix, so `tests/warnings-invoke-main-thread.test.ts` pins that an
  info-level notification sends no message. An operator stop is not a warning
  to hand to the model: it notifies at warning level and records the stop with
  no message. Test the seam by injecting `WarningDeps` directly: assert the
  notification always fires, the message carries `{ triggerTurn: true }` in a
  live session, and print mode (`live` false or absent) or a missing
  `sendMessage` keeps the notification only. See
  `tests/warnings-invoke-main-thread.test.ts`.
- **The loop's progress seam is optional everywhere and info-level only.**
  `DriveDeps.progress` and `TicketChainDeps.progress` take a `LoopProgress`
  callback (`src/loop/progress.ts`); a run with no seam emits nothing and
  behaves as before, so a loop fixture that does not care about progress needs
  no wiring. `createLoopCommandHandler` wires `progress` to the resolved notify
  seam (`deps.notify ?? ctx.ui.notify`) at `"info"` only, and only when the
  caller supplied no `progress` of its own, so a command test that observes the
  events in process passes `progress` and gets no notify wiring, while a
  deps-supplied `notify` receives the progress lines beside the hand-back text.
  `progressLine(event)` renders `effort-loop: effort <slug>: <kind>[: ticket
  <slug>][: step <step>][: <detail>]` through `src/core/shape.ts`'s `oneLine`,
  so a multi-line detail collapses to one line and an absent or empty ticket,
  step or detail is omitted; nothing reads a progress event back, and a future
  parser would need to pin the `: ` separator and the `effort`/`ticket`/`step`
  labels. `level-reconciled` carries the ticket and `level <index>`,
  `effort-pass` the pass outcome with step and reason on a failure, `review`
  the outcome with the reason on a stop, and `effort-start`, `ticket-start`,
  `ticket-closed` and the chain's `step` events carry no detail. The chain
  emits `step` from its existing `position` closure behind a `lastStep` guard,
  so one event fires per change of position across all twelve steps and a
  re-entry into the same step (rung 2 back to `tdd`, say) does not repeat; a
  new step reports only if it calls that closure. Progress never routes through
  `warn`, sends no `sendMessage` and no triggered-turn message: assert on a
  command run that the only triggered-turn message is the hand-back summary and
  that no progress line reaches it. See `tests/loop-progress.test.ts`.
- **Parity between a shared predicate and the tool that enforces it:** when a
  completion or gate decision moves out of a tool into a pure module, test both
  answers over the same fixture states and drive the real tool (`tw_open`, and
  `tw_archive_effort` for the archive predicate), not the tool's internal
  branch. Assert, phase by phase, that "the module says this phase is through"
  and "the tool allows leaving this phase" agree, and name the one state where
  they legitimately differ (a bare effort directory with no map) as an explicit
  case instead of widening the agreement claim. See `tests/phase-state.test.ts`.
- **Lossless round-trip modules (state.yaml):** when a module reads and
  rewrites a user-owned file it does not fully model, give it an explicit
  bag for the unmodeled keys (`WorkflowState.rest`) and test fidelity at the
  pure seam: `toObject(fromObject(original))` must `toEqual(original)` for an
  arbitrary object, not just for the fields the module knows. Cover the
  value types (numbers stay numbers, real nulls never become the string
  `"None"`), a sequence of two writes, and the legacy shape the module must
  preserve but no longer model. See `tests/state.test.ts` and the
  `tw_state` / `tw_state_set` blocks in `tests/plugin.test.ts`.
- **Dual-shape parsers (the v3 to v4 transition):** when one parser must read
  both an old and a new frontmatter shape, discriminate on the key that only
  the old shape has (`kind`), never on the key both share (`type`, which means
  different things in each). Test each shape separately plus a mixed tree, and
  assert the shape field so a misclassification fails loudly. See
  `tests/art.test.ts` (`fromFrontmatter v3 shape` / `v4 shape`).
- **Location-derived checks need a path-aware rule, and a v3 guard:**
  `findAnomalies` computes orphan and effort-scoping anomalies from paths, so
  its heuristics must be shape-aware. A filename that is type-neutral in v3
  (`task.md`) implies a type only under the v4 subtree; an anchor requirement
  (an effort needs a map or spec) applies to v4 only, since a v3 flat task
  directory is its own effort. Test both directions of every mismatch and
  assert the v3 shapes are NOT flagged, or the check becomes a false-positive
  pile on the live tree. Measure the real tree: `findAnomalies` over
  `docs/tasks` must stay at zero.
- **Test the PRODUCTION port, not only the test double.** When a module does
  its I/O through a port interface, a test double that implements its own
  atomicity proves the *double's* atomicity, not the code's. `FsPort` had no
  undo at all while `MemPort` had a scratch-copy swap, so the "a failure
  leaves the tree untouched" test passed against a defect that would corrupt
  a real repo. Keep the port in its own module (not in a CLI entry point that
  calls `process.exit`, which kills an importing test process), then drive it
  against a real temp directory. Assert the whole tree, not just files:
  compare the directory listing too, or a restore that leaves empty
  scaffolding behind passes.
- **Induce a real failure, not only an injected one.** A hook like
  `failAfterWrites` tests the hook; a genuine OS error tests the recovery
  path. `chmod 500` on a destination directory makes `mkdir` fail with EACCES
  partway through an apply, which is exactly the half-applied case the
  guarantee is about. Note that `chmod` semantics are POSIX, so such a test
  is not portable to Windows.
- **A tempdir write failure is induced portably by blocking the joined path
  segment under the platform temp variable.** `os.tmpdir()` is resolved at
  call time, so a test that points the temp directory at a scratch directory
  holding a regular file named after the first segment the code joins under it
  (the command gate's `task-workflow-gate`) makes
  `mkdirSync(..., { recursive: true })` fail with ENOTDIR, without the POSIX
  `chmod` the bullet above needs. Which variable to set is the platform's:
  `os.tmpdir()` reads `TMPDIR` on POSIX and `TEMP` (then `TMP`) on Windows, so
  a helper that sets only `TMPDIR` leaves the write succeeding on Windows and
  the assertion about `outputFile` failing there; set all three, or gate the
  test. Restore what you set in a `finally`: a leaked value aims every later
  test's temp writes at the blocked directory. See `blockGateTempDir` in
  `tests/command-gate.test.ts`, which pins `runCommandGate`'s "Never throws"
  contract: a long output the gate cannot write to a file still resolves with
  the head lines inline and no `outputFile`.
- **Idempotence tests need a fixture with every feature that can break it.**
  The migration was idempotent on a plain tree but not on one holding a
  vendored clone, because the index was computed from the pre-migration path
  set and missed a file the plan itself adds. A no-op assertion over one
  fixture is not a no-op guarantee; run it over the whole fixture set.
- **A package-wide rename sweep must exempt its historical records up front,
  and the exemption set is part of the design.** A mechanical identifier sweep
  over the whole package will eat its own rename table (the arch-spec's
  old-to-new mapping collapses to the new name on both sides), dated changelog
  entries, decision records, and audit findings, producing a never-existent
  mixed state. The durable guard is a **corpus assertion** that walks the
  package, checks every file against the old-name regex (assembled from parts
  so the test file itself carries no old literal), and holds an explicit
  exemption set for the historical-record class. Guard the wildcard form too
  (`<prefix>*`), not only exact identifiers. See the `tool prefix rename`
  block in `tests/skills.test.ts`.
- **A locally-installed, git-excluded tree is skipped in the corpus walk by
  path, not by name.** `crit install pi` drops third-party crit skills into
  `.pi/skills`, excluded through `.git/info/exclude` and never shipped, so
  `CORPUS_SKIP_PATHS` in `tests/skills.test.ts` skips exactly that path while
  the tracked `.pi/settings.json` beside it stays in the sweep. Add a new
  locally-installed tree the same way: a `CORPUS_SKIP_DIRS` name would skip a
  legitimate directory of the same name anywhere in the tree.
- **A prose-guidance corpus sweep must exempt the implementation's own
  records.** The sweep that requires every file giving `kind` guidance to name
  `tw_feedback` tripped on a fresh deviation report describing how the new
  `kind` field is derived: a deviation report records what a ticket built, not
  a call a phase is told to make. Exempt `deviation-reports/` from the guidance
  half while the `submit_feedback` bypass half still sweeps them, and expect a
  later ticket's deviation report to carry whatever field vocabulary it
  introduced. See the `workflow feedback routes through tw_feedback` block in
  `tests/skills.test.ts`.
- **A fixture patched to make a new check pass can violate the schema the
  suite stands for.** When a new status-based check landed, the v3 fixture
  was patched to carry the new field (`workflow_state: done`) on top of
  `status: draft`, a pair the conformance rules forbid, and the suite went
  green while the live tree (which carries neither field) broke. Two guards:
  fixtures must stay schema-valid even when it costs a test rewrite, and any
  check that changes what the live tree sees needs one test driving the
  tool against the live tree's actual shape (status-only frontmatter), not
  only against fixtures.
- **Executor swaps with a frozen text contract: freeze the old executor's
  output as golden literals before changing code, and pin the in-process
  requirement with a spawn guard.** When a ticket redirects an executor
  while freezing its report text, capture the live output first (run the
  old executor over fixture trees before touching any source: the parity
  oracle) and assert the new executor returns it verbatim, so a wording
  drift in either the rendering or the core fails loudly. When the fix is
  "run it in-process", mock the child-process module so any spawn throws:
  the test then proves the no-spawn property itself instead of trusting the
  code review. See `tests/tw-migrate-tool.test.ts` (golden report literals
  captured from the CLI shim before the redirect, plus the spawn guard).

## Integration harness (tests/integration/)

- Sessions run on the **faux provider** from pi-ai's compat layer:
  canned responses, no network. Two layers: `registerFauxProvider`
  (pi-ai, serves the responses) + `ModelRegistry.registerProvider`
  (pi-coding-agent, makes auth/model resolution pass).
- Use `AuthStorage.inMemory()` + `ModelRegistry.inMemory(authStorage)`
 , `ModelRuntime` was removed in pi-coding-agent 0.80.3.
- `registerProvider` requires `baseUrl` when the provider defines
  models (a dummy like `http://faux.local` is fine).

### The harness runs green on the installed pi (0.80.10)

`tests/integration/session.test.ts` (10 tests) **passes** on the installed
`@earendil-works/pi-coding-agent` 0.80.10. An earlier revision of this doc
recorded a `TypeError: Cannot read properties of undefined (reading
'inMemory')` at `harness.ts:138` (`AuthStorage.inMemory()`); that was a
version-skew failure from before the harness moved to `ModelRuntime.create`
with `InMemoryCredentialStore` (see the imports at the top of `harness.ts`).
The failure no longer reproduces, on `main` or on task branches. Run the full
suite normally; do not exclude this file.

## Skill prose testing

- Skills are tested via **structure/cross-reference assertions** in
  `tests/skills.test.ts` (e.g. "implement-ticket references
  tdd-worker"). When adding a skill: extend `SKILL_FILES` and bump the
  manifest count assertion. A new skill or a new tool also trips a fixed
  set of exact literal pins beyond that count: `tests/skills.test.ts` pins
  the gated manifest names in order, the tool-family list, the number of
  tools `createTools` returns and the one-spread-per-family count in
  `src/pi.ts`; `tests/gate-factory.test.ts` pins the full tool surface and
  the gated-skill count wording on the docs page; `tests/opener-gate.test.ts`
  pins the registry-to-toolset map; `tests/plugin.test.ts` pins the
  registered tool names; `tests/deprecation-docs.test.ts` repeats the
  `pi.skills` count. Extend the owning suite instead of adding a parallel
  one, as the architecture skill surface did.
- **A skill surface whose prose mirrors landed behaviour is pinned in its own
  suite.** `tests/arch-skill-surface.test.ts` hard-codes the repo-relative
  paths and reads them off disk, asserting each claim against the literal it
  mirrors: the two skills' invocation split, the five `arch_*` tools with their
  key arguments, the `fit` and `update` flows, the hard blockers, the refusal
  wording, the two docs pages, the README headings and bootstrap list, the
  router's relation to the two existing architecture skills, and the gated
  count. Five things to keep when extending it: a tool's argument is asserted
  on the same line as the tool name (`arch_fit[^\n]*destination`,
  `arch_update[^\n]*source_dir`, `arch_promote[^\n]*confirm`), so rewrapping
  that sentence breaks the pin; the one-skill-per-instruction sweep strips the
  frontmatter, splits the body on `(?<=[.!?])\s+`, keeps only sentences
  containing `load`, `invoke`, `delegate`, `tell the user to run` or `use`, and
  counts mentions of the backticked or `/skill:` form in a fixed four-name list
  (`architecture`, `architecture-core`, `operator-communication`,
  `workflow-failure`), so a newly named skill joins that list or the sweep
  ignores it and an instruction phrased with another verb is never checked; the
  hard-blocker and refusal wording is pinned as regexes (`rejected the
  download`, `cannot continue without crit`), so a reworded message fails the
  suite; the gated-skill count is the word `eleven` in `README.md` ("eleven
  gated workflow skills", "those eleven") and `target-pi.md` ("eleven gated
  workflow skills", "manifest of eleven workflow skill names"), with
  `docs/repo-gating.md` carrying the same count in four places and
  `tests/gate-factory.test.ts` pinning its `/help` section against
  `\beleven\b|\b11\b`, so a twelfth gated skill edits the manifest, the README,
  `target-pi.md` and `docs/repo-gating.md` together; and the em-dash sweep
  covers nine prose files, including the router, `WORKFLOW-INTERNALS.md`,
  `target-pi.md`, `README.md` and `docs/repo-gating.md`, so an edit to any of
  them is caught. See `tests/arch-skill-surface.test.ts`.
- **Producer prose is tested by running its templates through the engine.**
  A skill that teaches agents to write artifacts is a producer, and its
  prose templates are its real output contract: extract every fenced YAML
  frontmatter block from the prose, substitute the placeholders, and run
  each through the repo's own `parse` + `fromFrontmatter` +
  `validateArtifact` + `findAnomalies` asserting zero anomalies and no
  killed keys. Assemble fixture efforts from the extracted templates (a
  fresh effort, a one-off with one ticket, a spec-only effort) and assert
  zero anomalies; plant a nonconformant file (an invalid
  status/workflow_state pair, a type-less file) and assert the engine
  reports it. Prose and engine rules then cannot drift silently. See the
  `conformance seam` blocks in `tests/skills.test.ts`
  (overhaul-planning-skills).
- **Tool allowlist assertion for rewritten prose.** When a skill rewrite
  must not reference deleted tools, assert every `tw_*` name appearing in
  the prose is in the surviving-tool set (`expectOnlySurvivingTools` in
  `tests/skills.test.ts`), so a stale tool reference fails a structure test
  instead of waiting for the dead-surface sweep.
- **Docs pages are structure-tested like skills** (backfill-skill-docs-pages).
  Every promoted skill's human-facing page (`docs/<bucket>/<skill-name>.md`)
  is pinned by the docs-page seams in `tests/skills.test.ts`: presence
  derived from `package.json` `pi.skills` (never a hardcoded list), the four
  H2 sections in order, no pages mirrored from non-promoted buckets, `tw_*`
  names restricted to the surviving set, and the flow pages naming the v4
  effort path. Guard invariants (no non-promoted pages, surviving tools
  only) are green on arrival by design; they exist to catch future
  violations, so do not force them RED by creating violations first.
- **Wayfinder instruction resources are the one copy a shared step reads:**
  a wayfinder step that more than one entry point drives (the
  `/skill:wayfinder` skill and the `/wayfinder` command) lives in
  `skills/engineering/wayfinder/resources/<name>.md` and the entry points point
  at it instead of keeping a second copy. Such a resource carries no
  frontmatter and opens with the `# Wayfinder Planning Resource, <Name>`
  heading (`report.md` is the one exception, with its own
  `# Wayfinder completion report` heading); the planning subtype resources
  instead carry the `type: task` / `subtype:` frontmatter that `tests/skills.test.ts`
  pins. `tests/wayfinder-reconcile-resource.test.ts` sweeps the directory:
  every relative markdown link in the skill and its resources resolves, every
  resource that is not a planning subtype is named from `SKILL.md` (so a new
  resource must be linked from the skill or it is flagged as an orphan), and
  every `resources/*.md` path `docs/engineering/wayfinder.md` names exists.
  `resources/reconcile.md` is the reconcile step's single copy; a new
  instruction resource for the command, or the docs-page sync for one, is
  added the same way.
- **A docs-sync ticket pins each shipped claim in its own section, against
  the code list it names.** The `taskWorkflow` settings are documented on
  `docs/workflow-settings.md`, the sibling of `docs/git-workflows.md` and
  `docs/repo-gating.md` that keeps the `taskWorkflow.git.*` keys and the
  repo-gate keys on their own pages and cross-links them from its "Related
  settings" section; a new `taskWorkflow` key is documented there. The page
  is listed in `package.json` `files` and in README's "Where to read next",
  and `tests/wayfinder-command-docs-sync.test.ts` asserts both. Two helpers
  keep prose assertions alive across a hard-wrapped page: `flat(text)`
  collapses whitespace before a regex runs, and `sectionOf(page, marker)`
  splits on `^## ` and returns the section holding the marker, so a claim is
  asserted inside its own section rather than anywhere on the page. A doc
  list that mirrors a code list is pinned against the source (`LOOP_AGENTS`
  from `src/agents/loop-agent-sources.ts` for the sixteen model-map role
  names) rather than a copied literal, so a new preset fails the docs test
  instead of leaving the page stale; relative links resolve from the page's
  own directory, and the four H2 sections of each touched skill page are
  asserted in order. The remaining manual-route pointers were left as they
  are: the intake, wayfinder and finalize-effort report resources, the intake
  and implement-ticket skills, `task-workflow-doctor`'s resources,
  `improve-codebase-architecture` and `src/loop/chain.ts` still name
  `/skill:wayfinder`, so a pass that names the command everywhere sweeps
  those too.
- **Pin pseudocode call shapes with regex assertions.** When a slice's
  deliverable is dispatch pseudocode (chain prose for a subagent API), no
  test can execute it, so retired API shapes survive the rewrite silently
  (overhaul-execution-skills shipped a chain/workflowScript hybrid: missing
  `runs.run` keys, un-awaited `.ok` reads, `as:` labels, `{outputs.x}`
  interpolation; only the fresh-context review caught it). Guard the shape
  itself: assert the keyed-call form (`runs.run("`), the awaits, and the
  absence of the retired shapes (`as: "`, `{outputs.`) over the prose, so
  the class fails GREEN-time instead of review time.
- **YAML gotcha:** an unquoted `: ` inside a frontmatter value (e.g. a
  title containing `type: bug`) makes the YAML invalid; the task tools
  then *silently skip* the file. Quote such values.
- **Skill bucket layout (adopt-mp-skills-way):** skills live in bucket folders
  `engineering/`/`productivity/` (promoted, in `package.json` `pi.skills` + get a
  `docs/<bucket>/<name>.md` page) and `misc/`/`in-progress/`/`deprecated/` (kept,
  not promoted). `tests/skills.test.ts` asserts the bucket layout via `readdirSync`
  (only bucket dirs at `skills/` top level) + the manifest count. When moving a
  skill between buckets, update `SKILL_FILES` paths, the `pi.skills` entries, and
  any `toContain("./skills/<bucket>/<name>")` assertions in one commit.
- **validate_skill.mjs allows `disable-model-invocation` + `argument-hint`:** the
  validator's `ALLOWED_KEYS` includes these Pi frontmatter keys (every user-invoked
  skill uses `disable-model-invocation`); a skill whose folder name != frontmatter
  `name:` fails validation (rename the folder to match, not the name).
- **Migration skill (setup-workflow) + version-stamp:** `docs/tasks/state.yaml`
  carries `schema_version`; `setup-workflow` auto-detects fresh/old/current and
  applies per-upgrade resources (`resources/upgrade-<from>-to-<to>.md`) in
  sequence. Structure assertions verify the skill references `upgrade-2-to-3`,
  `migration-target.yaml`, and the dry-run/backup/idempotent safety guarantees.
- **Static keep-lists get bidirectional consistency tests.** When a behaviour
  (prompt strip, invocation block) consumes a static list instead of deriving
  it at runtime, pin the list against its sources in both directions: the list
  equals the settled literal (count pinned), every entry is a `package.json`
  `pi.skills` basename, and the registry entries outside the list are exactly
  the expected complement. A renamed or added skill then fails the test
  instead of silently changing the strip. See the `gated skill manifest` block
  in `tests/skills.test.ts`.
- **Generated agent files:** part of every agent definition is generated, so
  a hand edit there either gets overwritten or fails a test. The frontmatter
  `outputSchema` block of the sixteen `agents/loop-*.md` files is rendered from
  the step's fields schema in `src/loop/steps.ts` through `envelopeSchema()`
  (`src/agents/loop-agent-sources.ts`), and the procedure text a role agent
  shares with its `loop-*` counterpart lives once under
  `src/agents/procedures/<id>.md`, rendering into both files between
  `<!-- shared:<id>:start -->` and `<!-- shared:<id>:end -->` markers. Edit the
  source and run `npm run agents:sync`. `tests/loop-agents.test.ts` pins each
  agent file against `renderAgentFile`, so drift fails naming that command. A
  loop agent that differs from its role states the difference under
  `## Loop differences` rather than repeating the procedure. Adding a preset
  also updates two order-pinned role lists: `AGENTS` in
  `tests/loop-agents.test.ts` (asserted equal to `LOOP_AGENTS` in order) and
  `LOOP_ROLE_NAMES` in `tests/loop-delegation.test.ts` (the roles the empty-map
  dispatch test walks, sixteen with the ladder's `loop-diagnostic`, `loop-split`,
  and the bounded `loop-repairer`). The sync script
  (`scripts/sync-loop-agents.mjs`) loads its TypeScript source through
  `vitest/node`'s Vite SSR loader because plain Node type stripping cannot
  resolve the repo's `.js`-suffixed TS import specifiers; follow that pattern
  for any script that imports `src/` modules.
- **Layered loop prompts (prompt-layers):** every loop sub-agent prompt is
  three blocks composed by `src/loop/prompt-layers.ts` (the effort layer, the
  phase-and-role layer, the task layer), and `tests/prompt-layers.test.ts`
  pins that shape across the step composers in its `COMPOSERS` array (fourteen
  of the module's sixteen today: the ladder's `diagnosticRequest` and
  `splitRequest` are not in the list): the layers render in order, the task
  layer puts `effort:` first, then the
  effort-stable pointers (`architecture`, `effort_branch`, `map`,
  `merge_flag`, `spec`, `testing_guide`), then `ticket:`, then the volatile
  ones, two tickets of one effort share every byte up to `ticket:`, the first
  two layers carry no run-specific value, and the library's block text has no
  second copy under `src/`. A new step composer renders through
  `subagentPrompt` and joins that test's `COMPOSERS` list; a composer that
  serves more than one phase passes `phase` on its `StepRequestInput`
  (`reconcileRequest` does, from `closeout.ts`); a new pointer key is volatile
  by default, so a key belongs above `ticket:` only when it joins
  `EFFORT_STABLE_POINTERS` in `steps.ts` and the test's
  `EFFORT_STABLE_KEYS`/`VOLATILE_KEYS` sets. A phase's instruction text lives
  in `PHASE_INSTRUCTIONS`, which holds entries for `implement-ticket`,
  `finalize-effort` and `wayfinder` only (`phaseInstruction` answers `""` for
  the rest), so add an entry there rather than passing text from a step. The
  `wayfinder` entry is the byte-stable fallback the `/wayfinder` command's
  background children render through `subagentPrompt`; the command's
  main-thread injections always pass a resource file as `instructionFile`,
  which wins over it. The layer's `role` is a display label (`implementer`,
  `verifier`, and the rest), not the agent preset name.
- **Context-aware main-thread prompts (`src/loop/main-thread-prompt.ts`):** the
  main-thread counterpart to `subagentPrompt` composes the same three library
  blocks but keeps a per-session sent-block set. `createMainThreadPromptBuilder()`
  returns `{ compose, sentBlocks, reset }`: one builder per session, so a fresh
  builder is a fresh session and `reset()` exists for tests. The set records
  only the two stable block ids (the library's `effort:<slug>` and
  `phase:<phase>:<role>`); the task block is never recorded, so it is always
  re-emitted. `compose` takes `{ effort, phase, role, instruction?,
  instructionFile?, ticket?, pointers? }`, an `instructionFile` wins over
  `instruction`, and with neither it falls back to `phaseInstruction(phase)`.
  Pointer ordering matches `composeTask` (`effort:`, then the six effort-stable
  keys sorted, then `ticket:`, then the volatile keys sorted), and an `effort`
  or `ticket` key in the pointer bag is ignored. The stable-key set and
  `renderPointer` are hand-kept copies of the private ones in
  `src/loop/steps.ts`, so adding an effort-stable pointer key means editing
  both modules and the `EFFORT_STABLE_POINTERS` sets the prompt-layers test
  pins. A loaded instruction file has exactly three tokens substituted,
  literally, with an absent value left as written: `<effort>` and
  `<effort-slug>` become the effort slug and `<task-slug>` the task slug. The
  other angle-bracket tokens in the wayfinder resources (`<question>`,
  `<task-path>`, and the rest) are prose for the model and stay untouched; the
  suite loads the real `skills/engineering/wayfinder/resources/grilling.md`, so
  dropping one of the three tokens from a resource fails it. The `/wayfinder`
  command composes every main-thread injection through this builder, passing
  the resource path as `instructionFile` and the task subtype (`grilling`,
  `manual`, `reconcile`) as `role`, so the block id
  (`phase:wayfinder:<subtype>`) stays stable per task type; the background
  children use `subagentPrompt` instead, with their subtype
  (`research`/`prototype`) as `role`. Those role labels sit outside the
  sixteen loop labels because nothing reads a role label back, and the
  per-subtype ids are what let the reconcile injection re-emit its own phase
  block. See `tests/main-thread-prompt.test.ts` and
  `tests/wayfinder-command.test.ts`.
- **The `/wayfinder` command is driven through its handler over stub session
  seams, not through a Pi session.** `createWayfinderCommandHandler(deps)` in
  `src/loop/wayfinder-command.ts` takes every session seam on
  `WayfinderCommandDeps`: `events` (a fake `DelegationEventBus` that records
  `prompt-template:subagent:request` payloads and answers on
  `DELEGATION_RESPONSE_EVENT`), `sendMessage`, `waitForIdle` and
  `nextAgentEnd` (return deferred promises so a test can assert ordering:
  the reconcile injection goes out only after the foreground turn settled and
  every child answered), `getActiveTools`/`setActiveTools` (the phase open
  goes through `gateTools(false).tw_open` in process, so start the fixture
  from a tool set that can switch, such as `["read", "bash"]`, and expect the
  wayfinder toolset plus the existing tools after the open), `notify` (assert
  the level), and `live`. One test still drives `registerWayfinderCommand`
  with a fake `ExtensionAPI` plus a fake `ctx` to pin the seam wiring. Three
  things a fixture must know: the handler builds one `MainThreadPromptBuilder`
  per handler (one per session), so a session's sent-block set survives
  invocations and passing `builder` on the deps lets a test observe it; every
  background child request sets `agent: worker`, `skill: <subtype>` and no
  `effort` field, and the missing `effort` is what suppresses `dispatchStep`'s
  journal row, so a wayfinder fixture needs no `.work/` gitignore and can
  assert no journal and no `.work/` exists; and the no-op check runs before
  the missing-message-seam refusal and the phase open, so a ready map with
  nothing open and no argument answers `outcome: "no-op"` with an info
  notification even with no message seam and needs none of those seams in the
  test. For parallelism, wait until the bus holds every request before
  answering any. Answer with `envelopeSchema(WAYFINDER_CHILD_FIELDS_SCHEMA)`
  fields (`notes`, `map_statement`) and assert the command wrote the notes,
  appended the `Decisions so far` line and marked the task done, in that
  order. The six
  refusals (missing effort, unresolved effort, archived effort, no map,
  missing message seam, failed phase open) route through `warn`, so assert a
  warning-level notify and, in a live session, one
  `task-workflow.warning` triggered-turn message, while the no-op and the
  one-line pass summary notify at `info` with no message. An already-open
  wayfinder phase (a duplicate refusal equal to
  `duplicateReason("wayfinder")`) is accepted as success, and the in-process
  open ctx carries no `ui`, `hasUI`, `confirm` or `executeTool`, which is what
  keeps the deprecation question, the feedback row and the skill-context
  telemetry row off a command-originated open. The handler calls
  `resetDelegationNodeIds()` at invocation start; that shares a module-global
  attempt counter with `/effort-loop`, so a future change that runs both in
  one process needs that reset scoped per run. See
  `tests/wayfinder-command.test.ts` (one `describe` per acceptance criterion,
  plus one for the registered command's wiring).
- **A wayfinder child's write-back refuses before it writes, and the
  done-marking slug predicate lives in `src/core/slug.ts`.**
  `applyChildResult` in `src/loop/wayfinder-command.ts` checks
  `oneLine(map_statement)` and predicts the done-marking precondition with
  `referencesSlug(mapBody, slug)` on the map body with the new line already
  applied (the same predicate `tw_mark_done` uses in `src/tools/tickets.ts`)
  before it writes the notes or the map line, so a bad
  statement leaves `task.md` and `map.md` byte-for-byte as they were and the
  failure reason ends `the tree was left unchanged`; if a writer still refuses
  after the notes landed, both files are restored to their prior contents
  whatever landed and the same phrase is appended, while a restore that itself
  fails is named in that reason instead (`restoring the write-back failed
  (...): the tree may hold a partial write-back`), so a failed restore never
  hides the refusal that caused it. The predicate wants the slug as a
  stand-alone token, so `ask-docs-archive` does not reference `ask-docs`: a stub
  child statement in a write-back test has to name the slug bare, as the
  fixture's ordinary answer does. Two consequences for tests: a refusal test
  answers the stub child with a whitespace-only or unreferenced `map_statement`
  and asserts both files' contents against their pre-invocation bytes plus
  `result.failed[0].reason`, because the fixture's usual answer never reaches
  the refusal; and the restore path cannot be reached through the precondition
  at all, so covering it needs a writer double that throws after the notes
  write. `tests/wayfinder-command.test.ts` mocks `ticketTools` behind a
  `vi.hoisted` control that swaps `tw_mark_done` for a throwing double, passing
  every other test through to the real tool: one case drives the rollback with
  a plain throw, and one replaces the map file with a directory before throwing
  so the map's restore fails while the task's still lands. A new check for
  whether a body references a slug imports `referencesSlug` rather than
  re-deriving the regex, or the predicted refusal drifts from the writer's. See
  `tests/wayfinder-command.test.ts`.
- **A new `oneLine` consumer edits the shape docstring:** the module docstring
  of `src/core/shape.ts` names every module that imports it and every surface
  that collapses through `oneLine` or cuts through `cutTo`, and the
  `shape-docstring-truth` block in `tests/skills.test.ts` reads the importers
  out of the tree and pins the exact list. A module that adds
  `import { oneLine } from "../core/shape.js"` updates the docstring's consumer
  list plus the test's importer and phrase lists in the same change (as
  `src/loop/main-thread-prompt.ts` did).
- **Tool command seams (`ToolContext.exec`):** a tool that runs an external
  command takes the argv seam off its context, never `child_process`.
  `ToolContext.exec` (`ToolExec`, `ToolExecResult` in `src/tools/support.ts`)
  is wired to `pi.exec` in `src/pi.ts` only when `typeof pi.exec === "function"`,
  and it parallels `ToolContext.git`; the chain's `runCommand` is the gate and
  CI gate seam, not this one. `ProviderCommandRun` in `src/loop/provider.ts`
  takes `cwd` as a positional third argument while `ToolExec` takes
  `{ cwd?: string }`, so a handler adapts one to the other at the call site
  (`src/tools/release.ts`). An absent seam is an absent dependency, not a
  crash: the caller answers its fallback text. Tests drive the tool through
  `createTools()` with a fake `ToolContext.exec` returning canned
  `{ code, stdout, stderr }` answers and a fake `ToolContext.git`, with
  `PI_CODING_AGENT_DIR` pointed at an empty temp directory so the machine's
  own global settings never answer. See `tests/provider-landing.test.ts`; the
  agent-dir isolation also appears in `tests/branch-gate.test.ts`.
- **An external CLI with a blocking daemon: one injected deps bundle and one
  in-memory fake.** The crit integration (`src/crit/`) reads the host only
  through the `CritDeps` bundle (`run`, `spawn`, `which`, `fs`, `platform`,
  `arch`, `env`, `homeDir`, `fetchText`, `fetchBytes`, `confirm`,
  `sendMessage`, `live`). `nodeCritDeps(CritHostSeams)` in `src/crit/deps.ts`
  is the production bundle and the only place real node modules and the
  network are touched, and the tool layer hands it the same `confirm` and
  `sendMessage`/`live` seams the gates and `warn` use. `tests/lib/crit-fakes.ts`
  builds a whole fake crit: it answers `--version`, `status --json`,
  `comments --json` and `comment`, keeps the review state on an in-memory
  disk, holds a round process open until the test calls `finishRound` or
  `crash`, and records calls, confirmations, fetches, writes and messages, so
  no test touches a real binary, the network, the user's home directory or
  `PATH`. Four things to keep when extending it: the resolver always runs an
  absolute binary path and the fake answers `crit` on `PATH` only when an
  option asks, so assert calls by path; the fake's `cleanupOnApprove` option
  reproduces crit's default `cleanup_on_approve`, which deletes the review
  file once the daemon stops, so a round finish snapshots the review file
  when the approved line appears and `arch_review` stores the final comments
  in `review-state.json` for `collect` to read after an approved round; the
  recorded output of the real crit 0.25.1 binary lives under
  `tests/fixtures/crit/` (version, started and connected daemon stderr,
  status json, review files, comments json with and without `--all`, comment
  stdout) and `tests/crit-session.test.ts`, `tests/crit-comments.test.ts` and
  `tests/arch-review-tool.test.ts` parse those fixtures, so the fakes and
  parsers stay measured against the binary; and a surface-wide test drives
  every function and asserts no call carries a resolve flag, so a new comment
  function belongs in that sweep. Two rules the fixture set settled, applying
  to any faked external binary: the recorded output under `tests/fixtures/<tool>/`
  plus its `README.md` (which records the live acceptance run and the behaviour
  the docs did not carry) is the authority, so a live run that disagrees with
  the fake corrects the parser and re-records the fixture instead of the fake
  being adjusted to itself; and because the corpus em-dash sweep covers
  `tests/fixtures/` too, verbatim output carrying an em-dash (crit's approved
  finish prompt) is described in that `README.md` in prose rather than stored.
  See `tests/crit-resolver.test.ts`, `tests/crit-session.test.ts` and
  `tests/crit-comments.test.ts`.
- **Synthetic fact providers are labelled at assembly, and the shared fact
  modules are kept language-agnostic by a source scan.**
  `tests/lib/fact-fakes.ts` holds the Go native-adapter double that proves
  provider selection and provenance (the architecture's named test double), a
  deliberately sloppy double that omits the synthetic mark, a `"*"` fallback
  double that reports coverage for the `workspace.languages` it is asked for,
  and a workspace-reading adapter whose facts make a dirty and a clean run
  comparable byte for byte. Two assertions to carry forward: the record loop
  over `languages`, `files`, `declarations`, `imports`, `usages`, `packages`
  and `gaps` asserts `provenance.synthetic === true` even for the sloppy
  double, because `assembleFactSet` stamps synthetic from the provider record
  rather than trusting the adapter; and the `language variation stays in the
  adapters` block reads `src/arch/fact.ts`, `src/arch/workspace.ts` and
  `src/arch/providers/index.ts`, strips comments and `import`/`export ... from`
  lines, and asserts no language name or source extension appears in the
  remaining code. A docstring may name a language, executable logic may not:
  a new adapter lives in its own file, and a new shared module joins that
  scan list. See `tests/arch-fact.test.ts` and `tests/arch-providers.test.ts`.
- **A clean-HEAD workspace is tested with a fake `GitRun` and against a real
  temp git repo.** The fake-git case proves a clean checkout runs no
  `worktree` command at all; the real case builds a temp repo with the
  `runGit`, `gitRunner`, `tempDir` and `cleanupTempDirs` fixtures from
  `tests/lib/loop-fixtures.ts`, stages an edit, leaves an unstaged edit and an
  untracked file, and asserts the detached worktree holds HEAD's content,
  disappears after the callback (including on throw), leaves
  `git worktree list --porcelain` without it, and that `status --porcelain`,
  `diff --cached`, `ls-files --stage` and the dirty file bytes are unchanged.
  The isolation criterion is asserted at the entry point too: `extractFacts`
  over the dirty tree yields a JSON-identical fact set to the clean run at the
  same commit. `withCleanHead` creates its detached worktree under
  `os.tmpdir()` with an `arch-head-` prefix, so a test takes the worktree path
  off the `Workspace` its callback receives and expects it outside the
  repository. See `tests/arch-workspace.test.ts`.
- **A real mermaid parser gate needs a DOM on `globalThis` before `mermaid` is
  imported.** `mermaid` and `jsdom` are devDependencies for the diagram gate
  alone: `beforeAll` installs jsdom's `window`, `document`, `Element`, `Node`,
  `SVGElement` and `HTMLElement` on `globalThis`, redefines `navigator` through
  `Object.defineProperty` (Node's own is a read-only accessor, so a plain
  assignment throws), then imports `mermaid`, calls
  `mermaid.initialize({ startOnLoad: false })` and parses through
  `mermaid.parse`. A top-level import of `mermaid` fails because the DOM is not
  there yet. Four properties the gate keeps: it strips the fence and hands the
  init directive line to the parser, so the block is parsed as it is written; it
  parses a deliberately malformed diagram and asserts the promise rejects, so a
  stubbed parser cannot pass; it parses both the plain diagram and one carrying
  the review pills, which the test injects itself with `pill(glyph, "mermaid")`
  (a `▲` node pill and a `+` edge pill, asserting the text changed before
  parsing) because the aid layer lands later; and it puts every glyph of the
  palette inside both a node and an edge label. Add a new diagram shape, label
  form or glyph to this gate instead of inspecting the emitted text. The sibling
  suite pins the prose rules the same way: `/\p{Extended_Pictographic}|\uFE0F/u`
  finds no emoji and `\u2014` finds no em-dash in every rendered legend, diagram
  and pill, and the module source is read for the em-dash half. See
  `tests/arch-diagram-parser.test.ts` and
  `tests/arch-diagram.test.ts`.
- **The review tool is tested through an injected crit bundle, and its stored
  state is read back off disk.** `archTools({ critDeps })` takes a builder that
  receives the tool's `CritHostSeams`, so the fixture spreads `fakeCrit()`'s
  deps and overlays the seams' `confirm`, `sendMessage` and `live`: without
  that overlay the fake's own confirmation answers and a declined-discard case
  cannot run. The fixture builds a real description with `writeArchitecture`,
  writes `report.md` beside it, and puts an empty `.git` directory in the temp
  repo so `findRoot` stops there instead of walking up to the outer checkout;
  the prose-basis guard gets a fake `git` answering `ls-tree` and `show` from a
  second `writeArchitecture` tree, and a refusal asserts zero spawns and no
  `review-state.json`. Because the finished-round message is asynchronous, the
  suite waits for `review-state.json` to read `status: "finished"` rather than
  sleeping, and captures `sendMessage` under `hasUI: true` to assert the
  `task-workflow.crit-round` custom type and `triggerTurn: true`. Four things
  to keep when extending it: seeding asserts exact `start_line`/`end_line`
  pairs, one per assumption on its landing line and one on its numbered report
  line, so a shift in the report fixture changes those numbers; resume is
  proved with a second `fakeCrit` built over the stored `reviewFile` and review
  state, asserting one spawn with `["--no-open", "--session", id]`, no
  `--range` and the same total comment count, which is what exercises the
  de-duplication of assumption threads; the reply parameter's item properties
  must contain neither `resolve` nor `resolved` and a reply carrying
  `resolve: true` must be refused with no `--reply-to` run; and `fresh: true`
  with no stored session asks no confirmation. One layout fact the fixture
  relies on: crit's data directory sits at `<architecture dir>/.crit`, which
  `readArchitecture` skips as a dot-prefixed entry but `writeArchitecture`'s
  prune walk (`listMarkdown`) does not, so write the reviewed markdown before
  anything that might add markdown under `.crit`. See
  `tests/arch-review-tool.test.ts`.
- **The Tree-sitter fallback is tested against fixture trees handed in as the
  workspace root, and its pinned artifacts are measured from disk.**
  `tests/fixtures/arch-treesitter/{typescript,go,python}` are passed straight
  to the adapter's `extract` as the `Workspace` root with no temp copy, so the
  fixture files are the assertions' source of truth: expected line numbers and
  declaration ranges are derived from the fixture text (`lineOf`, `braceSpan`)
  instead of hardcoded, and editing a fixture file moves the expectation with
  it. Facts go through `assembleFactSet(commit, [{ providers: [], part }])`, so
  provider selection is exercised separately through `extractFacts`, and inline
  temp workspaces are used only for the aggregation and sampling cases. Three
  invariants to keep when extending it: the name-matching refusal block plus
  the sweep asserting every resolved usage points inside its own file; the
  pinned-manifest test, which checks each shipped WASM against its byte size
  and SHA-256 in `TREE_SITTER_GRAMMARS`, the MIT licence file, the release URL
  shape, the exact `web-tree-sitter` version in `package.json` and `files`
  containing `src`, and scans `node_modules/web-tree-sitter` for `.node`,
  `.gyp` and `preinstall`/`install`/`postinstall`/`prepare` scripts; and the
  footprint ceiling, which asserts the exact grammar bytes and reads the
  installed runtime's bytes off `node_modules`, the one assertion here that
  depends on an installed dependency rather than a fixture, so a grammar or
  runtime bump must update the ceilings. Repo-wide, `tests/fixtures/` is
  ignored by Prettier and excluded in `tsconfig.test.json` (whole root, not
  just this set, because the fixtures include deliberately unparseable files),
  and `*.wasm` is declared `binary` in `.gitattributes`. See
  `tests/arch-treesitter.test.ts`.
- **The native TypeScript adapter is tested against a known-answer fixture set
  and its own pinned runtime measured off the installed dependency tree.**
  `tests/fixtures/arch-typescript/` is handed straight to the adapter's
  `extract` as the workspace root, expected line numbers and declaration spans
  are derived from the fixture text (`lineOf`, `braceSpan`) rather than
  hardcoded, and facts go through `assembleFactSet`, with inline temp
  workspaces (`mkdtempSync` with an `arch-ts-semantic-` prefix) holding only
  the cases a fixed tree cannot isolate (a parse failure, usage sampling, an
  external package under `node_modules`, provider selection through
  `extractFacts` with a fake `GitRun`). Three things to keep when extending
  it: the runtime pin test reads `package.json` (the `typescript5` dependency
  is an `npm:typescript@5.x.y` alias and `devDependencies.typescript` is not
  major 5) and `node_modules/typescript5/package.json`, asserting the
  adapter's version equals the installed one, so a `typescript5` bump moves
  the pin with it; the repository run asserts over `src/` with zero unresolved
  imports and loops every record array asserting producer, tier `E1` and
  version, and it stays green on a typo'd or uninstalled dependency because a
  bare specifier that resolves nowhere is currently classified `external`
  rather than `unresolved`; and the fixture set needs its `tests/fixtures/`
  Prettier ignore and `tsconfig.test.json` exclusion (`same-orphan.ts` calls an
  undefined `shared()`, `barrel.ts` imports `./mid` without an extension under
  `NodeNext`), so the fixtures must stay untypechecked. See
  `tests/arch-typescript.test.ts`.
- **The fit suite drives the real pipeline over throwaway git repos and over
  this checkout.** `tests/arch-fit.test.ts` builds each fixture repo with a
  local `makeRepo` (write the files, `git init`, `git add -A`, commit) and
  drives `fitArchitecture({ repoRoot, destination, git, adapters })` directly,
  with `gitRunner` and `runGit` from `tests/lib/loop-fixtures.ts`; the
  tool-level cases run through `createTools().arch_fit.execute` with a
  `ToolContext` carrying the same git runner. The destination is a temp
  directory (usually `<scratch>/architecture`), never inside the fixture repo,
  so the `dirname(destination)/report.md` sibling is unique per test. Four
  things to keep when extending it: the test that fits `process.cwd()` runs the
  whole facts pipeline over this checkout and asserts the units `src/core`,
  `src/arch` and `src/arch/providers` exist, so it carries a 60 s timeout and
  breaks if those directories move; the dirty-tree case runs the fit twice,
  once clean and once with a modified tracked file, a staged edit and an
  untracked file, compares every written markdown file and the report byte for
  byte, and asserts `status --porcelain`, `diff --cached`, the tree bytes and
  `git worktree list` are unchanged; the `adapters: { natives, fallback }`
  seam is the only way to inject a fact producer, and the partial-analysis
  case uses it with a fake TypeScript adapter returning one complete and one
  `parse-error` file so coverage is deterministic; and the assumption
  assertions read the report's `## Assumptions` numbered list, extract the
  landing recorded as `file.md:line`, scan every written markdown file for
  `data-arch-note="assumption N"`, check the line matches, and then drive
  `arch_review`'s `request_review` with `fakeCrit` to assert `seededComments`
  is twice the assumption count. `fitArchitecture` rescans the written files
  for that note marker itself and throws when a note is missing, so the marker
  string is a runtime contract, not only a review convention. The suite's
  mermaid gate installs jsdom globals inside the test and only then awaits
  `import("mermaid")`, the same shape as the diagram parser suite. See
  `tests/arch-fit.test.ts`.
- **The update suite carries an architecture forward over a two-commit
  fixture repo and pins its own tool surface.** `tests/arch-update.test.ts`
  builds the base with a local `makeRepo` (write the files, `git init`, commit),
  seeds a hand-written source architecture with `writeArchitecture` and commits
  it, then commits code changes as `HEAD` and drives
  `updateArchitecture({ repoRoot, sourceDir, git })` directly; the tool-level
  cases run through `createTools().arch_update.execute` with a `ToolContext`
  carrying `gitRunner(repo)` and `getActiveTools: () => [...ALWAYS_DECLARED,
  "arch_update", CLOSER]`, and the review-seeding case drives `arch_review`'s
  `request_review` with `fakeCrit` over the candidate and its
  `dirname(source_dir)/report.md`. Four things to keep when extending it: the
  fixture's source `prose_basis` values are placeholders (`core-source-basis`)
  that never match a recomputed fingerprint, because the update carries the
  stored basis verbatim and opens a recheck on a base-to-head fingerprint
  change rather than on a stored-basis mismatch; "the source is untouched" is
  asserted against `git show HEAD:docs/architecture/index.md` plus a directory
  snapshot copied into a second temp dir and passed to
  `validateArchitecture(dir, { sourceDir })`, which is also the moved-basis
  check; the review-aid assertions parse every marked diagram through jsdom
  globals and a dynamic `import("mermaid")` and prove the round trip by
  running `renderReviewAids(plain, spec)` then `stripReviewAids` over every
  file and asserting the result equals the plain description byte for byte, so
  a new aid mark needs a strip rule and a round-trip case; and a new
  architecture tool moves the exact surface pins in four other suites besides
  this one, `tests/skills.test.ts` (`createTools()` length, 48 today),
  `tests/gate-factory.test.ts` (`FULL_TOOL_SURFACE`),
  `tests/opener-gate.test.ts` (the registry-to-toolset map) and
  `tests/plugin.test.ts` (registered names). One structural note for the next
  architecture ticket: the observation seam both fit and update read lives in
  `src/arch/observe.ts` (`deriveUnits`, `observeUnits`, `proseBasisFor`,
  `buildProviderRecords`, `coverageSummary`), `src/arch/fit.ts` re-exports
  `deriveUnits`, `FitCoverageSummary` and `FitProviderRecord` for the landed
  fit contract, a base-commit extraction goes through `withCleanCommit` in
  `src/arch/workspace.ts` and the optional `ExtractFactsOptions.commit`, and
  the review-aid render and strip layer (`renderReviewAids`, `stripReviewAids`,
  `stripReviewAidsInDir`) lives in `src/arch/aids.ts` and promotion reuses it
  rather than writing a second strip pass. See `tests/arch-update.test.ts`.
- **The promotion suite drives the real promotion over a two-commit fixture
  repo and pins the gate, the history and the commit.**
  `tests/arch-promote.test.ts` builds each fixture with a local `makeRepo`, a
  source description committed at the base commit, a second code commit, and a
  candidate written with `writeArchitecture` at `HEAD` carrying `base_commit`;
  the `scenario` helper returns that repo and both commits, and the candidate
  is marked with `renderReviewAids` plus a hand-written `review-state.json`
  where a gate case needs one. Four things to keep when extending it: the
  byte-for-byte criterion is asserted three ways, `stripReviewAids` over every
  marked file equals the plain files, the promoted files contain no `<mark>`, no
  `data-arch-note` and no tier badge, and the model's own `pill("?", "mermaid")`
  and `pill("≠", "mermaid")` are still in the promoted diagram, so a new aid mark
  needs its strip rule and its round-trip case; the recomputed `prose_basis` is
  checked against `proseBasisFor` over `observeUnits` from an `extractFacts`
  call at the described commit, read back off each unit's front matter, and
  then proved to be the value a following `updateArchitecture` copies verbatim
  with `validateArchitecture(dir, { sourceDir: snapshot })` reporting no
  `prose-basis-moved`; the confirmation is counted with a dialog that counts
  its calls, and the declining case asserts the description files and `HEAD`
  are unchanged while the confirming case asserts a new commit whose
  `HEAD:docs/architecture/index.md` equals the file on disk, because the
  commit is scoped to the description directory with `:(exclude)<dir>/.crit`;
  and the corrected-versus-resolved thread case drives the real
  `arch_review` `request_review` and `collect` with `fakeCrit` over the
  candidate, waits on `review-state.json` reading `status: "finished"`, edits
  the unit file from the collected reply the way the run does, then calls
  `arch_promote`, because promotion never persists reply text itself. The
  suite also pins the `architecture` registry row's toolset containing
  `arch_promote`, and a new architecture tool moves the same four surface pins
  listed in the update bullet, which read 48 tools after this one. See
  `tests/arch-promote.test.ts`.
- **The external-rule check reads a unit's generated Observed line, and one
  seam owns both the refusal and the line.** `checkExternalRules` in
  `src/arch/observe.ts` compares a unit's observed external packages with its
  authored `allow` and `forbid` lists and its exceptions and returns
  `{ observed, rulesAuthored, violations, permitted }`; `validateArchitecture`
  turns `violations` into the `external-rule-violation` refusal and
  `externalRulesLineFor` renders the same check into the unit's generated
  `external rules` line, so the refusal and the line cannot disagree. Four
  things to keep when extending it: the packages are read back out of the
  generated Observed section with `observedExternalPackages`, not from provider
  facts, so any change to the `external packages: name (count)` line, and any
  second Observed writer beyond `observedLinesFor` (whose optional fifth
  parameter is `external: { rules, exceptions }`, passed explicitly by the fit
  and by both update branches), must keep that grammar or the check silently
  exempts the unit; a unit whose Observed section carries no such line is
  exempt, which is every subdivided unit and any hand-edited leaf; `allow` and
  `forbid` entries match package names exactly with no glob or prefix semantics,
  an empty allow list restricts nothing, and a forbid entry beats the allow
  list; and an allow-list violation has no exception route of its own yet,
  because `checkExternalRules` accepts any non-blank exception `rule` for one
  while the unchanged `exception-without-rule` rule still requires that rule to
  appear in the unit's `forbid` list, so a unit with an allow list and no forbid
  list cannot permit an allow-list violation and no test exercises that path. In
  the suites, `tests/arch-validate.test.ts` writes the Observed line by hand,
  while the update fixture drives a real external package through the facts
  pipeline by adding a `node:fs` import over a base that imports `yaml`. A fit
  and an update of a new unit both leave `external_rules` empty, so a
  description fitted before this check existed keeps the fixed line
  `external rules: all observed packages allowed` until its next update rewrites
  it to `no rules authored` and marks it as a changed Observed line in the
  review aids. See `tests/arch-validate.test.ts` and `tests/arch-update.test.ts`.
- **A landing that writes files before an external call: the written file is
  the rerun's key.** `tw_land_effort` prepares the pull-request title and body
  through `preparePullRequestBody` in `src/loop/provider.ts` before it calls
  `gh`, and that function never throws: it answers `source` `"reused"`,
  `"written"` or `"fallback"`, with `bodyFile: null` on the fallback, so the
  handler needs no `try`. Reuse keys on `pr-body.md` existing alone, with
  `pr-title.txt` beside it optional (a missing or empty title file falls back to
  the effort title while the body is still reused); the write order is title
  first, body last with the title removed if the body write throws, so the body
  file's presence stays the sign that both were written, and a fourth file must
  keep that order. The body file carries the body alone (`renderPullRequestBody`
  is the trimmed body plus a trailing newline) because `gh pr create` gets
  `--title` and `--body-file` separately: a title heading inside `pr-body.md`
  posts twice, so assert the written body file starts with the body, not a
  heading. `bodyFile` wins over
  the inline `body` in `ghPullRequestArgs`, so assert `--body` is absent
  whenever `--body-file` is present. The handler dispatches the writer only when
  the landing will open a pull request (`handoff`, a named effort branch, a push
  command, a `github.com` origin, an authenticated `gh`), so `local` mode, an
  unrecognised host and a missing `gh` dispatch nothing and write no file; that
  predicate costs a second `gh` probe, because `landEffort` probes again. The
  handler passes no `settingsDeps`, so the writer's per-role model resolves
  against the repo's own settings paths: a test that sets `taskWorkflow.models`
  for `loop-pr-writer` writes it into the scratch repo's `.pi/settings.json`.
  The writer's request points at `pr-diff.patch` under the effort's `.work/`
  instead of carrying the diff inline, because a task-layer pointer is one line.
  Tests drive the registered tool through `createTools()` with the stub event bus
  (it records requests and answers on `DELEGATION_RESPONSE_EVENT`), a fake git
  seam that records its argument lists, the fake `gh` exec, and
  `resetDelegationNodeIds()` so the node id is `pr-body`, over a scratch repo
  holding the archived effort, the origin remote and a written changeset entry.
  See `tests/pr-body-writer.test.ts`.
- **Map-valued settings tests inject both settings paths, not the
  environment:** `readSettingsMap` and every settings reader take
  `globalSettingsPath` and `projectSettingsPath` on `ReadGateConfigDeps`, so a
  test writes two settings files into temp dirs and passes their paths instead
  of pointing `PI_CODING_AGENT_DIR` at an empty dir. The same `deps` object
  then drives the sibling readers (`readGitSettings`, `readLoopSettings`) over
  that fixture, which is how an opt-in claim ("a repository that sets neither
  key behaves as today") is proven: the siblings come back with empty
  diagnostics, not only the new reader with an empty map. Write a fixture that
  depends on file key order as raw JSON text, because `JSON.stringify` of an
  object literal already puts integer-like keys (`"10"`) first, so a fixture
  built from a literal cannot demonstrate `JSON.parse` reordering anything. See
  `tests/settings-map.test.ts`.
- **Optional request fields are omitted, not nulled:** an optional field on
  `DelegateRequest` or `DispatchableRequest` is spread onto the
  `prompt-template:subagent:request` payload only when it is not `undefined`,
  so an absent value leaves no key on the wire. Pin both directions in the
  same harness (stub the response on `DELEGATION_RESPONSE_EVENT`, read the
  captured request off `bus.emitted`): assert the value when set, and
  `"model" in request` is `false` when not, so a later `model: null` or
  `model: undefined` key fails loudly. See `tests/loop-delegation.test.ts`.
- **The per-role model map is keyed by the agent preset name and applied in
  `dispatchStep`:** `taskWorkflow.models` resolves through `roleModelFor(cwd,
  role, deps)` in `src/loop/delegation.ts`, and `dispatchStep` applies it as
  `composed.model ?? roleModelFor(deps.cwd, composed.agent, deps.settingsDeps
  ?? {})`, so any role dispatching through `dispatchStep` gets the map with no
  per-caller wiring and a new loop role needs only its preset name. Two things
  a later ticket must know. An explicit `model` on the composed request wins
  over the map entry (no composer in `src/loop/steps.ts` sets one today), which
  is the opposite of the operator-facing rule that a map entry beats
  `subagents.agentOverrides.<name>.model`, so a composer that starts setting
  `model` silently defeats that role's `taskWorkflow.models` entry. And
  `roleModelFor` drops the `readSettingsMap` diagnostics, so a malformed
  `models` block or a non-string entry dispatches as today with nothing shown
  to the operator (`taskWorkflow.commands` surfaces its diagnostics; this key
  does not). The "no default model ids ship" claim is pinned twice: over an
  empty map each of the sixteen loop role names sends no `model` key at all, and
  a corpus assertion walks every `agents/*.md` preset and asserts no `model:`
  frontmatter line, so a new preset that carries one fails it. See
  `tests/loop-delegation.test.ts`, and `tests/loop-closeout.test.ts` for the
  end-to-end shape through the drive (the chain's tdd dispatch plus the
  level-close reconcile).
- **Every loop dep type that reaches a dispatch or a settings read carries
  `settingsDeps?`:** `DriveDeps`, `DelegateDeps`, `TicketChainDeps`,
  `CloseoutDeps`, `LevelReconcileDeps`, `EffortPassDeps` and `ReviewLoopDeps`
  all take `settingsDeps?: ReadGateConfigDeps`, and the drive threads it into
  every call (`LoopCommandDeps` inherits it from `DriveDeps`). A dispatch site
  whose dep type lacks the field reads the machine's real
  `~/.pi/agent/settings.json`, so a test cannot set a model for it and an
  "unconfigured role sends no `model` key" assertion proves nothing about the
  fixture. Add the optional field to a new dispatch-bearing dep type rather
  than reading settings inside it, and keep `tests/loop-delegation.test.ts`'s
  `depsOf` helper pointed at nonexistent settings paths so no unrelated
  delegation test reads the real settings.
- **A chain fixture declares a command config and a passing gate runner.**
  The ticket chain runs the command gate between tdd and verify, so a fixture
  with no runnable `taskWorkflow.commands` entry stops the loop at the gate,
  and a chain run with no `runCommand` seam fails at the gate. A loop fixture
  therefore passes `commands` to `makeLoopRepo` (the four conventional names
  `null`-silenced plus at least one runnable entry) and supplies a passing
  `CommandRun` stub; `tests/loop-chain.test.ts` wraps `runTicketChain` and
  `createLoopCommandHandler` with both defaults, so a new chain test uses the
  wrappers rather than the raw functions, and the existing chain-driven
  fixtures (`loop-drive`, `loop-effort-pass`, `loop-handback`,
  `loop-review-loop`) carry the same pair. The one runner seam is
  `CommandRun = (command, timeoutMs) => Promise<{ code, output, durationMs,
  outputFile? }>` in `src/loop/command-gate.ts`, re-exported from
  `src/loop/closeout.ts` so the close-out's import path keeps working: the
  second argument is a timeout in milliseconds (a config entry's `timeout` is
  in seconds), the gate and the close-out CI gate both run through it, and
  `DriveDeps.run` is a timeout-arg runner of the same shape, not a cwd-arg
  one. A long output (over 1200 characters) is written by the gate to
  `gateOutputFilePath(effort, ticket, name)` under the OS temp directory and
  only its head (12 lines, 800 characters) rides the brief, so a test
  asserting the written file compares against that helper and cleans it up
  with `rmSync`. See `tests/command-gate.test.ts`.
- **The gate record rides the task layer only.** `gateBrief(record, warnings?)`
  is the one rendering: the chain puts it on `StepPointers.gate` for the repair,
  verify, deviation and land briefs after the command gate passes, and the drive
  renders the last ticket chain's `ChainResult.gate` once through its private
  `effortGateBrief` and hands it to the advisory and effort reviewers through
  the `gate` field of `EffortPassInput` and `ReviewLoopInput`. Two things a
  later ticket keeps. Every post-gate reviewer composer allowlists `gate` in
  its task layer (`composeTask` drops a pointer its allowlist omits, with no
  error), so a new post-gate composer lists `gate` and
  `tests/loop-steps.test.ts`'s `ALL_POINTERS` table and per-step expectations
  move with it. The effort reviewers see that one ticket's record and not a
  roll-up across the effort, and `effortGateBrief` unions `gate_warnings` and
  `gate_diagnostics` to match the chain's `gateWarningsList()`, so a third gate
  diagnostic list is added in both places. `gate` must stay out of
  `EFFORT_STABLE_POINTERS` and out of the effort and phase-and-role layers:
  `tests/prompt-layers.test.ts` asserts a gate marker never leaks above the
  task block, and `tests/command-gate.test.ts` asserts the post-gate briefs
  carry the gate line, each command's detail, and a short output inline or a
  long output's first lines plus its written file path.
- **A finished dispatch appends a journal line, so loop fixtures carry
  `.work/`.** `dispatchStep` writes one line to `<effort>/.work/journal.jsonl`
  (resolved through `findRoot(deps.cwd)`) for every settled dispatch whose
  composed request names an `effort`, failures and timeouts included (zero
  tokens, `cost: 0`, `priced: false`), and swallows any write failure so the
  journal never breaks the dispatch it records. `makeLoopRepo` therefore writes
  a `.gitignore` holding `.work/` into every fixture repo, mirroring this
  repository's own rule, and a test that compares a `docs/tasks/<effort>`
  listing or the workspace snapshot has to filter `.work/` paths out
  (`tests/loop-chain.test.ts` does both, and the filtered snapshot is the looser
  assertion of the two). `effort`, `level` and `rung` reach the row through
  `StepRequest` and `DispatchableRequest`; `drive.ts` computes the level from
  `ticketLevels(facts)` with the same `findIndex` shape `closedLevelOf` uses, so
  do not recompute a level from `blocked_by`. Three names the later tickets read
  rather than reinvent: `spendTotals(effort, root?)` answers
  `{ effortCost, ticketCost, currentTicket }` from module state seeded from the
  journal on first read and updated by every dispatch append (no timer, no
  redraw), so a test calls `resetSpendTotals()` in `beforeEach` beside
  `resetDelegationNodeIds()`; `unfinishedTicket` and `startingRung` read the
  last `rung` row and accept `event: "start" | "end"` (or `phase`, or a
  `terminal: true` fallback), so the ladder's rung rows carry `event` and a
  `ticket` slug, because both functions filter on it. The row's `provider` and
  `model` are split from the dispatch response's `model` at the first `/`
  because the peer's response carries no provider field, so a stub answering a
  bare model id records `provider: null` and skips the price lookup. The
  price-fallback tests pass `modelsStorePath` on the deps: a test that omits it
  reads the operator's real `~/.pi/agent/models-store.json`
  (`PI_CODING_AGENT_DIR` overrides the directory). Assert the three cost paths
  (provider-reported, store price, unpriced at zero) and that a truncated final
  line leaves the earlier rows readable while a later append starts its own
  line. See `tests/loop-journal.test.ts`.
- **The live line's spend segment reads the journal's in-memory totals, and
  segment order is positional.** `spendSegment(totals: SpendTotals)` in
  `src/core/status-line.ts` (re-exported from `src/live-line.ts`) renders
  `$<effort> effort · $<ticket> ticket`, two decimals with four then six below
  a cent, and answers `null` only when the effort total is zero and no ticket
  is named, so a journal holding only zero-cost dispatch rows still draws
  `$0.00 effort · $0.00 ticket`. `refreshLiveLine` reads the segment from
  `spendTotals(state.effort, root)` when `LiveSegmentSources.spend` is not
  supplied, so a live-line test that seeds a journal through `appendJournalRow`
  draws a segment without naming a source, and `resetSpendTotals()` in
  `beforeEach` keeps one test's append out of the next (the extension also
  calls it at `session_start` beside `resetStatusDiagnosticMemory()`).
  `LiveSegment.priority` (`SPEND_SEGMENT_PRIORITY = 15`) is documentation, not
  a mechanism: `composeLiveLine` takes pre-rendered strings and pushes `spend`
  after the derived facts and before `children` and `note`, so a segment that
  must sort against another is a change to `composeLiveLine` rather than a new
  priority number. Prove the no-timer criterion by spying on `setTimeout`
  across the append and the refresh. See `tests/live-line-spend.test.ts`.
- **The escalation ladder climbs on a transport failure, and chain fixtures
  isolate the ladder settings.** `runTicketChain` reads
  `taskWorkflow.loop.ladder` itself through `deps.settingsDeps` (there is no
  ladder field on `TicketChainInput`), so a chain fixture that can climb passes
  `settingsDeps: isolatedSettings(repo)`; without it rung 2's multiplier and
  the redeploy clamp come from the operator's real `~/.pi/agent/settings.json`.
  A per-test override is written nested under `taskWorkflow.loop.ladder` in the
  fixture repo's `.pi/settings.json`, never at `taskWorkflow` top level. The
  simplest climb is a `loop-tdd-worker` stub answering a transport failure
  (`{ transport: { status: "failed", error } }`); the diagnostic stub answers
  structured `{ outcome, proposal }` (`budget_percent` is required on
  `redeploy` and clamped in code to the configured `redeployMinPercent` to
  `redeployMaxPercent` window), and the split stub answers `{ sub_tickets: [...] }`
  that `tw_split_ticket` writes in process. Assert the rung budgets off
  `bus.requests` filtered by agent and `timeoutMs` (rung 1 the size budget, rung
  2 at `rungTwoMultiplier`, a redeploy at the clamped percentage of the original
  budget) and the attempt history off
  `readJournal(effort, repo).filter((row) => row.kind === "rung")` as
  `${event}:${rung}` pairs, `start` rows carrying `budgetMs` and `end` rows
  `outcome` plus the evidence. A deviation stub must answer the full schema
  (`categories`, `spirit_divergence`, `fix_feasible`, `feasibility_reason`,
  `send_back`), and the deviation step runs for bug tickets as well as feature
  tickets. A tolerable deviation (`spirit_divergence: false`, even with
  `out_of_scope: true`) records a ledger row and lands with only
  `["start:1", "end:1"]` and dispatches no diagnostic, while a clean report
  (`spirit_divergence: false`, no named divergences, both boundary flags false)
  lands with no ledger row at all and only `ChainResult.deviation` carrying the
  judgment; an infeasible or
  unjustified spirit divergence climbs through rungs 1 and 2 to the diagnostic
  with its divergences and feasibility justification in the end row's detail;
  a feasible spirit divergence consumes the shared recovery allowance as a
  send-back and repeats implementation, gate, verification, and the deviation
  step. A verifier `refuse` feeds its findings back up to the rung's two-action
  recovery allowance and climbs with the findings in the end row's detail once
  the allowance is spent, so a refuse-all fixture climbs through rungs 1 and 2
  before the diagnostic sees the findings, while a blocked or cancelled
  verifier stops with `["start:1", "end:1"]`; a landed ticket writes
  `["start:1", "end:1"]` with `outcome: "landed"`. Climbing re-dispatches
  the same step inside one chain,
  so `delegationNodeId` suffixes the attempt (`tdd.one`, `tdd-2.one`,
  `tdd-3.one`) and `resetDelegationNodeIds()` in `beforeEach` keeps runs apart;
  `ChainResult.refs` is cleared per rung and names only the final attempt's
  node ids, so the history comes from the journal. `ladderAttempts` pairs the
  rows by rung number, so a resumed rung writing a second `start` for the same
  rung leaves the first as a `running` attempt: the diagnostic's `attempts`
  pointer filters `running` out while `report.ts`'s `escalationLines` renders
  it, and `startingRung` reads the last row. See
  `tests/escalation-ladder.test.ts`.
- **A resumed chain past the diagnostic rung authorises itself from the journal,
  not from input.** `TicketChainInput.rung` is only the starting rung a fixture
  hands the chain; what a rung 4 run may do comes from the ticket's last rung 3
  end row (`lastDiagnosticEndRow` in `src/loop/chain.ts`, which looks for
  `rung: 3` and `event: "end"` and never at rung 4's row). A fixture therefore
  seeds rungs 1 and 2 as `failed` plus a rung 3 end row through
  `appendJournalRow(effort, { kind: "rung", event, ticket, rung, ... }, repo)`
  in a scratch repo, then runs the chain. Rung 4 is authorised by that rung 3
  end row's outcome being `redeploy` (whose `nextBudgetMs` sets the budget) or
  `escalated` (the final hand-back, which is in `ADVANCING_RUNG_OUTCOMES` so
  `startingRung` puts the operator's re-run at rung 4 and the budget falls back
  to `redeployBudgetMs(100, original, ladderSettings)`, the clamped base
  budget).
  Everything else is the ladder-ended path: an unauthorised rung 4, and any rung
  above it, including the 5 that `startingRung` answers once a rung 4 has ended
  `failed`. That path returns an `escalated` stop with the hand-back menu, zero
  entries in `bus.requests` and no new journal row, which is how a failed
  redeploy ends at the operator instead of looping.
  Clearing the ticket's rung rows is the only way back to rung 1; its dispatch
  rows carry the spend record, so they stay. The operator line
  naming the journal is `JOURNAL_RESUME_NOTE` in `src/loop/report.ts`:
  `escalationLines` renders it and `stopHandOff` appends it only when the report
  text does not already carry it, so a hand-back test asserts the note is there
  once. See `tests/escalation-ladder.test.ts` and
  `tests/loop-handback-module.test.ts`.
- **A wall-clock budget is tested against a controlled `Date.now`, never real
  waiting.** `runAttempt` in `src/loop/chain.ts` charges `Date.now()` elapsed
  around every dispatch it makes, while the command gate charges the
  `durationMs` its runner reports, so a budget test can spend a whole rung
  budget with no sleeping: `vi.spyOn(Date, "now").mockImplementation(() =>
  now)` with the stub bus advancing `now` per dispatch, restored in a
  `finally`, beside a `runCommand` double whose `durationMs` charges the gate
  (a double reporting `0` charges it nothing, however long it really took).
  Since the rung budget bounds the whole attempt, each later dispatch receives
  what remains of it as its `timeoutMs` instead of the full budget, so assert
  the arithmetic off the `timeoutMs` on each request in `bus.requests` and the
  outcome off the rung 1 end row's `outcome`, `step` and `detail`: a budget
  spent before a step starts climbs there with no dispatch of that step and a
  detail naming the `wall-clock budget`. A verifier refusal and a feasible
  deviation send-back both consume the rung's shared recovery allowance before
  climbing, and an infeasible or unjustified deviation climbs, so a budget test
  keeps the verifier answering `pass` and the deviation reporter answering a
  clean report (`spirit_divergence: false`). See
  `tests/escalation-ladder.test.ts`.
- **One recovery allowance per rung attempt is the only retry pool, and a
  verifier refusal feeds back through it.** `src/loop/recovery.ts` exports
  `RECOVERY_CAP` (2), `RecoveryAction`, `RecoveryAllowance` and
  `createRecoveryAllowance(cap = RECOVERY_CAP)`. `runAttempt` in
  `src/loop/chain.ts` creates one allowance inside the attempt, so a climb
  drops it and the next rung starts a fresh one, and the allowance is an
  in-memory object bounded by the attempt's remaining wall-clock budget, never
  a journal row kind or a timer. Two things about the object: `take(action)`
  ignores the action label (one pool is shared by design, with no per-action
  bookkeeping), and the cap is normalised (`Number.isFinite` else
  `RECOVERY_CAP`, then `Math.max(0, Math.trunc(cap))`), so a new automated
  recovery action consumes the existing object with `allowance.take(...)`
  rather than creating a second allowance or counter. On the verify path the
  chain checks the remaining budget before the allowance, so a refusal with no
  budget left climbs without consuming a unit; both climbs carry the findings
  in the rung end row's `detail` as `verification refused: <findings> (<why>)`
  with `<why>` naming the spent allowance or budget. The climbs that call
  `withVerifierFindings` suffix their detail with `; verifier findings:
  <findings>` so the diagnostic rung still sees them: the command-gate climbs,
  the verify climb for a wall-clock budget spent before the verify step runs,
  and every climb the repair gateway raises, while a tdd, branch, refresh,
  deviation, or land climb later in the same attempt carries only its own
  detail.
  The findings reach the next implementation dispatch through the volatile
  `findings` pointer: `tddRequest` allowlists it, it never joins
  `EFFORT_STABLE_POINTERS`, and `tests/loop-steps.test.ts`'s `ALL_POINTERS`
  table plus the tdd case's `findings:` line move with it. The pointer carries
  only a refusal no green verification has answered yet: a `pass` clears it, so
  a deviation send-back that re-enters the implementation cycle never hands the
  worker a stale refusal (a refusal after a landing-conflict repair never
  re-enters the cycle at all; it goes to the repairer), while the attempt-scoped
  record behind the suffix keeps the last refusal's findings for the rest of the
  attempt. Three consequences
  for a chain fixture. The implementation, gate and verification sequence now
  repeats up to cap plus one times per rung attempt, so a tdd stub that writes
  a file and commits it guards the write on the file not existing (an
  unguarded second commit fails with nothing to commit) and a gate-call count
  is per feedback cycle. A
  verifier stub that answers `refuse` unconditionally no longer stops the
  chain: it climbs after two feedbacks, so a fixture expecting a stop answers
  `pass` or answers `loop-diagnostic`. A blocked or cancelled verifier dispatch
  is still a refused stop carrying the dispatch detail as `reason`, the
  missing-verdict retry is still one retry, and `ChainResult.findings` is no
  longer populated on the verify path. A deviation judgment consumes the same
  allowance with `allowance.take("deviation-send-back")` and appends its
  guidance to the implementation worker's context, and the chain writes a
  `deviation` journal row through `appendDeviationRow` in
  `src/loop/deviations.ts` for each `recorded` judgment naming a divergence and
  each `sent-back` or `escalated` judgment (`cleanDeviationJudgment` decides
  what is clean). Spend
  totals and the unfinished-ticket and starting-rung selectors ignore those
  rows. See `tests/loop-recovery.test.ts`, `tests/loop-deviations.test.ts`,
  `tests/escalation-ladder.test.ts`, `tests/loop-chain.test.ts`, and
  `tests/loop-handback.test.ts`.
- **Ticket landing is a squash commit, and the stale-branch refresh never
  fetches.** `LoopGit` in `src/loop/git.ts` owns `rebaseOnto(base)` (answering
  `up-to-date`, `rebased`, or `conflict` with paths), `rebaseContinue()`
  (answering `completed` or `conflict` with paths), `rebaseAbort()`,
  `conflictPaths()`, `mergeAbort()`, and `stagedPaths()` (`git diff --cached
  --name-only HEAD`, deduplicated and sorted, so a commit's carried path set
  can be recorded accurately, pinned in `tests/loop-git.test.ts`'s `LoopGit`
  surface list); the land worker owns
  the squash landing and the branch deletion in its own child, and the chain
  only aborts a conflicted landing merge. `runAttempt` checks the ticket branch
  out at the top of every implementation cycle (recovering from a failed landing
  or a landing conflict repair that left the effort branch checked out, so a
  refusal that re-enters the cycle dispatches the worker on the ticket branch)
  and refreshes it before verification and before landing
  by checking it out and calling `rebaseOnto` against the local effort branch
  only when `merge-base --is-ancestor` says it is stale; no `fetch` or `pull`
  ever runs, and a chain test asserts that off the recorded git runner. A clean
  stale rebase (`rebased`) re-runs the command gate before verification and
  before landing, while a current branch does not re-gate; the stale-branch
  chain test counts the gate runs and records two at verification. The
  chain's own `tw_state_set task` call leaves `docs/tasks/state.yaml` modified
  through the chain, so `rebaseOnto` runs `git rebase --autostash <base>`:
  a plain rebase refuses with unstaged changes, and `rebase --abort` reapplies
  the autostash, so a conflict test sees the state pointer still modified and
  no other leftover. `LAND_FIELDS_SCHEMA` requires `conflict_paths` beside
  `merged` and `branch_deleted`, so every land stub answers all three
  (`{ merged: true, branch_deleted: true, conflict_paths: [] }` on success);
  a conflicted squash merge is reported in an ok envelope with
  `conflict_paths` populated. A refresh or landing conflict dispatches the
  repairer with `conflict_paths` and the failure detail, commits the accepted
  paths, continues the rebase when needed, re-runs the command gate and
  verification when source changed, and retries landing within the allowance.
  A landing retry that finds the ticket diff already applied treats it as
  merged and deletes the ticket branch only on success. An unrepairable or
  exhausted conflict repair aborts the rebase with `rebase --abort` (the
  autostash reapplies `docs/tasks/state.yaml`) or the merge with
  `merge --abort` (falling back to `reset --merge` because a squash conflict
  carries no `MERGE_HEAD`) and climbs with the repairer's failure detail.
  A rebase that conflicts on more than one commit is repaired round by round:
  after each repaired round the chain commits the accepted paths and calls
  `rebaseContinue` again, so `rebaseContinue` answers `{ status: "completed" }`
  when the rebase finishes and `{ status: "conflict"; paths }` with the
  unmerged paths read from `conflictPaths()` when a later commit conflicts
  too, rejecting with the git error for any other failure (the fake-runner
  test in `tests/loop-git.test.ts` asserts `{ status: "completed" }` where the
  old `void` signature returned nothing). To build a multi-commit conflict
  fixture, branch the ticket from the effort branch, commit the same file
  twice on it, then commit a concurrent change to that file on the effort
  branch and check the ticket branch back out: the refresh sees two
  conflicting commits, so the chain dispatches `loop-repairer` once per
  commit, records one `refresh` repair row per round, runs
  `git -c core.editor=true rebase --continue` twice, re-runs the gate once
  after the changed source before the one verify dispatch, and lands with no
  `rebase --abort`. Each round takes one unit of the shared per-rung
  `RecoveryAllowance`, so a three-commit conflict fixture exhausts the rung's
  two repairs: the first rung's end row reads `refresh repair unavailable: the
  rung's recovery allowance was spent` at step `repair`, the second rung
  spends its own two, and the fixture ends escalated with four repair rows
  and the aborted rebase leaving `docs/tasks/state.yaml` modified.
  A fixture performing the squash landing uses `git merge --squash` plus
  `git commit -q -m "ticket(<slug>): <title>"` and `git branch -D` (the
  ancestry check never sees a squashed branch as merged), and asserts one
  parent on the commit and no `wip:` subject on the effort branch. Note that
  the shared land procedure now describes squash landing for both `land-worker`
  and `loop-land-worker`; run `npm run agents:sync` after editing it.
  The `LoopGit` runner seam takes argv only and the production runner in
  `src/pi.ts` passes no environment, so a git setting must go through argv as
  `-c key=value` rather than an environment variable: `rebaseContinue()` runs
  `git -c core.editor=true rebase --continue`, because a repairer can stage a
  conflict resolution with no committed change, leaving the continue to create
  the rebased commit itself, and no editor configured on the machine may block
  it. The fake-runner test pins that argv, and a scratch-repo test in
  `tests/loop-git.test.ts` unsets `GIT_EDITOR`, `EDITOR`, and `VISUAL`, points
  `GIT_CONFIG_GLOBAL` at a missing file, and drives the continue through
  `spawnSync` with a timeout so an editor hang fails instead of stalling the
  suite. See `tests/loop-git.test.ts` and `tests/loop-chain.test.ts`.
- **Every bounded mechanical repair is one repair journal row, and the gate
  failure goes through it.** `src/loop/repair.ts` exports `RepairTrigger`
  (`gate`, `refresh`, `landing`, `ci`), `RepairOutcome`
  (`repaired`, `unrepairable`, `contract-change`), `RepairResult`,
  `repairRow`, `appendRepairRow`, `repairRows`, and `repairSummaryLines`;
  `src/loop/journal.ts` gains `"repair"` in `JOURNAL_KINDS` and `RepairRow` in
  `JournalRow`, and `repairRow`/`appendRepairRow` write through the one
  appender with failure swallowing like the rung and deviation writers. Spend
  totals and the unfinished-ticket and starting-rung selectors ignore repair
  rows. `REPAIR_FIELDS_SCHEMA` requires `outcome`, `changed_paths`, `reason`,
  and `contract_change`, and `repairRequest` uses the `loop-repairer` agent
  with the pointer allowlist `branch`, `effort_branch`, `gate`, `context`,
  `ticket_doc`, `last_failure`, and `conflict_paths`; the agent is the
  sixteenth loop role and its file is rendered from the schema source. In
  `runAttempt`, a failing command gate consumes one unit of the per-rung
  `RecoveryAllowance` (after the remaining wall-clock budget check) and
  dispatches the repairer with the remaining budget as the timeout. The chain
  validates reported `changed_paths` against the working tree through
  `LoopGit.changedPaths()`, rejects any path under `docs/tasks/` (task-tree
  paths and another ticket's contract) or a path the working tree did not
  change, and ignores the loop's own dirty `docs/tasks/state.yaml` pointer
  rather than committing it. `changedPaths()` unions `git diff --name-only
  HEAD`, the unmerged index entries from `git diff --name-only --diff-filter=U`,
  and the untracked list, so a conflict the repairer resolved by keeping the
  current side still counts as changed: the worktree matches HEAD there, while
  the index keeps the unmerged stages until `git add` clears them. Accepted paths are committed with
  `fix(repair): repair the <trigger> failure for <ticket>` and the gate runs
  again, except that a landing conflict repair passes the gateway's
  `{ landing: true }` option so its commit carries the ticket's semantic
  `ticket(<slug>): <title>` subject and its row names every staged path the
  commit carried (see the landing bullet); a `repaired` result then reaches
  verification, an `unrepairable`
  result climbs with its reason, and a `contract-change` result records a
  `recorded` deviation row with category `spec`, no report path, and the
  proposed change as divergence, then climbs without applying it. A
  `repaired` result with an empty `changed_paths` is valid: the chain commits
  nothing and just re-runs the gate, so a stub that answers `repaired` with
  no paths is the cheap way to test the loop without a working-tree edit.
  The gateway is a closure inside `runAttempt`, not an exported helper: it
  takes `(trigger, failureDetail, { conflictPaths, landing })` and returns
  `{ kind: "repaired", changed }`, which is the seam ticket 8's refresh and
  landing triggers call. A chain fixture that fails its gate once now answers
  `loop-repairer` (the command gate tests do), and a fixture that keeps the
  gate red climbs after the rung's two repairs are spent; the chain's recovery budget and allowance are
  still shared with verifier feedback and deviation send-back. Refresh and
  landing conflicts reuse the gateway and `changedPaths()` validation, and a
  refresh conflict repair's validation also leaves the loop's dirty
  `docs/tasks/state.yaml` pointer alone. Closeout CI fix-forward writes one
  repair row with trigger `ci` (`repaired` when the second gate is green,
  `unrepairable` when it is still red, and also when the fix-forward dispatch,
  its commit, or the second gate run fails) while keeping its one-fix-forward
  bound and `ci-red` stop, and the loop report seeds and refreshes
  `report.repairs` from the ledger and renders `repairSummaryLines` before the
  budget line. During a landing conflict repair the checkout is the effort
  branch with the squash merge in progress while the pointers still name
  `branch` as the ticket branch (the base pointers set it, and the gateway adds
  no second copy), so the repairer's never-switch rule is what
  keeps it in place. That commit is the ticket's landing, not a mechanical
  repair: the land worker's `git merge --squash` has already staged the whole
  ticket diff, so the gateway call passes `{ landing: true }`, the subject is
  the semantic `ticket(<slug>): <title>` (the ticket doc's frontmatter `title`
  read through `readArtifactTitle`, falling back to the ticket slug, matching
  the subject the land worker writes) rather than `fix(repair)`, and the
  repair row's `changed_paths` is the union of the accepted paths and the
  staged paths from `stagedPaths()`, with the loop's dirty
  `docs/tasks/state.yaml` pointer filtered out, so the row names every path
  the commit carried rather than only the resolved conflict path. A chain
  fixture that conflicts on one file of a two-file ticket asserts that: one
  `landing` repair row naming both paths, and one `ticket(<slug>): <title>`
  commit on the effort branch where the old pin had `fix(repair): repair the
  landing failure for <ticket>`. The retried land finds the ticket diff already
  applied, stages nothing, and deletes the branch, the flow
  `agents/loop-land-worker.md` describes as already applied. After a repaired
  landing the chain re-checks the already-committed state through the gate and
  `runVerifyPhase({ refresh:
  false, landed: true })` instead of re-entering the implementation cycle: a
  verifier refusal there goes back to the repairer against the effort-branch
  content (trigger `landing` with no `landing` option, so the follow-up commit
  keeps the `fix(repair): repair the landing failure for <ticket>` subject and
  its row names only the accepted paths) while the shared allowance and the
  rung budget last, and climbs at step `verify` with `verification refused:
  <findings> (the rung's recovery allowance was spent)` once either is spent.
  The implementation worker is never dispatched again for a diff that already
  landed and no duplicate squash happens, so a fixture can assert one
  `loop-tdd-worker` dispatch, two `loop-land-worker` dispatches, and the agent
  order across the repaired landing. The allowance is one pool per rung and
  that follow-up repair takes a unit, so a rung that has repaired a landing
  conflict answers exactly one verifier refusal by repair and the next refusal
  climbs; a fixture wanting a different outcome answers `pass`. A refusal over
  the already-committed landing that also raises a feasible spirit divergence
  records the divergence as a `recorded` deviation row with no send-back
  decision and takes no `deviation-send-back` unit: no implementation worker
  runs again on that path, so the guidance would reach nobody, and the
  refusal's own repair unit is the only one spent. `runVerifyPhase` hands a
  stated refusal back as `refused` (carrying whether a send-back already spent
  its unit) rather than as a separate feedback outcome, so the landed recheck
  has no unreachable feedback arm and the non-landed callers run the one
  feedback rule. An abort
  path, whether `rebase --abort` or `merge --abort`, leaves the loop's dirty
  `docs/tasks/state.yaml` pointer modified, and the exhausting conflict tests
  assert that it survives the abort. See `tests/loop-repair.test.ts`,
  `tests/command-gate.test.ts`,
  `tests/loop-steps.test.ts`, `tests/loop-agents.test.ts`,
  `tests/loop-closeout.test.ts`, `tests/loop-report.test.ts`, and
  `tests/loop-drive.test.ts`.
- **The deviation ledger is one journal row kind with one category vocabulary.**
  `src/loop/deviations.ts` owns the four category names as the `readonly`
  `DEVIATION_CATEGORIES` tuple, and `DEVIATION_FIELDS_SCHEMA`'s `categories`
  enum in `src/loop/steps.ts` spreads that tuple, so a new category is one
  tuple entry and no second list. `DeviationRow.categories` types against
  `DeviationCategory` through a type-only import from `deviations.ts` into
  `journal.ts`, which keeps the runtime import chain (`steps.ts` to
  `deviations.ts` to `journal.ts`) cycle-free. A clean judgment (no spirit
  divergence, no named divergence, and neither boundary flag, as
  `cleanDeviationJudgment` in `src/loop/deviations.ts` answers) writes no ledger
  row: the per-ticket deviation report stays the committed evidence and
  `ChainResult.deviation` still carries every judgment field with
  `disposition: "recorded"`, so a clean ticket is not a recorded deviation. A
  judgment naming a divergence writes one row before the chain acts: `recorded`
  for continue, `sent-back` with the rendered guidance in `decision`, and
  `escalated` with the rendered detail in `reason`. `isEmptyDeviationRow` names
  the legacy shape an older clean report wrote (a `recorded` row with no named
  divergence and neither flag), and the readers filter it so existing journals
  stay readable: `deviationBrief` and `deviationSummaryLines` drop empty rows,
  so a legacy row renders no `no divergence named` line and an all-clean ledger
  answers the empty string for the brief and no lines for the summary, and
  `reconcileLevel` ignores one in its gate. A ledger fixture builds rows with
  `appendDeviationRow(effort, input, repo)` and reads them back through
  `deviationRows(effort, repo)` or `readJournal(effort, repo)` filtered to
  `kind === "deviation"`. `appendDeviationRow` swallows a journal write failure
  like the rung writers, so a write-failure test asserts no throw (with a
  directory where the journal file belongs) rather than asserting an error.
  `deviationBrief` renders one line per row as `ticket <ticket>: <disposition>;
  categories: <a, b>; report: <path|none>` joined by newlines and answers the
  empty string for an empty ledger, so a pointer built from it drops out until
  a deviation is recorded; `deviationSummaryLines(rows)` renders the operator
  line with the categories in brackets, the divergences, the report path, and
  any `decision:` or `reason:`. A row the verify path writes carries the fixed
  category list `["spec"]` (the verifier schema has no `categories` field) and
  can name a report path whose file does not exist, because the deviation step
  may not have run in that attempt. See `tests/loop-deviations.test.ts`.
- **The deviations brief propagates through a volatile task-layer pointer, and
  the end view renders one section from the ledger.** `StepPointers.deviations`
  carries `deviationBrief(effort, root)`; the allowlist holds it on `tdd`,
  `verify`, `deviation`, `reconcile`, `advisory-review`, `effort-review`, and
  `triage` only (`land`, `repair`, `coherence`, `suite-gate`, `ci-fix`,
  `harvest`, and `pr-body` ignore it), and it never joins
  `EFFORT_STABLE_POINTERS`, so `tests/prompt-layers.test.ts` pins it as
  volatile below `ticket:` alongside the other task-layer pointers. The chain's
  `basePointers` is a function rebuilt at each dispatch, so a deviation
  recorded mid-chain or by an earlier ticket reaches the next tdd, verify, or
  deviation dispatch; `effort-pass.ts` and `review-loop.ts` compute the same
  brief for their advisory, reconcile, effort-review, and triage requests. A
  fixture that seeds a ledger appends rows through `appendDeviationRow(effort,
  input, repo)` and asserts the composed request's `deviations:` line; an empty
  ledger renders the empty string, which the composers drop. `LoopReport`
  carries `deviations: DeviationRow[]`, set by the read-only derivation in
  `command.ts` and refreshed by `drive.ts` from `deviationRows(effort, root)`
  before every render, and `renderReport` renders a `  deviations:` block of
  `    - <line>` rows from `deviationSummaryLines` before the `budget:` line
  (omitted when empty). The hand-back renders the same lines as a
  `deviations:` block (`deviations: none` when empty) in its summary text,
  records them in `EffortLoopEntryData.deviations`, and names the deviations
  decision in `needsOperator` beside changesets, archive, and landing when the
  ledger holds one. The
  finalize review body is the existing `tw_write_review` content, with a
  `## Deviations` section from `deviationSummaryLines` (or `No recorded
  deviations.`) written by `reviewBody` in `src/loop/review-loop.ts`; no new
  artifact writer is added. The triage input body at
  `docs/tasks/<effort>/.work/effort-review.md` is `triageInputBody`, which
  wraps `reviewBody`, so it carries the same
  `## Deviations` section and a triage-pointer fixture sees it without extra
  setup. A change to the hand-back summary text or its operator line also
  touches `summaryText`, `NEEDS_YES`, and `NEEDS_YES_WITH_DEVIATIONS` in
  `tests/loop-handback-module.test.ts`,
  which mirror that layout. See `tests/loop-steps.test.ts`,
  `tests/prompt-layers.test.ts`, `tests/loop-chain.test.ts`,
  `tests/loop-effort-pass.test.ts`, `tests/loop-review-loop.test.ts`,
  `tests/loop-report.test.ts`, `tests/loop-drive.test.ts`,
  `tests/loop-handback-module.test.ts`, and `tests/loop-handback.test.ts`.
- **The level-close reconcile is gated on recorded deviations and writes the
  specification beside the architecture.** `reconcileLevel` in
  `src/loop/closeout.ts` skips unless `deviationRows(effort, root)` holds a row
  naming a divergence whose ticket is one of the level's tickets, so a level
  whose tickets wrote no row at all skips; a clean report writes no row and a
  legacy empty row is ignored by the gate, so the skip holds for a level whose
  tickets all reported clean as well as one whose every ticket climbed before
  the deviation step ran. The older no-feature-tickets gate is gone. A fixture that calls
  `reconcileLevel`
  directly must seed a row through `appendDeviationRow(effort, input, repo)`
  whose row names a divergence (a `recorded` row with empty `divergences` and
  both flags false is filtered out) or the call returns `skipped`; an
  end-to-end fixture whose deviation reporter answers the clean judgment sees
  the reconcile `skipped`, so a test that needs a reconcile runs a deviation
  reporter stub answering a named divergence (for example
  `divergences: ["the module layout drifted"]` with `categories: ["architecture"]`
  and `spirit_divergence: false`). `RECONCILE_FIELDS_SCHEMA` carries optional
  `spec_sections` in the same `{ section, body }` shape as architecture
  `sections`, and `writeReconciled` returns
  `{ sections, wholeBody, specSections }`: architecture writes go through
  `tw_write_architecture`, and specification writes go through `tw_write_spec`
  with its `section` argument, so the section-scoped write replaces one
  `##` heading and leaves the rest of the document byte for byte (and refuses
  when the spec does not exist yet). The reconcile request allowlists the
  effort-stable `spec` pointer beside `architecture`, `deviations`, and the
  deviation reports, and `reconcileSpecPointer` names it only when the effort
  holds a `spec.md`, so a spec-less effort (an architecture without a
  specification; `makeLoopRepo` with `spec: false`) sends no `spec:` pointer;
  `LevelReconcileResult.specSections` reports the written specification
  sections. Architecture and specification changes commit together, over the
  documents the effort holds through `reconcileCommitPaths`, so a spec-less
  effort commits its architecture alone rather than failing `git add` on a path
  that does not exist, and a reconcile that writes only specification sections
  still commits. `effort-pass.ts` and `review-loop.ts` reuse `writeReconciled`
  and those two helpers from `src/loop/closeout.ts`, so all three reconcile
  callers name the same `spec` pointer and commit the same documents, commit on
  either kind of section, and record the specification sections
  (`EffortPassReconcile.specSections` and
  `ReviewLoopBase.reconcileSpecSections`). A `whole_body` architecture answer
  wins over architecture `sections` and ignores them, while `spec_sections`
  still apply, so a fixture answering both sees only the whole body plus the
  specification writes. `tw_write_spec`'s section write appends a `##` section
  the spec does not have yet beside replacing one it does, leaves the
  frontmatter and the lifecycle status alone, and both effort-root writers
  validate the section name through the one `normalizedSectionName` in
  `src/tools/effort.ts` (an empty or multi-line name is refused), and the map
  section writer `tw_write_section` calls the same helper rather than repeating
  the check. Heading names are taken literally by the two effort-root writers:
  `writeSection` in `src/core/art.ts` is the writer they share, while
  `writeMapSection` alone resolves the map's v4 `## Out of scope` alias, so a
  specification or architecture `## Out of scope` is corrected in place and a
  `Non-goals` write appends its own section there. The reconcile commit keeps
  its `docs(architecture): reconcile level <n> of <effort>` title with every
  path it wrote in it (`docs(architecture): reconcile <effort> at the end of
  the effort` and `... before the effort review` for the pass and the review
  loop), and the
  reconcile failure details read `the reconcile writer refused: <why>` and `the
  reconciled architecture and specification could not be committed: <why>`.
  `tw_write_spec`'s section argument is pinned in `tests/plugin.test.ts`; the
  reconciler agent's `outputSchema` is regenerated with `npm run agents:sync`
  after a schema change. See `tests/loop-closeout.test.ts`,
  `tests/loop-steps.test.ts`, `tests/loop-effort-pass.test.ts`,
  `tests/loop-review-loop.test.ts`, `tests/loop-report.test.ts`, and
  `tests/loop-agents.test.ts`.
- **A deviation report heading is added once, through its vocabulary and the
  procedure tokens.** `DEVIATION_SECTIONS` in `src/core/deviation-report.ts` is
  the one list of report headings: `DEVIATION_SECTION_HEADINGS` derives from it,
  `deviationLines` in `src/loop/effort-pass.ts` lowercases that list to decide
  which sections contribute divergence lines, and both deviation reporters get
  the heading through the shared procedure. To add one, add the key to
  `DEVIATION_SECTIONS`, map a `{{DEVIATION_SECTION_*}}` token to it in
  `DEVIATION_PROCEDURE_TOKENS` (`src/agents/loop-agent-sources.ts`), use that
  token in `src/agents/procedures/deviation-procedure.md`, then run
  `npm run agents:sync`: the substitution renders the heading into both
  `agents/deviation-reporter.md` and `agents/loop-deviation-reporter.md`, so no
  report heading is typed into an agent file by hand. The non-loop
  `deviation-reporter` renders the same shared block but its toolbelt has no
  `structured_output`, so the feasibility judgment fields belong on the `loop-*`
  agent only, and the heading is pinned in the vocabulary, in
  `readSharedProcedure("deviation-procedure")`, and in both agent files. See
  `tests/loop-deviations.test.ts`.
- **A resumed run reads the journal before the tree's selection, and the rung
  rule applies to every selection.** `drive.ts`'s private
  `journalResumeFor(root, effort, facts)` asks `unfinishedTicket(effort, root)`
  for the ticket, looks it up over `allTickets(facts)`, and drops the resume
  when the tree no longer holds it or `itemDone(ticket)` is true, so an
  unterminated journal row for a ticket the tree marks done resumes nothing and
  `nextTicket(facts)` decides. The rung is `resumed?.rung ??
  startingRung(effort, ticket.slug, root)`, so a ticket the tree picks whose
  journal rows end in an ended rung also starts at the next rung: that is how
  an escalated ticket continues its ladder on the next run, and it reaches the
  chain through `runChainForTicket`'s trailing `rung` argument into
  `TicketChainInput.rung`. `LoopReport.resume: ResumeRecord | null` (`{ ticket,
  rung }`) is defaulted to `null` by `emptyReport`, so a hand-built `LoopReport`
  literal needs the field, and the drive sets it only when the journal drove
  the selection or the rung is above 1; `renderReport` pushes `  resume:
  <ticket> at rung <rung>` between the `next:` and `preflight:` lines and emits
  nothing when it is null, so a fresh selection's report text is unchanged. It
  is written on the iteration that starts the resumed chain and no later
  iteration on another ticket overwrites it. `src/loop/command.ts` still
  derives the pre-run `eligible` (the `next:` line) from `nextTicket(facts)`, so
  a run that resumes a different ticket renders the tree's pick there until
  `workTickets` sets `report.eligible`. A drive fixture seeds resume state by
  calling `appendJournalRow(effort, { kind: "rung", event: "start" | "end",
  ticket, rung, outcome? }, repo)` before `driveEffort`, asserts the resumed
  budget off the `loop-tdd-worker` request's `timeoutMs` (m is 30 minutes,
  rung 2 at `rungTwoMultiplier`, and a restarted rung keeps its own full
  budget), and reads the rows back through `readJournal(effort, repo)` filtered
  to `kind === "rung"`. See `tests/loop-drive.test.ts` and
  `tests/loop-report.test.ts`.
- **The review budget stops only on proposals beyond the remaining allowance,
  and a spent-budget fixture states its count through the tree.**
  `makeLoopRepo`'s `budget` option writes `taskWorkflow.loop.ticketBudget`
  nested in the fixture repo's `.pi/settings.json`, and
  `tests/loop-review-loop.test.ts`'s local `makeRepo` passes it through beside
  `review` and `tickets`. The count the budget compares against is
  `ticketsCreatedAfterFirstReview` in `src/core/loop-state.ts`: a ticket marked
  `review_created: true`, or one the first finalize review names as a
  `` ticket `<slug>` `` target in its `## Dispositions` section. A fixture that
  wants a spent allowance therefore writes the review body and not only the
  ticket list: that file's `EXISTING_REVIEW` dispositions no findings and
  counts zero, while `SPENT_REVIEW` names ticket `one`, so `budget: 1` with
  that ticket already in the tree starts the round with no allowance left. The
  only budget-stop path is the truncated-proposal branch before the review
  write: proposals are sliced to the allowance, `budgetStopReason` renders
  `the ticket budget is reached: <count> ticket(s) created after the first
  review, budget <budget>`, and the run stops before the review is written, so
  an accepted round is never a budget stop. Assert the outcome, `budgetCount`,
  `ticketBudget`, and `ticketsCreated` together: proposals within the
  allowance (including none at all, at zero remaining allowance) return
  `loopback` or `accepted` and create only what the allowance permits. See
  `tests/loop-review-loop.test.ts`.
- **Opening a deprecated skill asks an in-memory question, so opener
  fixtures reset the answer store and filter its feedback row.** `tw_open`
  asks a yes/no deprecation question for `wayfinder`, `implement-ticket` and
  `finalize-effort` through `ctx.confirm` when `ctx.hasUI === true`, and it
  skips the question, the feedback row and the session answer only when the
  context carries no `hasUI`, no `confirm` and no `executeTool` (the
  in-process `/wayfinder` open). Anything else asks, including a print-mode
  context with `executeTool` and `hasUI: false`, which records an `unanswered`
  row without asking. Three consequences for a fixture in a file that opens one
  of those skills: the answered map lives at module scope in
  `src/tools/deprecation.ts` and resets only at `session_start`, so a test file
  calls `resetDeprecationAnswers()` in `beforeEach`, or an earlier test's
  answer silences a later test's question; a `confirm` stub shared with
  `tw_request_tool` must branch on the title, because the deprecation title is
  `Continue on the <skill> skill route?` and the tool-request question is
  `Allow <tool>?`, so one fixed answer for both breaks one of the two; and a
  test counting `submit_feedback` calls now sees one extra `kind: "friction"`
  row carrying `data.event: "deprecation-acknowledgement"`, so it filters by
  `data.event` or the field it asserts rather than counting every row. Drive
  the question by giving the ctx `hasUI: true` and a recording `confirm`, plus
  an `executeTool` stub and a `tools` entry declaring `submit_feedback` so the
  row is observable; return `undefined` from `confirm` to exercise the
  no-answer path, which opens and records `unanswered`. See
  `tests/deprecation-acknowledgement.test.ts` and the fixture adjustments in
  `tests/opener-gate.test.ts`.
- **Skill helper-script testing (CLI seam):** when a skill ships executable
  helper scripts (e.g. `skills/engineering/skill-creator/scripts/*.mjs`), test them via
  `spawnSync` on the script CLI (stdout + exit code) from a dedicated vitest
  file (e.g. `tests/skill-creator-scripts.test.ts`). Pin `cwd` to the repo
  root, give each `spawnSync` a timeout, and use `mkdtempSync` + `try/finally
  rmSync` for any temp skill dirs. Include a **dogfood assertion** where
  appropriate, e.g. `validate_skill.mjs skills/skill-creator` must exit 0
  (the skill's own validator validates itself).
- **The committed repository configuration is pinned against its sources by a
  guard test.** `tests/repo-config-guard.test.ts` reads the real repository
  (`process.cwd()`) and asserts the committed `.pi/settings.json` holds the
  five-entry `taskWorkflow.commands` block and nothing else, that each runnable
  command maps to a `package.json` script (its `scriptOf` helper accepts only
  `npm test` and `npm run <name>`), that the CI `run:` lines equal the runnable
  command lines in key order, that `format` writes and `format:check` does not,
  that `.prettierrc` is Prettier's default style values and `.prettierignore`
  excludes Markdown, and that `docs/workflow-settings.md` explains the
  project-commands-versus-global-personal-settings split. Consequences for a
  later ticket: renaming a script, reordering a CI step, or changing the
  formatter expectations fails this test, so update the guard in the same
  change; a personal loop setting such as `ticketBudget` goes in the global
  settings file, never in this repository's committed `.pi/settings.json`; the
  package still ships no project settings, so `package.json` `files` must not
  name `.pi` or a settings file; and the guard isolates global settings by
  passing a nonexistent `globalSettingsPath` to `readCommandConfig` and
  `readLoopSettings` instead of pointing `PI_CODING_AGENT_DIR` at an empty
  directory.
