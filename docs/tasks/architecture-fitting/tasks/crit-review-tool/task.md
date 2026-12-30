---
type: task
subtype: research
title: Evaluate crit as the review surface for architecture artifacts
status: stable
workflow_state: done
blocked_by: []
---

## Question to settle (research)

What is `crit` (https://github.com/tomasz-tomczyk/crit), what can it do in practice, and what would it take to use it as the surface where the operator reviews the architecture capability's artifacts? Install it in the local development environment and inspect it hands-on, not from the README alone.

## Context

The operator settled in `interaction-budget` that an architecture run goes through to completion on its own and that the operator's review of the produced artifact is the one interaction point, run as a review-and-revise loop until the operator is satisfied. The operator wants to do that review in `crit`. Scope for now is the architecture fitting capability. Whether `crit` later serves other parts of the workflow is explicitly out of scope.

## What to establish

- What `crit` is, how it is installed and run, what it needs at runtime (browser, server, editor, account), its licence, its release history, and how active the project is. Cite primary sources.
- The install, done locally: the exact command and location. Keep the repository's tracked files unchanged (no edits to `package.json`, lockfiles or committed config); install into a scratch or cache location, or into an untracked dev-environment location, and state where. Never write into pi's installed package trees (`~/.pi/agent/npm/**`, `~/.pi/agent/git/**`).
- Hands-on behaviour: run `crit` against a copy of a real markdown artifact from the architecture-fitting prototype (branch `prototype/real-repo-fit`, directory `prototype-real-repo-fit/artifacts/`, or a copy of it) and record what a reviewer can actually do: line or region comments, threads, replies, resolution or status, suggested edits, and anything else observed.
- How a review comes back out in a form an agent can consume: the stored format, the CLI commands or an API, whether comments have stable ids, whether the state persists across restarts, and whether everything is local to the repository or leaves the machine.
- Fit against what the architecture review needs: a review spanning several files at once (the root index, each unit file, the report; the assumption list; the inline review notes), repeated revise-and-re-review rounds, and stripping or keeping review markup before a clean architecture is authored.
- Constraints: offline use, no account or cloud requirement, footprint on disk, and anything absent on this machine that installation needs.

## Evidence and method

Record the exact commands run and their output. Distinguish primary-source facts (the project's README, source, releases) from what was observed running it here. Do not commit changes to the repository's tracked files and do not leave scratch installs inside the repository working tree.

## Deliverable and write-back

Write the findings to this task's `## Notes` through `tw_write_task_note`, cited, with the install path and the exact commands to start a review and to read the review back. Write back the short settled answer to the map's `## Decisions so far` through `tw_write_section`, naming `crit-review-tool`, then mark the task done.

## Notes

### What crit is

`crit` (github.com/tomasz-tomczyk/crit, MIT, Go, single binary) is a local review tool: it opens a browser UI on a markdown plan or file, a git/branch diff, a commit range, a PR or MR, a running dev server or a static HTML file, lets a reviewer click lines and leave inline comments, and blocks the agent's foreground command until the reviewer clicks Finish Review. It then prints the unresolved comments as JSON so the agent can act on them, reply, edit the file, and start the next round. Latest tag on origin is `v0.25.1`; the clone built here is `main` at `357ff03` (24 Dec 2026), which reports version `crit dev`. Everything runs locally: a daemon on loopback and JSON review files on disk. Sharing (`crit share`, to crit-web) and PR/MR sync (`crit pull`/`push`) exist but are opt-in and need network or an account.

### Installed here

Built from source with the nix Go 1.26.12: `GOBIN=$HOME/.cache/skills-prototypes/crit/bin go install ./cmd/crit` in the clone at `$HOME/.cache/skills-prototypes/crit/repo`. The binary is 32 MB at `$HOME/.cache/skills-prototypes/crit/bin/crit`. Nothing was written into the repository or into `~/.pi`: no `.crit`, no `.pi/skills`, no `package.json` change. The binary is not on `PATH`; it was always invoked by its full path here.

Name collision on this machine: `/usr/bin/crit` already exists and is the CRIU Image Tool (`crit 4.1.1`, an unrelated shell wrapper). A bare `crit` resolves to that one unless the crit bin directory precedes `/usr/bin` on `PATH`. Worth knowing for any skill or tool that shells out to `crit`.

`crit install pi` (not run) installs three skills into `.pi/skills/` in a project or `~/.pi/agent/skills/` globally: `crit` (user-invoked: "use only when the user explicitly invokes /crit"), `crit-cli` (model-invoked: comment/share/pull/push and the review JSON format) and `crit-story` (story mode for large diffs). `crit check` currently reports Pi as detected without the integration.

### Verified hands-on (not from the README)

Ran against a copy of the architecture prototype's `04-reviewed-diff` artifacts (9 markdown files, 535 lines) in `$HOME/.cache/skills-prototypes/crit/trial/arch`, with a private data root `-o .../crit-data`.

- Start: `crit --no-open -o <data> index.md *.md` spawned the daemon on `127.0.0.1:46363` (session `31a8813f22b3`) and blocked in the foreground. Multi-file review works; a review can carry the root index, every unit file and the report.
- Comment from the agent side (headless): `crit comment --author 'Operator' index.md:12 'body'` printed `Added comment c_5a0755 on index.md:12`; a review-level comment printed `Added review comment r_310581`. Line ranges (`path:15-28`), replies (`--reply-to`), `--resolve`, bulk `--json --file` and `--clear` all exist. `--author 'Pi'` names the agent in replies.
- Read back: `crit comments --json` returns a flat array with `scope` (`line`, `file`, `review`), `id`, `path`, `start_line`, `end_line`, `body`, `anchor` (the text of the commented lines), `author` and timestamps. Unresolved only by default; `--all` adds resolved ones.
- Finish: clicking Finish Review POSTs `/api/finish` to the daemon. The foreground `crit` then exits printing "The review finished with 2 unresolved comments." followed by the unresolved comments as JSON on stdout, the instruction to reply with `crit comment --reply-to <id> --author <name>`, and the exact command for the next round (`crit --session 31a8813f22b3`). stderr carries `approved: false`. When every comment is resolved and the reviewer approves, stdout reads "Review approved. All comments are resolved" and stderr `approved: true`.
- Round two: `crit comment --session <id> --reply-to c_5a0755 --author 'Pi' 'text' --resolve`, then `crit --session <id>` reconnected to the running daemon and blocked for the next finish. The review file recorded `review_round: 2`, the resolved comment as `resolved: true`, `resolved_round: 2`, `carried_forward: true`, and its replies. An edited artifact is picked up between rounds; Crit shows a round-to-round diff (split or unified) of what changed since the previous round.
- Review state: `review.json` in the data root (`reviews/<session>/review.json`), default `$XDG_STATE_HOME/crit` (`~/.local/state/crit`). Shape: `review_comments[]`, `files.<path>.{status, file_hash, comments[{id, start_line, end_line, body, quote, anchor, author, scope, resolved, resolved_round, carried_forward, replies[]}]}`, `cli_args`, `review_round`, `branch`. Comments anchor by quoted text, not only by line number, and a comment marked `drifted: true` means the quoted content moved or changed. Because the review file sits in the state dir (or an `--output` dir) and not in the artifact, review comments never touch the architecture markdown.
- Other commands observed: `crit status --json` (daemon pid and port, session id, review file path), `crit stop --all`, `crit resume`, `crit cleanup`, `crit stats`, `crit check`, `crit config`. `crit plan --name <slug> <file>` is the plan-mode entry for a named plan.
- Customisation: prompt templates for `on_finish_unresolved` / `on_finish_approved` (mode-suffixed `:files` for plan/file reviews, `:diff` for git) can be overridden per project (`.crit.config.json` or `.crit/prompts/`) or per user, and command hooks (`on_finish_*`) run shell scripts with a JSON payload on stdin. Project-level templates and hooks are gated by a trust prompt that blocks Finish until trusted. A tailored finish prompt for the architecture review is therefore possible without changing crit.
- Scripted finish: POST `/api/finish` to the daemon port ends a round without a browser; crit's own server tests use it. Undocumented in the README, useful for automated regression checks.

### Fit notes for the architecture capability

- One crit session holds the whole review set (index, unit files, report), which matches the capability's multi-file artifact.
- The loop is already the shape `interaction-budget` settled: agent produces artifact, reviewer comments in place and finishes, agent reads JSON, replies and revises, repeat until approved. The stock finish prompt names the reply command and the next-round command, so the agent side works without custom glue.
- Comments carry an `anchor` and a `quote`; a revision shifts lines and Crit marks drift, so a corrected artefact can still be matched to the comment that asked for it.
- Inline comments live in the review JSON, not in the markdown; the artifact keeps only what the agent itself writes (the assumption list and inline assumption notes), so no crit markup has to be stripped when the clean architecture is authored.
- The reviewer needs a browser; the agent's side (`crit comment`, `crit comments --json`, `crit status` and the blocking `crit` foreground call) is fully scriptable without one.
- Open points for the `review-process` grilling: whether `crit install pi` is used at all, whether a project-level prompt template carries the architecture review instructions, where the review data root lives for this repo (default XDG or `--output`), and who owns the approve act as the signal that a round is done.

### Where things are

Clone: `$HOME/.cache/skills-prototypes/crit/repo`. Binary: `$HOME/.cache/skills-prototypes/crit/bin/crit`. Trial workspace with the sample review: `$HOME/.cache/skills-prototypes/crit/trial/` (review data in `trial/crit-data`). Daemons stopped with `crit stop --all`.
