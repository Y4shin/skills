---
type: deviation report
title: Deviation report for deprecate-old-skills-and-docs
status: stable
---

## Deviation report: deprecate-old-skills-and-docs

### API surface changes
- **Planned:** architecture section 9 names five surfaces: a deprecation
  prefix in the `implement-ticket` and `finalize-effort` descriptions plus a
  first body paragraph naming `/effort-loop` as preferred and the skill as the
  shipped fallback; a deprecation note at the top of the two docs pages; a
  `README.md` that marks both entries deprecated and documents `/effort-loop`
  with what it does and when to run it; a `task-workflow-overview/SKILL.md`
  router that names `/effort-loop` as the preferred implementation path and
  routes to the two skills only as the fallback; and `package.json`
  `pi.skills` unchanged.
- **Actual:** all five surfaces are built as specified, plus three files the
  section 9 file list does not name (see Out-of-scope changes). The documented
  command name `/effort-loop` matches the registered constant
  `LOOP_COMMAND = "effort-loop"` in `src/loop/command.ts`, and the documented
  budget setting `taskWorkflow.loop.ticketBudget` with default 5 matches
  `src/core/repo-gate.ts`. `package.json` is untouched: 34 `pi.skills`
  entries, both skills still listed, both still model-invoked.
- **Impact:** no dependent ticket is affected. Tickets 5 through 8 build loop
  modules; this ticket changed no `src/` file, no manifest entry, and no
  writer behaviour. The only cross-ticket coupling is documentary: the README
  and the router prose describe the hand-back (close tools enabled, timeline
  entry, compact summary) and the stop list, which ticket 8 lands. Until then
  the prose leads the code by one ticket.

### Abstraction usage
- Used/was specified: yes. The ticket is prose and pins only. It reuses the
  architecture's named concepts (three tree-derived states, the
  `taskWorkflow.loop.ticketBudget` setting, the stop list, the hand-back
  boundary) and the existing prose-pin seam the rest of the suite uses
  (`readFileSync` against `process.cwd()`, matching `tests/workflow-prose.test.ts`
  and `tests/skills.test.ts`). No new abstraction, no new seam.

### Out-of-scope changes
- `skills/engineering/README.md`: the two bucket entries now read
  "Deprecated; prefer `/effort-loop`" with the fallback phrasing. Required by
  `AGENTS.md` (each bucket README keeps a one-line description per skill) and
  by the ticket's intent, but not in the architecture's section 9 file list.
- `docs/engineering/task-workflow-overview.md`: the main flow paragraph was
  re-synced so the human-facing page matches the router `SKILL.md`. Also
  required by `AGENTS.md` (a behaviour change in a promoted skill re-syncs its
  docs page), also absent from the section 9 file list.
- `README.md` gained one pointer paragraph in `## How a request moves` besides
  the `## The effort loop` section, naming the loop as the preferred path from
  the ticket graph onward.
- `tests/deprecation-docs.test.ts` (new, 19 tests): five criterion blocks
  pinning descriptions, first paragraphs, docs-page tops, manifest membership
  and reachability, README command docs and deprecation entries, router
  ordering, the em-dash ban, retired vocabulary, and glossary vocabulary. The
  section 9 file list does not mention a test file; the workflow's TDD chain
  requires one.
- No removals. No `src/`, `package.json`, or agent definition touched. Verified
  `git diff --stat effort/effort-loop...HEAD`: 9 files, 385 insertions, 28
  deletions, all under `docs/`, `skills/`, `README.md`, and `tests/`.

### Ticket doc update needed?
Yes. Append to `## Implementation notes`: the deprecation landed in both
skills' descriptions, first body paragraphs, and docs pages, and in the
overview router; `README.md` gained the `## The effort loop` section; two
documentation files beyond the architecture's file list were updated
(`skills/engineering/README.md`, `docs/engineering/task-workflow-overview.md`)
to satisfy the repo rule that bucket READMEs and promoted-skill docs pages
stay in sync; `tests/deprecation-docs.test.ts` pins the prose; `package.json`
was left untouched. Note also that the loop prose describes the hand-back
behaviour that ticket 8 lands.

### User attention needed?
Yes, low severity, and it is a documentation-scope question only. The
architecture's section 9 file list omits the two files `AGENTS.md` obliges to
change whenever a promoted skill's description or routing changes
(`skills/engineering/README.md` and the human docs page for the router). The
implementer did the right thing by updating them, so nothing needs reverting,
but the architecture is silent on that requirement and a stricter reading of
section 9 would have failed the repo's own consistency rules. No API surface
differs from the spec and no code changed. Separately, the prose describes the
hand-back and the stop list ahead of tickets 5 through 8 landing; that is the
implementer's stated residual risk and needs no action beyond the later
tickets.
