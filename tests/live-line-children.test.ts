/**
 * The live line's child segment: what pi-subagents reports, read over its
 * event bus and never remembered as a count.
 *
 * Five seams are exercised against a fake bus, in this order:
 *
 * - the capability `ping` at session start, and the `status` read per
 *   coalesced job event;
 * - the segment text, naming each child and its goal;
 * - the disappearance of a finished child on the next refresh;
 * - the "unknown" degradation: absent capability, a silent peer, a reply that
 *   omits the fleet, and a malformed reply; one malformed fleet entry is not a
 *   malformed reply, so an entry with no agent is dropped and the rest draw;
 * - foreground rows, read from the `subagent` tool call's own progress and
 *   costing no status request.
 */

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
  childSegmentText,
  createSubagentClient,
  registerSubagentChildren,
  SUBAGENT_RPC_REPLY_PREFIX,
  SUBAGENT_RPC_REQUEST_EVENT,
  type EventBusLike,
} from "../src/subagent-client.js";
import { LIVE_STATUS_KEY, refreshLiveLine } from "../src/live-line.js";
import { skillEntry } from "../src/disclosure.js";
import taskWorkflow from "../src/pi.js";

// ─── The fake bus and peer ───────────────────────────────────────────────────

/**
 * The peer's job-event channel, as the peer names it in its ping reply. The
 * client never names the channel itself: it reads it from that reply, so this
 * literal belongs to the fake peer alone.
 */
const JOBS_CHANGED = "subagent:jobs-changed";

interface FakeBus {
  bus: EventBusLike;
  emitted: Array<{ channel: string; data: any }>;
  statusRequests(): number;
  pingRequests(): number;
}

function fakeBus(): FakeBus {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const emitted: Array<{ channel: string; data: any }> = [];
  const bus: EventBusLike = {
    emit(channel, data) {
      emitted.push({ channel, data });
      for (const handler of [...(handlers.get(channel) ?? [])]) handler(data);
    },
    on(channel, handler) {
      if (!handlers.has(channel)) handlers.set(channel, new Set());
      handlers.get(channel)!.add(handler);
      return () => handlers.get(channel)?.delete(handler);
    },
  };
  return {
    bus,
    emitted,
    statusRequests: () =>
      emitted.filter(
        (entry) =>
          entry.channel === SUBAGENT_RPC_REQUEST_EVENT &&
          entry.data?.method === "status",
      ).length,
    pingRequests: () =>
      emitted.filter(
        (entry) =>
          entry.channel === SUBAGENT_RPC_REQUEST_EVENT &&
          entry.data?.method === "ping",
      ).length,
  };
}

interface PeerOptions {
  /** Advertise `fleetStatus` and `jobsChanged`; false omits the capability. */
  capability?: boolean;
  /** Raw ping reply, overriding the shaped one. */
  pingReply?: unknown;
  /** The status replies to hand back, in order; the last one repeats. */
  statusReplies?: unknown[];
  /** Raw status replies, returned exactly as given (no envelope shaping). */
  rawStatusReplies?: unknown[];
  /** When false, the peer never answers a status request. */
  answerStatus?: boolean;
}

function reply(h: FakeBus, request: any, data: unknown): void {
  h.bus.emit(`${SUBAGENT_RPC_REPLY_PREFIX}${request.requestId}`, data);
}

function attachPeer(h: FakeBus, options: PeerOptions = {}): void {
  const replies = [...(options.statusReplies ?? [])];
  h.bus.on(SUBAGENT_RPC_REQUEST_EVENT, (raw) => {
    const request = raw as any;
    if (request.method === "ping") {
      const shaped = {
        version: 1,
        requestId: request.requestId,
        method: "ping",
        success: true,
        data: {
          capabilities:
            options.capability === false ? {} : { fleetStatus: { version: 1 } },
          events: { jobsChanged: JOBS_CHANGED },
        },
      };
      reply(h, request, options.pingReply ?? shaped);
      return;
    }
    if (request.method !== "status") return;
    if (options.answerStatus === false) return;
    if (options.rawStatusReplies !== undefined) {
      reply(
        h,
        request,
        options.rawStatusReplies.length > 1
          ? options.rawStatusReplies.shift()
          : options.rawStatusReplies[0],
      );
      return;
    }
    const next =
      replies.length > 1
        ? replies.shift()
        : (replies[0] ?? {
            success: true,
            data: {
              fleet: { version: 1, entries: [], totalActive: 0, omitted: 0 },
            },
          });
    reply(h, request, {
      version: 1,
      requestId: request.requestId,
      method: "status",
      ...(next as any),
    });
  });
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 5));

function entry(
  agent: string,
  goal: string,
  key = agent,
): Record<string, unknown> {
  return { key, agent, goal, startedAt: 1, tokens: { input: 0, output: 0 } };
}

function fleet(entries: unknown[]): Record<string, unknown> {
  return {
    success: true,
    data: {
      fleet: {
        version: 1,
        entries,
        totalActive: entries.length,
        topLevelAsyncCapacity: { used: entries.length, limit: 4 },
        omitted: 0,
      },
    },
  };
}

// ─── Fixtures for the derived line ───────────────────────────────────────────

const roots: string[] = [];

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

const TICKET = (slug: string, workflowState: string) =>
  `---\ntype: ticket\nsubtype: feature\ntitle: ${slug}\nstatus: stable\nworkflow_state: ${workflowState}\nblocked_by: []\n---\n`;

function seedEffort(root: string, effort = "demo-effort"): void {
  const dir = join(root, "docs", "tasks", effort);
  write(
    join(dir, "map.md"),
    "---\ntype: map\ntitle: Map\nready_for_spec: true\nstatus: stable\n---\n",
  );
  write(
    join(dir, "spec.md"),
    "---\ntype: spec\ntitle: Spec\nstatus: stable\n---\n",
  );
  write(join(dir, "tickets", "alpha", "ticket.md"), TICKET("alpha", "done"));
  write(join(dir, "tickets", "beta", "ticket.md"), TICKET("beta", "ready"));
  write(
    join(root, "docs", "tasks", "state.yaml"),
    `schema_version: 5\nmap: ${effort}\ntask: null\n`,
  );
}

function fixtureRoot(prefix: string): string {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "docs", "tasks"), { recursive: true });
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

interface RecordingSurface {
  setStatus: (key: string, text: string | undefined) => void;
  calls: Array<[string, string | undefined]>;
  notify: (message: string) => void;
  notifies: string[];
}

function surface(): RecordingSurface {
  const calls: Array<[string, string | undefined]> = [];
  const notifies: string[] = [];
  return {
    calls,
    notifies,
    setStatus: (key, text) => calls.push([key, text]),
    notify: (message) => notifies.push(message),
  };
}

// ─── Criterion 1: two running children are named with their goals ────────────

describe("the child segment names the running children", () => {
  test("a peer that advertises the capability reports two children, named with their goals", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [
        fleet([
          entry("tdd-worker", "implement ticket alpha"),
          entry("reviewer", "review beta"),
        ]),
      ],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, { type: "subagent:jobs-changed" });
    await flush();

    expect(h.pingRequests()).toBe(1);
    expect(h.statusRequests()).toBe(1);
    const segment = client.segment();
    expect(segment).toContain("2 children");
    expect(segment).toContain("tdd-worker");
    expect(segment).toContain("implement ticket alpha");
    expect(segment).toContain("reviewer");
    expect(segment).toContain("review beta");
  });

  test("the segment is a plain single line even when a goal wraps", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [
        fleet([entry("tdd-worker", "implement\nticket   alpha")]),
      ],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBe(
      "1 child: tdd-worker (implement ticket alpha)",
    );
  });
});

// ─── Criterion 2: a finished child leaves on the next refresh ───────────────

describe("a finished child leaves the segment", () => {
  test("the next coalesced status read removes it", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [
        fleet([
          entry("tdd-worker", "implement alpha"),
          entry("reviewer", "review beta"),
        ]),
        fleet([entry("tdd-worker", "implement alpha")]),
        fleet([]),
      ],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();

    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toContain("2 children");
    expect(client.segment()).toContain("reviewer");

    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBe("1 child: tdd-worker (implement alpha)");

    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBeNull();
  });
});

// ─── Criterion 3: a peer without the capability draws nothing ───────────────

describe("the capability gate", () => {
  test("a peer that does not advertise the capability draws no segment and no error", async () => {
    const h = fakeBus();
    attachPeer(h, { capability: false });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();

    expect(client.segment()).toBeNull();
    expect(h.statusRequests()).toBe(0);
  });

  // The gate reads the value, not its presence: a peer that answers `false`
  // has said it supports no fleet status, and asking it for one is a wasted
  // exchange that can never yield a segment.
  const declinations: Array<[string, unknown]> = [
    ["fleetStatus: false", false],
    ["fleetStatus: 0", 0],
    ["fleetStatus: an empty string", ""],
    ["fleetStatus: null", null],
    ["no fleetStatus at all", undefined],
  ];

  for (const [name, fleetStatus] of declinations) {
    test(`a peer replying ${name} draws no segment and gets no status request`, async () => {
      const h = fakeBus();
      attachPeer(h, {
        pingReply: {
          version: 1,
          requestId: "",
          method: "ping",
          success: true,
          data: {
            capabilities: fleetStatus === undefined ? {} : { fleetStatus },
            events: { jobsChanged: JOBS_CHANGED },
          },
        },
      });
      const client = createSubagentClient({ bus: h.bus });
      client.ping();
      h.bus.emit(JOBS_CHANGED, {});
      await flush();

      expect(client.segment()).toBeNull();
      expect(h.statusRequests()).toBe(0);
    });
  }

  // The two ways a peer says yes: the plain boolean and the descriptor object
  // its documentation shows. Both subscribe and both ask for rows.
  const acceptances: Array<[string, unknown]> = [
    ["fleetStatus: true", true],
    ["a fleetStatus descriptor object", { version: 1 }],
  ];

  for (const [name, fleetStatus] of acceptances) {
    test(`a peer replying ${name} yields the segment from the fleet rows`, async () => {
      const h = fakeBus();
      attachPeer(h, {
        pingReply: {
          version: 1,
          requestId: "",
          method: "ping",
          success: true,
          data: {
            capabilities: { fleetStatus },
            events: { jobsChanged: JOBS_CHANGED },
          },
        },
        statusReplies: [
          fleet([
            entry("tdd-worker", "implement alpha"),
            entry("reviewer", "review beta"),
          ]),
        ],
      });
      const client = createSubagentClient({ bus: h.bus });
      client.ping();
      h.bus.emit(JOBS_CHANGED, {});
      await flush();

      expect(h.statusRequests()).toBe(1);
      expect(client.segment()).toBe(
        "2 children: tdd-worker (implement alpha), reviewer (review beta)",
      );
    });
  }

  test("a peer that advertises the fleet but no job event channel yields no segment", async () => {
    const h = fakeBus();
    attachPeer(h, {
      pingReply: {
        version: 1,
        requestId: "",
        method: "ping",
        success: true,
        data: { capabilities: { fleetStatus: true }, events: {} },
      },
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();

    expect(client.segment()).toBeNull();
    expect(h.statusRequests()).toBe(0);
  });
});

// ─── Criterion 4: a silent peer degrades, the derived line survives ─────────

describe("a silent peer", () => {
  test("draws no child segment and no error", async () => {
    const h = fakeBus();
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBeNull();
    expect(h.statusRequests()).toBe(0);
  });

  test("the derived segment keeps working", async () => {
    const h = fakeBus();
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    const root = fixtureRoot("children-silent");
    seedEffort(root);
    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui, {
      children: () => client.segment(),
    });
    expect(ui.calls.at(-1)![0]).toBe(LIVE_STATUS_KEY);
    expect(ui.calls.at(-1)![1]).toContain("implement-ticket");
    expect(ui.calls.at(-1)![1]).toContain("beta");
  });

  test("a status request the peer never answers leaves the previous answer alone, never guesses", async () => {
    const h = fakeBus();
    attachPeer(h, { answerStatus: false, capability: true });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(1);
    expect(client.segment()).toBeNull();
  });
});

// ─── Criterion 5: a burst is one status read ────────────────────────────────

describe("job event coalescing", () => {
  test("a burst of job events produces one status read", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [fleet([entry("tdd-worker", "implement alpha")])],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    for (let i = 0; i < 6; i++) h.bus.emit(JOBS_CHANGED, { seq: i });
    expect(h.statusRequests()).toBe(0);
    await flush();
    expect(h.statusRequests()).toBe(1);
  });

  test("separate bursts produce separate reads", async () => {
    const h = fakeBus();
    attachPeer(h, { statusReplies: [fleet([])] });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(2);
  });
});

// ─── Criterion 6: foreground children cost no status request ───────────────

describe("foreground children", () => {
  const update = (rows: Array<Record<string, unknown>>) => ({
    details: { progress: rows },
  });

  test("appear from the subagent tool call update without a status request", async () => {
    const h = fakeBus();
    attachPeer(h);
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    client.observeForeground(
      update([
        {
          index: 0,
          agent: "tdd-worker",
          status: "running",
          task: "implement alpha",
        },
        { index: 1, agent: "reviewer", status: "running", task: "review beta" },
      ]),
    );
    expect(h.statusRequests()).toBe(0);
    expect(client.segment()).toContain("2 children");
    expect(client.segment()).toContain("tdd-worker (implement alpha)");
    expect(client.segment()).toContain("reviewer (review beta)");
  });

  test("a completed row is no longer a running child", () => {
    const client = createSubagentClient({ bus: fakeBus().bus });
    client.observeForeground(
      update([
        {
          index: 0,
          agent: "tdd-worker",
          status: "running",
          task: "implement alpha",
        },
        {
          index: 1,
          agent: "reviewer",
          status: "completed",
          task: "review beta",
        },
      ]),
    );
    expect(client.segment()).toBe("1 child: tdd-worker (implement alpha)");
  });

  test("the rows leave when the subagent call ends", () => {
    const client = createSubagentClient({ bus: fakeBus().bus });
    client.observeForeground(
      update([
        {
          index: 0,
          agent: "tdd-worker",
          status: "running",
          task: "implement alpha",
        },
      ]),
    );
    expect(client.segment()).not.toBeNull();
    client.clearForeground();
    expect(client.segment()).toBeNull();
  });

  test("the registration reads the subagent tool's updates and ignores other tools", async () => {
    const handlers: Record<string, Array<(...args: any[]) => any>> = {};
    const pi = {
      on(event: string, handler: (...args: any[]) => any) {
        if (!handlers[event]) handlers[event] = [];
        handlers[event].push(handler);
      },
    };
    const h = fakeBus();
    const client = createSubagentClient({ bus: h.bus });
    registerSubagentChildren(pi as unknown as ExtensionAPI, client);

    for (const handler of handlers["tool_execution_update"] ?? []) {
      await handler({
        toolName: "subagent",
        partialResult: update([
          { agent: "tdd-worker", status: "running", task: "a" },
        ]),
      });
      await handler({
        toolName: "bash",
        partialResult: update([
          { agent: "nope", status: "running", task: "b" },
        ]),
      });
    }
    expect(client.segment()).toBe("1 child: tdd-worker (a)");

    for (const handler of handlers["tool_execution_end"] ?? []) {
      await handler({ toolName: "subagent" });
    }
    expect(client.segment()).toBeNull();
  });
});

// ─── Criterion 9: a long goal is bounded like the note is ──────────────────

/**
 * The goal bound and its marker, as the ticket decides them: 60 characters and
 * one ellipsis. The expected strings below are written out in full rather than
 * recomputed from the module's own constants, so a change to either the bound
 * or the marker has to be argued for here.
 */
describe("the child segment bounds each goal", () => {
  const LONG_GOAL =
    "rewrite the child segment so every goal fits the line without pushing the footer past a readable width";
  const LONG_GOAL_CUT =
    "rewrite the child segment so every goal fits the line withou";

  test("a goal longer than the bound is cut at the bound and ends with the ellipsis", () => {
    expect(childSegmentText([{ agent: "tdd-worker", goal: LONG_GOAL }])).toBe(
      `1 child: tdd-worker (${LONG_GOAL_CUT}\u2026)`,
    );
  });

  test("a goal exactly at the bound is drawn as written", () => {
    const exactFit =
      "implement ticket alpha exactly as written and verify it all!";
    expect(exactFit.length).toBe(60);
    expect(childSegmentText([{ agent: "tdd-worker", goal: exactFit }])).toBe(
      `1 child: tdd-worker (${exactFit})`,
    );
  });

  test("a goal under the bound is drawn as written", () => {
    expect(childSegmentText([{ agent: "reviewer", goal: "review beta" }])).toBe(
      "1 child: reviewer (review beta)",
    );
  });

  // The bound counts what the footer draws, so the collapse and the trim run
  // first: a goal carrying newlines and runs of spaces is cut by its flattened
  // length, not by its raw length.
  test("whitespace collapses and trims before the cut", () => {
    const spacious = `  ${LONG_GOAL.replace("the child", "the\n  child").replace("every ", "every   ")}
 `;
    expect(childSegmentText([{ agent: "tdd-worker", goal: spacious }])).toBe(
      `1 child: tdd-worker (${LONG_GOAL_CUT}\u2026)`,
    );
  });

  test("a goal whose flattened form is exactly at the bound is unchanged, so the trim happens first", () => {
    const padded =
      "   implement ticket alpha exactly as written and verify it all!    ";
    expect(childSegmentText([{ agent: "tdd-worker", goal: padded }])).toBe(
      "1 child: tdd-worker (implement ticket alpha exactly as written and verify it all!)",
    );
  });

  // The agent name is the child's identity: an operator looking a child up needs
  // it whole, so the bound applies to the goal alone.
  test("the agent name is drawn whole even when it is longer than the bound", () => {
    const agent =
      "a-very-long-agent-name-that-runs-past-the-sixty-character-bound";
    expect(agent.length).toBeGreaterThan(60);
    expect(childSegmentText([{ agent, goal: LONG_GOAL }])).toBe(
      `1 child: ${agent} (${LONG_GOAL_CUT}\u2026)`,
    );
  });

  // Both forms share the bound and the marker, so a bounded plural entry reads
  // the same way as a bounded singular one.
  test("the plural form bounds each goal with the same marker", () => {
    const short = childSegmentText([
      { agent: "reviewer", goal: "review beta" },
    ]);
    const long = childSegmentText([{ agent: "tdd-worker", goal: LONG_GOAL }]);
    expect(short).toBe("1 child: reviewer (review beta)");
    expect(long).toBe(`1 child: tdd-worker (${LONG_GOAL_CUT}\u2026)`);
    expect(
      childSegmentText([
        { agent: "tdd-worker", goal: LONG_GOAL },
        { agent: "reviewer", goal: "review beta" },
      ]),
    ).toBe(
      `2 children: tdd-worker (${LONG_GOAL_CUT}\u2026), reviewer (review beta)`,
    );
  });

  // An entry that names no goal draws the agent alone, exactly as before the
  // bound existed: there is nothing to cut.
  test("an entry with no goal draws the agent alone", () => {
    expect(childSegmentText([{ agent: "tdd-worker", goal: "" }])).toBe(
      "1 child: tdd-worker",
    );
    expect(childSegmentText([{ agent: "tdd-worker", goal: "   " }])).toBe(
      "1 child: tdd-worker",
    );
    expect(
      childSegmentText([
        { agent: "tdd-worker", goal: LONG_GOAL },
        { agent: "reviewer", goal: "" },
      ]),
    ).toBe(`2 children: tdd-worker (${LONG_GOAL_CUT}\u2026), reviewer`);
  });

  // An entry that names no agent names no child to draw, so it is dropped on
  // its own: one malformed row must not hide the children the reply does name.
  test("an entry with no agent is dropped and the other entries still draw", async () => {
    const h = fakeBus();
    attachPeer(h, {
      rawStatusReplies: [
        {
          success: true,
          data: {
            fleet: {
              entries: [
                { goal: "orphan" },
                entry("tdd-worker", "implement alpha"),
              ],
            },
          },
        },
      ],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBe("1 child: tdd-worker (implement alpha)");
  });

  // The bound reaches the footer through the client's own segment, not only
  // through the text helper, so a peer's long goal cannot outrun the line.
  test("a long goal from the peer reaches the footer already bounded", async () => {
    const h = fakeBus();
    attachPeer(h, { statusReplies: [fleet([entry("tdd-worker", LONG_GOAL)])] });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBe(
      `1 child: tdd-worker (${LONG_GOAL_CUT}\u2026)`,
    );
  });
});

// ─── Criterion 7: the fake bus covers every degradation ────────────────────

describe("every unusable reply removes the segment", () => {
  const unusable: Array<[string, unknown]> = [
    ["a reply that omits the fleet", { success: true, data: {} }],
    [
      "a failed reply",
      { success: false, error: { code: "execution_failed", message: "no" } },
    ],
    [
      "a fleet whose entries are not a list",
      { success: true, data: { fleet: { entries: "nope" } } },
    ],
    ["a reply that is not an object", "not a reply"],
  ];

  for (const [name, malformed] of unusable) {
    test(name, async () => {
      const good = {
        version: 1,
        requestId: "",
        method: "status",
        ...fleet([entry("tdd-worker", "implement alpha")]),
      };
      const h = fakeBus();
      attachPeer(h, { rawStatusReplies: [good, malformed] });
      const client = createSubagentClient({ bus: h.bus });
      client.ping();
      h.bus.emit(JOBS_CHANGED, {});
      await flush();
      expect(client.segment()).not.toBeNull();

      // The peer now answers a fresh status request with an unusable reply.
      h.bus.emit(JOBS_CHANGED, {});
      await flush();
      expect(client.segment()).toBeNull();
    });
  }
});

// ─── Criterion 8: nothing persisted, no count carried ───────────────────────

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const item of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, item.name);
      if (item.isDirectory()) walk(path);
      else out[path] = readFileSync(path, "utf-8");
    }
  };
  walk(dir);
  return out;
}

describe("the child segment writes nothing", () => {
  test("a full cycle leaves docs/tasks byte-identical", async () => {
    const root = fixtureRoot("children-nowrite");
    seedEffort(root);
    const tree = join(root, "docs", "tasks");
    const before = snapshot(tree);

    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [fleet([entry("tdd-worker", "implement alpha")])],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();

    const ui = surface();
    refreshLiveLine(root, skillEntry("implement-ticket")!.toolset, ui, {
      children: () => client.segment(),
    });
    expect(ui.calls.at(-1)![1]).toContain(
      "1 child: tdd-worker (implement alpha)",
    );
    expect(snapshot(tree)).toEqual(before);
  });

  test("no count survives a refresh: each read replaces the last answer", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [
        fleet([entry("a", "one"), entry("b", "two")]),
        fleet([entry("a", "one")]),
      ],
    });
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toContain("2 children");
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(client.segment()).toBe("1 child: a (one)");
  });
});

// ─── Disposal: the session shutdown ends the client ────────────────────────

describe("the session shutdown ends the child client", () => {
  test("a client that was disposed asks the peer nothing more", async () => {
    const h = fakeBus();
    attachPeer(h);
    const client = createSubagentClient({ bus: h.bus });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(1);

    client.dispose();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(1);
    expect(client.segment()).toBeNull();
  });

  test("the entry disposes it on session shutdown, so a late job event draws nothing", async () => {
    const root = fixtureRoot("children-dispose");
    seedEffort(root);
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [fleet([entry("tdd-worker", "implement alpha")])],
    });
    const handlers: Record<string, Array<(...args: any[]) => any>> = {};
    const pi = {
      events: h.bus,
      registerTool() {},
      registerCommand() {},
      registerEntryRenderer() {},
      appendEntry() {},
      on(event: string, handler: (...args: any[]) => any) {
        (handlers[event] ??= []).push(handler);
      },
      getAllTools: () => [],
      getActiveTools: () => [],
    };
    taskWorkflow(pi as unknown as ExtensionAPI);

    const ui = surface();
    const ctx = {
      cwd: root,
      ui: { setStatus: ui.setStatus, notify: () => {} },
    };
    for (const handler of handlers["session_start"] ?? [])
      await handler({ type: "session_start", reason: "start" }, ctx);
    await flush();
    expect(h.pingRequests()).toBe(1);
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(1);

    // The session ends: the client stops listening, so the next event asks the
    // peer nothing and no footer is drawn from a reply that arrives later.
    expect(handlers["session_shutdown"]?.length ?? 0).toBeGreaterThan(0);
    for (const handler of handlers["session_shutdown"] ?? [])
      await handler({ type: "session_shutdown", reason: "exit" }, ctx);
    const callsBefore = ui.calls.length;
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(h.statusRequests()).toBe(1);
    expect(ui.calls.length).toBe(callsBefore);
  });
});

// ─── The footer draws the segment inside the composition ───────────────────

describe("the refresh draws the child segment after the derived one", () => {
  test("the segment joins the line, and a throwing source loses only the segment", () => {
    const root = fixtureRoot("children-compose");
    seedEffort(root);
    const active = skillEntry("implement-ticket")!.toolset;

    const withChild = surface();
    refreshLiveLine(root, active, withChild, {
      children: () => "2 children: tdd-worker (implement alpha)",
    });
    expect(withChild.calls.at(-1)![1]).toContain("implement-ticket");
    expect(withChild.calls.at(-1)![1]).toContain(
      "2 children: tdd-worker (implement alpha)",
    );

    const broken = surface();
    refreshLiveLine(root, active, broken, {
      children: () => {
        throw new Error("peer gone");
      },
    });
    expect(broken.calls.at(-1)![1]).toContain("implement-ticket");
    expect(broken.calls.at(-1)![1]).not.toContain("children");
  });

  test("a status reply after a refresh redraws the footer through the change callback", async () => {
    const h = fakeBus();
    attachPeer(h, {
      statusReplies: [fleet([entry("tdd-worker", "implement alpha")])],
    });
    let redraws = 0;
    const client = createSubagentClient({
      bus: h.bus,
      onChange: () => (redraws += 1),
    });
    client.ping();
    h.bus.emit(JOBS_CHANGED, {});
    await flush();
    expect(redraws).toBeGreaterThan(0);
  });
});
