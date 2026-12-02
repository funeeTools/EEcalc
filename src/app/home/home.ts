/**
 * Home: the front page (sheet 1 of the drawing, sheet.ts), shown on a first visit and when the
 * EEcalc name is clicked. No calculator: a large search bar in the upper part of the drawing area,
 * leaving room for its results below; the page badges explained in the notes; links in the title block.
 */

import { h } from '@/core/ui/dom';
import { searchBox } from './search-box';
import { BADGES, badge, drawingSheet, READY } from './sheet';
import type { PageCtx } from './pages';

const EXAMPLES = ['voltage divider', 'microstrip', 'trace width', 'dBm to watts', '555'];

export function renderHome(ctx: PageCtx, query: Record<string, string>): HTMLElement {
  const box = searchBox({ placeholder: 'Probe for a calculator…', label: 'Search calculators', onPick: (id) => ctx.openCalc(id) });
  const body = h(
    'div',
    { class: 'home-search' },
    h('div', { class: 'sheet-dim', 'aria-hidden': 'true' }, h('span', null, `${READY} calculators`)),
    box.el,
    h('p', { class: 'home-try' }, 'For example: ', ...EXAMPLES.flatMap((q, i) => [h('span', { class: 'home-eg-item' }, h('button', { class: 'home-eg', type: 'button', onclick: () => box.set(q) }, q), i < EXAMPLES.length - 1 ? ',' : ''), i < EXAMPLES.length - 1 ? ' ' : ''])),
  );
  const notes = h('div', null, h('div', { class: 'sheet-cl' }, 'Notes: page badges'), h('ol', null, ...BADGES.map((b) => h('li', null, badge(b.kind), ' ', b.short))));
  const el = drawingSheet({ ctx, page: 'home', title: 'EEcalc, electronics calculators', dwg: 'EEC-HOME', body, notes, cls: 'home' });
  // #/home?q=… starts with that search; otherwise the box is ready to type in on a desktop (on a
  // phone the keyboard would cover the page).
  if (query.q) requestAnimationFrame(() => box.set(query.q));
  else if (matchMedia('(pointer: fine)').matches) requestAnimationFrame(() => box.input.focus({ preventScroll: true }));
  return el;
}
