/**
 * The deprecation acknowledgement: the open-time yes/no question for the
 * workflow skills that have a command successor.
 *
 * `wayfinder`, `implement-ticket` and `finalize-effort` each have a normal
 * route through a slash command (`/wayfinder`, `/effort-loop`). Opening one of
 * those skills asks the operator whether to continue on the skill route anyway;
 * the question is keyed by skill, and the answer is held in memory for the
 * session, so a reopened skill is not asked again.
 *
 * The module holds no session seams of its own: `tw_open` calls the question
 * through the tool context's `confirm` and records the outcome through the
 * workflow-feedback route, so the module stays testable without a session.
 */

/** The command that is the normal route for each deprecated skill route. */
export const DEPRECATION_ROUTES: Readonly<Record<string, string>> = {
  wayfinder: "/wayfinder",
  "implement-ticket": "/effort-loop",
  "finalize-effort": "/effort-loop",
};

/** One open-time question about a skill route's command successor. */
export interface DeprecationQuestion {
  skill: string;
  command: string;
  title: string;
  message: string;
}

/** The command that is the normal route for a skill, or null when none exists. */
export function deprecationCommandFor(skill: string): string | null {
  return Object.prototype.hasOwnProperty.call(DEPRECATION_ROUTES, skill)
    ? DEPRECATION_ROUTES[skill]!
    : null;
}

/**
 * The yes/no question for one skill, keyed by the skill name. Null for a skill
 * with no command successor. The wording names the skill and the command, and
 * is phrased so `yes` means continuing on the skill route.
 */
export function deprecationQuestion(skill: string): DeprecationQuestion | null {
  const command = deprecationCommandFor(skill);
  if (command === null) return null;
  return {
    skill,
    command,
    title: `Continue on the ${skill} skill route?`,
    message:
      `The '${skill}' skill is deprecated: the normal route is the ${command} command. ` +
      `Continue on the skill route anyway?`,
  };
}

/** The outcome of asking the deprecation question for one skill. */
export type DeprecationOutcome = "continued" | "refused" | "unanswered";

/** One workflow-feedback row recording an acknowledgement outcome. */
export interface DeprecationFeedbackRow {
  kind: "friction";
  data: {
    event: "deprecation-acknowledgement";
    skill: string;
    command: string;
    outcome: DeprecationOutcome;
  };
}

/** The feedback row one outcome writes: one row naming the skill. */
export function deprecationFeedbackRow(
  skill: string,
  outcome: DeprecationOutcome,
): DeprecationFeedbackRow {
  return {
    kind: "friction",
    data: {
      event: "deprecation-acknowledgement",
      skill,
      command: deprecationCommandFor(skill) ?? "",
      outcome,
    },
  };
}

/** The skills this session has already answered, held in memory only. */
const answers = new Map<string, DeprecationOutcome>();

/** What this session already answered for a skill, or undefined when unasked. */
export function deprecationAnswerFor(
  skill: string,
): DeprecationOutcome | undefined {
  return answers.get(skill);
}

/** Remember one skill's answer for the rest of the session. */
export function rememberDeprecationAnswer(
  skill: string,
  outcome: DeprecationOutcome,
): void {
  answers.set(skill, outcome);
}

/** The skills this session has already answered. */
export function answeredDeprecationSkills(): Set<string> {
  return new Set(answers.keys());
}

/** Forget every answer: a fresh session asks again. */
export function resetDeprecationAnswers(): void {
  answers.clear();
}
