/**
 * The front page's search bar: the same ranked search as Find (search.ts), with the results in a
 * list that drops down below the bar. ↑/↓ move, Enter opens, Escape clears.
 */

import { h, clear } from '@/core/ui/dom';
import { calcRow, byId, recentIds } from '../finder';
import { loadPageTerms, searchCalcs } from '../search';

export interface SearchBox {
  el: HTMLElement;
  input: HTMLInputElement;
  /** Put text in the box and search it */
  set(q: string): void;
}

/** `list: false` leaves the results to the page (onQuery); Enter then opens the best match. */
export function searchBox(o: { placeholder: string; label: string; onPick: (id: string) => void; prefix?: Node | string; onQuery?: (q: string) => void; list?: boolean }): SearchBox {
  const showList = o.list !== false;
  let rows: HTMLAnchorElement[] = [];
  let sel = 0;
  const list = h('div', { class: 'hsearch-results finder-list', role: 'listbox', hidden: true });
  const input = h('input', {
    class: 'hsearch-input',
    type: 'search',
    placeholder: o.placeholder,
    'aria-label': o.label,
    autocomplete: 'off',
    spellcheck: false,
    oninput: () => render(),
    onfocus: () => {
      void loadPageTerms().then(() => input.value.trim() && render());
      if (showList && input.value.trim()) {
        list.hidden = false;
        fit();
      }
    },
  });
  const el = h('div', { class: 'hsearch' }, h('label', { class: 'hsearch-field' }, o.prefix ? h('span', { class: 'hsearch-prefix' }, o.prefix) : null, input), list);

  const select = (i: number, scroll = false) => {
    if (!rows.length) return;
    rows[sel]?.classList.remove('sel');
    sel = Math.max(0, Math.min(rows.length - 1, i));
    rows[sel].classList.add('sel');
    if (scroll) rows[sel].scrollIntoView({ block: 'nearest' });
  };

  function render(): void {
    const q = input.value.trim();
    o.onQuery?.(q);
    clear(list);
    rows = [];
    sel = 0;
    list.hidden = !q || !showList;
    if (!q || !showList) return;
    const hits = searchCalcs(q, { recent: recentIds() });
    list.appendChild(h('div', { class: 'finder-count' }, hits.length ? `${hits.length} calculator${hits.length === 1 ? '' : 's'}, best match first` : 'No match. Try another word for it, or a shorter one.'));
    for (const hit of hits) {
      const x = byId.get(hit.id);
      if (!x) continue;
      const row = calcRow(x.cat, x.calc, hit.marks, true, () => o.onPick(x.calc.id));
      const i = rows.length;
      row.addEventListener('pointermove', () => i !== sel && select(i));
      rows.push(row);
      list.appendChild(row);
    }
    select(0);
    fit();
  }

  // Keep the list inside the window: up to 560px, ending just above the bottom edge.
  function fit(): void {
    const below = innerHeight - el.getBoundingClientRect().bottom - 22;
    list.style.maxHeight = `${Math.max(200, Math.min(560, below))}px`;
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      render();
    } else if (e.key === 'Enter') {
      if (showList) rows[sel]?.click();
      else if (input.value.trim()) {
        const best = searchCalcs(input.value.trim())[0];
        if (best) o.onPick(best.id);
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      select(sel + (e.key === 'ArrowDown' ? 1 : -1), true);
    }
  });
  // A click elsewhere folds the list away; focusing the box again brings it back.
  const outside = (e: PointerEvent) => {
    if (!el.isConnected) document.removeEventListener('pointerdown', outside);
    else if (!el.contains(e.target as Node)) list.hidden = true;
  };
  document.addEventListener('pointerdown', outside);

  return {
    el,
    input,
    set(q: string) {
      input.value = q;
      input.focus();
      render();
    },
  };
}
