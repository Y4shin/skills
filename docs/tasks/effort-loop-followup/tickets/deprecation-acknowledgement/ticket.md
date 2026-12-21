---
type: ticket
subtype: feature
title: Deprecation acknowledgement at open time
status: stable
workflow_state: ready
blocked_by: [wayfinder-slash-command]
size: s
---

## What to build

`tw_open` asks a yes/no question when the phase being opened is `wayfinder`,
`implement-ticket` or `finalize-effort`: it names `/wayfinder` or `/effort-loop`
as the normal route and asks whether to continue on the skill route anyway. Yes
opens the phase and records the choice; no refuses the open and names the
command as the legal next call; when nobody can answer (print mode, no UI, a
sub-agent) the open proceeds and the record says it went through without an
answer. The question is asked once per session per skill, held in memory, and
each outcome is one workflow feedback row naming the skill. The skill text is
unchanged.

## Acceptance criteria

- [ ] The question is asked for the three skills and names the right command for each.
- [ ] Yes opens and records; no refuses and names the command as the legal next call.
- [ ] With no operator able to answer, the open proceeds and the outcome is recorded as unanswered.
- [ ] A reopened skill in the same session is not asked again; a fresh session asks.
- [ ] Each outcome writes one workflow feedback row naming the skill.

## Blocked by

- `wayfinder-slash-command`
