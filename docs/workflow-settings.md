# Workflow settings

The task workflow reads its settings under `taskWorkflow` from Pi's two
settings files: the project file `.pi/settings.json`, committed with the
repository, and the global file `~/.pi/agent/settings.json`. The project file
wins over the global file key by key, and the built-in default comes last.
Unless a key says otherwise below, a malformed value is one diagnostic: the
value falls back to its default and the workflow carries on.

## The command config (`taskWorkflow.commands`)

The command gate runs the repository's declared commands as a mechanical check
on every ticket. Declare them in the project settings:

```json
{
  "taskWorkflow": {
    "commands": {
      "typecheck": "npm run typecheck",
      "lint": "npm run lint",
      "test": { "command": "npm test", "timeout": 600 },
      "format": null
    }
  }
}
```

- Each entry maps a command name to either a command line string or an object
  `{ "command": "...", "timeout": 600 }`, where `timeout` is in seconds. There
  is no setup command and no environment block.
- Commands run in the settings file's JSON key order. A name that is a
  canonical array index (`0` to `4294967294`) is diagnosed, because
  `JSON.parse` moves such keys to the front and the file order would not hold;
  names such as `01`, `-1` and `1.5` are ordinary names.
- The conventional names are `typecheck`, `lint`, `test` and `format`. When
  one of them is missing, the gate carries a one-line warning shown to the
  operator and to the implementation agent; assigning `null` to the name
  silences it. A malformed entry for a conventional name still warns; only
  `null` silences.
- A malformed entry (an empty command line, a non-string `command`, a
  non-positive or non-finite timeout, or any other value) is diagnosed and
  skipped. A `taskWorkflow.commands` block that is not an object is diagnosed
  and reads as absent.
- The shared settings reader reads both files, so a global-only
  `taskWorkflow.commands` entry is honoured too: project entries come first in
  the project file's key order, then global-only entries in the global file's
  key order. A name both files carry appears once, at the project's position,
  with the project's value; a malformed project entry is skipped and still
  shadows the global entry of the same name. Per-project command config
  belongs in the committed project file.

Zero runnable entries stops the loop before the ticket chain creates a branch
or dispatches an implementation worker, with the gate's recommended commands
(`typecheck: npm run typecheck`, `lint: npm run lint`, `test: npm test`,
`format: npm run format`) and a message naming `.pi/settings.json`; the loop
never writes the config. An all-`null` config also has zero runnable entries,
so the ticket chain stops there, while the close-out CI gate falls back to its
single-command heuristic when no config exists.

The gate is a step of the per-ticket chain, placed after the tdd step and
before the verify dispatch. A failing command is a repair trigger: the chain
dispatches the bounded mechanical repairer (`loop-repairer`) through the repair
gateway with the gate failure brief and the gate record, commits its accepted
paths, and re-runs the gate with the same implementation result. Repeated
failures therefore climb the escalation ladder once the rung's shared
per-attempt recovery allowance (two actions across verifier feedback, deviation
send-back, and repair) or the remaining wall-clock budget is spent. A short
output rides in the brief; a longer one keeps its first lines inline and writes
the full output to a file under the OS temporary directory
(`task-workflow-gate/<effort>/<ticket>/<name>.log`), not under the effort's
`.work/`. When that file cannot be created or written, the gate keeps the head
lines inline and omits the path: the record still carries the command's name,
its exit status and its first lines, so the rung ends with its row and the loop
writes its report instead of the write error escaping the run. The gate's
results are carried into the briefs of the repairer, of the agents that review
the ticket after the gate (verify, deviation and landing), of the ladder's
diagnostic agent, and of the advisory reviewer and the effort reviewer, so they
know the commands ran and do not re-run them. The close-out CI gate reads the
same config when it exists, and falls back to its single-command heuristic when
it does not.

### Repository commands and personal loop settings

The committed project file `.pi/settings.json` carries this repository's
command configuration and nothing else: `typecheck`, `typecheck:tests`, `test`
with a 600 second timeout, `lint: null`, and `format` running the non-mutating
`npm run format:check`. Because the file is committed, every clone and every CI
run uses the same commands.

Personal loop settings belong in the global file `~/.pi/agent/settings.json`
instead, for example a different `taskWorkflow.loop.ticketBudget` from the
default 5:

```json
{
  "taskWorkflow": {
    "loop": {
      "ticketBudget": 8
    }
  }
}
```

Committed project commands and global personal loop settings coexist: the
reader reads both files, project keys win key by key, and a key only the global
file sets, such as a personal `ticketBudget`, still applies. There is no third
local project settings path, so a personal override placed in the project file
would be committed and shared with everyone.

## The per-role model map (`taskWorkflow.models`)

One map from a role name to a model id string, in the same shape and read
through the same settings reader as `taskWorkflow.commands`:

```json
{
  "taskWorkflow": {
    "models": {
      "loop-tdd-worker": "anthropic/claude-sonnet-4-5",
      "loop-slice-verifier": "anthropic/claude-sonnet-4-5"
    }
  }
}
```

The workflow passes an entry as the `model` on the sub-agent request for the
sixteen roles the loop dispatches itself, keyed by the exact agent names it
already uses:

`loop-tdd-worker`, `loop-slice-verifier`, `loop-deviation-reporter`,
`loop-land-worker`, `loop-ci-fixer`, `loop-harvest-worker`,
`loop-architecture-reconciler`, `loop-advisory-reviewer`,
`loop-coherence-refactorer`, `loop-test-runner`, `loop-effort-reviewer`,
`loop-triage`, `loop-pr-writer`, `loop-diagnostic`, `loop-split`, and
`loop-repairer`.

The `/wayfinder` command's background children go through pi-subagents' `worker`
agent, so `taskWorkflow.models.worker` sets their model through the same lookup.

No default model ids ship: a role with no entry resolves as it does today, a
map entry wins for the role it names, and an explicit `model` on a composed
request wins over the map. An entry is the model id string alone, with no
thinking level. A non-string value such as `null`, a blank string, or an entry
object resolves as no entry. The shared reader's diagnostics for this key are
not shown to the operator: a malformed `taskWorkflow.models` block, an
integer-like role name, or a malformed entry is dropped without a warning, so
the role silently dispatches as it does today.

The key is read through the shared settings seam over both files, so a global
entry in `~/.pi/agent/settings.json` applies everywhere, and a project entry
would also set the model and win over global, with no guard and no warning.
Per-user model choice belongs in the global file; per-project command config
belongs in the project file. Skill-facing agents (research, prototype and the
rest the main-thread model dispatches through sub-agents) keep
`subagents.agentOverrides.<name>.model` for their model; the map covers the
roles the loop dispatches itself.

## The loop block (`taskWorkflow.loop`)

The loop reads its keys from the same `taskWorkflow` settings seam.

```json
{
  "taskWorkflow": {
    "loop": {
      "ticketBudget": 5,
      "ladder": {
        "rungTwoMultiplier": 1.5,
        "redeployMinPercent": 100,
        "redeployMaxPercent": 150,
        "sizeMinutes": { "s": 15, "m": 30, "l": 45, "xl": 60 }
      }
    }
  }
}
```

- **`taskWorkflow.loop.ticketBudget`** is the ceiling on tickets the effort
  loop may create after the first review, default 5. It must be a non-negative
  integer; a malformed value is one diagnostic and falls back to 5. A review
  round creates at most the remaining allowance. The loop stops for budget
  and hands the effort back only when triage proposes more tickets than the
  remaining allowance permits, including a spent budget with proposals. When
  the proposals fit the allowance, including a spent budget with no new
  proposals, the round proceeds through the existing follow-up,
  waived-disposition, loopback, and acceptance outcomes.
- The ticket escalation ladder's light settings sit beside
  `taskWorkflow.loop.ticketBudget`, nested under `taskWorkflow.loop.ladder`:
  - **`rungTwoMultiplier`** is rung 2's wall-clock multiplier over the original
    budget, default 1.5.
  - **`redeployMinPercent`** and **`redeployMaxPercent`** bound the redeploy
    budget as percentages of the original budget, default 100 and 150. A
    redeploy budget is clamped inside that window in code.
  - **`sizeMinutes`** maps a ticket size to the rung 1 wall-clock budget in
    minutes, default s 15, m 30, l 45, xl 60.

The defaults are `rungTwoMultiplier` 1.5, `redeployMinPercent` 100,
`redeployMaxPercent` 150, and `sizeMinutes` s 15, m 30, l 45, xl 60.

- Rung 1 runs at the ticket size's `sizeMinutes` wall-clock budget.
- Rung 2 runs at `rungTwoMultiplier` times the original budget.
- Rung 3 dispatches the diagnostic agent (`loop-diagnostic`), whose three
  outcomes are redeploy, escalate, or split.
- A redeploy runs as rung 4 at a budget between `redeployMinPercent` and
  `redeployMaxPercent` percent of the original budget, clamped in code, with an
  automatic escalation if it fails.
- A split runs through the split agent (`loop-split`). A verifier refusal
  feeds its findings back to the implementation worker and repeats
  implementation, command gate, and verification within the rung's recovery
  allowance of two automated recovery actions; when that allowance or the
  rung's remaining wall-clock budget is spent, the refusal climbs with the
  findings in the failure detail. A blocked or cancelled verifier dispatch
  remains a refused stop, and a missing verdict marker still gets one retry.
- A deviation is recorded in the deviation ledger rather than stopping the
  chain, and the deviation step runs for bug tickets as well as feature
  tickets. A spirit contradiction with a feasible, justified in-scope fix
  consumes one recovery unit and sends the work back to the implementation
  worker with guidance; an infeasible or unjustified one climbs with the
  deviation and the feasibility justification as failure detail. Deviation
  rows are excluded from spend totals and resume selection.
- The recorded deviations travel to later tickets and the reviewing steps
  (implementation, verification, the deviation reporter, the reconciler, the
  advisory and effort reviewers, and triage) through the volatile
  `deviations` task-layer pointer, computed from the ledger at dispatch time.
  The end-of-effort report, the hand-back summary and timeline entry, and the
  finalize review body each render one deviations section from the ledger, and
  the hand-back's operator list names the deviations decision beside
  changesets, archive, and landing.
- A failing command gate, a refresh conflict, and a landing conflict go to
  the bounded mechanical repairer (`loop-repairer`) within the same recovery
  allowance and the remaining rung budget; the loop commits the accepted
  paths, continues a conflicted rebase, re-runs the gate and verification when
  source changed, retries the landing, and records one `repair` journal row. A
  landing retry that finds the ticket diff already applied treats it as merged
  and deletes the ticket branch only on success. A repairer that reports the
  failure unrepairable, or a conflict that exhausts the allowance, aborts the
  rebase or landing merge cleanly and climbs with its failure detail, and one
  that needs another ticket's contract records a deviation and climbs without
  applying it. Closeout CI fix-forward writes the same repair row with trigger
  `ci` while keeping its one-fix-forward bound and `ci-red` stop. The loop
  report renders the repair count and outcome summary at report level, after
  the deviations section and before the budget line, and repair rows are
  excluded from spend totals and resume selection.
- A rung's wall-clock budget bounds the whole attempt: the time spent in the
  tdd loop, the command gate, and every dispatch in the attempt is deducted
  from it, and each later dispatch receives what remains as its timeout instead
  of the full rung budget. When the budget is spent before a step starts, the
  attempt climbs the ladder; a blocked or cancelled verification does not
  climb.
- The ladder's position for a ticket sits in the run journal for resume; the
  final hand-back offers redeploy, split, or return to planning, leaves the
  ticket in progress, and stops the loop. Re-running `/effort-loop` after the
  hand-back takes the redeploy option: the ticket gets one more dispatched run
  at rung 4 on the clamped 100 percent base budget, and a failed redeploy ends
  the ladder at the operator without dispatching again.
- The journal is `docs/tasks/<effort>/.work/journal.jsonl`, an absent-safe
  record that governs which ticket and rung resume (no file means rung 1);
  clearing this ticket's `rung` rows there starts the ticket again at rung 1,
  and its `dispatch` rows carry its spend record.

A malformed ladder setting is diagnosed and falls back to its default: a
non-object `ladder` or `sizeMinutes` block, a non-number, non-finite or
non-positive value, or `redeployMinPercent` greater than `redeployMaxPercent`
(in which case both percentages reset to their defaults together). The
diagnostics ride the report's budget diagnostics.

## Related settings

The git profile keys (`taskWorkflow.git.profile`, `taskWorkflow.git.trunk` and
`taskWorkflow.git.trunkMerge`) live in [the git workflow
page](./git-workflows.md). The repo gate keys (`taskWorkflow.disableOnRepo` and
`taskWorkflow.enable`) live in [the repo gating page](./repo-gating.md).
