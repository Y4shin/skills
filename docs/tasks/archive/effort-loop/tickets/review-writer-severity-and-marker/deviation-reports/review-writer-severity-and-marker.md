---
type: deviation report
title: Deviation report for review-writer-severity-and-marker
status: stable
---

## Deviation report: review-writer-severity-and-marker

### API surface changes

- **Planned:** each finding may carry `severity: "major" | "minor" | "nitpick"`; any other value is refused with a named error; an absent severity stays legal; the severity is rendered in the dispositions section beside its finding.
- **Actual:** as specified. `REVIEW_SEVERITIES = ["major", "minor", "nitpick"]` beside the existing `REVIEW_DISPOSITIONS`, validated in `parseReviewFindings` before any target check or file write. The refusal reads ``invalid severity '<value>' for '<finding>': use major, minor, nitpick, or omit it``. The TypeBox schema carries the same three literals as `Type.Optional`, so a schema-validated call and a flattened-provider call are refused the same way. Rendering is a trailing suffix on the existing disposition line: `- <finding>: <disposition clause> (severity: <value>)`, absent when no severity is supplied, so a severity-free finding renders byte-identically to before.
- **Impact:** ticket 7 (triage) supplies `severity` for every finding and may rely on the suffix form. The budget parser in `src/core/loop-state.ts` matches the ticket clause with a regex of the form ``:\s*ticket\s+`([^`]+)` `` and is unaffected because the suffix comes after the target; the existing fixture in `tests/loop-state.test.ts` already expects ``- First finding: ticket `one` (severity: major)``, so the form matches what ticket 1 anticipated.

- **Planned:** the advisory (`end-of-effort`) pass never carries the marker; the finalize pass accepts `accepted_for_archival: boolean` and writes it as a frontmatter field of the review artifact.
- **Actual:** as specified. Refusal on the advisory pass triggers on `accepted_for_archival !== undefined`, so `false` is refused there too. The finalize pass adds a runtime `typeof === "boolean"` guard behind the TypeBox schema, then writes `docData.accepted_for_archival` only when the argument was supplied. Because `docData` spreads the existing frontmatter, a marker written on one finalize pass survives a later finalize rewrite that omits the argument, and passing `false` clears it; `loopStateOf` reads the field with `=== true`. The field name matches `ACCEPTED_FOR_ARCHIVAL_FIELD` from ticket 1.
- **Impact:** ticket 7 writes the marker with `accepted_for_archival: true` on a second finalize write. A triage write that does not mention the marker cannot silently drop it, and clearing it requires an explicit `false`.

- **Planned:** `dispositioned` and the archive gate keep their current meaning.
- **Actual:** unchanged in code; pinned by a new test asserting that `accepted_for_archival: true` beside an untriaged finding leaves `dispositioned: false` and still meets the `undispositioned findings` archive refusal.
- **Impact:** none.

- **Minor text change:** the non-list `findings` refusal now reads `findings must be a list of { finding, severity, disposition, target } entries`, and the tool description names the severity and the marker. No test asserts the old message.
- **Impact:** none; no caller parses that message.

### Abstraction usage

- Used/was specified: yes. The severity slice reuses `parseReviewFindings`, `reviewDispositionLine`, `writeMapSection`, `outcome`, `parseArtifactFile`, and `dump`; the validation follows the existing const-array pattern the disposition check already used. No new module, no new helper, no second writer path. The advisory pass shares `reviewDispositionLine`, so both passes render the same way with no duplicated formatting.

### Out-of-scope changes

- None committed. The diff from `effort/effort-loop...HEAD` is exactly `src/tools/effort.ts` (73 lines changed) and `tests/plugin.test.ts` (137 added). No documentation, skill, or archive-gate edits; the README and docs page for `/effort-loop` stay in ticket 9.
- Within the ticket but beyond the letter of the criteria: severity rendering also covers the advisory pass (the shared renderer makes this free, and tickets 6 and 7 need the advisory findings to read back with severities), the runtime boolean guard on `accepted_for_archival`, and the widened error text above.
- Six tests were added to `tests/plugin.test.ts`; the TDD result note calls them "five focused writer tests". The code and coverage are unaffected; the count in that note is off by one.
- The working tree carries a pre-existing uncommitted `docs/tasks/state.yaml` change and an untracked `prototypes/` directory; neither was touched or staged by this ticket.

### Ticket doc update needed?

yes, small: append to `## Implementation notes`:

- Severity renders as a trailing suffix on the disposition line: ``- <finding>: ticket `<slug>` (severity: major)``, ``- <finding>: informational (accepted) (severity: nitpick)``, and ``- <finding>: not yet triaged (severity: minor)``. Omitted severity renders with no suffix. The advisory pass renders the same way.
- Unknown severity refusal text: `invalid severity '<value>' for '<finding>': use major, minor, nitpick, or omit it`. It fires during findings parsing, before target validation and before any write, so a refused call leaves the artifact untouched.
- `accepted_for_archival` is finalize-only; supplying it (even `false`) on the `end-of-effort` pass is refused with `the accepted_for_archival marker belongs to the finalize review, not the advisory pass`. On the finalize pass the marker persists across a rewrite that omits it, and `false` clears it.

### User attention needed?

no: scope is unchanged, the parameter and field names match the architecture contract, and all five acceptance criteria are covered by passing tests (15 review-writer tests, full suite 1840 passing, both typechecks clean). Two details were settled inside the contract's latitude and are recorded above for dependents: the exact suffix placement of the rendered severity, and the marker's persistence across a rewrite that omits the argument.
