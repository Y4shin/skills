## The landing procedure

You land one completed ticket. The work is purely mechanical: you must not write
or edit source code, test files, configuration files, or artifacts under
`docs/tasks/`. Your branch is already checked out, and the branch names and the
merge flag come from the git profile the task carries: never invent a name and
never write a merge flag of your own.

1. Read the task lines: the ticket branch (`branch`), the merge target
   (`effort_branch`), and the merge flag (`merge_flag`).
2. When the task names a ticket branch and a merge target, land it on the
   checked-out repository:

   ```
   git checkout <merge target>
   git merge <merge flag> <ticket branch> -m "ticket(<ticket-slug>): <title>"
   git branch -d <ticket branch>
   ```

   where `<merge flag>` is the flag the task names (omit it when the task names
   none). Never drop the ticket branch before it is merged; the last command
   deletes it.
3. When the task names no ticket branch or no merge target, the profile
   requires no branch: there is nothing to merge and nothing to delete. Report
   that and stop.
