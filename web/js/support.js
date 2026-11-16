// Buy me a coffee. The yellow badge in the top bar is always there. Beyond that, two prompts with separate jobs:
//  • The centred pop-up marks a moment: after a successful handoff or share (once that sheet closes, at most every
//    15 minutes), or when you come back after five minutes or more away (at most once an hour).
//  • The corner card is a quiet reminder while you work: after five minutes of use, at most once an hour.
// They never pile up: neither appears within 30 minutes of the other, and opening the pop-up removes the card.
import { h, icon, safeStorage, $ } from './util.js';

const URL = 'https://buymeacoffee.com/sandun';
const store = safeStorage();
const MINUTE = 60000;
export const coffee = { lastActive: Date.now(), startedAt: Date.now(), pendingThanks: false };  // exported so tests can simulate time

export const coffeeLink = (label = 'Buy me a coffee', cls = 'coffee-btn') =>
  h('a', { class: cls, href: URL, target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'cup', 'aria-hidden': 'true' }, '☕'), label);

const since = key => Date.now() - Number(store.get(key, '0'));
const stamp = key => store.set(key, String(Date.now()));

/** Centred pop-up. Skipped while another dialog is open, or if it (or the corner card) was shown too recently. */
export function showCoffee({ gap = 0, cardGap = 0 } = {}) {
  const modal = $('#coffee-modal');
  if (!modal || modal.open || document.querySelector('dialog[open]')) return false;
  if (since('os-coffee-shown') < gap * MINUTE || since('os-coffee-card') < cardGap * MINUTE) return false;
  stamp('os-coffee-shown');
  $('#coffee-card')?.remove();
  modal.showModal();
  return true;
}

/** Corner card: small, dismissible, never blocks anything. */
export function showCoffeeCard({ force = false } = {}) {
  if ($('#coffee-card') || document.querySelector('dialog[open]')) return false;
  if (!force && (since('os-coffee-card') < 60 * MINUTE || since('os-coffee-shown') < 30 * MINUTE)) return false;
  stamp('os-coffee-card');
  const close = () => { card.classList.add('leaving'); setTimeout(() => card.remove(), 200); };
  const card = h('aside', { id: 'coffee-card', class: 'coffee-side', role: 'complementary', 'aria-label': 'Support One Session' },
    h('button', { type: 'button', class: 'icon-button coffee-side-close', 'aria-label': 'Dismiss', onclick: close }, icon('x', 15)),
    h('div', { class: 'coffee-side-cup', 'aria-hidden': 'true' }, '☕'),
    h('b', null, 'Enjoying One Session?'),
    h('p', null, 'If it’s been helpful, you can support the project with a coffee so we can keep it up to date.'),
    h('div', { class: 'coffee-side-actions' },
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Not now'),
      coffeeLink('Buy me a coffee', 'coffee-btn')));
  card.querySelector('a').addEventListener('click', () => setTimeout(close, 300));
  document.body.append(card);
  return true;
}

/** Call when a handoff or share succeeds; the pop-up follows when the sheet closes. */
export function thankAfterSuccess() { coffee.pendingThanks = true; }

export function wireCoffee() {
  const modal = $('#coffee-modal');
  $('#coffee-later').addEventListener('click', () => modal.close());
  $('#coffee-go').addEventListener('click', () => setTimeout(() => modal.close(), 300));
  let down = false;  // clicking the dimmed area closes it (only if the press began there)
  modal.addEventListener('mousedown', e => { down = e.target === modal; });
  modal.addEventListener('click', e => { if (down && e.target === modal) modal.close(); down = false; });

  $('#sheet').addEventListener('close', () => {
    if (!coffee.pendingThanks) return;
    coffee.pendingThanks = false;
    setTimeout(() => showCoffee({ gap: 15 }), 350);
  });

  // Coming back after five minutes or more away → the pop-up (let the click that woke the app finish first).
  const activity = () => {
    const away = Date.now() - coffee.lastActive;
    coffee.lastActive = Date.now();
    if (away >= 5 * MINUTE) setTimeout(() => showCoffee({ gap: 60, cardGap: 30 }), 600);
  };
  document.addEventListener('pointerdown', activity, true);
  document.addEventListener('keydown', activity, true);
  document.addEventListener('wheel', activity, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') activity(); });

  // After five minutes of use (the window open and you active in the last few minutes) → the corner card.
  setInterval(() => {
    const used = Date.now() - coffee.startedAt >= 5 * MINUTE, recent = Date.now() - coffee.lastActive < 3 * MINUTE;
    if (used && recent && document.visibilityState === 'visible') showCoffeeCard();
  }, MINUTE);
}
