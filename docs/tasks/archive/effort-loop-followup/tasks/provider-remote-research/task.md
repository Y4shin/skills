---
type: task
subtype: research
title: How the remote is read, which provider it names, and what tooling exists to open a pull request
status: deprecated
workflow_state: done
blocked_by: []
---

## The question

What does the repository know about its git remote today, which hosting
provider does it name, and what tool is available to open a pull request without
extra setup?

## What it unblocks

`provider-finalization`, the grilling that decides the PR-mode finalization.

## Trusted sources

The repository: `src/core/repo-gate.ts` (`walkToGitRoot`, the origin URL
normaliser), `src/core/git-profile.ts` (`TrunkSettings`, `TrunkMergeMode`,
`trunkMerge: "local" | "handoff"`), `src/loop/git.ts`, `src/loop/closeout.ts`,
and `docs/git-workflows.md`. The local environment: which git hosting CLI is
installed and authenticated (`gh --version`, `gh auth status`), and the remote
URLs of the repositories this operator works in.

## Evidence required

- How the origin URL is normalised today and whether a hostname can be read from
  it (including self-hosted forms such as `ssh://git@host:port/...` and
  multiple remotes).
- Exactly what `trunkMerge: "handoff"` does now: what it skips, what it pushes,
  and what it prints.
- Which hosting provider the operator's repositories actually name, and which
  CLI or API is installed and authenticated on this machine to open a pull
  request.
- Which provider the recommendation covers first, and where the seam for a
  second provider sits.

## Likely dependent tasks

`provider-finalization`, and the fog line about the settings seam.

## Notes

## Findings

Sources: `src/core/repo-gate.ts` (`walkToGitRoot`, `readOriginRemote`,
`normalizeRemote`), `src/core/git-profile.ts`, `src/loop/git.ts`,
`src/loop/closeout.ts`, `docs/git-workflows.md`,
`skills/engineering/finalize-effort/SKILL.md`, `tests/repo-gate.test.ts`, and
commands run in the checkout: `git remote -v`, `gh --version`,
`gh auth status`, a check for `glab`/`tea`/`hub`/`lab`.

**Reading the origin (high).** `readOriginRemote` reads only `origin`: it
parses `.git/config`, falls back to `git remote get-url origin` for a worktree,
and caches per repo root. `normalizeRemote` produces a lowercased
`host/org/repo` string (strips scheme, user, numeric port, `.git`, trailing
slash, collapses the SSH colon). The host is the first segment, but no exported
helper returns the host alone.

**What `handoff` does today (high).** The setting `taskWorkflow.git.trunkMerge`
is `local` (default) or `handoff`. `handoff` is prose in the
finalize-effort skill, not code: it does not merge, does not delete the effort
branch, pushes the effort branch when the push policy names a command, and
prints the pull request instruction. No `gh` or API call exists in the source.

**The operator's remotes and tooling (high).** This repo's origin is
`https://github.com/Y4shin/skills.git`. Across `/home/patric/Projects`: 27
GitHub repos and 8 Codeberg repos, no GitLab or Bitbucket. `gh` 2.106.1 is
installed and authenticated for github.com as `Y4shin` with the `repo` scope.
No `glab`, `tea`, `hub` or `lab` on PATH and no Codeberg token configured.

## Recommendation

Ship GitHub first: 27 of 35 repositories and this repo itself, with `gh`
installed and authenticated (medium-high confidence). Introduce a provider seam
keyed on the normalised origin's host segment, exposing provider detection and
an open-pull-request operation; `readOriginRemote` and `normalizeRemote`
already supply everything but the host split. An unrecognised host keeps
today's print-the-instruction fallback. `trunkMerge` validation and
`PhaseBrief` need no shape change.

## Unresolved

Self-hosted host recognition, multiple remotes (only `origin` is read today),
whether PR creation runs from a skill step, a tool, or a git module, Codeberg
authentication for a second provider, and whether the push policy gates the
pull request as it gates the push.
