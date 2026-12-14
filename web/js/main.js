// One Session: two panes — the sidebar (accounts + project tree) and the main area (chat cards or the open chat).
import { $, $$, h, icon, debounce } from './util.js';
import { state, subscribe, loadArchive, refreshArchive, runSearch, refreshAccountStatus, findSession, isStale } from './data.js';
import { renderSidebar, renderAccountChip, revealOpenChat } from './sidebar.js';
import { renderList, wireListKeys } from './list.js';
import { renderReader, scrollToHash, highlightSearch } from './reader.js';
import { wireSheet, isSheetOpen } from './sheet.js';
import { openContinue } from './continue.js';
import { openAccountSheet } from './account.js';
import { wireSettings } from './settings.js';
import { wireCoffee } from './support.js';

const app = $('#app');
// In the Mac app, offer the same page in your normal browser (the app's local server keeps running while the app is open).
const openBrowser = $('#open-browser');
if (navigator.userAgent.includes('OneSessionDesktop')) openBrowser.hidden = false;
const draft = $('#draft');
let openSession = null, openRun = 0;

/* ---------- Toasts ---------- */
function toast(message, tone = '') {
  const note = h('div', { class: 'toast ' + tone, role: tone === 'err' ? 'alert' : 'status' }, tone === 'ok' ? icon('check', 15) : null, h('span', null, message));
  $('#toasts').append(note);
  setTimeout(() => { note.classList.add('leaving'); setTimeout(() => note.remove(), 300); }, tone === 'err' ? 6000 : 2800);
}

/* ---------- Sidebar drawer (tablet and phone) ---------- */
const setDrawer = open => {
  document.body.classList.toggle('drawer-open', open);
  $$('.drawer-btn').forEach(b => b.setAttribute('aria-expanded', String(open)));
};
const closeDrawerOnSmall = () => { if (matchMedia('(max-width: 900px)').matches) setDrawer(false); };

/* ---------- Rendering ---------- */
const drawList = () => renderList({
  onOpen: id => navigate(id),
  onContinue: async id => { await navigate(id); if (openSession && state.openId === id) $('#continue-btn').click(); },
  onRetry: () => refreshArchive().catch(error => toast(error.message, 'err'))
});
const drawAll = () => { renderSidebar(); drawList(); renderAccountChip(); };

subscribe(what => {
  if (what === 'data' || what === 'accounts') drawAll();
  if (what === 'scope') { renderSidebar(); drawList(); $('#list').scrollTop = 0; }
  if (what === 'search') { renderSidebar(); drawList(); if (state.openId && state.hits) highlightSearch(); }
  if (what === 'search-stale') toast('Couldn’t refresh before searching. Showing the last saved chats.');
  if (what === 'search-failed') toast('Full-text search isn’t available right now. Matching titles only.', 'err');
  if (what === 'sync') showSync(state.syncing);
  if (what === 'open-changed') reloadOpenChat();
});

/* ---------- Keeping chats fresh ----------
   No timers: whenever you click or type and the last sync is over five minutes old, chats and accounts are re-read. */
let syncNoteTimer;
function showSync(active) {
  const pill = $('#sync-pill');
  clearTimeout(syncNoteTimer);
  pill.hidden = false;
  pill.classList.toggle('done', !active);
  pill.lastElementChild.textContent = active ? 'Syncing chats…' : 'Up to date';
  if (!active) syncNoteTimer = setTimeout(() => { pill.hidden = true; }, 2200);
}
function syncIfStale() {
  if (!isStale() || state.syncing) return;
  refreshArchive().catch(error => toast('Couldn’t sync your chats: ' + error.message, 'err'));
}
document.addEventListener('pointerdown', syncIfStale, true);
document.addEventListener('keydown', syncIfStale, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshAccountStatus(); syncIfStale(); } });

/** New messages arrived in the open chat: re-render it, keeping your place (or following along if you were at the end). */
async function reloadOpenChat() {
  const id = state.openId, scroller = $('#reader-scroll');
  const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80, top = scroller.scrollTop;
  try {
    const session = await renderReader(id, { onOpenChild: navigate });
    if (state.openId !== id) return;
    openSession = session;
    scroller.scrollTop = atEnd ? scroller.scrollHeight : top;
    updateToLatest();
    toast('New messages added to this chat', 'ok');
  } catch { /* the chat stays as it was; the next sync tries again */ }
}

/* ---------- Jump to the latest message ---------- */
const toLatest = $('#to-latest'), readerScroll = $('#reader-scroll');
function updateToLatest() { toLatest.hidden = readerScroll.scrollHeight - readerScroll.scrollTop - readerScroll.clientHeight < 400; }
readerScroll.addEventListener('scroll', updateToLatest, { passive: true });
toLatest.addEventListener('click', () => readerScroll.scrollTo({ top: readerScroll.scrollHeight, behavior: 'smooth' }));

/* ---------- Opening a conversation ---------- */
function navigate(id) {
  history.pushState(null, '', `?session=${encodeURIComponent(id)}`);
  return show(id);
}

function showCards() {
  if (state.openId) { history.pushState(null, '', location.pathname); show(null); }
  closeDrawerOnSmall();
}

async function show(id) {
  const run = ++openRun;
  if (id) id = findSession(id)?.id || id;
  if (id !== state.openId) draft.value = '';
  state.openId = id;
  openSession = null;
  $('#continue-btn').disabled = true;
  renderSidebar();
  closeDrawerOnSmall();
  toLatest.hidden = true;
  openBrowser.href = location.href;
  document.body.classList.toggle('reading', !!id);
  if (!id) { app.classList.remove('reading'); drawList(); return; }
  app.classList.add('reading');
  $('#reader-title').textContent = findSession(id)?.title || '';
  $('#reader-scroll').scrollTop = 0;
  revealOpenChat();
  try {
    const session = await renderReader(id, { onOpenChild: navigate });
    if (run !== openRun) return;
    openSession = session;
    $('#reader-title').textContent = session.title || 'Untitled session';
    $('#continue-btn').disabled = false;
    if (!(location.hash && scrollToHash()) && state.query) highlightSearch();
    updateToLatest();
  } catch (error) {
    if (run !== openRun) return;
    $('#reader-body').replaceChildren(h('div', { class: 'empty' }, icon('slash', 30), h('b', null, 'Couldn’t open this conversation'), h('p', null, error.message),
      h('button', { type: 'button', class: 'btn primary', onclick: () => refreshArchive().then(() => show(id)).catch(e => toast(e.message, 'err')) }, 'Refresh and try again')));
  }
}

const route = () => show(new URLSearchParams(location.search).get('session'));
window.addEventListener('popstate', route);
window.addEventListener('hashchange', () => { scrollToHash(); openBrowser.href = location.href; });
document.addEventListener('open-chat', e => navigate(e.detail));
document.addEventListener('show-cards', showCards);

/* ---------- Controls ---------- */
$('#continue-btn').addEventListener('click', () => { if (openSession) openContinue(openSession, { note: draft.value, onNote: value => { draft.value = value; } }); });
draft.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#continue-btn').click(); });
draft.addEventListener('input', () => { draft.style.height = 'auto'; draft.style.height = Math.min(draft.scrollHeight, 160) + 'px'; });
$('#to-list').addEventListener('click', showCards);
$$('.drawer-btn').forEach(b => b.addEventListener('click', () => setDrawer(!document.body.classList.contains('drawer-open'))));
$('#scrim').addEventListener('click', () => setDrawer(false));
$('#account-chip').addEventListener('click', openAccountSheet);

const refreshButton = $('#refresh-btn');
refreshButton.addEventListener('click', async () => {
  refreshButton.disabled = true; refreshButton.classList.add('spinning');
  try { await refreshArchive(); toast('Chats are up to date', 'ok'); }
  catch (error) { toast('Couldn’t refresh: ' + error.message, 'err'); }
  finally { refreshButton.disabled = false; refreshButton.classList.remove('spinning'); }
});

const search = $('#search'), clear = $('#search-clear');
const searchLater = debounce(value => runSearch(value), 150);
search.addEventListener('input', () => { clear.hidden = !search.value; searchLater(search.value); });
search.addEventListener('keydown', e => {
  if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; clear.hidden = true; runSearch(''); }
  if (e.key === 'ArrowDown') { e.preventDefault(); $('#list .card[data-id]')?.focus(); }
});
clear.addEventListener('click', () => { search.value = ''; clear.hidden = true; runSearch(''); search.focus(); });

document.addEventListener('keydown', e => {
  if (isSheetOpen()) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); showCards(); search.focus(); search.select(); }
  if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) setDrawer(false);
});

/* ---------- Start ---------- */
wireSheet();
wireSettings();
wireListKeys();
wireCoffee();
drawAll();
loadArchive().then(route);
