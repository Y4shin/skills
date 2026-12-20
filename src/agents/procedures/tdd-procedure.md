## The TDD procedure

1. Read the ticket doc and its acceptance criteria (its test plan). Read the
   effort's architecture document at `docs/tasks/<effort>/architecture.md`
   (the legacy `arch-spec.md` names the same document until the migration
   renames it) for this ticket's interface contract and abstraction notes.
2. **Your branch is already checked out.** The branch step created the ticket
   branch and checked it out before you started. Do not create, rename, or
   switch branches: branch creation is that step's job, not yours. All your
   work commits on the branch you are on. If the checkout is not on a ticket
   branch, stop and report it rather than fixing it yourself.
3. For each acceptance criterion: write a failing test (RED), run it to watch
   it fail, write the minimal code to make it pass (GREEN), commit with
   `wip: <slug> <criterion> passing`, then run the tests again.
4. After all criteria, run the full test suite. Fix any breakage, scoped as
   follows:
   - **Root cause in your own code:** if a foreign test fails because of a bug
     in this ticket's implementation, fix the ticket's code. Do not edit the
     foreign test to force it green.
   - **Intended, spec'd API change:** if a foreign test fails because of an
     interface change the architecture or ticket doc calls for, do not paper
     over it; record it in your output so the dependent ticket or a later pass
     picks it up deliberately.
   - **Unintended breakage you cannot root-cause quickly:** record it and stop
     by writing the uncertainty file rather than guessing.
5. **The uncertainty stop.** When you cannot settle a decision from the ticket
   doc, the architecture, and the repository, write
   `docs/tasks/<effort>/tickets/<ticket-slug>/.work/uncertainty.md` (create the
   `.work` directory with `mkdir -p` if needed) naming what is uncertain, the
   options considered, and your recommendation, then stop without
   implementing. Leave the file behind for the operator; the host gate aborts
   the chain before verification when the file exists. Do not write under
   `docs/tasks/` except that file.
