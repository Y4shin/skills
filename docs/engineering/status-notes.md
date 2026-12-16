# status-notes

## What it does

`status-notes` is the reference for the one segment of the live status line a
model writes. The line under the operator's prompt is composed in a fixed order:
the phase and position the extension derives from the artifact tree, the
children it is running, and one short note. This skill covers the note.

The tool behind it is `tw_status_note`. One call sets the note; an empty note
clears it. The text is stripped to a single line and cut at 120 characters,
because the surface it lands on is one terminal line shared with the derived
segments. Inside a workflow the note is appended after the derived segment and
after the running children, so it is always last and can never displace a
derived fact. A phase change clears it, opening a phase and the close that ends
one alike, so a note never describes a phase that is no longer open; a nested
discipline that rides an open phase changes no phase, so the note survives it. Outside a workflow skill the
note is the whole line, which is what gives a session in a repository that never
ran `/skill:setup-workflow` a status surface.

The note lives in memory for the process and is never written to disk. Two
agents in one directory cannot collide over it, and no repository needs setup to
have one.

The tool is deliberately not declared to the model. `tw_open` grants it to every
phase, so an open phase calls it directly and `tw_close` takes it back; a
code-execution (codemode) script can call it by name without an open phase, which
is how the line is reachable outside the workflow. It belongs to no phase's
toolset, so granting it can never make a closed skill derive as open.

The skill's own rules: write a note when the line would otherwise say nothing
about the work in flight; phrase it for the operator, in their terms, one thing,
short, present tense; and never use it to restate a derived fact, to narrate a
routine tool call, as a progress bar, as a record, as a question, or as the
place a stuck run is reported.

## When to reach for it

The model reaches for it when a stretch of work has no artifact change to show:
reading a large tree, waiting on a build or a test run, holding for a child agent
to report, doing a review read, narrowing a reproduction. It also applies when
the operator asks what the last segment of the line is for, and when a harness
wants to drive the line from a script. There is rarely anything to type: the
workflow skills reach for it at the moments the note is worth having, and
`/skill:status-notes` loads the guidance directly.

## Common questions

**Why did my note disappear?** A phase opened or closed. Clearing on every phase
change is deliberate: a note describes the work in flight, so it goes when the
phase does. Set it again in the new phase.

**Is it saved anywhere?** No. It is process memory only, so it is gone when the
session ends and no other process sees it. Anything worth keeping belongs in the
artifact the workflow names for it: the ticket doc, the task record, the map
section, the changelog, or a `tw_feedback` row.

**Why is the tool missing from my tool list?** That is the design. It is off by
default so a model doing unrelated work neither sees it nor reaches for it. Open
a workflow phase, or call it by name from a code-execution script.

**Why was my note cut short?** The bound is 120 characters and the text is
flattened to one line first. Shorten the note rather than fighting the bound; a
line the operator cannot read is worse than no note.

**Can a note hide the phase or the counts?** No. The note is the last segment by
construction, appended after the derived segment and the children, so nothing a
model writes can displace a derived fact.

## It's working if

- The line reads as one line in a fixed order: phase and position, then
  children, then the note, separated by `·`.
- A note set during a phase disappears the moment the phase closes or another
  one opens, and the derived segment keeps drawing without it.
- Outside any workflow skill, a note stands alone as the line and clearing it
  leaves no line at all.
- A long or multi-line note arrives as one bounded line rather than as a
  wrapped, multi-row mess.
- A model that is not working the workflow never sees the tool in its list, and
  a phase that opens lists it among the tools the phase now has.
- Nothing under `docs/tasks/` changes when a note is written.
