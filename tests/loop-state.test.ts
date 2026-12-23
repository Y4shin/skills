/**
 * The pure loop state module: the three derived states, the mechanical
 * preflight holds, the next eligible ticket with the level barrier, and the
 * budget count. Every fixture is a schema-5 tree on disk read through the
 * artifact scan; nothing here is stored in the state file.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { dump } from "../src/core/frontmatter.js";
import {
  loopFacts,
  loopRoot,
  loopStateHolds,
  loopStateOf,
  nextTicket,
  preflightHolds,
  ticketsCreatedAfterFirstReview,
} from "../src/core/loop-state.js";
import { scanMemo } from "../src/tools/support.js";

let repo: string;

function writeEffort(
  slug: string,
  files: Record<string, { data: Record<string, unknown>; body?: string }>,
  opts: { archived?: boolean } = {},
): void {
  for (const [name, doc] of Object.entries(files)) {
    const base = opts.archived
      ? join(repo, "docs", "tasks", "archive", slug)
      : join(repo, "docs", "tasks", slug);
    const path = join(base, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      dump({ data: doc.data, body: doc.body ?? "\n" }),
      "utf-8",
    );
  }
}

const map = () => ({
  data: { type: "map", title: "Map", ready_for_spec: true, status: "stable" },
});
const spec = () => ({
  data: { type: "spec", title: "Spec", status: "stable" },
});
const architecture = (status = "stable") => ({
  data: { type: "architecture", title: "Architecture", status },
});
const ticket = (
  slug: string,
  workflowState: string,
  extra: Record<string, unknown> = {},
) => ({
  data: {
    type: "ticket",
    subtype: "feature",
    title: slug,
    status: "stable",
    workflow_state: workflowState,
    blocked_by: [],
    ...extra,
  },
});

function factsOf(slug: string) {
  return loopFacts(scanMemo(repo)(), join(repo, "docs", "tasks", slug), false);
}

function rootOf(schemaVersion: number | null = 5) {
  return loopRoot(scanMemo(repo)(), schemaVersion);
}

beforeAll(() => {
  repo = join(
    tmpdir(),
    `loop-state-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(join(repo, "docs", "tasks"), { recursive: true });
  writeFileSync(
    join(repo, "docs", "tasks", "state.yaml"),
    "schema_version: 5\nmap: deriving\n",
    "utf-8",
  );

  // Every ticket done, a finalize review exists without the marker.
  writeEffort("ready-for-review", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "review.md": {
      data: { type: "review", title: "Review", dispositioned: true },
    },
    "tickets/one/ticket.md": ticket("one", "done"),
  });

  // Every ticket done, the review carries the accepted-for-archival marker.
  writeEffort("accepted", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "review.md": {
      data: {
        type: "review",
        title: "Review",
        dispositioned: true,
        accepted_for_archival: true,
        reconcile: "none: no code changed",
      },
    },
    "tickets/one/ticket.md": ticket("one", "done"),
  });

  // Every ticket done, an advisory review exists but the finalize review has no marker.
  writeEffort("advisory-only", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "end-of-effort-review.md": {
      data: { type: "review", title: "Advisory", pass: "end-of-effort" },
    },
    "review.md": {
      data: { type: "review", title: "Review", dispositioned: true },
    },
    "tickets/one/ticket.md": ticket("one", "done"),
  });

  // One open ticket: the open-tickets state.
  writeEffort("open", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "ready"),
  });

  // A deprecated ticket counts as done.
  writeEffort("deprecated-done", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "done", { status: "deprecated" }),
    "review.md": {
      data: { type: "review", title: "Review", accepted_for_archival: true },
    },
  });

  // Preflight: a healthy feature effort with a ready ticket.
  writeEffort("healthy", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "ready"),
  });

  // Preflight cases, one defect each.
  writeEffort("done-ticket", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "done"),
  });
  writeEffort("blocked-ticket", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "blocked"),
  });
  writeEffort("human-ticket", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "ready", { mode: "human" }),
  });
  writeEffort("wrong-subtype", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/one/ticket.md": ticket("one", "ready", { subtype: "research" }),
  });
  writeEffort("no-arch", {
    "map.md": map(),
    "spec.md": spec(),
    "tickets/one/ticket.md": ticket("one", "ready"),
  });
  writeEffort("draft-arch", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture("draft"),
    "tickets/one/ticket.md": ticket("one", "ready"),
  });
  writeEffort("bug-only", {
    "map.md": map(),
    "spec.md": spec(),
    "tickets/fix/ticket.md": ticket("fix", "ready", { subtype: "bug" }),
  });
  writeEffort(
    "archived-effort",
    {
      "map.md": map(),
      "spec.md": spec(),
      "architecture.md": architecture(),
      "tickets/one/ticket.md": ticket("one", "ready"),
    },
    { archived: true },
  );

  // Level selection: two ready tickets in level 0.
  writeEffort("two-ready", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/alpha/ticket.md": ticket("alpha", "ready"),
    "tickets/beta/ticket.md": ticket("beta", "ready"),
  });

  // Level barrier holds: level 0 has an unfinished alpha, level 1's gamma is
  // ready on its own blocker (beta done) but the lower level is unfinished.
  writeEffort("barrier-hold", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/alpha/ticket.md": ticket("alpha", "ready"),
    "tickets/beta/ticket.md": ticket("beta", "done"),
    "tickets/gamma/ticket.md": ticket("gamma", "ready", {
      blocked_by: ["beta"],
    }),
  });

  // Level barrier passes once level 0 is done.
  writeEffort("barrier-pass", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/alpha/ticket.md": ticket("alpha", "done"),
    "tickets/beta/ticket.md": ticket("beta", "done"),
    "tickets/gamma/ticket.md": ticket("gamma", "ready", {
      blocked_by: ["beta"],
    }),
  });

  // An in-progress ticket in level 0 is resumed before a ready sibling.
  writeEffort("resume", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/alpha/ticket.md": ticket("alpha", "ready"),
    "tickets/beta/ticket.md": ticket("beta", "in-progress"),
  });

  // Budget count: the first review created one and two; three, four, and five
  // are the effort's original pre-review tickets.
  writeEffort("budget-count", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "end-of-effort-review.md": {
      data: {
        type: "review",
        title: "Advisory",
        pass: "end-of-effort",
        dispositioned: true,
      },
      body: "\n## Dispositions\n\n- advisory: informational (accepted)\n",
    },
    "review.md": {
      data: { type: "review", title: "Review", dispositioned: true },
      body:
        "\n## Dispositions\n\n" +
        "- First finding: ticket `one` (severity: major)\n" +
        "- Second finding: ticket `two` (severity: minor)\n" +
        "- Third finding: informational (accepted)\n",
    },
    "tickets/one/ticket.md": ticket("one", "done"),
    "tickets/two/ticket.md": ticket("two", "done"),
    "tickets/three/ticket.md": ticket("three", "ready"),
    "tickets/four/ticket.md": ticket("four", "ready"),
    "tickets/five/ticket.md": ticket("five", "done"),
  });

  // First round of the review loop: no review artifact exists yet, and the
  // ticket the review created is marked as such.
  writeEffort("budget-first-round", {
    "map.md": map(),
    "spec.md": spec(),
    "architecture.md": architecture(),
    "tickets/original/ticket.md": ticket("original", "done"),
    "tickets/created/ticket.md": ticket("created", "ready", {
      review_created: true,
    }),
  });
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

// ─── State derivation ─────────────────────────────────────────────────────────

describe("the three loop states derive from the artifact tree alone", () => {
  test("an unfinished ticket is the open-tickets state", () => {
    const facts = factsOf("open");
    expect(loopStateOf(facts)).toBe("open-tickets");
    expect(loopStateHolds(facts)).toEqual(["tickets-unfinished"]);
  });

  test("all tickets done with no marker is the ready-for-review state", () => {
    const facts = factsOf("ready-for-review");
    expect(loopStateOf(facts)).toBe("ready-for-review");
    expect(loopStateHolds(facts)).toEqual(["not-accepted-for-archival"]);
  });

  test("an effort with no review and every ticket done reports no-review", () => {
    // Use the done-ticket effort: it has no review artifact.
    const facts = factsOf("done-ticket");
    expect(loopStateOf(facts)).toBe("ready-for-review");
    expect(loopStateHolds(facts)).toEqual(["no-review"]);
  });

  test("the accepted-for-archival marker on the review artifact is the terminal state", () => {
    const facts = factsOf("accepted");
    expect(loopStateOf(facts)).toBe("accepted-for-archival");
    expect(loopStateHolds(facts)).toEqual([]);
  });

  test("the advisory review never carries the marker", () => {
    const facts = factsOf("advisory-only");
    expect(loopStateOf(facts)).toBe("ready-for-review");
  });

  test("a deprecated ticket counts as done", () => {
    expect(loopStateOf(factsOf("deprecated-done"))).toBe(
      "accepted-for-archival",
    );
  });

  test("resuming in each state derives the same state and writes nothing", () => {
    const statePath = join(repo, "docs", "tasks", "state.yaml");
    const before = readFileSync(statePath, "utf-8");
    for (const [effort, expected] of [
      ["open", "open-tickets"],
      ["ready-for-review", "ready-for-review"],
      ["accepted", "accepted-for-archival"],
    ] as const) {
      // A fresh scan per invocation is what a new process sees.
      expect(loopStateOf(factsOf(effort))).toBe(expected);
      expect(loopStateOf(factsOf(effort))).toBe(expected);
    }
    expect(readFileSync(statePath, "utf-8")).toBe(before);
  });
});

// ─── Preflight holds ──────────────────────────────────────────────────────────

describe("the mechanical preflight holds", () => {
  test("a healthy feature effort holds nothing", () => {
    expect(preflightHolds(rootOf(5), "healthy", "one")).toEqual([]);
  });

  test("a missing ticket is refused by name", () => {
    expect(preflightHolds(rootOf(5), "healthy", "nope")).toContain(
      "ticket-missing",
    );
  });

  test("a done ticket is refused by name", () => {
    expect(preflightHolds(rootOf(5), "done-ticket", "one")).toContain(
      "ticket-done",
    );
  });

  test("a blocked ticket is refused by name", () => {
    expect(preflightHolds(rootOf(5), "blocked-ticket", "one")).toContain(
      "ticket-blocked",
    );
  });

  test("a human-owned ticket is refused by name", () => {
    expect(preflightHolds(rootOf(5), "human-ticket", "one")).toContain(
      "ticket-human-owned",
    );
  });

  test("a subtype mismatch is refused by name", () => {
    expect(preflightHolds(rootOf(5), "wrong-subtype", "one")).toContain(
      "subtype-mismatch",
    );
  });

  test("a missing architecture document is refused by name", () => {
    expect(preflightHolds(rootOf(5), "no-arch", "one")).toContain(
      "no-architecture",
    );
  });

  test("an unstable architecture document is refused by name", () => {
    expect(preflightHolds(rootOf(5), "draft-arch", "one")).toContain(
      "architecture-unstable",
    );
  });

  test("a non-schema-5 tree is refused by name", () => {
    expect(preflightHolds(rootOf(4), "healthy", "one")).toContain(
      "tree-not-schema-5",
    );
    expect(preflightHolds(rootOf(null), "healthy", "one")).toContain(
      "tree-not-schema-5",
    );
  });

  test("the bug-only effort passes without an architecture document", () => {
    expect(preflightHolds(rootOf(5), "bug-only", "fix")).toEqual([]);
  });

  test("an archived effort is not live", () => {
    expect(preflightHolds(rootOf(5), "archived-effort", "one")).toContain(
      "effort-not-live",
    );
  });

  test("an unknown effort is not live", () => {
    expect(preflightHolds(rootOf(5), "does-not-exist")).toContain(
      "effort-not-live",
    );
  });

  test("without a target ticket the effort-level checks still run", () => {
    expect(preflightHolds(rootOf(5), "healthy")).toEqual([]);
    expect(preflightHolds(rootOf(5), "no-arch")).toContain("no-architecture");
  });
});

// ─── Next eligible ticket and the level barrier ───────────────────────────────

describe("nextTicket selects in dependency-level order behind the barrier", () => {
  test("the first ready ticket in level order is selected", () => {
    expect(nextTicket(factsOf("two-ready"))?.slug).toBe("alpha");
  });

  test("the level barrier holds level 1 while a lower level is unfinished", () => {
    expect(nextTicket(factsOf("barrier-hold"))?.slug).toBe("alpha");
  });

  test("level 1 becomes eligible once the lower level is done", () => {
    expect(nextTicket(factsOf("barrier-pass"))?.slug).toBe("gamma");
  });

  test("an in-progress ticket in the level is resumed first", () => {
    expect(nextTicket(factsOf("resume"))?.slug).toBe("beta");
  });

  test("no eligible ticket returns null", () => {
    expect(nextTicket(factsOf("ready-for-review"))).toBeNull();
  });
});

// ─── Budget counting ──────────────────────────────────────────────────────────

describe("tickets created after the first review", () => {
  test("counts the tickets the review created, not the effort's pre-review tickets", () => {
    expect(ticketsCreatedAfterFirstReview(factsOf("budget-count"))).toBe(2);
  });

  test("counts the first review's own created tickets before any review artifact exists", () => {
    expect(ticketsCreatedAfterFirstReview(factsOf("budget-first-round"))).toBe(
      1,
    );
  });

  test("there is no count before any review exists", () => {
    expect(ticketsCreatedAfterFirstReview(factsOf("healthy"))).toBe(0);
  });
});
