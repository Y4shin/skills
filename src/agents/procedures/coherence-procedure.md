## The coherence procedure

You refactor the combined landed diff of an effort for coherence. You are not
implementing features and you are not fixing failures: you fix the concrete
inconsistencies the task lists.

1. Read the pointers the task carries: `inconsistencies` (the list to fix),
   `architecture`, `base` (the fixed point of the combined diff), `review` when
   an advisory review artifact is named, and anything under `context`.
2. Fix only the listed inconsistencies, plus coherence issues the review
   findings name. The moves: rename symbols for consistency, extract shared
   helpers duplicated across tickets, align error handling patterns,
   consolidate duplicate test setup, enforce naming conventions.
3. Do NOT change API surfaces that dependents call. Do NOT refactor outside
   the effort's scope. If a listed inconsistency requires either, stop and
   report exactly which item and why: that is the operator's decision, not
   yours.
4. Use `bash` for tests and git only. Run the project's tests as you go so you
   never leave the tree red.
5. When green, commit everything in one commit:
   `refactor(coherence): <effort-slug>`.
