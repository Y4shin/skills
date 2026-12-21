/**
 * The one warning seam: every warning the package raises notifies the operator
 * at warning level and, in a live session with a message seam, also sends the
 * warning to the main-thread agent as a custom message with a triggered turn.
 *
 * Print mode (`live: false`) sends no message: the operator still sees the
 * notification, and the command's own output carries the text. A session with
 * no message seam keeps the notification only. Info-level notifications do not
 * come through here: they stay notifications and send no message.
 */

/** The custom message type a warning sends unless the caller names its own. */
export const WARNING_MESSAGE = "task-workflow.warning";

/** The notification levels the session UI understands. */
export type NotifyLevel = "info" | "warning" | "error";

/** The custom message a warning hands to the main-thread agent. */
export interface WarningMessage {
  customType: string;
  content: string;
  display: boolean;
}

/** The send options the warning uses: a triggered turn, the hand-back's seam. */
export interface WarningMessageOptions {
  triggerTurn?: boolean;
}

/** The session seams a warning reads: the operator notification and the message sender. */
export interface WarningDeps {
  /** The operator notification seam; the session UI's notify in production. */
  notify?: (message: string, level?: NotifyLevel) => void;
  /** The session's message seam; the hand-back's sendMessage in production. */
  sendMessage?: (
    message: WarningMessage,
    options?: WarningMessageOptions,
  ) => void | Promise<void>;
  /** True in a live session; absent or false is print mode and sends no message. */
  live?: boolean;
}

/** What a caller may override on the model message while the notification keeps the text. */
export interface WarningOptions {
  /** The custom message type; `WARNING_MESSAGE` by default. */
  customType?: string;
  /** The model message content; the warning text by default. */
  content?: string;
}

/**
 * Raise one warning: notify the operator at warning level, then (only in a
 * live session with a message seam) send the warning to the main-thread agent
 * with a triggered turn.
 */
export async function warn(
  deps: WarningDeps,
  message: string,
  options: WarningOptions = {},
): Promise<void> {
  deps.notify?.(message, "warning");
  if (deps.live !== true) return;
  await deps.sendMessage?.(
    {
      customType: options.customType ?? WARNING_MESSAGE,
      content: options.content ?? message,
      display: true,
    },
    { triggerTurn: true },
  );
}
