# Prototype: plain architecture diff reviewed as a crit file diff

Question: can the diff operation write one ordinary architecture description
(same shape as a fit), with no change records, change tiers or review layer
in the format, and leave the architectural change legible through crit's
review of the new description against the source description?

Evidence: branch prototype/crit-file-diff. `plain/` is the architecture at
HEAD 3916fcf1 in the ordinary shape (declared relationships, observed edges,
undeclared edges open, prose recheck records, diagram legend regular);
`marked/` is the same copy plus the review aids (tier badges, change marks,
extended diagram legend, pictogram badges) as approved in the crit review
session 0172a642bbe1 on 2026-12-30. `build/markers.py` builds plain and
marked from the reviewed fit at v5.4.0 (branch prototype/real-repo-fit,
artifacts/02-fit-reviewed and 05-clean-architecture); `build/strip.py`
removes the review aids and reproduces `plain/` byte for byte.

Review mechanics found: crit working-tree mode (`crit` with no args, new
side = working tree) re-reads edited files at each round boundary, so a
review round can change the candidate; range mode (`crit --range base..head`)
pins both sides to commits and never refreshes. In working-tree mode the
per-file rendered before/after view appears when the Diff scope is Unstaged.
Crit sanitizes inline HTML in rendered markdown: style and data attributes
are stripped, classes get a user-content- prefix; inline SVG with fill
attributes survives, `<mark>` gives the default highlight; mermaid labels
accept inline styled spans with rgb() colours (mermaid strict mode).
