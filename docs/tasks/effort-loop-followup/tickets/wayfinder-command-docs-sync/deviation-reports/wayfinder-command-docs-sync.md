---
type: deviation report
title: Deviation report for wayfinder-command-docs-sync
status: stable
---

## Deviation report: wayfinder-command-docs-sync

### API surface changes

- **Planned:** None in code. The architecture's per-ticket contract 16 says the
  ticket "Updates the wayfinder docs page, the settings documentation for the
  two new keys and the ladder settings (nested at `taskWorkflow.loop.ladder.*`,
  beside the ticket budget, with the per-role model map naming all fifteen loop
  agents), and the affected skill prose; no code export." The architecture never
  names a settings file, because none existed.
- **Actual:** No source module, export, tool, agent preset, or registration
  changed. The commit range `effort/effort-loop-followup...HEAD` holds:
  - `docs/workflow-settings.md` (new, 182 lines): the command config, the
    per-role model map, and the `taskWorkflow.loop` block with the ladder
    nested under `taskWorkflow.loop.ladder`, plus a "Related settings" pointer
    to `docs/git-workflows.md` and `docs/repo-gating.md`;
  - `package.json`: `docs/workflow-settings.md` added to `files` beside
    `docs/repo-gating.md` and `docs/git-workflows.md`;
  - `docs/engineering/wayfinder.md`: the `/wayfinder <effort> [argument]`
    command (pass shape, parallel children, named writers, one foreground task,
    reconcile injection, phase open, no journal or `.work/`), the reconcile
    resource as the single copy both entry points read, the open-time yes/no
    question, a "What does the `/wayfinder` command do differently" question,
    and the "It's working if" bullets;
  - `docs/engineering/implement-ticket.md` and
    `docs/engineering/finalize-effort.md`: the deprecation acknowledgement
    paragraph naming `/effort-loop`;
  - `docs/engineering/task-workflow-overview.md`: the main-flow step names
    `/wayfinder` (or `/skill:wayfinder` on the manual route);
  - `skills/engineering/wayfinder/SKILL.md`: the acknowledgement paragraph
    (including that a `/wayfinder` command invocation skips the question);
  - `skills/engineering/implement-ticket/SKILL.md` and
    `skills/engineering/finalize-effort/SKILL.md`: the same acknowledgement
    paragraph naming `/effort-loop`;
  - `skills/engineering/task-workflow-overview/SKILL.md`: the short version,
    the numbered flow step 2, and the routing table row for planning;
  - `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md`: the
    operator-command table rows for `/effort-loop` and
    `/wayfinder <effort> [argument]`, and the `tw_land_effort` rows in the
    finalize-effort toolset and the tool table;
  - `README.md`: flow step 2, the pointer to `docs/workflow-settings.md` with a
    one-paragraph summary of the ladder, the stop list gaining the missing
    command config, and a "Where to read next" entry;
  - `tests/wayfinder-command-docs-sync.test.ts` (new, 311 lines).
- **Impact:** None on dependent tickets. This ticket is a leaf of the graph:
  no ticket lists `wayfinder-command-docs-sync` in its `blocked_by`, and no code
  path reads any of these files.

### Abstraction usage

- Used/was specified: yes.
  - The new settings page follows the existing docs convention as a sibling of
    `docs/repo-gating.md` and `docs/git-workflows.md`, is linked from README's
    "Where to read next" list, and joins them in `package.json`'s `files`
    array.
  - Every settings claim was checked against the shipped code:
    `readCommandConfig` (string or `{ command, timeout }` entries, timeout in
    seconds, `null` silencing a conventional name, a malformed entry for a
    conventional name still warning, the integer-like name diagnostic, project
    entries ahead of global-only entries with a malformed project entry still
    shadowing), `absentCommandConfigReason` and `RECOMMENDED_COMMANDS`,
    `gateOutputFilePath`'s `tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log`,
    `roleModelFor` (the fifteen names match `LOOP_AGENTS` in
    `src/agents/loop-agent-sources.ts`, a non-string entry resolves as no entry,
    and the reader's diagnostics are dropped rather than shown),
    `readLadderBlock` (defaults 1.5, 100, 150 and s 15 / m 30 / l 45 / xl 60;
    the non-object, non-number and min > max diagnostics with both percentages
    resetting together), and `composed.model ?? roleModelFor(...)` in
    `dispatchStep` for the explicit-model precedence.
  - The deprecation paragraphs match `DEPRECATION_ROUTES`, `deprecationQuestion`'s
    wording and the one-row-per-skill-per-session answer store in
    `src/tools/deprecation.ts`, and the command-originated skip that
    `src/tools/gates.ts` implements.
  - The `/wayfinder` prose matches `WAYFINDER_USAGE`, the parallel child
    dispatch, the in-process `tw_write_task_note`, `tw_write_section` and
    `tw_mark_done` write-back, the single grilling-else-manual main-thread
    task, the always-injected reconcile, and the in-process phase open.
  - The four docs pages keep the four-section shape in order (`## What it
    does`, `## When to reach for it`, `## Common questions`, `## It's working
    if`), every relative link in the touched pages resolves, and every
    `resources/*.md` path the wayfinder page names exists.
  - No em-dash was introduced anywhere in the added prose, per the repo rule.
  - The full suite was run on this checkout: 69 files, 2498 tests, all passing,
    including `tests/skills.test.ts`, `tests/workflow-prose.test.ts`,
    `tests/frontmatter.test.ts`, `tests/skill-rewire.test.ts` and the new
    `tests/wayfinder-command-docs-sync.test.ts`.

### Out-of-scope changes

- `tests/wayfinder-command-docs-sync.test.ts` is new and is not named by the
  architecture's contract 16. It pins the ticket's four acceptance criteria
  over the shipped prose and matches the pattern every ticket in this effort
  follows; no production code was touched.
- `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` gained more
  than the `/wayfinder` row: an `/effort-loop` command row (the command existed
  before this effort and the table had no row for it) and two `tw_land_effort`
  rows documenting the landing tool from tickets 11 and 12, which this ticket's
  scope does not name. Both rows are accurate against `src/disclosure.ts` and
  `src/loop/command.ts`; prose only.
- `docs/workflow-settings.md` does not mention the diagnostic agent among the
  agents that receive the gate record, although `diagnosticRequest` carries a
  `gate` pointer. Not a false claim, just an omission.
- Remaining `/skill:wayfinder` next-step pointers were left alone: the hand-off
  block in `skills/engineering/intake/SKILL.md`, the on-ramp line in
  `skills/engineering/task-workflow-overview/SKILL.md`, and the "What to run
  next" sections in `skills/engineering/intake/resources/report.md`,
  `skills/engineering/wayfinder/resources/report.md` and
  `skills/engineering/finalize-effort/resources/report.md` still name
  `/skill:wayfinder <effort-slug>` as the one command. They describe behaviour
  the code still has (the skill route opens after the acknowledgement, and
  `src/loop/chain.ts` still points at `/skill:wayfinder` for discovered
  planning work), and the architecture's affected set names only wayfinder,
  implement-ticket and finalize-effort, so leaving them does not contradict the
  architecture. They are however the remaining inconsistency in the prose if a
  later pass wants the command named everywhere.
- The wrap of one rewritten line in `docs/engineering/task-workflow-overview.md`
  runs to 103 columns against the page's roughly 80-column body wrap; the
  paragraph is intact.
- `docs/tasks/state.yaml` shows as modified in the working tree (`task:
  wayfinder-command-docs-sync`), which is loop state bookkeeping and not part
  of the committed ticket diff; `prototypes/effort-loop-probe/` is pre-existing
  untracked material and was not touched. This report file is left uncommitted.

### Ticket doc update needed?

yes. The ticket doc carries no `## Implementation notes` section. Append that:
a new `docs/workflow-settings.md` page was created (no settings page existed)
and registered in `package.json`'s `files` and the README; the wayfinder docs
page now covers the command, the reconcile resource and the acknowledgement;
the three affected skills' `SKILL.md` and docs pages gained the
acknowledgement paragraph; the router skill, its internals reference and the
README name `/wayfinder`; `tests/wayfinder-command-docs-sync.test.ts` pins the
four criteria; and the `/skill:wayfinder` next-step pointers in the intake,
wayfinder and finalize-effort report resources were deliberately left as they
are.

### User attention needed?

no. Scope is unchanged and the API surface is identical to the architecture
(this ticket ships documentation and its pinning test only). All four
acceptance criteria are met: the wayfinder docs page covers the command and the
reconcile resource; the settings page names both new keys, the conventional
command names with their warning, and the ladder settings nested beside the
ticket budget with all fifteen loop agents; the affected skills' prose and docs
pages name the command and the acknowledgement; and the docs structure tests
pass.
