/**
 * The look of the app's own pages: an engineering drawing sheet. A frame with grid references
 * around the edge, the page in the drawing area, and along the bottom a notes block and a title
 * block (title, source, complaints, drawing number, revision, sheet n of 2). Home is sheet 1,
 * About sheet 2.
 */

import { h } from '@/core/ui/dom';
import { BADGE_TEXT } from '@/core/calc/page';
import { ALL_CALCS } from '../registry';
import { APP_VERSION } from '../version';
import type { PageCtx, PageId } from './pages';

export const GITHUB = 'https://github.com/funeeTools/EEcalc';
/** Calculators that are built (link entries not counted) */
export const READY = ALL_CALCS.filter((x) => x.calc.load && !x.calc.aliasOf).length;

export type BadgeKind = keyof typeof BADGE_TEXT;

/** The badges in the order they are explained, each with a one-line meaning */
export const BADGES: { kind: BadgeKind; short: string }[] = [
  { kind: 'slop', short: 'Built by AI and checked by machines (tests, a second implementation, an AI review). No person has gone over the page yet.' },
  { kind: 'polished', short: 'A person has gone over the page by hand until it reads and behaves right.' },
  { kind: 'unverified', short: 'No person has checked the numbers against a trusted reference yet.' },
  { kind: 'verified', short: 'A person has checked the results against a published example, a measurement or a proven tool.' },
];

/** A badge as it appears in a calculator's title bar, without the hover explanation */
export function badge(kind: BadgeKind): HTMLElement {
  const b = BADGE_TEXT[kind];
  return h('span', { class: `status-badge ${b.cls} sheet-badge` }, h('span', { class: 'sb-icon', 'aria-hidden': 'true' }, b.icon), b.label);
}

export const ghLink = (text: string, path = ''): HTMLAnchorElement => h('a', { href: GITHUB + path, target: '_blank', rel: 'noopener' }, text);

export const pageLink = (ctx: PageCtx, id: PageId, text: string): HTMLAnchorElement =>
  h('a', { href: `#/${id}`, onclick: (e: MouseEvent) => { e.preventDefault(); ctx.showPage(id); } }, text);

/** The complaint hotline: not connected (yet). A click says so. */
export function hotline(text: string): HTMLElement {
  const note = h('span', { class: 'hotline-note', role: 'status', hidden: true }, 'All operators are busy. Your complaint will be ignored in the order it was received.');
  const a = h('a', { href: '#/home', class: 'hotline', onclick: (e: MouseEvent) => { e.preventDefault(); note.hidden = !note.hidden; } }, text);
  return h('span', { class: 'hotline-wrap' }, a, note);
}

const SHEETS: PageId[] = ['home', 'about'];

export function drawingSheet(o: { ctx: PageCtx; page: PageId; title: string; dwg: string; body: Node; notes: Node; cls: string }): HTMLElement {
  const zones = (side: string, marks: string[]) => h('div', { class: `sheet-zones sheet-${side}`, 'aria-hidden': 'true' }, ...marks.map((m) => h('span', null, m)));
  const nums = ['1', '2', '3', '4', '5', '6'];
  const lets = ['A', 'B', 'C', 'D'];
  const cell = (label: string, ...v: (string | Node)[]) => h('td', null, h('span', { class: 'sheet-cl' }, label), h('span', { class: 'sheet-cv' }, ...v));
  // "Sheet 1 of 2", with a link to the other sheet below it
  const n = SHEETS.indexOf(o.page) + 1;
  const other = n === 1 ? pageLink(o.ctx, 'about', 'Sheet 2: About ›') : pageLink(o.ctx, 'home', '‹ Sheet 1: Home');
  return h(
    'div',
    { class: `sheet-page ${o.cls}` },
    h(
      'div',
      { class: 'sheet' },
      zones('top', nums),
      zones('bot', nums),
      zones('left', lets),
      zones('right', lets),
      h(
        'div',
        { class: 'sheet-inner' },
        h('div', { class: 'sheet-body' }, o.body),
        h(
          'div',
          { class: 'sheet-bottom' },
          h('div', { class: 'sheet-notes' }, o.notes),
          h(
            'table',
            { class: 'sheet-tb' },
            h(
              'tbody',
              null,
              h('tr', null, h('td', { colspan: 2, class: 'sheet-title' }, h('span', { class: 'sheet-cl' }, 'Title'), h('span', { class: 'sheet-cv' }, o.title)), cell('Scale', 'NTS')),
              h('tr', null, cell('Source', ghLink('GitHub')), cell('Complaints', hotline('Hotline')), cell('Drawn', 'AI')),
              h('tr', null, cell('Dwg no.', o.dwg), cell('Rev', APP_VERSION), cell('Sheet', `${n} of ${SHEETS.length}`, h('span', { class: 'sheet-other' }, other))),
            ),
          ),
        ),
      ),
    ),
  );
}
