---
type: deviation report
title: Deviation report for wayfinder-reconcile-resource
status: stable
---

## Deviation report: wayfinder-reconcile-resource

### API surface changes
- **Planned:** None in code. The architecture's per-ticket contract 3 says the
  ticket "Produces `resources/reconcile.md` and the skill sentence; ticket 14
  reads that file by name."
- **Actual:** None. The diff is
  `skills/engineering/wayfinder/resources/reconcile.md` (new, 30 lines),
  `skills/engineering/wayfinder/SKILL.md` (two edits: the entry-point
  paragraph and the `## The reconcile pass` section), and a new pinning test
  file `tests/wayfinder-reconcile-resource.test.ts` (183 lines). No source,
  export, tool, agent, or registration changed.
- **Impact:** Ticket 14 can read
  `skills/engineering/wayfinder/resources/reconcile.md` by name; the file is
  present with the `# Wayfinder Planning Resource, Reconcile` heading and
  carries the full reconcile text the skill used to hold. Nothing else
  depends on this ticket.

### Abstraction usage
- Used/was specified: yes.
  - The new resource follows the existing resource convention: same
    directory, `# Wayfinder Planning Resource, <Name>` heading, and a
    relative markdown link from the skill (`[resources/reconcile.md](resources/reconcile.md)`),
    matching the existing pointer to `resources/report.md`.
  - The reconcile content moved verbatim (only line wrapping differs); the
    three-step list, every `tw_finalize_map` precondition, the fog rule, the
    promotion routes, and the refusal recovery all appear unchanged in the
    resource.
  - No new scripts, tooling, or copy of the instructions: the skill and the
    resource do not duplicate the precondition list; the skill carries only a
    short summary and the pointer.

### Out-of-scope changes
- `tests/wayfinder-reconcile-resource.test.ts` is new; the architecture's
  per-ticket contract names only the resource and the skill prose. The test
  pins the ticket's four acceptance criteria (resource content, skill
  pointer, `/wayfinder` sentence, no broken resource links) and follows the
  repo's existing skill-prose test conventions; no production code was
  touched.
- `docs/engineering/wayfinder.md` was deliberately left unchanged: the
  architecture assigns the wayfinder docs-page sync to ticket 16, and the
  page's existing `resources/` pointer stays valid (all files it names
  exist). Its prose still describes the reconcile step directly, which ticket
  16 should repoint at the resource.
- `docs/tasks/state.yaml` shows as modified in the working tree (`task:
  wayfinder-reconcile-resource`); that is loop state tracking, not part of
  the ticket diff. `prototypes/effort-loop-probe/` is pre-existing untracked
  material and was not touched by this ticket.

### Minor prose deviations
1. The skill's new entry-point paragraph is more than the single sentence the
   architecture described: it names `/wayfinder` as the other entry point and
   also describes the division of labour (the command sends ready research
   and prototype tasks to background children and runs the human-facing task
   and the reconcile in the live session; `/skill:wayfinder` stays the manual
   route). The description matches the architecture's `/wayfinder` command
   contract, so it reads ahead of the command's implementation in ticket 14
   but does not conflict with it.
2. `## The reconcile pass` in the skill is now a condensed summary plus the
   pointer to the resource, rather than a one-line pointer. It keeps the
   trigger ("When the ready frontier is empty, the pass reconciles before it
   releases"), the writer names, the `tw_finalize_map`-only flag rule, and
   the `to-spec` refusal note, so the skill's behaviour and guards are
   intact; the full precondition list now lives only in the resource, which
   is the intent of the extraction.

### Ticket doc update needed?
Yes, small: append that the reconcile text moved verbatim into
`resources/reconcile.md` under the `Wayfinder Planning Resource, Reconcile`
heading, that the skill's reconcile section is now a summary plus a relative
link, that the `/wayfinder` paragraph was expanded beyond one sentence to
describe the command's pass split, that `tests/wayfinder-reconcile-resource.test.ts`
pins the four criteria, and that the `docs/engineering/wayfinder.md` prose
sync is left to ticket 16.

### User attention needed?
No. No scope change and no API surface difference; all four acceptance
criteria are met (verified against the diff, the new test file, and the
existing skill and docs test suites, which all pass).
