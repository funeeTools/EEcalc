/**
 * Keyboard stepping through the calculators, for quick checks across many pages:
 *   Ctrl+→ / Ctrl+←  next / previous calculator, running on into the next category at the end of one
 *   Ctrl+↓ / Ctrl+↑  first calculator of the next / previous category
 * Only ready calculators are visited, in menu order; links to calculators in other categories (↗) and
 * planned pages are skipped. Both ends wrap around. Not active while typing in a field, where Ctrl+←/→
 * moves the cursor by a word.
 */

import { CATEGORIES, type CalcEntry } from './registry';

const visitable = (c: CalcEntry): boolean => !!c.load && !c.aliasOf;

/** Every visitable calculator, in category then menu order */
function sequence(): CalcEntry[] {
  return CATEGORIES.flatMap((cat) => cat.calcs.filter(visitable));
}

/** The calculator after (dir 1) or before (dir −1) `id`. Another version steps from its default. */
export function stepCalc(id: string, dir: 1 | -1): string {
  const seq = sequence();
  const base = id.split('@')[0];
  const i = seq.findIndex((c) => c.id === base);
  if (i >= 0) return seq[(i + dir + seq.length) % seq.length].id;
  // A planned page sits after its category's ready calculators.
  const catAt = (cid: string) => CATEGORIES.findIndex((c) => c.id === cid.split('/')[0]);
  const at = catAt(base);
  const hit = dir > 0 ? seq.find((c) => catAt(c.id) > at) ?? seq[0] : [...seq].reverse().find((c) => catAt(c.id) <= at) ?? seq[seq.length - 1];
  return hit.id;
}

/** The first calculator of the category after (dir 1) or before (dir −1) the one holding `id`; categories with nothing ready are skipped. */
export function stepCategory(id: string, dir: 1 | -1): string {
  const n = CATEGORIES.length;
  const at = Math.max(0, CATEGORIES.findIndex((c) => c.id === id.split('/')[0]));
  for (let k = 1; k <= n; k++) {
    const first = CATEGORIES[(at + dir * k + n * k) % n].calcs.find(visitable);
    if (first) return first.id;
  }
  return id;
}

/** True when the key press belongs to a text field (Ctrl+←/→ moves its cursor by a word). */
function inField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes(t.type);
}

/** Where a key press should take the app, or null when it is not a stepping key. */
export function keyTarget(e: KeyboardEvent, currentId: string): string | null {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.defaultPrevented || inField(e.target) || !currentId) return null;
  switch (e.key) {
    case 'ArrowRight':
      return stepCalc(currentId, 1);
    case 'ArrowLeft':
      return stepCalc(currentId, -1);
    case 'ArrowDown':
      return stepCategory(currentId, 1);
    case 'ArrowUp':
      return stepCategory(currentId, -1);
  }
  return null;
}
