/**
 * The per-rung recovery allowance.
 *
 * One attempt owns one allowance: a bounded pool of automated recovery
 * actions shared across verifier feedback, deviation send-back, and repair.
 * `runAttempt` creates a fresh allowance for every rung, so a climb resets the
 * count, and the allowance is an in-memory object bounded by the attempt's
 * remaining wall-clock budget, never a journal row kind or a timer.
 */

/** The default cap: two automated recovery actions per rung attempt. */
export const RECOVERY_CAP = 2;

/** What may consume a unit of the allowance. */
export type RecoveryAction =
  "verifier-feedback" | "deviation-send-back" | "repair";

/** One rung attempt's recovery allowance: its cap, use count, and remaining units. */
export interface RecoveryAllowance {
  /** The most actions this allowance permits. */
  readonly cap: number;
  /** How many actions have been taken. */
  readonly used: number;
  /** How many actions remain. */
  readonly remaining: number;
  /**
   * Consume one unit for the named action. Returns true and counts the unit
   * while the allowance lasts, and false with no change once it is spent.
   */
  take(action: RecoveryAction): boolean;
}

/** Create one allowance with the given cap (two when omitted). */
export function createRecoveryAllowance(cap = RECOVERY_CAP): RecoveryAllowance {
  const limit = Number.isFinite(cap)
    ? Math.max(0, Math.trunc(cap))
    : RECOVERY_CAP;
  let used = 0;
  return {
    get cap(): number {
      return limit;
    },
    get used(): number {
      return used;
    },
    get remaining(): number {
      return limit - used;
    },
    take(_action: RecoveryAction): boolean {
      if (used >= limit) return false;
      used += 1;
      return true;
    },
  };
}
