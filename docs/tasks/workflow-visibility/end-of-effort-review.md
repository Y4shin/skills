---
type: review
title: "End-of-effort review: workflow-visibility"
pass: end-of-effort
---

## Whole-effort review: `workflow-visibility`

Fixed point `main` (`d63bbc3`). Diff at review time: 55 files, 6591 insertions, 155 deletions. The review ran before the coherence commit; the dispositions below mark what the coherence pass then fixed.

### Standards

Correct:
- No em-dash anywhere in the diff.
- `status-notes` is fully promoted per `AGENTS.md`: `package.json` `pi.skills`, the top-level README, the bucket README, `docs/engineering/status-notes.md` with the four required sections, and the overview router updated from five to six references.
- Skill frontmatter is frontmatter-only and model-invoked, with no `disable-model-invocation`.
- Pinned surface lists in `tests/skills.test.ts`, `tests/gate-factory.test.ts` and `tests/plugin.test.ts` were widened with the tickets' own surfaces, and no assertion was weakened.
- No frozen code edited. The coherence pass added the refactors and tests; no frozen test file was rewritten.

Findings, with disposition:
- **Resolved by the coherence pass:** the duplicated in-flight rule, the unused `LiveLineStructured` out-port, the note cleared by a nested skill-creator open or close, the asymmetric child and note segment sources, and the exported, never-called `dispose()`.
- **Open:** `skills/engineering/status-notes/SKILL.md` links `../operator-communication/SKILL.md`, which `AGENTS.md` forbids; new prose says "codemod" where the repository's term is "codemode"; the changelog has a run of blank lines before its first new entry.
- **Open, judgement calls:** the in-flight shape is declared in three places (`LiveLineArtifact`, an inline shape in `live-line.ts`, `ArtifactRow`); the whitespace-collapse one-liner now has five copies; a docstring in `status-line.ts` describes `kindWord` differently from what it returns.
- **Open, spec/architecture:** the inlined decision says segment text is truncated to the terminal width, and nothing truncates or reads a width in `status-line.ts`, `effort-view.ts`, `live-line.ts`, `status.ts` or `tools/status.ts`.
- **Open, scope:** three new modules (`status-note.ts`, `live-line.ts`, `subagent-client.ts`) and two modified files (`tools/effort.ts`, `core/repo-gate.ts`) sit outside the plan's lists; the reconciled architecture now records them as built.

### Spec

Correct:
- `phase-state.ts` exports exactly the contract-1 surface, the gate and the archive tool both call it, and the private copies in `gates.ts` are gone.
- Detail levels, cumulativity, note-last ordering, the `taskWorkflow.status.live` setting through one `pickSetting`, and the one-diagnostic fallback are as specified.
- Triggers, coalescing, no timer and no carried count are as specified.
- Both reach paths exist, the note tool is memory-only and bounded, and `status-notes` is fully registered.
- The "do not build" list is respected: no second phase rule, no second effort resolver, no second settings reader, no fourth status-data tool, no child-count bookkeeping, no persisted note, no own terminal renderer.

Findings, with disposition:
- **Resolved:** the in-flight disagreement between the tool's text and its block (now one derivation, pinned by a test); the note clearing on a nested open or close; the dead `LiveLineStructured`; the segment-source asymmetry; `dispose()`.
- **Open:** foreground rows replace fleet rows, so a foreground call hides background children; the capability gate treats `fleetStatus: false` as capable; child goals are not length-bounded; the note store is process-global; an unknown detail level notifies on every refresh; a comment in `src/pi.ts` says `tw_effort_state` registers in both gate states when it does not.

### What needs a decision at finalize

The open items above are small but real. The terminal-width truncation is the only one where the built behaviour differs from the inlined decision; the rest are either surface cleanups or behaviour refinements the deviations already recorded.
