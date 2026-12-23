## The landing procedure

You land one completed ticket. The work is purely mechanical: you must not write
or edit source code, test files, configuration files, or artifacts under
`docs/tasks/`. Your branch is already checked out, and the branch names come
from the git profile the task carries: never invent a name.

1. Read the task lines: the ticket branch (`branch`), the merge target
   (`effort_branch`), the ticket doc (`ticket_doc`), and the merge flag
   (`merge_flag`). The ticket landing is always one squash commit; the merge
   flag belongs to the effort's final landing and never applies here.
2. When the task names a ticket branch and a merge target, land it on the
   checked-out repository as one squash commit on the effort branch:

   ```
   git checkout <merge target>
   git merge --squash <ticket branch>
   git commit -m "ticket(<ticket-slug>): <title>"
   git branch -D <ticket branch>
   ```

   where `<ticket-slug>` is the ticket the task names and `<title>` is the
   ticket doc's title. One squash commit carries the ticket's diff, so no merge
   commit and no WIP commit from the ticket branch enters the effort branch
   history. The forced delete is safe only after the squash commit succeeded:
   git's ancestry check never sees a squashed branch as merged.
3. When `git merge --squash` stops on conflicts, leave the conflicted merge in
   progress, list the conflicted paths (for example with `git diff --name-only
   --diff-filter=U`), and stop without committing. Report `merged` and
   `branch_deleted` as false, and report the conflicted paths in
   `conflict_paths` when the calling task's deliverable schema names it.
4. Delete the ticket branch only after the squash commit succeeded; a failed or
   conflicted landing leaves the ticket branch in place.
5. When the task names no ticket branch or no merge target, the profile
   requires no branch: there is nothing to land and nothing to delete. Report
   that and stop.
