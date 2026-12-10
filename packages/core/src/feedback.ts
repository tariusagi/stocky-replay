/**
 * What a reader's feedback to the administrators must be: more than `FEEDBACK_MIN_CHARS` characters (a reader who has to write
 * something real, not a word), and at most `FEEDBACK_MAX_CHARS`. Counted in characters, not bytes, after the ends are trimmed.
 */
export const FEEDBACK_MIN_CHARS = 100;
export const FEEDBACK_MAX_CHARS = 5000;

/** How many characters a piece of feedback has, with the blank ends trimmed. */
export function feedbackLength(text: string): number {
  return Array.from(text.trim()).length;
}

/** Why a feedback cannot be sent, or null when it can. */
export function feedbackProblem(text: string): 'tooShort' | 'tooLong' | null {
  const length = feedbackLength(text);
  if (length <= FEEDBACK_MIN_CHARS) return 'tooShort';
  if (length > FEEDBACK_MAX_CHARS) return 'tooLong';
  return null;
}
