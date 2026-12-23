/**
 * The loop's effort review, triage, ticket creation, budget count, loopback,
 * follow-up stop, accepted-for-archival marker, and tag deletion.
 *
 * Every fixture is a schema-5 effort tree in a scratch git repository. The
 * delegation peer is replaced by a stub event bus whose responder answers each
 * request with a structured envelope.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";

import { parse } from "../src/core/frontmatter.js";
import {
  DELEGATION_REQUEST_EVENT,
  DELEGATION_RESPONSE_EVENT,
  resetDelegationNodeIds,
  type DelegationEventBus,
} from "../src/loop/delegation.js";
import { createLoopCommandHandler } from "../src/loop/command.js";
import { appendDeviationRow } from "../src/loop/deviations.js";
import {
  mapTriage,
  runReviewLoop,
  ticketSlugForTitle,
  type ReviewFinding,
} from "../src/loop/review-loop.js";
import { effortTools } from "../src/tools/effort.js";
import {
  cleanupTempDirs,
  gitRunner,
  isolatedSettings,
  makeLoopRepo,
  runGit,
  type LoopRepoOptions,
} from "./lib/loop-fixtures.js";

// ─── Scratch repositories ────────────────────────────────────────────────────

afterAll(cleanupTempDirs);

beforeEach(() => {
  resetDelegationNodeIds();
});

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

/** A scratch git repository holding one schema-5 effort with its ticket done. */
function makeRepo(options: LoopRepoOptions = {}): string {
  return makeLoopRepo({
    prefix: "loop-review-loop",
    commands: {
      typecheck: null,
      lint: null,
      test: null,
      format: null,
      check: "npm run check",
    },
    ...options,
    tickets: options.tickets ?? [{ slug: "one", workflow_state: "done" }],
  }).repo;
}

function read(path: string): string {
  return readFileSync(path, "utf-8");
}

function reviewOf(repo: string) {
  return parse(read(join(repo, "docs", "tasks", "demo", "review.md")));
}

function localTags(repo: string): string[] {
  const out = runGit(repo, ["tag", "--no-sign", "--list"]).trim();
  return out === "" ? [] : out.split(/\r?\n/);
}

// ─── The stubbed delegation bus ──────────────────────────────────────────────

type BusHandler = (data: unknown) => void;

interface DelegationRequest {
  requestId: string;
  ownerRunId: string;
  nodeId: string;
  agent: string;
  task: string;
  cwd: string;
  timeoutMs: number;
  result: { kind: string; schema: Record<string, unknown> };
}

type FakeAnswer = { value: unknown } | { transport: Record<string, unknown> };

function structured(fields: unknown): FakeAnswer {
  return { value: { status: "ok", fields } };
}

interface StubBus extends DelegationEventBus {
  requests: DelegationRequest[];
}

function stubBus(
  responder: (request: DelegationRequest) => FakeAnswer | Promise<FakeAnswer>,
): StubBus {
  const handlers = new Map<string, Set<BusHandler>>();
  const requests: DelegationRequest[] = [];
  const deliver = (event: string, data: unknown): void => {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(data);
  };
  return {
    requests,
    on(event: string, handler: BusHandler): () => void {
      const set = handlers.get(event) ?? new Set<BusHandler>();
      set.add(handler);
      handlers.set(event, set);
      return () => {
        set.delete(handler);
      };
    },
    emit(event: string, data: unknown): void {
      if (event !== DELEGATION_REQUEST_EVENT) {
        deliver(event, data);
        return;
      }
      const request = data as DelegationRequest;
      requests.push(request);
      void Promise.resolve(responder(request)).then((answer) => {
        const base = {
          requestId: request.requestId,
          ownerRunId: request.ownerRunId,
          nodeId: request.nodeId,
        };
        const response =
          "transport" in answer
            ? { ...base, ...answer.transport }
            : {
                ...base,
                status: "completed",
                result: { kind: "structured", value: answer.value },
              };
        queueMicrotask(() => deliver(DELEGATION_RESPONSE_EVENT, response));
      });
    },
  };
}

// ─── Criterion 2: severity-to-disposition mapping ────────────────────────────

const MAJOR: ReviewFinding = {
  finding: "The gate accepts a broken tree",
  severity: "major",
  evidence: "src/gate.ts:12",
};
const MINOR_ONE: ReviewFinding = {
  finding: "Two helpers duplicate a name",
  severity: "minor",
  evidence: "src/a.ts:3",
};
const MINOR_TWO: ReviewFinding = {
  finding: "Tests repeat the same setup",
  severity: "minor",
  evidence: "tests/a.test.ts:4",
};
const NITPICK: ReviewFinding = {
  finding: "Wording could be shorter",
  severity: "nitpick",
  evidence: "README.md:2",
};

describe("the severity-to-disposition mapping", () => {
  test("a major finding gets its own ticket, related minors combine, and a nitpick is informational and never ticketed", () => {
    const mapped = mapTriage([MAJOR, MINOR_ONE, MINOR_TWO, NITPICK], {
      ticket_proposals: [
        {
          title: "Close the gate hole",
          subtype: "feature",
          size: "s",
          body: "Fix the gap.",
          findings: [MAJOR.finding],
        },
        {
          title: "Tidy the helpers and tests",
          subtype: "feature",
          size: "s",
          body: "Tidy both.",
          findings: [MINOR_ONE.finding, MINOR_TWO.finding],
        },
      ],
      // The triage agent marks the nitpick as a ticket by mistake; the
      // mapping overrides it: a nitpick is informational and never ticketed.
      dispositions: [
        { finding: MAJOR.finding, disposition: "ticket" },
        { finding: MINOR_ONE.finding, disposition: "ticket" },
        { finding: MINOR_TWO.finding, disposition: "ticket" },
        { finding: NITPICK.finding, disposition: "ticket" },
      ],
    });

    expect(mapped.proposals).toHaveLength(2);
    expect(mapped.proposals[0]!.findings).toEqual([MAJOR.finding]);
    expect(mapped.proposals[1]!.findings).toEqual([
      MINOR_ONE.finding,
      MINOR_TWO.finding,
    ]);
    const byFinding = new Map(mapped.dispositions.map((d) => [d.finding, d]));
    expect(byFinding.get(MAJOR.finding)).toMatchObject({
      disposition: "ticket",
      proposalIndex: 0,
    });
    expect(byFinding.get(MINOR_ONE.finding)).toMatchObject({
      disposition: "ticket",
      proposalIndex: 1,
    });
    expect(byFinding.get(MINOR_TWO.finding)).toMatchObject({
      disposition: "ticket",
      proposalIndex: 1,
    });
    expect(byFinding.get(NITPICK.finding)).toMatchObject({
      disposition: "informational",
      severity: "nitpick",
    });
    // The nitpick appears in no proposal.
    expect(
      mapped.proposals.some((p) => p.findings.includes(NITPICK.finding)),
    ).toBe(false);
  });

  test("refuses a proposal that groups a major finding with another finding", () => {
    expect(() =>
      mapTriage([MAJOR, MINOR_ONE], {
        ticket_proposals: [
          {
            title: "Bundle the major with a minor",
            subtype: "feature",
            size: "m",
            body: "Fix both.",
            findings: [MAJOR.finding, MINOR_ONE.finding],
          },
        ],
        dispositions: [
          { finding: MAJOR.finding, disposition: "ticket" },
          { finding: MINOR_ONE.finding, disposition: "ticket" },
        ],
      }),
    ).toThrow(/ticket of its own/i);
  });

  test("refuses a finding with no disposition and a disposition for an unknown finding", () => {
    expect(() =>
      mapTriage([MINOR_ONE], { ticket_proposals: [], dispositions: [] }),
    ).toThrow(/no triage disposition/i);
    expect(() =>
      mapTriage([MINOR_ONE], {
        ticket_proposals: [],
        dispositions: [
          { finding: "Something else", disposition: "informational" },
        ],
      }),
    ).toThrow(/not a finding/i);
  });

  test("matches a finding that echoes the rendered severity tag", () => {
    const mapped = mapTriage([MINOR_ONE, NITPICK], {
      ticket_proposals: [],
      dispositions: [
        {
          finding: `[minor] ${MINOR_ONE.finding}`,
          disposition: "informational",
          reason: "documentary",
        },
        {
          finding: `[nitpick] ${NITPICK.finding}`,
          disposition: "informational",
        },
      ],
    });
    expect(mapped.dispositions).toHaveLength(2);
    expect(mapped.dispositions[0]).toMatchObject({
      finding: MINOR_ONE.finding,
      disposition: "informational",
      waived: true,
    });
    expect(mapped.dispositions[1]).toMatchObject({
      finding: NITPICK.finding,
      disposition: "informational",
    });

    const proposal = mapTriage([MAJOR], {
      ticket_proposals: [
        {
          title: "Close the gate hole",
          subtype: "bug",
          size: "s",
          body: "Fix the gap.",
          findings: [`[major] ${MAJOR.finding}`],
        },
      ],
      dispositions: [
        { finding: `[major] ${MAJOR.finding}`, disposition: "ticket" },
      ],
    });
    expect(proposal.proposals[0]!.findings).toEqual([MAJOR.finding]);
  });

  test("a fix that would live under docs/tasks/ is informational by construction and never ticketed", () => {
    const docFinding: ReviewFinding = {
      finding:
        "Refresh the ticket note under docs/tasks/demo/tickets/one/ticket.md",
      severity: "minor",
      evidence: "docs/tasks/demo/tickets/one/ticket.md:4",
    };
    const mapped = mapTriage([docFinding], {
      ticket_proposals: [
        {
          title: "Refresh the document",
          subtype: "feature",
          size: "s",
          body: "Edit the doc.",
          findings: [docFinding.finding],
        },
      ],
      dispositions: [{ finding: docFinding.finding, disposition: "ticket" }],
    });
    expect(mapped.proposals).toEqual([]);
    expect(mapped.dispositions[0]).toMatchObject({
      disposition: "informational",
      severity: "minor",
    });
  });

  test("an above-nitpick finding dispositioned informational is marked waived, while a nitpick and a docs/tasks fix are not", () => {
    const docFinding: ReviewFinding = {
      finding:
        "Refresh the ticket note under docs/tasks/demo/tickets/one/ticket.md",
      severity: "minor",
      evidence: "docs/tasks/demo/tickets/one/ticket.md:4",
    };
    const waived = mapTriage([MINOR_ONE], {
      ticket_proposals: [],
      dispositions: [
        {
          finding: MINOR_ONE.finding,
          disposition: "informational",
          reason: "looks minor for now",
        },
      ],
    });
    expect(waived.dispositions[0]).toMatchObject({
      disposition: "informational",
      severity: "minor",
      reason: "looks minor for now",
      waived: true,
    });

    const byConstruction = mapTriage([NITPICK, docFinding], {
      ticket_proposals: [],
      dispositions: [
        { finding: NITPICK.finding, disposition: "informational" },
        { finding: docFinding.finding, disposition: "informational" },
      ],
    });
    for (const disposition of byConstruction.dispositions) {
      expect(disposition).toMatchObject({ disposition: "informational" });
      expect(disposition.waived).not.toBe(true);
    }
  });

  test("derives a safe, unique ticket slug from a proposal title", () => {
    expect(ticketSlugForTitle("Close the gate hole", new Set())).toBe(
      "close-the-gate-hole",
    );
    expect(
      ticketSlugForTitle(
        "Close the gate hole",
        new Set(["close-the-gate-hole"]),
      ),
    ).toBe("close-the-gate-hole-2");
    expect(ticketSlugForTitle("con", new Set())).toBe("review-fix");
  });

  test("creates one ticket for the major finding, one combined ticket for the minors, and none for the nitpick", async () => {
    const repo = makeRepo({ tickets: [] });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-effort-reviewer":
          return structured({
            findings: [MAJOR, MINOR_ONE, MINOR_TWO, NITPICK],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        case "loop-triage":
          return structured({
            ticket_proposals: [
              {
                title: "Close the gate hole",
                subtype: "feature",
                size: "s",
                body: "Fix the gap.",
                findings: [MAJOR.finding],
              },
              {
                title: "Tidy the helpers and tests",
                subtype: "feature",
                size: "s",
                body: "Tidy both.",
                findings: [MINOR_ONE.finding, MINOR_TWO.finding],
              },
            ],
            dispositions: [
              { finding: MAJOR.finding, disposition: "ticket" },
              { finding: MINOR_ONE.finding, disposition: "ticket" },
              { finding: MINOR_TWO.finding, disposition: "ticket" },
              { finding: NITPICK.finding, disposition: "ticket" },
            ],
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.ticketsCreated).toEqual([
      "close-the-gate-hole",
      "tidy-the-helpers-and-tests",
    ]);
    const ticketsDir = join(repo, "docs", "tasks", "demo", "tickets");
    expect(
      existsSync(join(ticketsDir, "close-the-gate-hole", "ticket.md")),
    ).toBe(true);
    expect(
      existsSync(join(ticketsDir, "tidy-the-helpers-and-tests", "ticket.md")),
    ).toBe(true);
    // No ticket was created for the nitpick.
    const created = read(
      join(ticketsDir, "tidy-the-helpers-and-tests", "ticket.md"),
    );
    expect(created).toContain("title: Tidy the helpers and tests");
    expect(created).toContain("workflow_state: ready");
    expect(existsSync(join(ticketsDir, "wording-could-be-shorter"))).toBe(
      false,
    );

    const review = read(join(repo, "docs", "tasks", "demo", "review.md"));
    expect(review).toContain(
      `- ${MAJOR.finding}: ticket \`close-the-gate-hole\` (severity: major)`,
    );
    expect(review).toContain(
      `- ${MINOR_ONE.finding}: ticket \`tidy-the-helpers-and-tests\` (severity: minor)`,
    );
    expect(review).toContain(
      `- ${MINOR_TWO.finding}: ticket \`tidy-the-helpers-and-tests\` (severity: minor)`,
    );
    expect(review).toContain(
      `- ${NITPICK.finding}: informational (accepted) (severity: nitpick)`,
    );
    expect(reviewOf(repo).data.dispositioned).toBe(true);
    expect(String(reviewOf(repo).data.reconcile)).toMatch(
      /^(done|none|unavailable): /,
    );
    // The tickets and the review write were committed; the tree is clean.
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });
});

// ─── Criterion 3: a follow-up candidate stops the loop until the operator's yes ─

function followUpResponder(): (request: DelegationRequest) => FakeAnswer {
  return (request) => {
    switch (request.agent) {
      case "loop-architecture-reconciler":
        return structured({ sections: [] });
      case "loop-effort-reviewer":
        return structured({
          findings: [MINOR_ONE],
          effort_claim: {
            verdict: "holds",
            evidence: "The map and the code agree.",
          },
        });
      case "loop-triage":
        return structured({
          ticket_proposals: [],
          dispositions: [
            {
              finding: MINOR_ONE.finding,
              disposition: "follow-up",
              target: "gate-follow-up",
              reason: "fixing it in place would be large scope creep",
            },
          ],
        });
      default:
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
    }
  };
}

describe("a follow-up candidate", () => {
  test("stops the loop with no creation until the operator's yes", async () => {
    const repo = makeRepo({ tickets: [] });
    const bus = stubBus(followUpResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("stop");
    expect(result.reason).toContain("gate-follow-up");
    expect(result.reason).toContain("yes");
    expect(result.ticketsCreated).toEqual([]);
    // Nothing was created: neither the effort nor a review artifact.
    expect(existsSync(join(repo, "docs", "tasks", "gate-follow-up"))).toBe(
      false,
    );
    expect(existsSync(join(repo, "docs", "tasks", "demo", "review.md"))).toBe(
      false,
    );
  });

  test("creates the follow-up only after the operator's yes, carrying the origin effort as a field", async () => {
    const repo = makeRepo({ tickets: [] });
    const bus = stubBus(followUpResponder());
    const proposals: Array<{ target: string; findings: string[] }> = [];

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
        operatorYes: (proposal) => {
          proposals.push({
            target: proposal.target,
            findings: proposal.findings,
          });
          return true;
        },
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(proposals).toEqual([
      { target: "gate-follow-up", findings: [MINOR_ONE.finding] },
    ]);
    expect(result.outcome).toBe("stop");
    expect(result.followUp).toMatchObject({
      target: "gate-follow-up",
      approved: true,
      created: true,
    });
    expect(result.ticketsCreated).toEqual([]);
    const mapPath = join(repo, "docs", "tasks", "gate-follow-up", "map.md");
    expect(existsSync(mapPath)).toBe(true);
    expect(parse(read(mapPath)).data.origin_effort).toBe("demo");
    // The origin's review records the follow-up disposition and names the child.
    const review = read(join(repo, "docs", "tasks", "demo", "review.md"));
    expect(review).toContain(
      `- ${MINOR_ONE.finding}: follow-up effort \`gate-follow-up\` (severity: minor)`,
    );
    expect(review).toContain("moved to the follow-up effort");
    // The findings body moved into the child's own review artifact.
    expect(
      existsSync(join(repo, "docs", "tasks", "gate-follow-up", "review.md")),
    ).toBe(true);
    expect(
      read(join(repo, "docs", "tasks", "gate-follow-up", "review.md")),
    ).toContain(MINOR_ONE.finding);
  });
});

// ─── Criterion 4: the ticket budget ──────────────────────────────────────────

function oneTicketResponder(): (request: DelegationRequest) => FakeAnswer {
  return (request) => {
    switch (request.agent) {
      case "loop-architecture-reconciler":
        return structured({ sections: [] });
      case "loop-effort-reviewer":
        return structured({
          findings: [MINOR_ONE],
          effort_claim: {
            verdict: "holds",
            evidence: "The map and the code agree.",
          },
        });
      case "loop-triage":
        return structured({
          ticket_proposals: [
            {
              title: "Fix the gate",
              subtype: "feature",
              size: "s",
              body: "Fix it.",
              findings: [MINOR_ONE.finding],
            },
          ],
          dispositions: [{ finding: MINOR_ONE.finding, disposition: "ticket" }],
        });
      default:
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
    }
  };
}

const EXISTING_REVIEW = {
  frontmatter:
    "type: review\ntitle: Review of demo\ndispositioned: true\nreconcile: 'none: nothing to reconcile'",
  body: "## Dispositions\n\n(no findings)\n",
};

const SPENT_REVIEW = {
  frontmatter:
    "type: review\ntitle: Review of demo\ndispositioned: true\nreconcile: 'none: nothing to reconcile'",
  body: "## Dispositions\n\n- Earlier finding: ticket `one` (severity: minor)\n",
};

function ticketFileExists(repo: string, slug: string): boolean {
  return existsSync(
    join(repo, "docs", "tasks", "demo", "tickets", slug, "ticket.md"),
  );
}

describe("the ticket budget", () => {
  test("proposals exactly filling the remaining allowance proceed to loopback", async () => {
    const repo = makeRepo({ tickets: [], review: EXISTING_REVIEW, budget: 1 });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(1);
    expect(result.ticketsCreated).toEqual(["fix-the-gate"]);
  });

  test("proposals exactly filling a nonzero remaining allowance proceed without a budget stop", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
      review: SPENT_REVIEW,
      budget: 2,
    });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.budgetCount).toBe(2);
    expect(result.ticketBudget).toBe(2);
    expect(result.ticketsCreated).toEqual(["fix-the-gate"]);
  });

  test("a round with more proposals than the remaining budget creates no more than the budget allows", async () => {
    const repo = makeRepo({ tickets: [], review: EXISTING_REVIEW, budget: 1 });
    const findings: ReviewFinding[] = Array.from({ length: 5 }, (_, index) => ({
      finding: `Finding ${index + 1}`,
      severity: "minor",
      evidence: `src/file-${index + 1}.ts:1`,
    }));
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-effort-reviewer":
          return structured({
            findings,
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        case "loop-triage":
          return structured({
            ticket_proposals: findings.map((finding, index) => ({
              title: `Fix ${index + 1}`,
              subtype: "feature",
              size: "s",
              body: "Fix it.",
              findings: [finding.finding],
            })),
            dispositions: findings.map((finding) => ({
              finding: finding.finding,
              disposition: "ticket",
            })),
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("stop");
    expect(result.ticketsCreated).toEqual(["fix-1"]);
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(1);
    expect(result.reason).toContain(
      "1 ticket(s) created after the first review",
    );
    expect(result.reason).toContain("budget 1");
    const ticketsDir = join(repo, "docs", "tasks", "demo", "tickets");
    expect(existsSync(join(ticketsDir, "fix-1", "ticket.md"))).toBe(true);
    expect(existsSync(join(ticketsDir, "fix-2", "ticket.md"))).toBe(false);
  });

  test("a spent budget with zero proposals reaches acceptance without a budget increase", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
      review: SPENT_REVIEW,
      budget: 1,
    });
    const bus = stubBus(nitpickOnlyResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    expect(result.ok).toBe(true);
    expect(result.ticketsCreated).toEqual([]);
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(1);
    expect(reviewOf(repo).data.accepted_for_archival).toBe(true);
  });

  test("proposals exceeding a zero remaining allowance stop with the budget reason and create no ticket", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
      review: SPENT_REVIEW,
      budget: 1,
    });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("stop");
    expect(result.ticketsCreated).toEqual([]);
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(1);
    expect(result.reason).toContain("budget");
    expect(result.reason).toContain(
      "1 ticket(s) created after the first review",
    );
    expect(result.reason).toContain("budget 1");
    expect(ticketFileExists(repo, "fix-the-gate")).toBe(false);
    expect(reviewOf(repo).data.accepted_for_archival).not.toBe(true);
  });

  test("proposals over a zero budget setting stop with the budget reason and create no ticket", async () => {
    const repo = makeRepo({ tickets: [], review: EXISTING_REVIEW, budget: 0 });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("stop");
    expect(result.ticketsCreated).toEqual([]);
    expect(result.budgetCount).toBe(0);
    expect(result.ticketBudget).toBe(0);
    expect(result.reason).toContain("budget");
    expect(ticketFileExists(repo, "fix-the-gate")).toBe(false);
  });

  test("below the budget the loop returns to the ticket state", async () => {
    const repo = makeRepo({ tickets: [], review: EXISTING_REVIEW });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(5);
  });

  test("an effort with pre-review tickets counts only the tickets the first round creates", async () => {
    const originals = ["one", "two", "three", "four", "five"].map((slug) => ({
      slug,
      workflow_state: "done",
    }));
    const repo = makeRepo({ tickets: originals, review: null, budget: 1 });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(1);
    expect(result.ticketsCreated).toEqual(["fix-the-gate"]);
  });

  test("pre-review tickets do not spend the default budget on the first round", async () => {
    const originals = ["one", "two", "three", "four", "five"].map((slug) => ({
      slug,
      workflow_state: "done",
    }));
    const repo = makeRepo({ tickets: originals, review: null });
    const bus = stubBus(oneTicketResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("loopback");
    expect(result.budgetCount).toBe(1);
    expect(result.ticketBudget).toBe(5);
  });

  test("tickets created in an earlier round stay counted after the review is rewritten", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "original", workflow_state: "done" }],
      review: null,
    });
    let round = 0;
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-effort-reviewer": {
          round += 1;
          return structured({
            findings: [
              {
                finding: `Round ${round} finding`,
                severity: "minor",
                evidence: `src/x.ts:${round}`,
              },
            ],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        }
        case "loop-triage": {
          const finding = `Round ${round} finding`;
          return structured({
            ticket_proposals: [
              {
                title: `Round ${round} fix`,
                subtype: "feature",
                size: "s",
                body: "Fix it.",
                findings: [finding],
              },
            ],
            dispositions: [{ finding, disposition: "ticket" }],
          });
        }
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const deps = {
      cwd: repo,
      events: bus,
      git: gitRunner(repo),
      settingsDeps: isolatedSettings(repo),
    };
    const input = {
      effort: "demo",
      brief: { effortBranch: "effort/demo", startingBranch: "main" },
    };
    const first = await runReviewLoop(deps, input);
    expect(first.outcome).toBe("loopback");
    expect(first.budgetCount).toBe(1);

    const second = await runReviewLoop(deps, input);
    expect(second.outcome).toBe("loopback");
    expect(second.ticketsCreated).toEqual(["round-2-fix"]);
    expect(second.budgetCount).toBe(2);
  });
});

describe("the budget stop reaches the operator", () => {
  test("a command run whose proposals exceed the spent budget reports the stop as a refusal", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
      review: SPENT_REVIEW,
      budget: 1,
    });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-advisory-reviewer":
          return structured({ findings: [] });
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-coherence-refactorer":
          return structured({ verdict: "refactored" });
        case "loop-test-runner":
          return structured({ verdict: "green" });
        default:
          return oneTicketResponder()(request);
      }
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({ code: 0, output: "", durationMs: 0 }),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.ticketBudget).toBe(1);
    expect(report.refusal).toContain(
      "1 ticket(s) created after the first review",
    );
    expect(report.refusal).toContain("budget 1");
    expect(report.reviewLoops.at(-1)?.outcome).toBe("stop");
    expect(reviewOf(repo).data.accepted_for_archival).not.toBe(true);
  });
});

// ─── Criterion 5: the accepted marker and the deleted loop tags ──────────────

function nitpickOnlyResponder(): (request: DelegationRequest) => FakeAnswer {
  return (request) => {
    switch (request.agent) {
      case "loop-architecture-reconciler":
        return structured({ sections: [] });
      case "loop-effort-reviewer":
        return structured({
          findings: [NITPICK],
          effort_claim: {
            verdict: "holds",
            evidence: "The map and the code agree.",
          },
        });
      case "loop-triage":
        return structured({
          ticket_proposals: [],
          dispositions: [
            { finding: NITPICK.finding, disposition: "informational" },
          ],
        });
      default:
        return {
          transport: {
            status: "failed",
            error: `unexpected agent ${request.agent}`,
          },
        };
    }
  };
}

describe("deviation propagation through the review chain", () => {
  test("the reconciler, the effort reviewer, and triage receive the recorded deviation brief", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    const reportPath = "docs/tasks/demo/tickets/one/deviation-reports/one.md";
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: reportPath,
        categories: ["scope"],
        divergences: ["added an unplanned helper"],
        out_of_scope: true,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );
    const bus = stubBus(nitpickOnlyResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    const line = `deviations: ticket one: recorded; categories: scope; report: ${reportPath}`;
    for (const agent of [
      "loop-architecture-reconciler",
      "loop-effort-reviewer",
      "loop-triage",
    ]) {
      const request = bus.requests.find((entry) => entry.agent === agent);
      expect(request, agent).toBeDefined();
      expect(request!.task, agent).toContain(line);
    }
  });
});

describe("the pre-review reconcile specification writing", () => {
  test("writes specification sections through the specification writer and records them in the review", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    const specPath = join(repo, "docs", "tasks", "demo", "spec.md");
    write(
      specPath,
      "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n\n# Specification\n\n## Implementation Decisions\n\n- Old decision.\n\n## Testing Decisions\n\n- Untouched testing decision.\n",
    );
    runGit(repo, ["add", "docs/tasks/demo/spec.md"]);
    runGit(repo, ["commit", "-q", "-m", "seed the spec body"]);
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({
            sections: [],
            spec_sections: [
              {
                section: "Implementation Decisions",
                body: "- The reconciled decision.",
              },
            ],
          });
        case "loop-effort-reviewer":
          return structured({
            findings: [NITPICK],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        case "loop-triage":
          return structured({
            ticket_proposals: [],
            dispositions: [
              { finding: NITPICK.finding, disposition: "informational" },
            ],
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    expect(result.reconcileSections).toEqual([]);
    expect(result.reconcileSpecSections).toEqual(["Implementation Decisions"]);
    expect(result.reconcile).toBe(
      "done: reconciled specification: Implementation Decisions against the landed code",
    );
    const spec = read(specPath);
    expect(spec).toContain(
      "## Implementation Decisions\n\n- The reconciled decision.",
    );
    expect(spec).not.toContain("Old decision.");
    expect(spec).toContain(
      "## Testing Decisions\n\n- Untouched testing decision.",
    );
    const reconcile = bus.requests.find(
      (entry) => entry.agent === "loop-architecture-reconciler",
    );
    expect(reconcile!.task).toContain("spec: docs/tasks/demo/spec.md");
    expect(String(reviewOf(repo).data.reconcile)).toContain(
      "specification: Implementation Decisions",
    );
    const entries = runGit(repo, ["log", "--format=%H %s"])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const reconcileEntry = entries.find((line) =>
      line.endsWith(
        "docs(architecture): reconcile demo before the effort review",
      ),
    );
    expect(reconcileEntry).toBeDefined();
    const sha = reconcileEntry!.split(" ")[0]!;
    const files = runGit(repo, ["show", "--name-only", "--format=", sha])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(files).toEqual(["docs/tasks/demo/spec.md"]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });
});

describe("the pre-review reconcile document guard", () => {
  test("names no spec pointer and commits the architecture alone when the effort holds no specification", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
      spec: false,
    });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({
            sections: [{ section: "Layout", body: "The reconciled shape." }],
          });
        case "loop-effort-reviewer":
          return structured({
            findings: [NITPICK],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        case "loop-triage":
          return structured({
            ticket_proposals: [],
            dispositions: [
              { finding: NITPICK.finding, disposition: "informational" },
            ],
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    expect(result.reconcileSections).toEqual(["Layout"]);
    expect(result.reconcileSpecSections).toEqual([]);
    expect(result.reconcile).toBe(
      "done: reconciled architecture: Layout against the landed code",
    );
    const reconcile = bus.requests.find(
      (entry) => entry.agent === "loop-architecture-reconciler",
    );
    expect(reconcile!.task).not.toContain("spec:");
    const entries = runGit(repo, ["log", "--format=%H %s"])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const reconcileEntry = entries.find((line) =>
      line.endsWith(
        "docs(architecture): reconcile demo before the effort review",
      ),
    );
    expect(reconcileEntry).toBeDefined();
    const sha = reconcileEntry!.split(" ")[0]!;
    const files = runGit(repo, ["show", "--name-only", "--format=", sha])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(files).toEqual(["docs/tasks/demo/architecture.md"]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });
});

describe("the finalize review deviations section", () => {
  const REPORT_PATH = "docs/tasks/demo/tickets/one/deviation-reports/one.md";

  function doneRepo(): string {
    return makeRepo({ tickets: [{ slug: "one", workflow_state: "done" }] });
  }

  async function reviewFor(repo: string): Promise<string> {
    const bus = stubBus(nitpickOnlyResponder());
    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );
    expect(result.outcome).toBe("accepted");
    return read(join(repo, "docs", "tasks", "demo", "review.md"));
  }

  test("includes the ledger deviations in the review body through the existing review writer", async () => {
    const repo = doneRepo();
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: REPORT_PATH,
        categories: ["scope"],
        divergences: ["added an unplanned helper"],
        out_of_scope: true,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );

    const review = await reviewFor(repo);

    expect(review).toContain("## Deviations");
    expect(review).toContain(
      `- ticket one: recorded; [scope]; added an unplanned helper; report: ${REPORT_PATH}`,
    );
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });

  test("says no recorded deviations when the ledger is empty", async () => {
    const review = await reviewFor(doneRepo());
    expect(review).toContain("## Deviations");
    expect(review).toContain("No recorded deviations.");
  });

  test("ignores a legacy empty row and says no recorded deviations", async () => {
    const repo = doneRepo();
    appendDeviationRow(
      "demo",
      {
        ticket: "one",
        level: 0,
        rung: 1,
        report_path: REPORT_PATH,
        categories: [],
        divergences: [],
        out_of_scope: false,
        api_surface_changed: false,
        disposition: "recorded",
      },
      repo,
    );

    const review = await reviewFor(repo);

    expect(review).toContain("## Deviations");
    expect(review).toContain("No recorded deviations.");
    expect(review).not.toContain("no divergence named");
  });
});

describe("when nothing above a nitpick remains", () => {
  test("the review carries the accepted-for-archival marker and the effort's loop tags are gone", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    runGit(repo, ["tag", "--no-sign", "loop/ticket-started/one"]);
    runGit(repo, ["tag", "--no-sign", "loop/ticket-complete/one"]);
    expect(localTags(repo).sort()).toEqual([
      "loop/ticket-complete/one",
      "loop/ticket-started/one",
    ]);
    const bus = stubBus(nitpickOnlyResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    expect(result.ok).toBe(true);
    expect(result.ticketsCreated).toEqual([]);
    const review = reviewOf(repo);
    expect(review.data.accepted_for_archival).toBe(true);
    expect(review.data.dispositioned).toBe(true);
    expect(String(review.data.reconcile)).toMatch(/^(done|none|unavailable): /);
    expect(read(join(repo, "docs", "tasks", "demo", "review.md"))).toContain(
      `- ${NITPICK.finding}: informational (accepted) (severity: nitpick)`,
    );
    // The local loop tags were deleted at the accepted stop.
    expect(localTags(repo)).toEqual([]);
    expect(result.tagsDeleted.sort()).toEqual([
      "loop/ticket-complete/one",
      "loop/ticket-started/one",
    ]);
    expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
  });
});

// ─── Criterion 1: a waived above-nitpick finding stops the round ─────────────

describe("a waived above-nitpick finding", () => {
  for (const finding of [MAJOR, MINOR_ONE]) {
    test(`a ${finding.severity} finding dispositioned informational stops the round without accepting`, async () => {
      const repo = makeRepo({
        tickets: [{ slug: "one", workflow_state: "done" }],
      });
      const reason = "the reviewer judged this too small to ticket";
      const bus = stubBus((request) => {
        switch (request.agent) {
          case "loop-architecture-reconciler":
            return structured({ sections: [] });
          case "loop-effort-reviewer":
            return structured({
              findings: [finding],
              effort_claim: {
                verdict: "holds",
                evidence: "The map and the code agree.",
              },
            });
          case "loop-triage":
            return structured({
              ticket_proposals: [],
              dispositions: [
                {
                  finding: finding.finding,
                  disposition: "informational",
                  reason,
                },
              ],
            });
          default:
            return {
              transport: {
                status: "failed",
                error: `unexpected agent ${request.agent}`,
              },
            };
        }
      });

      const result = await runReviewLoop(
        {
          cwd: repo,
          events: bus,
          git: gitRunner(repo),
          settingsDeps: isolatedSettings(repo),
        },
        {
          effort: "demo",
          brief: { effortBranch: "effort/demo", startingBranch: "main" },
        },
      );

      expect(result.outcome).toBe("stop");
      expect(result.ok).toBe(false);
      expect(result.ticketsCreated).toEqual([]);
      expect(result.reason).toContain(finding.finding);
      expect(result.reason).toContain(reason);
      // The review artifact is written with the disposition, and the effort is
      // not marked accepted for archival.
      const review = reviewOf(repo);
      expect(review.data.dispositioned).toBe(true);
      expect(review.data.accepted_for_archival).not.toBe(true);
      expect(read(join(repo, "docs", "tasks", "demo", "review.md"))).toContain(
        `- ${finding.finding}: informational (accepted) (severity: ${finding.severity})`,
      );
      expect(runGit(repo, ["status", "--porcelain"]).trim()).toBe("");
    });
  }

  test("a docs/tasks finding stays informational by construction and still allows acceptance", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    const docFinding: ReviewFinding = {
      finding:
        "Refresh the ticket note under docs/tasks/demo/tickets/one/ticket.md",
      severity: "minor",
      evidence: "docs/tasks/demo/tickets/one/ticket.md:4",
    };
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-effort-reviewer":
          return structured({
            findings: [docFinding],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        case "loop-triage":
          return structured({
            ticket_proposals: [],
            dispositions: [
              {
                finding: docFinding.finding,
                disposition: "informational",
                reason: "the fix lives under docs/tasks/",
              },
            ],
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );

    expect(result.outcome).toBe("accepted");
    expect(result.ok).toBe(true);
    expect(reviewOf(repo).data.accepted_for_archival).toBe(true);
  });
});

// ─── Criterion 6: the archive gate still accepts the effort ──────────────────

describe("the archive gate", () => {
  test("accepts the effort the review loop accepted: every finding is dispositioned and the reconcile record is present", async () => {
    const repo = makeRepo({
      tickets: [{ slug: "one", workflow_state: "done" }],
    });
    const bus = stubBus(nitpickOnlyResponder());

    const result = await runReviewLoop(
      {
        cwd: repo,
        events: bus,
        git: gitRunner(repo),
        settingsDeps: isolatedSettings(repo),
      },
      {
        effort: "demo",
        brief: { effortBranch: "effort/demo", startingBranch: "main" },
      },
    );
    expect(result.outcome).toBe("accepted");
    const review = reviewOf(repo);
    expect(review.data.dispositioned).toBe(true);
    expect(typeof review.data.reconcile).toBe("string");

    // The archive move runs and its gate raises nothing.
    const archived = await effortTools().tw_archive_effort.execute(
      { selector: "demo" },
      { directory: repo },
    );
    expect(String(archived)).toContain("demo");
    expect(
      existsSync(join(repo, "docs", "tasks", "archive", "demo", "review.md")),
    ).toBe(true);
    expect(existsSync(join(repo, "docs", "tasks", "demo"))).toBe(false);
  });
});

// ─── Criterion 1: the command loopback, ticket work, and re-review ───────────

/** The ticket slug a request names in its identity lines. */
function ticketOf(request: DelegationRequest): string {
  return /^ticket: (.+)$/m.exec(request.task)?.[1]?.trim() ?? "";
}

describe("the command's review loopback", () => {
  test("dispositions every finding, creates the tickets, works them, returns to the ticket state, and reviews again", async () => {
    const repo = makeRepo({ tickets: [], origin: true });
    let reviewRound = 0;
    let triageRound = 0;
    let roundOneReview = "";
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-advisory-reviewer":
          return structured({ findings: [] });
        case "loop-coherence-refactorer":
          return structured({ verdict: "refactored" });
        case "loop-test-runner":
          return structured({ verdict: "green" });
        case "loop-effort-reviewer": {
          reviewRound += 1;
          if (reviewRound === 1) {
            return structured({
              findings: [MAJOR, MINOR_ONE, NITPICK],
              effort_claim: {
                verdict: "holds",
                evidence: "The map and the code agree.",
              },
            });
          }
          // The first round's review is on disk now: snapshot what it recorded.
          roundOneReview = read(
            join(repo, "docs", "tasks", "demo", "review.md"),
          );
          return structured({
            findings: [],
            effort_claim: {
              verdict: "holds",
              evidence: "The map and the code agree.",
            },
          });
        }
        case "loop-triage": {
          triageRound += 1;
          if (triageRound === 1) {
            return structured({
              ticket_proposals: [
                {
                  title: "Close the gate hole",
                  subtype: "feature",
                  size: "s",
                  body: "Fix the gap in the gate.",
                  findings: [MAJOR.finding],
                },
                {
                  title: "Tidy the helper",
                  subtype: "feature",
                  size: "s",
                  body: "Tidy the duplicated helper.",
                  findings: [MINOR_ONE.finding],
                },
              ],
              dispositions: [
                { finding: MAJOR.finding, disposition: "ticket" },
                { finding: MINOR_ONE.finding, disposition: "ticket" },
                { finding: NITPICK.finding, disposition: "informational" },
              ],
            });
          }
          return structured({ ticket_proposals: [], dispositions: [] });
        }
        case "loop-tdd-worker": {
          const ticket = ticketOf(request);
          write(join(repo, `ticket-${ticket}.txt`), `${ticket}\n`);
          runGit(repo, ["add", "-A"]);
          runGit(repo, ["commit", "-q", "-m", `wip: ${ticket}`]);
          return structured({
            changed_paths: [`ticket-${ticket}.txt`],
            test_files: [`tests/${ticket}.test.ts`],
            uncertainty_stop: false,
            planning_work: "",
          });
        }
        case "loop-slice-verifier":
          return structured({ verdict: "pass", findings: [] });
        case "loop-deviation-reporter":
          return structured({
            divergences: [],
            out_of_scope: false,
            api_surface_changed: false,
            categories: [],
            spirit_divergence: false,
            fix_feasible: false,
            feasibility_reason: "",
            send_back: "",
          });
        case "loop-land-worker": {
          const ticket = ticketOf(request);
          const branch = `ticket/${ticket}`;
          runGit(repo, ["checkout", "-q", "effort/demo"]);
          runGit(repo, [
            "merge",
            "--no-ff",
            branch,
            "-m",
            `ticket(${ticket}): landed`,
          ]);
          runGit(repo, ["branch", "-d", branch]);
          return structured({
            merged: true,
            branch_deleted: true,
            conflict_paths: [],
          });
        }
        case "loop-harvest-worker":
          return structured({
            documentation_updates: [],
            ticket_note: `Closed out ${ticketOf(request)}.`,
          });
        default:
          return {
            transport: {
              status: "failed",
              error: `unexpected agent ${request.agent}`,
            },
          };
      }
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({ code: 0, output: "", durationMs: 0 }),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(true);
    expect(report.state).toBe("accepted-for-archival");
    expect(report.stateHolds).toEqual([]);
    // Round one returned to the ticket state; round two accepted.
    expect(report.reviewLoops.map((loop) => loop.outcome)).toEqual([
      "loopback",
      "accepted",
    ]);
    const first = report.reviewLoops[0]!;
    expect(first.ticketsCreated).toEqual([
      "close-the-gate-hole",
      "tidy-the-helper",
    ]);
    expect(first.dispositions).toHaveLength(3);
    expect(first.dispositions.every((d) => d.disposition !== undefined)).toBe(
      true,
    );
    // The loop worked both tickets it created, through their chains and close-outs.
    expect(report.worked).toEqual(["close-the-gate-hole", "tidy-the-helper"]);
    for (const slug of ["close-the-gate-hole", "tidy-the-helper"]) {
      const ticket = read(
        join(repo, "docs", "tasks", "demo", "tickets", slug, "ticket.md"),
      );
      expect(ticket).toContain("workflow_state: done");
    }
    // The first review had dispositioned every finding before the tickets were worked.
    expect(roundOneReview).toContain(
      `- ${MAJOR.finding}: ticket \`close-the-gate-hole\` (severity: major)`,
    );
    expect(roundOneReview).toContain(
      `- ${MINOR_ONE.finding}: ticket \`tidy-the-helper\` (severity: minor)`,
    );
    expect(roundOneReview).toContain(
      `- ${NITPICK.finding}: informational (accepted) (severity: nitpick)`,
    );
    expect(roundOneReview).toContain("dispositioned: true");
    expect(roundOneReview).toContain("reconcile:");
    // The second review accepted the effort for archival.
    expect(reviewOf(repo).data.accepted_for_archival).toBe(true);
    expect(localTags(repo)).toEqual([]);
    expect(
      bus.requests.filter((r) => r.agent === "loop-effort-reviewer"),
    ).toHaveLength(2);
    expect(bus.requests.filter((r) => r.agent === "loop-triage")).toHaveLength(
      2,
    );
    expect(
      bus.requests
        .filter((r) => r.agent === "loop-tdd-worker")
        .map((r) => r.nodeId),
    ).toEqual(["tdd.close-the-gate-hole", "tdd.tidy-the-helper"]);
  });
});

describe("the command's follow-up stop", () => {
  test("forwards the operator's yes and creates the follow-up only after it", async () => {
    const repo = makeRepo({ tickets: [], origin: true });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-advisory-reviewer":
          return structured({ findings: [] });
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-coherence-refactorer":
          return structured({ verdict: "refactored" });
        case "loop-test-runner":
          return structured({ verdict: "green" });
        default:
          return followUpResponder()(request);
      }
    });
    const asked: string[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({ code: 0, output: "", durationMs: 0 }),
      operatorYes: (proposal) => {
        asked.push(proposal.target);
        return true;
      },
    });

    const report = await handler("demo", {});

    expect(asked).toEqual(["gate-follow-up"]);
    expect(report.ok).toBe(false);
    expect(report.refusal).toContain(
      "created follow-up effort 'gate-follow-up'",
    );
    expect(
      existsSync(join(repo, "docs", "tasks", "gate-follow-up", "map.md")),
    ).toBe(true);
    expect(report.reviewLoops[0]!.followUp).toMatchObject({
      target: "gate-follow-up",
      approved: true,
      created: true,
    });
  });

  test("without the operator's yes the command stops with the proposal and creates nothing", async () => {
    const repo = makeRepo({ tickets: [], origin: true });
    const bus = stubBus((request) => {
      switch (request.agent) {
        case "loop-advisory-reviewer":
          return structured({ findings: [] });
        case "loop-architecture-reconciler":
          return structured({ sections: [] });
        case "loop-coherence-refactorer":
          return structured({ verdict: "refactored" });
        case "loop-test-runner":
          return structured({ verdict: "green" });
        default:
          return followUpResponder()(request);
      }
    });
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      events: bus,
      git: gitRunner(repo),
      run: async () => ({ code: 0, output: "", durationMs: 0 }),
    });

    const report = await handler("demo", {});

    expect(report.ok).toBe(false);
    expect(report.refusal).toContain("needs the operator's yes");
    expect(existsSync(join(repo, "docs", "tasks", "gate-follow-up"))).toBe(
      false,
    );
  });
});
