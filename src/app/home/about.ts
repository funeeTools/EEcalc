/**
 * About (sheet 2 of the drawing, sheet.ts): what EEcalc is, how it is made and checked, what the
 * badges mean, where your data stays.
 */

import { h } from '@/core/ui/dom';
import { BADGE_TEXT } from '@/core/calc/page';
import { APP_VERSION } from '../version';
import { CATEGORIES } from '../registry';
import { badge, drawingSheet, ghLink, hotline, READY, type BadgeKind } from './sheet';
import type { PageCtx } from './pages';

export function renderAbout(ctx: PageCtx): HTMLElement {
  let n = 0;
  const sec = (title: string, ...body: (string | Node)[]) => h('section', null, h('h2', null, h('span', { class: 'about-n' }, `${++n}.`), title), ...body);
  const explain = (kind: BadgeKind) => h('div', { class: 'about-badge' }, badge(kind), h('p', null, BADGE_TEXT[kind].tip));
  const body = h(
    'article',
    { class: 'about-text' },
    h('h1', null, 'About EEcalc'),
    h('p', { class: 'about-lede' }, `EEcalc is a free collection of ${READY} electronics calculators in ${CATEGORIES.length} categories. It runs in your browser: no account, no server, and nothing you type leaves the page.`),
    sec(
      'What a calculator page gives you',
      h(
        'ul',
        null,
        h('li', null, 'Inputs on the left. Mark one with ◎ to solve for it; the others stay as you set them.'),
        h('li', null, 'A graph or diagram that redraws as you type, and results, tables and notes below it.'),
        h('li', null, 'The theory and equations further down, with the sources they come from.'),
        h('li', null, 'Tabs: open as many calculators as you like, the same one several times with different numbers.'),
        h('li', null, 'The Workbook: save calculations, and download them as a file to keep or share.'),
      ),
    ),
    sec(
      'How it is made',
      h('p', null, 'The calculators are written by AI, working for a person who decides what gets built and how it should behave. Each equation comes from a primary source cited on its page. Every calculator is then checked by unit tests against published worked examples, by a second implementation written separately, by an independent AI review, and against other online calculators.'),
      h('p', null, 'That is a lot of checking, but it is done by machines. The two badges beside each calculator’s title say what a person has checked.'),
    ),
    sec('The badges', h('h3', null, 'The page: Slop, then Polished'), explain('slop'), explain('polished'), h('h3', null, 'The numbers: Unverified, then Verified'), explain('unverified'), explain('verified')),
    sec('Your data', h('p', null, 'Open tabs, inputs, saved calculations and settings are kept in this browser’s local storage and nowhere else. Clearing the site’s data removes them, so download the Workbook first if you want to keep it. There are no cookies, accounts or analytics.')),
    sec('For AI agents', h('p', null, 'An AI agent can drive every calculator from the page or by URL. ', h('a', { href: './ai.html', target: '_blank' }, 'How AI agents can use EEcalc'), '.')),
    sec(
      'Source, changes and complaints',
      h('p', null, 'EEcalc is developed in the open: ', ghLink('the code is on GitHub'), ', and ', ghLink('the changelog', '/blob/main/CHANGELOG.md'), ' lists what changed in each version.'),
      h('p', null, 'Found a wrong number? ', ghLink('Open an issue on GitHub', '/issues'), ', or try the ', hotline('complaint hotline'), '.'),
    ),
  );
  const notes = h(
    'div',
    null,
    h('div', { class: 'sheet-cl' }, 'Revisions'),
    h('table', { class: 'about-rev' }, h('tbody', null, h('tr', null, h('td', null, APP_VERSION), h('td', null, 'Current. Every earlier revision is in ', ghLink('the changelog', '/blob/main/CHANGELOG.md'), '.')))),
  );
  return drawingSheet({ ctx, page: 'about', title: 'About EEcalc', dwg: 'EEC-ABOUT', body, notes, cls: 'about' });
}
