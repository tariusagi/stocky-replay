/**
 * The comment written on a finished replay session: lines of runs, each run some text with an optional colour (one of
 * sixteen) and bold. Kept as plain data, never as HTML, so showing it needs no sanitising and nothing can be injected.
 */
export interface CommentRun {
  t: string;
  /** One of COMMENT_COLORS. */
  c?: string;
  b?: true;
}
export type ReviewComment = CommentRun[][];

/** Sixteen common text colours, as the editor offers them. */
export const COMMENT_COLORS = [
  '#000000', '#7f7f7f', '#ffffff', '#c0392b',
  '#e74c3c', '#e67e22', '#f1c40f', '#27ae60',
  '#2ecc71', '#16a085', '#1abc9c', '#2980b9',
  '#3498db', '#8e44ad', '#9b59b6', '#e84393',
] as const;

export const MAX_COMMENT_LINES = 200;
export const MAX_COMMENT_CHARS = 5000;
const MAX_RUNS_PER_LINE = 60;

/** The comment as the server or the editor may keep it, or null when it is empty or not one. */
export function sanitizeComment(raw: unknown): ReviewComment | null {
  if (!Array.isArray(raw)) return null;
  const lines: ReviewComment = [];
  let chars = 0;
  for (const line of raw.slice(0, MAX_COMMENT_LINES)) {
    const runs: CommentRun[] = [];
    if (Array.isArray(line)) {
      for (const run of line.slice(0, MAX_RUNS_PER_LINE)) {
        if (typeof run !== 'object' || run === null) continue;
        const { t, c, b } = run as Record<string, unknown>;
        if (typeof t !== 'string') continue;
        // eslint-disable-next-line no-control-regex
        const text = t.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, Math.max(0, MAX_COMMENT_CHARS - chars));
        if (text === '') continue;
        chars += text.length;
        const clean: CommentRun = { t: text };
        if (typeof c === 'string' && (COMMENT_COLORS as readonly string[]).includes(c)) clean.c = c;
        if (b === true) clean.b = true;
        runs.push(clean);
      }
    }
    lines.push(runs);
  }
  while (lines.length > 0 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines.length > 0 ? lines : null;
}

const BLOCKS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3']);

/** `rgb(r, g, b)` or `#rrggbb` as the nearest of the sixteen colours. */
function nearestColor(css: string): string | undefined {
  let rgb: [number, number, number] | null = null;
  const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(css);
  if (m) rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    const h = /^#([0-9a-f]{6})$/i.exec(css.trim());
    if (h) rgb = [0, 2, 4].map((i) => parseInt(h[1]!.slice(i, i + 2), 16)) as [number, number, number];
  }
  if (!rgb) return undefined;
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const color of COMMENT_COLORS) {
    const d = [0, 2, 4].reduce((sum, i, k) => sum + (parseInt(color.slice(1 + i, 3 + i), 16) - rgb![k]!) ** 2, 0);
    if (d < bestDistance) {
      bestDistance = d;
      best = color;
    }
  }
  return best;
}

/** What the editor's content reads as: its lines and the runs in them (from the DOM an editable element builds). */
export function commentFromDom(root: Node): ReviewComment | null {
  const lines: ReviewComment = [[]];
  const current = () => lines[lines.length - 1]!;
  const newline = () => lines.push([]);
  function walk(node: Node, color: string | undefined, bold: boolean): void {
    if (node.nodeType === 3) {
      const text = node.textContent ?? '';
      if (text !== '') current().push({ t: text, ...(color ? { c: color } : {}), ...(bold ? { b: true as const } : {}) });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') {
      newline();
      return;
    }
    let c = color;
    let b = bold;
    if (el.tagName === 'B' || el.tagName === 'STRONG') b = true;
    const weight = el.style?.fontWeight;
    if (weight === 'bold' || (weight !== '' && Number(weight) >= 600)) b = true;
    if (weight === 'normal' || weight === '400') b = false;
    const css = el.style?.color || el.getAttribute('color') || '';
    if (css) c = nearestColor(css) ?? c;
    const block = BLOCKS.has(el.tagName);
    if (block && current().length > 0) newline();
    el.childNodes.forEach((child) => walk(child, c, b));
    if (block && current().length > 0) newline();
  }
  root.childNodes.forEach((child) => walk(child, undefined, false));
  return sanitizeComment(lines);
}
