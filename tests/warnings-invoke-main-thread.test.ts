/**
 * Every warning the package raises notifies the operator and, in a live
 * session, also reaches the main-thread agent as a message with a triggered
 * turn. Info-level notifications stay notifications, an operator stop sends no
 * model message, and print mode or a session with no message seam keeps the
 * notification only.
 */

import { afterAll, describe, expect, test } from "vitest";

import { createLoopCommandHandler } from "../src/loop/command.js";
import { cleanupTempDirs, isolatedSettings, makeLoopRepo } from "./lib/loop-fixtures.js";

afterAll(cleanupTempDirs);

interface SentMessage {
  message: { customType?: string; content?: string; display?: boolean };
  options?: { triggerTurn?: boolean };
}

function notificationLog(): Array<{ message: string; level: string | undefined }> {
  return [];
}

// ─── The loop command's warning path ─────────────────────────────────────────

describe("the loop command's warning path", () => {
  test("a refusal in a live session notifies the operator and sends the warning to the main thread with a triggered turn", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      appendEntry: () => {},
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.options).toEqual({ triggerTurn: true });
    expect(messages[0]!.message.content ?? "").toContain(report.text);
    expect(messages[0]!.message.content ?? "").toContain("Investigate the cause and propose a fix");
  });

  test("an operator stop notifies the operator and sends no model message", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const controller = new AbortController();
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      stop: controller.signal,
      appendEntry: () => {},
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });
    controller.abort();

    const report = await handler("demo", { hasUI: true });

    expect(report.stopped).toBe(true);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.message).toBe(report.text);
    expect(messages).toEqual([]);
  });

  test("print mode notifies the operator and sends no model message", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const messages: SentMessage[] = [];
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: false,
      notify: (message, level) => notifications.push({ message, level }),
      sendMessage: (message, options) => {
        messages.push({ message, options });
      },
    });

    const report = await handler("demo", { hasUI: false });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
    expect(messages).toEqual([]);
  });

  test("a session with no message seam keeps the notification only", async () => {
    const { repo } = makeLoopRepo({
      prefix: "warning-loop",
      architecture: false,
      tickets: [{ slug: "one", workflow_state: "ready" }],
    });
    const notifications = notificationLog();
    const handler = createLoopCommandHandler({
      cwd: repo,
      settingsDeps: isolatedSettings(repo),
      hasUI: true,
      notify: (message, level) => notifications.push({ message, level }),
    });

    const report = await handler("demo", { hasUI: true });

    expect(report.ok).toBe(false);
    expect(notifications).toEqual([{ message: report.text, level: "warning" }]);
  });
});
