---
type: review
title: End-of-effort review of effort-loop
pass: end-of-effort
---

Advisory whole-effort review, run at the end of the implement-ticket phase after the review-created ticket `loop-prose-names-effort-loop-as-the-path` landed.

Fixed point `main` (`2284612`) resolves; `git diff main...HEAD` is non-empty (141 files, +23868/-205).
Spec source: `docs/tasks/effort-loop/spec.md`, `docs/tasks/effort-loop/architecture.md`, `docs/tasks/effort-loop/map.md`, and the 23 ticket docs under `docs/tasks/effort-loop/tickets/`.
Two read-only axis reviewers ran in parallel with fresh context.

## Standards

### Documented-standard breaches

1. **A command is called a skill.** `README.md:46` still reads "Seven skills move a request to a closed effort, in this order", and line 58 is `5. `/effort-loop` is the implementation and close path.` `CONTEXT.md` (**Effort loop**) rules: `_Avoid_: loop skill (it is a command, not a skill)_`. The phrase now classifies `/effort-loop` as a skill. (The "Seven" count was already off before this diff: six skills listed, six plus one command now.)

2. **Changeset bundles four observable changes.** `.changeset/breezy-tools-carry.md:1-5` puts severity, `accepted_for_archival`, `review_created`, and the two-skill deprecation in one paragraph. `docs/releasing.md`: "Keep the entries separate anyway, one per change, so the changelog reads as a list of changes rather than one paragraph."

3. **Borderline: new provider-validated enum.** `src/tools/effort.ts:661-667` adds `severity` as `Type.Union(REVIEW_SEVERITIES.map((severity) => Type.Literal(severity)))`. `docs/testing.md`: "narrow a parameter **description's enumerated list** and enforce at runtime, not through a provider-validated enum." Mitigating: it mirrors the pre-existing `disposition`/`pass` unions in the same schema, and `tw_write_review` refuses by throwing rather than with a shaped `Refused:` line, so the rule's own justification (a handler that never gets to answer) does not bite here.

### Baseline smells (judgement calls, not violations)

- **Duplicated Code** — `src/loop/drive.ts`: eleven copies of `if (stopRequested(deps)) { markStopped(report); break; }`, three in a row with no awaits between them (`drive.ts:291`, `:301`, `:312`). One shared guard would carry the whole loop.
- **Data Clumps** — `{ cwd: root, events, git, ...(signal !== undefined ? { signal } : {}) }` re-spread at `drive.ts:174`, `:297`, `:324`, `:361`; those fields always travel together and want one `stepDeps` bundle.
- **Primitive Obsession** — `src/loop/effort-pass.ts:103` types `severity: string`, while `src/core/review-severity.ts:7` states "One module owns the list so ... the step schemas ... the review tool's schema all read the same values".
- **Middle Man** — `src/loop/review-loop.ts:432` `triageInputBody` is `reviewBody(...) + "\n"` and nothing else.
- **Divergent Change** — `src/loop/closeout.ts` (700 lines) holds CI-command detection (`:69-168`), close-out orchestration (`:345+`), and level reconcile (`:607+`): three unrelated reasons to edit.

Skipped as tooling-enforced: em-dash ban (`tests/skills.test.ts:4078`), docs-page four-section shape and manifest/README sync, agent-file drift (`tests/loop-agents.test.ts`).

## Spec

Verified against `spec.md`, `architecture.md` (all nine contracts), the 23 ticket docs, and `review.md`. Fixed point `main` resolves; diff is 141 files. Structural pins pass (`tests/loop-agents.test.ts`, `tests/deprecation-docs.test.ts`, 94 tests). The bulk of the spec is built and matches: command registration, three-state derivation, severity/`accepted_for_archival` on the review writer, `ticketBudget` default 5, `--no-sign` local tags, the eight stops, the writer boundary, and the deprecated skills staying shipped.

**Missing / partial**

1. `spec.md:194` "documented in the README and docs page." `README.md:116` documents it; there is no `docs/engineering/effort-loop.md`. Acknowledged in `architecture.md:429` and dispositioned informational (`review.md`).
2. `spec.md:301` "A stop cancels the in-flight delegation ... and reports." `src/loop/command.ts:227` wires `stop: ctx.signal`, which is undefined when a slash command runs, so cancellation is unreachable in production. Recorded as a risk in `architecture.md`; dispositioned informational.
3. `spec.md:294` tags exist so "a later run sees mechanically that work happened since the last close-out." `src/loop/review-loop.ts:829` is the only `listTags()` call and only deletes them; nothing reads them on resume. Dispositioned informational.

**Implemented wrongly**

4. `spec.md:334` "Two classes are informational by construction: a fix that would live under `docs/tasks/` ..., and a documentary finding whose subject is already true in code and tests." Only the first exists: `src/loop/review-loop.ts:208-211` recognises `docs/tasks/` alone, and `:295-303` marks every other above-nitpick `informational` `waived`, so the second class stops the loop instead of being accepted. Sanctioned by ticket `loop-triage-informational-waiver` and recorded as a risk, so noted rather than failed.

**Scope creep** (both dispositioned informational in `review.md`)

5. `vitest.config.ts:7` raises `testTimeout` to 30s for the whole suite; no spec line asks for it.
6. `tests/release-script.test.ts:18,66-69` fixture fix unrelated to any ticket.

**Sanctioned, not reported as failure:** the six role-agent rewrites (`agents/tdd-worker.md` etc.) against `architecture.md:217`, covered by the `loop-agent-schema-dedupe` deviation report.

**Spec silent:** failure-path wording, the 15-minute step timeouts, and the 48-character slug cap are architecture choices with no spec line.

---

- **Standards worst issue:** `README.md:46-58` calls `/effort-loop` one of the "Seven skills", against the `CONTEXT.md` rule that it is "a command, not a skill".
- **Spec worst issue:** the second informational-by-construction class in `spec.md:334` is unimplementable as built, so per spec this loop never reaches the `accepted_for_archival` hand-back for a documentary finding, even though the same document defines that class as acceptable.
