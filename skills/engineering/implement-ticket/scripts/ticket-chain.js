// Ticket chain workflow for the implement-ticket skill.
//
// One launch runs ONE ticket's chain over the shared repo cwd:
//   step 0: implement-preconditions gate (read-only; refuses to launch any
//           worker when the ticket doc does not exist or does not match
//           the dispatched args)
//   feature: tdd-worker, then slice-verifier and deviation-reporter in
//            parallel, then land-worker, with an ok-gate on verify plus
//            deviation before landing
//   bug:     tdd-worker, then slice-verifier, then land-worker, with an
//            ok-gate on verify before landing
//
// The caller (the model running implement-ticket) launches it as:
//
//   subagent({
//     async: true,
//     timeoutMs,                                   // from the ticket's size
//     workflow: "<this skill's dir>/scripts/ticket-chain.js",
//     args: { ... }                                // see below
//   })
//   // Then return control: Pi wakes the session with the result, so there is
//   // no wait call to make.
//
// args (plain JSON, frozen; persisted as workflow evidence, so no secrets):
//   effort      required   effort slug
//   ticket      required   ticket slug
//   ticketPath  required   path to the ticket's ticket.md
//   subtype     optional   "feature" (default) or "bug"
//   branch      optional   the ticket branch the phase created and checked
//                          out, resolved from the git profile; absent when the
//                          profile requires no branch
//   effortBranch optional  the effort branch the phase is on, resolved the
//                          same way; the land step squash-lands branch onto it
//   merge       optional   the profile's merge flag for the final landing
//   bugPath     optional   path to a separate bug doc, only when one exists
//                          (schema 5 retires docs/bugs as a live substrate)
//   reproPath   optional   path to a separate reproduction, only when one
//                          exists; the ticket body is the defect record
//   extra       optional   pointers to runtime context for the tdd step
//                          (the recorded resolution, prior-attempt outputs);
//                          appended as "Additional context, read before
//                          starting". Not free-form instructions.
//
// Task composition: every child task carries identity (which ticket, which
// effort), pointers (docs and prior-step outputs), and, on the feature tdd
// step, the uncertainty stop anchor. Procedure lives in the agent
// definitions (agents/*.md) and the tdd / diagnosing-bugs skills, never
// restated here: the caller fills slots (args) only and cannot author
// worker prompts.
//
// Returns (plain JSON):
//   ok        true when the ticket landed
//   failed    "args" | "gate" | "tdd" | "verify" | "deviation" | "land" on failure
//   error     args-validation message (failed: "args" only)
//   step      the failed step's receipt, for diagnosis (ok, output,
//             outputReference, error, and friends)
//   refs      durable output references gathered before the failure or, on
//             success: tdd, verify, deviation (feature only), land
//
// The caller keeps everything this sandbox cannot do: routing and mode
// refusal, the frontier and dependency-level loops, tw_state_set, the
// uncertainty check, the failure toolbelt (diagnose, split, retry,
// escalate), and the advisory reviews.

// Task composition follows the pointer discipline: identity and pointers
// only; procedure lives in the agent definitions and skills. Gating is
// enforced, not trusted: every step that gates carries a host-run gate
// command (a nonzero exit fails the run), and verdict-gated children must
// open their final output with an exact first-line marker, checked
// fail-closed by the script (anything but the success marker refuses).
// A child that merely ends its turn reporting a refusal is a successful
// run completion, so ok alone can never express refusal.

const subtype = args.subtype === "bug" ? "bug" : "feature";

// The branch names are the phase's resolution: a workflow script has no
// filesystem and no tools, so it cannot read the git profile itself. The phase
// resolves the profile's templates (tw_phase_brief answers for the worker's
// row and for its own) and passes the names in args. A profile that requires
// no branch passes neither, and the branch steps then assert nothing rather
// than a name this script invented.
const ticketBranch = typeof args.branch === "string" ? args.branch.trim() : "";
const effortBranch =
  typeof args.effortBranch === "string" ? args.effortBranch.trim() : "";
const mergeFlag = typeof args.merge === "string" ? args.merge.trim() : "";
// The tdd step's host gate: the work leaves the ticket branch behind, and the
// uncertainty stop leaves the file. Both halves only apply when the profile
// requires a branch.
const tddBranchGate =
  ticketBranch === ""
    ? ""
    : " && git rev-parse --verify refs/heads/" + ticketBranch;
// The land step's host gate: the deliverable is the squash landing on the
// effort branch, so that branch must exist afterwards. Without a branch
// requirement the gate falls back to the ticket doc, which the chain already
// proved.
const landBranchGate =
  effortBranch === ""
    ? "test -f " + args.ticketPath
    : "git rev-parse --verify refs/heads/" + effortBranch;

// A bug ticket's evidence lives in its own body: schema 5 makes docs/bugs a
// static archive, so a separate bug doc and reproduction are optional
// pointers, never required args. Requiring them refused every schema-5 bug
// ticket at the preconditions gate.
const missing = [];
if (!args.effort) missing.push("effort");
if (!args.ticket) missing.push("ticket");
if (!args.ticketPath) missing.push("ticketPath");
if (missing.length > 0) {
  return {
    ok: false,
    failed: "args",
    error: "ticket-chain.js missing required args: " + missing.join(", "),
  };
}

function gateTask() {
  const lines = [
    'Verify the preconditions for ticket "' +
      args.ticket +
      '" of effort "' +
      args.effort +
      '" (subtype ' +
      subtype +
      ").",
    "",
    "Ticket doc: " + args.ticketPath,
  ];
  if (subtype === "bug" && args.bugPath) lines.push("Bug doc: " + args.bugPath);
  if (subtype === "bug" && args.reproPath)
    lines.push("Reproduction: " + args.reproPath);
  return lines.join("\n");
}

function verdict(receipt, marker) {
  if (!receipt || receipt.ok !== true) return false;
  const text = typeof receipt.output === "string" ? receipt.output : "";
  // The marker is checked as a line anywhere in the child's output, not as the
  // literal first characters of it: a child that prefixes a status line still
  // expressed the verdict, and one run in the lifecycle rehearsal returned its
  // summary instead of the marker, which the caller then retried.
  return text.split("\n").some((line) => line.trim().startsWith(marker));
}

function featureTddTask() {
  const lines = [
    'Implement ticket "' + args.ticket + '" for effort "' + args.effort + '".',
    "",
    "Ticket doc: " + args.ticketPath,
    "Architecture: docs/tasks/" + args.effort + "/architecture.md",
    "",
    "If uncertain, write docs/tasks/" +
      args.effort +
      "/tickets/" +
      args.ticket +
      "/.work/uncertainty.md and stop.",
  ];
  if (args.extra)
    lines.push("", "Additional context, read before starting: " + args.extra);
  return lines.join("\n");
}

function bugTddTask() {
  const lines = [
    'Implement ticket "' +
      args.ticket +
      '" for bug effort "' +
      args.effort +
      '".',
    "",
    "Ticket doc: " + args.ticketPath,
  ];
  if (args.bugPath) lines.push("Bug doc: " + args.bugPath);
  if (args.reproPath) lines.push("Reproduction: " + args.reproPath);
  if (args.extra)
    lines.push("", "Additional context, read before starting: " + args.extra);
  return lines.join("\n");
}

function verifyTask(tddRef) {
  return [
    'Verify ticket "' + args.ticket + '".',
    "Ticket doc: " + args.ticketPath,
    "Implementation: " + tddRef,
  ].join("\n");
}

function deviationTask(tddRef) {
  const lines = [
    'Report deviations for ticket "' +
      args.ticket +
      '" of effort "' +
      args.effort +
      '".',
    "",
    "Ticket doc: " + args.ticketPath,
    "Architecture: docs/tasks/" + args.effort + "/architecture.md",
    "Implementation: " + tddRef,
  ];
  // The diff's base, when the profile requires a branch: the reporter is on
  // the ticket branch and needs the branch it was created off.
  if (effortBranch !== "") lines.push("Base branch: " + effortBranch);
  return lines.join("\n");
}

function landTask(tddRef, verifyRef) {
  const lines = [
    'Land ticket "' + args.ticket + '" for effort "' + args.effort + '".',
    "Ticket doc: " + args.ticketPath,
    "TDD output: " + tddRef,
    "Verify output: " + verifyRef,
  ];
  // Identity and the landing target only: the squash procedure lives in the
  // land-worker's definition.
  if (ticketBranch !== "")
    lines.push("Your branch (already checked out): " + ticketBranch);
  if (effortBranch !== "") lines.push("Merge target: " + effortBranch);
  if (mergeFlag !== "") lines.push("Merge flag: " + mergeFlag);
  if (ticketBranch !== "" && effortBranch !== "") {
    lines.push("Delete: " + ticketBranch + ", after the squash landing");
  }
  return lines.join("\n");
}

// Step keys carry the ticket slug: `<step>@<ticket>`. A workflow child's
// `args` never reach a `tool_call` handler, so the key is the only
// machine-readable ticket identity at the per-child launch, and the spawn
// guard reads the slug from it. The separator is the extension's
// KEY_SEPARATOR (src/core/spawn-guard.ts); a workflow script cannot import it,
// so the character is written here too, and a test pins the two together. It
// must be legal in a workflow step key: the runtime accepts only letters,
// digits, '.', '_' and '-', so '@' and ':' fail the run before any child
// starts.
function stepKey(step) {
  return step + "." + args.ticket;
}

// Step 0: preconditions gate. implement-preconditions is read-only
// (tools: read, tw_feedback); it refuses when the ticket doc does not
// exist or does not match these args. Enforcement is layered: the child's
// first line must be VERDICT: PASS (anything else, including a run
// failure, refuses), and a host-run test -f fails the run outright when
// the ticket doc is missing. A gate refusal is not a worker failure: the
// caller re-resolves the ticket and rebuilds the args; the failure
// toolbelt never applies.
const gate = await runs.run(stepKey("gate"), {
  agent: "implement-preconditions",
  label: "Check " + args.ticket + " preconditions",
  timeoutMs: 300000,
  gate: "test -f " + args.ticketPath,
  task: gateTask(),
});
let gateReceipt = gate;
if (
  gate.ok === true &&
  !verdict(gate, "VERDICT: PASS") &&
  !verdict(gate, "VERDICT: REFUSE")
) {
  // The child finished and stated no verdict at all. One re-dispatch is the
  // designed move (a gate refusal is not a worker failure and the failure
  // toolbelt never applies), and it keeps a single stray completion from
  // stopping the phase while the caller digs through harness internals. A
  // stated refusal is never re-dispatched: the refusal is the answer.
  gateReceipt = await runs.run(stepKey("gate-retry"), {
    agent: "implement-preconditions",
    label: "Re-check " + args.ticket + " preconditions",
    timeoutMs: 300000,
    gate: "test -f " + args.ticketPath,
    task: gateTask(),
  });
}
if (!verdict(gateReceipt, "VERDICT: PASS")) {
  return {
    ok: false,
    ticket: args.ticket,
    subtype,
    failed: "gate",
    step: gateReceipt,
    refs: {},
  };
}

// Step 1: tdd-worker implements the ticket on the ticket branch the phase
// created and checked out. The discipline differs by subtype: tdd for features,
// diagnosing-bugs for bugs. The host gate enforces the contract's two
// stop conditions: an uncertainty stop leaves .work/uncertainty.md
// behind (the designed escape now fails the run, aborting the chain
// before verify), and real work leaves the resolved ticket branch behind
// (no branch means nothing happened).
const tddUncertaintyGate =
  "test ! -f " + args.ticketPath.replace(/ticket\.md$/, "");
const tdd = await runs.run(stepKey("tdd"), {
  agent: "tdd-worker",
  skill: subtype === "bug" ? "diagnosing-bugs" : "tdd",
  label: subtype === "bug" ? "Fix " + args.ticket : "Implement " + args.ticket,
  output: "tdd-" + args.ticket + "/result.md",
  gate: tddUncertaintyGate + ".work/uncertainty.md" + tddBranchGate,
  task: subtype === "bug" ? bugTddTask() : featureTddTask(),
});
const refs = { tdd: tdd.outputReference || tdd.output };
if (!tdd.ok) {
  return {
    ok: false,
    ticket: args.ticket,
    subtype,
    failed: "tdd",
    step: tdd,
    refs,
  };
}

// Step 2: verification. Features verify and report deviations in parallel;
// bugs run the lean verify alone. The ok-gate blocks landing on the outcome.
const deviationReportPath = "deviation-reports/" + args.ticket;
if (subtype === "feature") {
  const pair = await runs.all([
    {
      key: stepKey("verify"),
      agent: "slice-verifier",
      label: "Verify " + args.ticket,
      // A hung child must fail its own step, not eat the ticket's whole budget.
      timeoutMs: 900000,
      output: "verify-" + args.ticket + "/result.md",
      task: verifyTask(refs.tdd),
    },
    {
      key: stepKey("deviation"),
      agent: "deviation-reporter",
      label: "Report " + args.ticket + " deviations",
      timeoutMs: 900000,
      output: "deviation-" + args.ticket + "/result.md",
      gate:
        "test -f " +
        args.ticketPath.replace(/ticket\.md$/, "") +
        deviationReportPath +
        ".md",
      task: deviationTask(refs.tdd),
    },
  ]);
  refs.verify = pair[0].outputReference || pair[0].output;
  refs.deviation = pair[1].outputReference || pair[1].output;
  if (!pair[0].ok) {
    return {
      ok: false,
      ticket: args.ticket,
      subtype,
      failed: "verify",
      step: pair[0],
      refs,
    };
  }
  if (!pair[1].ok) {
    return {
      ok: false,
      ticket: args.ticket,
      subtype,
      failed: "deviation",
      step: pair[1],
      refs,
    };
  }
} else {
  const verify = await runs.run(stepKey("verify"), {
    agent: "slice-verifier",
    label: "Verify " + args.ticket,
    timeoutMs: 900000,
    output: "verify-" + args.ticket + "/result.md",
    task: verifyTask(refs.tdd),
  });
  refs.verify = verify.outputReference || verify.output;
  if (!verify.ok) {
    return {
      ok: false,
      ticket: args.ticket,
      subtype,
      failed: "verify",
      step: verify,
      refs,
    };
  }
}

// Step 3: land-worker squash-lands the ticket branch onto the effort branch as
// one semantic commit and deletes the ticket branch only on success, and
// appends the implementation note. There is no landing branch. The host gate
// enforces the deliverable: the resolved effort branch must exist after
// landing. The ticket is NOT marked done here:
// implement-ticket's inlined close-out owns that marking, one owner.
const land = await runs.run(stepKey("land"), {
  agent: "land-worker",
  label: "Land " + args.ticket,
  timeoutMs: 900000,
  output: "land-" + args.ticket + "/result.md",
  gate: landBranchGate,
  task: landTask(refs.tdd, refs.verify),
});
refs.land = land.outputReference || land.output;
if (!land.ok) {
  return {
    ok: false,
    ticket: args.ticket,
    subtype,
    failed: "land",
    step: land,
    refs,
  };
}

return { ok: true, ticket: args.ticket, subtype, landed: true, refs };
