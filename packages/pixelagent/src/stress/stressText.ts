import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export interface StressedNode {
  node: Text;
  original: string;
  stressed: string;
}

const SKIPPED_PARENTS = 'script,style,noscript,textarea';

/**
 * Lengthen `text` to about `ratio` times its trimmed length by repeating its
 * own words, so language and character set stay the same. Spaced text grows by
 * whole words (it may overshoot by up to one word); text without spaces grows
 * by its own characters with no break added, which is what a long compound
 * word or a CJK label does to a layout. Outer whitespace is kept. Text with no
 * letter or digit (a prompt sign, a bullet, an arrow) is left alone.
 */
export function lengthenText(text: string, ratio: number): string {
  const core = text.trim();
  if (ratio <= 1 || !/[\p{L}\p{N}]/u.test(core)) return text;
  const lead = text.slice(0, text.indexOf(core));
  const trail = text.slice(lead.length + core.length);

  const chars = Array.from(core);
  const target = Math.round(chars.length * ratio);
  const words = core.split(/\s+/);

  if (words.length === 1) {
    const grown = Array.from({ length: target }, (_, i) => chars[i % chars.length]);
    return lead + grown.join('') + trail;
  }

  let grown = core;
  let length = chars.length;
  for (let i = 0; length < target; i += 1) {
    const word = words[i % words.length];
    grown += ` ${word}`;
    length += 1 + Array.from(word).length;
  }
  return lead + grown + trail;
}

/** Lengthen every rendered text node under `root` except PixelAgent's own UI. */
export function stressText(root: Element, ratio: number): StressedNode[] {
  const records: StressedNode[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!parent || parent.closest(PA_OWN_SELECTOR) || parent.closest(SKIPPED_PARENTS)) continue;
    const original = node.data;
    const stressed = lengthenText(original, ratio);
    if (stressed !== original) records.push({ node, original, stressed });
  }
  for (const record of records) record.node.data = record.stressed;
  return records;
}

/**
 * Put the original text back, but only where the node still holds the text we
 * wrote: if the app re-rendered a node while stressed, its new text wins.
 */
export function restoreText(records: StressedNode[]): void {
  for (const { node, original, stressed } of records) {
    if (node.data === stressed) node.data = original;
  }
}

/** Inverse of `restoreText`, for stepping out of the stressed state briefly. */
export function reapplyText(records: StressedNode[]): void {
  for (const { node, original, stressed } of records) {
    if (node.data === original) node.data = stressed;
  }
}
