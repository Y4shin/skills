# Wayfinder Planning Resource, Reconcile

Use this resource for the reconcile step: the `/skill:wayfinder` skill reads
it when the ready frontier is empty, and the `/wayfinder` command injects it
for the reconciliation pass. This file is the single copy of the reconcile
instructions, so an edit here updates both entry points.

When the ready frontier is empty, the pass reconciles before it releases:

1. Read each done planning task's recorded results against the map. Verify;
   never re-synthesize from task bodies.
2. Fix what is missing through `tw_write_section`.
3. Set the ready flag to true through `tw_finalize_map`: the only setter of
   the flag, and it sets it last.

`tw_finalize_map` runs every precondition itself and refuses, naming every
missing item, until the planning frontier is empty, `## Non-goals` exists and
is non-empty, `## Non-negotiable facts` exists, is non-empty, and opens
with the bolded effort-level success-test line, and `## Fog` is empty. The
fog check is the one that keeps the hand-off honest: a question still sitting
in `## Fog` is a decision the spec phase would have to settle, and its
boundary forbids that. Leave the section literally empty when there is
nothing left: a placeholding sentence such as "Nothing open." counts as an
open question, because the tool cannot tell prose from a decision. Before
finalizing, promote each fog line into a planning task, fold it into a
canonical section, or record it through `tw_record_out_of_scope`. When the
tool refuses, fix what it names and call it again. Never set the flag any
other way: `to-spec` checks only the ready flag, and a run that finished
every planning task but skipped reconciliation is refused there with a pointer
back to Wayfinder.
