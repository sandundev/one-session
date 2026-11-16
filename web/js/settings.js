// Appearance: light/dark/auto and an accent colour, remembered on this device. Applied before first paint (see index.html).
import { h, icon, safeStorage, $ } from './util.js';
import { coffeeLink } from './support.js';

const store = safeStorage();
export const ACCENTS = [
  ['indigo', 'Indigo', '#5b5bd6'],
  ['blue', 'Ocean', '#0a6cff'],
  ['purple', 'Orchid', '#8a4dff'],
  ['pink', 'Rose', '#d6307f'],
  ['orange', 'Sunset', '#e0600f'],
  ['graphite', 'Graphite', '#5f6670']
];
const MODES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];

export function applyAppearance() {
  const root = document.documentElement;
  const accent = store.get('os-accent', 'indigo'), mode = store.get('os-mode', 'auto');
  root.dataset.accent = ACCENTS.some(a => a[0] === accent) ? accent : 'indigo';
  if (mode === 'light' || mode === 'dark') root.dataset.mode = mode; else delete root.dataset.mode;
}

export function wireSettings() {
  const button = $('#settings-btn'), pop = $('#settings-pop');
  const render = () => {
    const accent = store.get('os-accent', 'indigo'), mode = store.get('os-mode', 'auto');
    pop.replaceChildren(...[
      h('p', { class: 'pop-title' }, 'Appearance'),
      h('p', { class: 'pop-label first' }, 'Mode'),
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Mode' }, MODES.map(([id, name]) =>
        h('button', { type: 'button', role: 'radio', 'aria-checked': String(id === mode), onclick: () => { store.set('os-mode', id); applyAppearance(); render(); } }, name))),
      h('p', { class: 'pop-label' }, 'Theme'),
      h('div', { class: 'themes', role: 'radiogroup', 'aria-label': 'Theme' }, ACCENTS.map(([id, name, color]) =>
        h('button', { type: 'button', role: 'radio', class: 'theme', style: `--swatch:${color}`, 'aria-checked': String(id === accent), onclick: () => { store.set('os-accent', id); applyAppearance(); render(); } },
          h('span', { class: 'theme-dot' }, id === accent ? icon('check', 14) : null), name))),
      h('div', { class: 'pop-sep' }),
      coffeeLink('Support One Session', 'pop-link coffee-link')].filter(Boolean));
  };
  const set = open => { pop.hidden = !open; button.setAttribute('aria-expanded', String(open)); if (open) render(); };
  button.addEventListener('click', e => { e.stopPropagation(); set(pop.hidden); });
  // composedPath still holds the clicked button even after render() replaced it, so picking a theme keeps the popover open.
  document.addEventListener('click', e => { if (!pop.hidden && !e.composedPath().includes(pop)) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { set(false); button.focus(); } });
}
