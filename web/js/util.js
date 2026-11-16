// Small helpers shared by every screen. No framework: `h()` builds DOM nodes, so text is never parsed as HTML.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** h('button', { class: 'x', onclick: fn, disabled: true }, 'Label', childNode) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter(child => child != null && child !== false));
  return el;
}

// Icons are 1.6px-stroke outlines on a 24px grid (SF Symbols feel). Paths are constants, never user data.
const PATHS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  sidebar: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M9.5 5v14"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  refresh: '<path d="M20 7v5h-5"/><path d="M5.5 9a7 7 0 0 1 12-2L20 12M4 17v-5h5"/><path d="M4 12l.5 1a7 7 0 0 0 12 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8"/><path d="M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5H10"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5v-2A2 2 0 0 0 13.5 4.5h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  chat: '<path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V15h-.5A1.5 1.5 0 0 1 5 13.5Z"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 1.5"/>',
  folder: '<path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H10l2 2.5h6.5A1.5 1.5 0 0 1 20 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17Z"/>',
  person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19c.8-3.3 3.6-5 7-5s6.2 1.7 7 5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8Z" fill="currentColor"/>',
  spark: '<path d="M12 3c.8 4.6 2.4 6.6 7 9-4.6 2.4-6.2 4.4-7 9-.8-4.6-2.4-6.6-7-9 4.6-2.4 6.2-4.4 7-9Z"/>',
  tray: '<path d="M4 13.5 6.5 6h11L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18Z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/>',
  slash: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
  coffee: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M9 3.5v2M12.5 3.5v2"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 4.9 4.9l-9.2 9.2a2.1 2.1 0 0 1-3-3Z"/><path d="M14 6a4 4 0 0 1 5-1.5l-2.5 2.5 1 1 2.5-2.5A4 4 0 0 1 14 6Z"/>'
};

export function icon(name, size = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  svg.innerHTML = PATHS[name] || '';
  return svg;
}

const day = 86400000;
/** "2:14 PM" today, "Yesterday", weekday this week, "Nov 8" this year, "Nov 8, 2025" before. */
export function shortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(+date)) return '';
  const now = new Date(), startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (+date >= startOfToday) return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
  if (+date >= startOfToday - day) return 'Yesterday';
  if (+date >= startOfToday - 6 * day) return new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(date);
  return new Intl.DateTimeFormat(undefined, date.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

/** For "last used …": adds the time when it was today or yesterday, so two recent uses can be told apart. */
export function usedWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(+date)) return '';
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
  const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (+date >= today) return `today, ${time}`;
  if (+date >= today - 86400000) return `yesterday, ${time}`;
  return shortDate(value);
}

export function longDate(value) {
  const date = new Date(value);
  return Number.isNaN(+date) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** Section title for the conversation list. */
export function dateGroup(value) {
  const date = new Date(value);
  if (Number.isNaN(+date)) return 'Earlier';
  const now = new Date(), startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (+date >= startOfToday) return 'Today';
  if (+date >= startOfToday - day) return 'Yesterday';
  if (+date >= startOfToday - 6 * day) return 'Previous 7 days';
  if (+date >= startOfToday - 29 * day) return 'Previous 30 days';
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
}

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const debounce = (fn, ms) => { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); }; };
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const idle = fn => (window.requestIdleCallback || setTimeout)(fn);

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function safeStorage() {
  return {
    get: (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
    set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode: it just won't persist */ } }
  };
}
