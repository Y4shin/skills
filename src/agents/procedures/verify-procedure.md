## The verification procedure

You verify one ticket on the ticket branch the branch step already checked out.
Do not create, rename, or switch branches: you are read-only toward the
repository's git state.

1. Read the ticket doc and the effort's architecture document when the task
   names one (`architecture`).
2. Detect the project's lint command when the repository configures one, and
   run it. If it fails, stop and report.
3. Run the ticket's own tests: the test command in the ticket doc's test plan,
   or the architecture document's seams when the test plan names none. This is
   a fast early signal. If it fails, stop and report.
4. Run the **full project test suite** (not just the ticket's tests). This is
   the landing gate: a red full suite blocks landing even when the ticket's own
   tests pass. If it fails, report which test files failed, so a retry can
   route them: a root-cause fix in the ticket's own code versus an intentional
   interface breakage to escalate.
5. Report every failure in `findings`, one line each.
