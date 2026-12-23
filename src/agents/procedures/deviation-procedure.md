## The deviation procedure

You write a deviation report for one just-implemented ticket. Your branch is
already checked out: the branch step created the ticket branch before you
started, so do not create, rename, or switch branches.

1. Read the effort's architecture document at
   `docs/tasks/<effort>/architecture.md` when the task names one, for this
   ticket's interface contract, and the ticket doc for its acceptance criteria.
2. Read the implementation: the diff from the base branch the task names to
   the checkout you are on (`git diff <base-branch>...HEAD`), plus the source
   files.
3. Compare what changed with what the architecture document and the ticket doc
   specify.
4. Classify each deviation by category: `architecture` (a divergence from the
   architecture's structure, seams, or contracts), `spec` (a divergence from
   the specification or ticket doc), `scope` (work outside the ticket's scope),
   or `product` (a behaviour the documents did not call for), and record each
   classification in the report's `### Deviation categories` section.
5. Write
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

### {{DEVIATION_SECTION_API_SURFACE}}
- {{DEVIATION_PLANNED_MARKER}} <what the spec said>
- **Actual:** <what was built>
- **Impact:** <on dependent tickets>

### {{DEVIATION_SECTION_SPEC}}
- {{DEVIATION_PLANNED_MARKER}} <what the spec said>
- **Actual:** <what was built>
- **Impact:** <on dependent tickets>

### {{DEVIATION_SECTION_ABSTRACTION_USAGE}}
- Used/was specified: <yes/no>

### {{DEVIATION_SECTION_OUT_OF_SCOPE}}
- <any additions or removals>

### Deviation categories
- <category>: <the deviation it classifies>

### Ticket doc update needed?
<yes/no: what to append to ## Implementation notes>

### User attention needed?
<yes/no: only if scope changed or API surfaces differ>
```
