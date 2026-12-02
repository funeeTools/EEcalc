/**
 * Find: the searchable overlay of every calculator (Ctrl+K; doubles as the phone menu).
 *
 * With a query it shows one ranked list from search.ts, best match first, with its length, the
 * matched title words highlighted and each row's category beside it. With an empty box it shows the user's recent
 * calculators, the most popular ones, then every category for browsing. ↑/↓ move, Enter opens.
 */

import { h, clear } from '@/core/ui/dom';
import { settings } from '@/core/settings';
import { ALL_CALCS, type CalcEntry, type Category } from './registry';
import { loadPageTerms, popularCalcs, searchCalcs } from './search';
import { workbook } from './workbook';

const RECENT_SHOWN = 5;
const POPULAR_SHOWN = 8;

export const byId = new Map(ALL_CALCS.map((x) => [x.calc.id, x]));

/** Recent calculators from the workbook, other versions folded into their default, newest first. */
export function recentIds(): string[] {
  if (!settings().history) return [];
  const out: string[] = [];
  for (const r of workbook().recent) {
    const id = r.calc.split('@')[0];
    if (byId.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export class Finder {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private list: HTMLElement;
  private rows: HTMLAnchorElement[] = [];
  private sel = 0;

  constructor(private onPick: (id: string) => void) {
    this.input = h('input', { class: 'finder-input', type: 'search', placeholder: 'Search 240+ calculators…', autocomplete: 'off', spellcheck: false, oninput: () => this.render() });
    this.list = h('div', { class: 'finder-list', role: 'listbox' });
    const panel = h(
      'div',
      { class: 'finder-panel', role: 'dialog', 'aria-label': 'Find calculator' },
      h('div', { class: 'finder-top' }, this.input, h('button', { class: 'finder-close', type: 'button', onclick: () => this.close(), 'aria-label': 'Close' }, '✕')),
      this.list,
    );
    this.el = h('div', { class: 'finder', hidden: true, onclick: (e: MouseEvent) => e.target === this.el && this.close() }, panel);
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'Enter') this.rows[this.sel]?.click();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.select(this.sel + (e.key === 'ArrowDown' ? 1 : -1), true);
      }
    });
  }

  open(): void {
    this.el.hidden = false;
    this.input.value = '';
    this.render();
    setTimeout(() => this.input.focus(), 10);
    // the words of every calculator's page load on first use; search again with them once they are in
    loadPageTerms().then(() => {
      searchCalcs('warm');
      if (!this.el.hidden && this.input.value.trim()) this.render();
    });
  }

  close(): void {
    this.el.hidden = true;
  }

  private select(i: number, scroll = false): void {
    if (!this.rows.length) return;
    this.rows[this.sel]?.classList.remove('sel');
    this.sel = Math.max(0, Math.min(this.rows.length - 1, i));
    const row = this.rows[this.sel];
    row.classList.add('sel');
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  }

  private render(): void {
    clear(this.list);
    this.rows = [];
    this.sel = 0;
    const q = this.input.value.trim();
    if (q) {
      const hits = searchCalcs(q, { recent: recentIds() });
      if (hits.length) this.list.appendChild(h('div', { class: 'finder-count' }, `${hits.length} calculator${hits.length === 1 ? '' : 's'}, best match first`));
      for (const hit of hits) {
        const x = byId.get(hit.id);
        if (x) this.add(x.cat, x.calc, hit.marks);
      }
      if (!hits.length) this.list.appendChild(h('div', { class: 'finder-empty' }, 'No match. Try another word for it, or a shorter one.'));
    } else {
      const recent = recentIds().slice(0, RECENT_SHOWN);
      this.section('Recent', recent);
      this.section('Popular', popularCalcs(POPULAR_SHOWN + recent.length).filter((id) => !recent.includes(id)).slice(0, POPULAR_SHOWN));
      for (const cat of [...new Set(ALL_CALCS.map((x) => x.cat))]) {
        this.list.appendChild(h('div', { class: 'finder-cat' }, `${cat.icon}  ${cat.title}`));
        for (const calc of cat.calcs) this.add(cat, calc, [], false);
      }
    }
    this.select(0);
  }

  private section(title: string, ids: string[]): void {
    if (!ids.length) return;
    this.list.appendChild(h('div', { class: 'finder-cat' }, title));
    for (const id of ids) {
      const x = byId.get(id);
      if (x) this.add(x.cat, x.calc, []);
    }
  }

  private add(cat: Category, c: CalcEntry, marks: [number, number][], showCat = true): void {
    const row = calcRow(cat, c, marks, showCat, () => {
      this.close();
      this.onPick(c.id);
    });
    const i = this.rows.length;
    row.addEventListener('pointermove', () => i !== this.sel && this.select(i));
    this.rows.push(row);
    this.list.appendChild(row);
  }
}

/** One result row: category icon, title with the matched words marked, blurb, category name. */
export function calcRow(cat: Category, c: CalcEntry, marks: [number, number][], showCat: boolean, pick: () => void): HTMLAnchorElement {
  return h(
    'a',
    {
      class: `finder-item${c.load ? '' : ' planned'}`,
      role: 'option',
      href: `#/${c.id}`,
      onclick: (e: MouseEvent) => {
        e.preventDefault();
        pick();
      },
    },
    h('span', { class: 'finder-caticon', title: cat.title }, cat.icon),
    h('span', { class: 'finder-title' }, ...highlight(c.title, marks)),
    h('span', { class: 'finder-blurb' }, c.blurb || c.id),
    showCat ? h('span', { class: 'finder-catname' }, cat.short) : null,
    c.load ? null : h('span', { class: 'pill pill-planned' }, 'planned'),
  );
}

/** The title with the marked ranges wrapped in <mark>. */
function highlight(title: string, marks: [number, number][]): (string | HTMLElement)[] {
  const out: (string | HTMLElement)[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a > at) out.push(title.slice(at, a));
    out.push(h('mark', null, title.slice(a, b)));
    at = b;
  }
  if (at < title.length) out.push(title.slice(at));
  return out;
}
