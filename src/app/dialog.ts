/**
 * Small modal questions: a name to type, or a choice between a few ways to go on. Escape, a click
 * outside and Cancel all answer null. Focus goes back where it was when the dialog closes.
 */

import { h } from '@/core/ui/dom';

type Body = (Node | string | null)[];

function modal(title: string, body: Body, onCancel: () => void): { box: HTMLElement; close: () => void } {
  const back = document.activeElement as HTMLElement | null;
  const box = h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', { class: 'dlg-title' }, title), ...body);
  const overlay = h('div', { class: 'dlg-overlay', onclick: (e: MouseEvent) => e.target === overlay && onCancel() }, box);
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  });
  document.body.appendChild(overlay);
  return {
    box,
    close: () => {
      overlay.remove();
      back?.focus?.({ preventScroll: true });
    },
  };
}

/** Ask for a name. Resolves with the text (trimmed, maybe empty), or null when cancelled. */
export function askName(o: { title: string; body?: Body; label: string; value: string; ok: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input', { class: 'dlg-input', value: o.value, maxlength: 120, 'aria-label': o.label, spellcheck: false });
    const done = (v: string | null) => {
      m.close();
      resolve(v);
    };
    const m = modal(
      o.title,
      [
        ...(o.body ?? []),
        h('label', { class: 'dlg-label' }, o.label, input),
        h(
          'div',
          { class: 'dlg-btns' },
          h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, 'Cancel'),
          h('button', { class: 'btn btn-go', type: 'button', onclick: () => done(input.value.trim()) }, o.ok),
        ),
      ],
      () => done(null),
    );
    input.addEventListener('keydown', (e) => e.key === 'Enter' && done(input.value.trim()));
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  });
}

/** Ask which way to go on. Each choice is a large button with a line saying what it does; resolves with its value, or null. */
export function askChoice<T extends string>(o: { title: string; body?: Body; choices: { value: T; label: string; detail: string }[] }): Promise<T | null> {
  return new Promise((resolve) => {
    const done = (v: T | null) => {
      m.close();
      resolve(v);
    };
    const m = modal(
      o.title,
      [
        ...(o.body ?? []),
        h('div', { class: 'dlg-choices' }, ...o.choices.map((c) => h('button', { class: 'dlg-choice', type: 'button', onclick: () => done(c.value) }, h('span', { class: 'dlg-choice-label' }, c.label), h('span', { class: 'dlg-choice-detail' }, c.detail)))),
        h('div', { class: 'dlg-btns' }, h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, 'Cancel')),
      ],
      () => done(null),
    );
    requestAnimationFrame(() => m.box.querySelector<HTMLButtonElement>('.dlg-choice')?.focus());
  });
}
