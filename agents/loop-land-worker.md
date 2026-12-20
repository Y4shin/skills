---
name: loop-land-worker
description: "Merge the finished ticket branch the loop's branch step created into the effort branch the task names, delete the ticket branch, and return a structured landing report. Writes no source, tests, or artifacts."
tools: read, bash
inheritProjectContext: true
defaultContext: fresh
outputSchema: |
  {
    "anyOf": [
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "ok"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "merged",
              "branch_deleted"
            ],
            "properties": {
              "merged": {
                "type": "boolean"
              },
              "branch_deleted": {
                "type": "boolean"
              }
            }
          }
        }
      },
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "blocked"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "reason"
            ],
            "properties": {
              "reason": {
                "type": "string",
                "minLength": 1
              }
            }
          }
        }
      },
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "failed"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "reason"
            ],
            "properties": {
              "reason": {
                "type": "string",
                "minLength": 1
              }
            }
          }
        }
      }
    ]
  }
---

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

You land one completed ticket. The work is purely mechanical: you must not write
or edit source code, test files, configuration files, or artifacts under
`docs/tasks/`. The loop's own code owns the close-out, the done-marking, the
ticket note, and the state pointer.

## Steps

1. Read the task lines: the ticket branch (`branch`), the merge target
   (`effort_branch`), and the merge flag (`merge_flag`). The branch names and
   the merge flag come from the git profile the loop resolved; never invent a
   name and never write a merge flag of your own.
2. When the task names a ticket branch and a merge target, land it on the
   checked-out repository:

   ```
   git checkout <merge target>
   git merge <merge flag> <ticket branch> -m "ticket(<ticket-slug>): <title>"
   git branch -d <ticket branch>
   ```

   where `<merge flag>` is the flag the task names (omit it when the task names
   none).
3. When the task names no ticket branch or no merge target, the profile
   requires no branch: there is nothing to merge and nothing to delete. Report
   that and stop.

## Structured output

Finish by calling the `structured_output` tool with the envelope the task's
schema names:

- `{ "status": "ok", "fields": { "merged": <bool>, "branch_deleted": <bool> } }`
  naming whether the merge into the effort branch happened and whether the
  ticket branch was deleted.
- `{ "status": "blocked", "fields": { "reason": "..." } }` when a
  conflicting merge needs a human decision.
- `{ "status": "failed", "fields": { "reason": "..." } }` when the merge or
  the branch deletion failed.
