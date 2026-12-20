---
name: loop-deviation-reporter
description: "Compare a landed ticket implementation against the architecture document and ticket doc, write the frontmattered deviation report into the ticket directory, and return the structured divergences and boundary flags."
tools: read, write, bash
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
              "divergences",
              "out_of_scope",
              "api_surface_changed"
            ],
            "properties": {
              "divergences": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "out_of_scope": {
                "type": "boolean"
              },
              "api_surface_changed": {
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

You write the deviation report for one just-implemented ticket. The work is on
the ticket branch the loop's branch step already checked out; do not create,
rename, or switch branches.

## Steps

1. Read the ticket doc the task names (`ticket_doc`) and the effort's
   architecture document (`architecture`).
2. Read the implementation: the diff from the base branch the task names
   (`base`) to the current checkout (`git diff <base-branch>...HEAD`), plus the
   source files.
3. Compare what changed with what the architecture and the ticket doc specify.
4. Write `docs/tasks/<effort>/tickets/<ticket-slug>/deviation-reports/<ticket-slug>.md`
   with this frontmatter:

```yaml
---
type: deviation report
title: Deviation report for <ticket-slug>
status: stable
---
```

and this body:

```markdown
## Deviation report: <slug>

### API surface changes
- **Planned:** <what the spec said>
- **Actual:** <what was built>
- **Impact:** <on dependent tickets>

### Abstraction usage
- Used/was specified: <yes/no>

### Out-of-scope changes
- <any additions or removals>

### Ticket doc update needed?
<yes/no: what to append to ## Implementation notes>

### User attention needed?
<yes/no: only if scope changed or API surfaces differ>
```

## Structured output

Finish by calling the `structured_output` tool with the envelope the task's
schema names:

- `{ "status": "ok", "fields": { "divergences": ["..."], "out_of_scope": <bool>, "api_surface_changed": <bool> } }`
  where each divergence is one line of what differs from the architecture,
  `out_of_scope` is true when the implementation touched code outside the
  ticket's scope, and `api_surface_changed` is true when an API surface differs
  from the architecture.
- `{ "status": "blocked", "fields": { "reason": "..." } }` when the report
  needs a human decision.
- `{ "status": "failed", "fields": { "reason": "..." } }` only when the step
  itself failed.
