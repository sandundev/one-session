// A single modal sheet with a navigation stack (like an iOS/macOS sheet): title, Back, Close, content, footer actions.
// A screen is a function `(view) => void` that calls `view.show({ title, body, actions })` — now or later.
// Late calls from a screen the user has already left are ignored, so slow requests can't repaint the wrong screen.
import { h, icon, $ } from './util.js';

let stack = [];
let current = null;
const dialog = () => $('#sheet');

export function openSheet(screen) {
  stack = [];
  goTo(screen);
  if (!dialog().open) dialog().showModal();
}

export function goTo(screen) {
  stack.push(screen);
  draw(screen);
}

export function back() {
  stack.pop();
  const previous = stack.at(-1);
  if (previous) draw(previous); else closeSheet();
}

export function closeSheet() {
  if (current) current.alive = false;
  stack = [];
  if (dialog().open) dialog().close();
}

export const isSheetOpen = () => dialog().open;

function draw(screen) {
  if (current) current.alive = false;
  const view = { alive: true, show: content => { if (view.alive) paint(content, stack.length > 1); }, back, close: closeSheet, go: goTo };
  current = view;
  screen(view);
}

function paint({ title = '', subtitle = '', body = null, actions = [] }, canBack) {
  const box = $('#sheet-content');
  const top = h('div', { class: 'sheet-bar' },
    canBack ? h('button', { type: 'button', class: 'bar-button', onclick: back }, icon('chevronLeft', 16), 'Back') : h('span'),
    h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close', onclick: closeSheet }, icon('x', 16)));
  const head = h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title' }, title), subtitle ? h('p', null, subtitle) : null);
  const main = h('div', { class: 'sheet-body' }, body);
  const foot = actions.length ? h('div', { class: 'sheet-actions' }, actions) : null;
  box.replaceChildren(...[top, head, main, foot].filter(Boolean));
  const first = box.querySelector('[data-autofocus]');
  if (first) first.focus();
}

// Clicking the dimmed area outside closes the sheet (only if the press also began there, so selecting text can't close it).
export function wireSheet() {
  const d = dialog();
  let down = false;
  d.addEventListener('mousedown', e => { down = e.target === d; });
  d.addEventListener('click', e => { if (down && e.target === d) closeSheet(); down = false; });
  d.addEventListener('close', () => { if (current) current.alive = false; stack = []; });
}

/* ---------- Reusable pieces for sheet content ---------- */

export const button = (label, onclick, kind = '', extra = {}) => h('button', { type: 'button', class: 'btn ' + kind, onclick, ...extra }, label);

/** A grouped, tappable row: icon, title, detail, chevron. */
export function row({ img, glyph, title, detail, onclick, primary = false, trailing, featured = '' }) {
  return h('button', { type: 'button', class: 'row' + (primary ? ' primary-row' : '') + (featured ? ' featured-row' : ''), onclick },
    img ? h('img', { src: img, alt: '', width: 30, height: 30 }) : h('span', { class: 'row-glyph' }, glyph || icon('plus', 16)),
    h('span', { class: 'row-text' }, h('b', null, title, featured ? h('span', { class: 'feature-badge' }, icon('star', 11), featured) : null), detail ? h('small', null, detail) : null),
    trailing || icon('chevronRight', 16));
}

export const notice = (text, tone = '') => h('p', { class: 'notice ' + tone, role: tone === 'err' ? 'alert' : 'status' }, tone === 'ok' ? icon('check', 16) : null, h('span', null, text));
