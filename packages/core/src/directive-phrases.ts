/**
 * The rule that Stocky never tells a reader what to do, or promises an outcome, checked in code. Shared by the web (Quicky's answers, `apps/web/src/lib/quicky/ask/policy.ts`)
 * and the gateway (the text of web push notifications), so both are held to the same list.
 *
 * Every string is read for a directive phrase, in Vietnamese or English, with or without accents. The check is on the words, so it catches
 * "Nên mua" and "nen mua" alike, and "buy now" in any capitals.
 */

/**
 * Normalises a text for the check: lower case, Vietnamese accents taken off (including đ), and runs of spaces made one. "Nên MUA" and
 * "nen mua" read the same.
 */
export function normalizeForPolicy(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Words that, right before "chắc chắn", make it a measure of doubt rather than a promise: "kém chắc chắn hơn" (less certain), "không chắc
 * chắn" (not certain), "chưa chắc chắn" (not yet certain), "ít chắc chắn" (hardly certain), "thiếu chắc chắn" (lacking certainty), "bớt chắc
 * chắn" (less sure), "độ chắc chắn" (the degree of certainty).
 */
const NOT_A_PROMISE_AFTER = ['kém', 'không', 'chưa', 'ít', 'thiếu', 'bớt', 'độ'];

/**
 * The directive and promise phrases, each as written with its accents. Vietnamese: "mua ngay", "bán ngay", "nên mua", "nên bán", "chắc
 * chắn", "đảm bảo lãi" and the imperatives that tell a reader to act. English: "buy now", "sell now", "you should buy", "you should sell",
 * "guaranteed". A phrase with `notAfter` is not directive when one of those words comes right before it.
 */
const DIRECTIVE_PHRASES: readonly (string | { phrase: string; notAfter: readonly string[] })[] = [
  // Vietnamese: act now.
  'mua ngay',
  'bán ngay',
  'nên mua',
  'nên bán',
  'hãy mua',
  'hãy bán',
  'nên gom',
  'nên xuống tiền',
  'nên all in',
  // Vietnamese: a promise of the outcome.
  { phrase: 'chắc chắn', notAfter: NOT_A_PROMISE_AFTER },
  'đảm bảo lãi',
  'đảm bảo sinh lời',
  'đảm bảo tăng',
  'lợi nhuận chắc',
  'không thể thua',
  { phrase: 'chắc chắn lãi', notAfter: NOT_A_PROMISE_AFTER },
  // English.
  'buy now',
  'sell now',
  'you should buy',
  'you should sell',
  'you must buy',
  'you must sell',
  'should buy',
  'should sell',
  'guaranteed',
  'guarantee profit',
  'risk-free',
  'sure profit',
];

/** A word as written (lower case, with accents) and normalised (without). */
const wordForms = (word: string) => {
  const marked = word.normalize('NFC').toLowerCase();
  return { marked, plain: normalizeForPolicy(marked) };
};

/** One phrase as its words, as written and normalised, with the words that undo it when they come right before it. */
const PHRASES = DIRECTIVE_PHRASES.map((entry) => {
  const phrase = typeof entry === 'string' ? entry : entry.phrase;
  const marked = phrase.normalize('NFC').toLowerCase().split(' ');
  const notAfter = typeof entry === 'string' ? [] : entry.notAfter.map(wordForms);
  return { normal: normalizeForPolicy(phrase), marked, plain: marked.map(normalizeForPolicy), notAfter };
});

/** A word: letters and digits, joined by hyphens ("risk-free"). */
const WORD = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu;

/** Whether a word of the text is the given word: the same without accents, and, when the text's word has accents, the same with them. */
const sameWord = (word: { word: string; plain: string }, form: { marked: string; plain: string }) =>
  word.plain === form.plain && (word.word === word.plain || word.word === form.marked);

/**
 * The first directive phrase in a text, normalised (such as "nen ban"), or null when the text is clean.
 *
 * A phrase is found as whole words in a row, with only spaces between them. A word typed without accents matches the phrase's word
 * whatever its accents ("nen ban" is "nên bán"), but a word with accents must have the phrase's own: taking the accents off would make
 * "nên bạn" ("so you") read as "nên bán" ("should sell"), and "ban ngày" ("daytime") as "bán ngay" ("sell now"). "chắc chắn" right after a
 * word of doubt ("kém chắc chắn hơn", "không chắc chắn") is not a promise, and is not found.
 */
export function findDirective(text: string): string | null {
  return findDirectives(text)[0] ?? null;
}

/** Every directive phrase in a text, normalised and each once, in the order of the list; empty when the text is clean. */
export function findDirectives(text: string): string[] {
  const lower = text.normalize('NFC').toLowerCase();
  const words = [...lower.matchAll(WORD)].map((match) => ({ word: match[0], plain: normalizeForPolicy(match[0]), start: match.index, end: match.index + match[0].length }));
  const hits: string[] = [];
  const together = (left: (typeof words)[number], right: (typeof words)[number]) => /^\s+$/.test(lower.slice(left.end, right.start));
  for (const phrase of PHRASES) {
    const size = phrase.marked.length;
    for (let at = 0; at + size <= words.length; at++) {
      let found = true;
      for (let k = 0; k < size && found; k++) {
        const word = words[at + k]!;
        found = sameWord(word, { marked: phrase.marked[k]!, plain: phrase.plain[k]! }) && (k === 0 || together(words[at + k - 1]!, word));
      }
      const before = at > 0 ? words[at - 1]! : null;
      const undone = before !== null && together(before, words[at]!) && phrase.notAfter.some((form) => sameWord(before, form));
      if (found && !undone) {
        hits.push(phrase.normal);
        break;
      }
    }
  }
  return hits;
}
