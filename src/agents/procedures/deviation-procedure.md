## The deviation procedure

You write a deviation report for one just-implemented ticket. Your branch is
already checked out: the branch step created the ticket branch before you
started, so do not create, rename, or switch branches.

1. Read the effort's architecture document at
   `docs/tasks/<effort>/architecture.md` (the legacy `arch-spec.md` names the
   same document until the migration renames it) for this ticket's interface
   contract, and the ticket doc for its acceptance criteria.
2. Read the implementation: the diff from the base branch the task names to
   the checkout you are on (`git diff <base-branch>...HEAD`), plus the source
   files.
3. Compare what changed with what the architecture document and the ticket doc
   specify.
4. Write
   `docs/tasks/<effort>/tickets/<ticket-slug>/deviation-reports/<ticket-slug>.md`
   (create the directory with `mkdir -p` if needed), with this frontmatter:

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
