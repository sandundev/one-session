// The landing page: "pick up where you left off" for the latest chat, then every chat in scope as a card.
import { h, icon, $, plural, shortDate, usedWhen } from './util.js';
import { state, visibleSessions, scopeTitle, accountTitle, matches, latestSession, accountFilterLabel, showAllAccounts, detail, chatAccounts } from './data.js';

export function renderList({ onOpen, onContinue, onRetry }) {
  const box = $('#list');
  $('#list-title').textContent = scopeTitle();
  const sessions = visibleSessions();
  const filter = accountFilterLabel();

  if (state.status === 'loading') {
    $('#list-count').textContent = 'Loading your chats…';
    box.replaceChildren(h('div', { class: 'cards', 'aria-busy': 'true' }, [...Array(8)].map(() => h('div', { class: 'card skeleton' }, h('i'), h('i'), h('i')))));
    return;
  }
  if (state.status === 'error') {
    $('#list-count').textContent = '';
    box.replaceChildren(h('div', { class: 'empty' }, icon('slash', 30), h('b', null, 'Couldn’t load your conversations'), h('p', null, 'Make sure One Session is running, then try again.'), h('button', { type: 'button', class: 'btn primary', onclick: onRetry }, 'Try again')));
    return;
  }
  $('#list-count').textContent = [state.scope.recent ? 'Your five most recent chats' : plural(sessions.length, 'chat'), filter, state.query && !state.hits ? 'searching messages…' : ''].filter(Boolean).join(' · ');
  if (!sessions.length) {
    const none = filter === 'No accounts selected';
    box.replaceChildren(h('div', { class: 'empty' }, icon(none ? 'person' : 'search', 30),
      h('b', null, none ? 'No accounts selected' : state.query ? `No results for “${state.query}”` : 'No conversations here'),
      h('p', null, none ? 'Tick at least one Claude account in the sidebar.' : state.query ? 'Try a different word, or clear the search.' : 'Pick another account, workspace or project in the sidebar.'),
      none ? h('button', { type: 'button', class: 'btn primary', onclick: showAllAccounts }, 'Show all accounts') : null));
    return;
  }

  const latest = latestSession();
  const showHero = latest && !state.query && !state.scope.recent && !state.scope.project && state.scope.workspace === 'all';
  box.replaceChildren(
    showHero ? hero(latest, onOpen, onContinue) : '',
    h('div', { class: 'cards' }, sessions.map(s => card(s, s.id === latest?.id, onOpen))));
}

/** The latest chat, big, with a peek at the last thing you asked and both next steps. */
function hero(s, onOpen, onContinue) {
  const snippet = h('p', { class: 'hero-snippet' });
  // The whole card opens the chat (the title button is stretched over it); Continue sits above and does its own thing.
  const box = h('section', { class: 'hero', 'aria-label': 'Your latest chat' },
    h('div', { class: 'hero-text' },
      h('div', { class: 'hero-top' }, h('span', { class: 'badge-latest' }, h('i'), 'Latest'), h('span', { class: 'hero-eyebrow' }, 'Pick up where you left off')),
      h('h2', null, h('button', { type: 'button', class: 'hero-open', onclick: () => onOpen(s.id) }, s.title || 'Untitled session')),
      h('p', { class: 'hero-meta' }, icon('folder', 13), s.project || 'Unknown project', h('span', null, '·'), plural(s.messageCount || 0, 'message'), h('span', null, '·'), `updated ${shortDate(s.updatedAt)}`, chatAccounts(s)[0] ? [h('span', null, '·'), `last used in ${accountTitle(chatAccounts(s)[0].account)}`] : null),
      snippet),
    h('div', { class: 'hero-actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => onContinue(s.id) }, h('span', { class: 'logos', 'aria-hidden': 'true' }, h('img', { src: 'assets/claude-color.svg', alt: '' }), h('img', { src: 'assets/codex-color.svg', alt: '' })), 'Continue this chat'),
      h('span', { class: 'hero-hint', 'aria-hidden': 'true' }, 'or click the card to open it ', icon('arrowRight', 13))));
  detail(s.id).then(full => {
    const last = [...(full.messages || [])].reverse().find(m => m.role === 'user' && m.text);
    if (!last || !box.isConnected) return;
    const text = last.text.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();
    snippet.textContent = `You: “${text.length > 180 ? text.slice(0, 180).trimEnd() + '…' : text}”`;
  }).catch(() => {});
  return box;
}

function card(s, latest, onOpen) {
  const accounts = chatAccounts(s);
  const childHits = state.query ? (s.children || []).filter(matches).length : 0;
  return h('button', { type: 'button', class: 'card' + (latest ? ' latest' : ''), 'data-id': s.id, onclick: () => onOpen(s.id) },
    h('span', { class: 'card-top' },
      h('span', { class: 'card-project' }, icon('folder', 13), s.project || 'Unknown project'),
      h('time', { datetime: s.updatedAt || '' }, shortDate(s.updatedAt))),
    h('span', { class: 'card-title' }, s.title || 'Untitled session'),
    h('span', { class: 'card-meta' },
      latest ? h('span', { class: 'badge-latest' }, h('i'), 'Latest') : null,
      h('span', { class: 'chip' }, icon('chat', 12), plural(s.messageCount || 0, 'message')),
      s.children?.length ? h('span', { class: 'chip' }, plural(s.children.length, 'side task')) : null,
      childHits ? h('span', { class: 'chip accent' }, `${childHits} found in side tasks`) : null),
    accounts.length ? h('span', { class: 'card-accounts' }, accounts.map((a, i) => accountLine(a, i, accounts.length))) : h('span', { class: 'card-accounts muted' }, 'Not in Claude Desktop'));
}

/** One account under a card. With several accounts, the most recently used one leads and says so. */
function accountLine({ account, at }, index, total) {
  const lead = total > 1 && index === 0 && at;
  return h('span', { class: 'acct' + (total > 1 && !lead ? ' older' : ''), title: at ? `Last used in ${accountTitle(account)} ${shortDate(at)}` : accountTitle(account) },
    h('span', { class: 'avatar tiny' }, accountTitle(account).slice(0, 1).toUpperCase()),
    h('span', { class: 'acct-name' }, accountTitle(account)),
    lead ? h('span', { class: 'acct-when' }, `last used ${usedWhen(at)}`) : total > 1 && at ? h('span', { class: 'acct-when' }, usedWhen(at)) : null);
}

/** Arrow keys move between cards. */
export function wireListKeys() {
  $('#list').addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const items = [...document.querySelectorAll('#list .card[data-id]')];
    const at = items.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    items[Math.max(0, Math.min(items.length - 1, at + step))]?.focus();
  });
}
