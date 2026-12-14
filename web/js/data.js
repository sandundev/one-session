// Archive data, account/workspace knowledge, filtering and search. Screens read `state` and listen with `subscribe`.
import { api } from './api.js';
import { idle, sleep, safeStorage } from './util.js';

const store = safeStorage();
const STALE_MS = 5 * 60 * 1000;

export const state = {
  status: 'loading',              // loading | ready | error
  all: [],                        // every conversation, newest data from data/index.json
  version: '',
  lastRefresh: 0,
  scope: { recent: false, account: 'all', workspace: 'all', project: null },   // account+workspace = one workspace drill-down
  hidden: new Set((() => { try { const v = JSON.parse(store.get('os-hidden-accounts', '[]')); return Array.isArray(v) ? v : []; } catch { return []; } })()),          // unticked accounts ('unlinked' = not in Claude Desktop)
  syncing: false,
  openId: null,                   // the conversation open in the reader
  query: '',
  hits: null,                     // Set of session ids matching the full-text search, or null before it resolves
  everything: [],                 // every Claude Desktop workspace folder (named or not)
  targets: [],                    // workspaces of accounts you have named (valid share destinations)
  workspaceLabels: {},
  currentAccount: '',
  currentLabel: '',
  claudeRunning: false,
  canIdentify: false,
  accountsFailed: false
};

const listeners = new Set();
export const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const notify = what => listeners.forEach(fn => fn(what));

/* ---------- Loading ---------- */

export async function loadArchive(attempt = 0) {
  try {
    const versionResponse = await fetch('data/version.json', { cache: 'no-store' });
    if (!versionResponse.ok) throw Error('Archive version unavailable');
    const version = (await versionResponse.json()).version;
    state.lastRefresh = Date.parse(versionResponse.headers.get('Last-Modified')) || state.lastRefresh;
    const response = await fetch(`data/index.json?v=${encodeURIComponent(version)}`, { cache: 'no-store' });
    if (!response.ok) throw Error('Archive index unavailable');
    const sessions = await response.json();
    if (!Array.isArray(sessions)) throw Error('Archive index invalid');
    state.version = version;
    state.all = sessions;
    state.status = 'ready';
    await loadAccounts();
    notify('data');
    idle(() => searchIndex().catch(() => {}));
    return true;
  } catch (error) {
    console.error('Unable to load archive:', error);
    if (attempt < 3) {
      state.status = 'loading';
      notify('data');
      await sleep(1500);
      return loadArchive(attempt + 1);
    }
    state.status = 'error';
    notify('data');
    return false;
  }
}

let refreshing = null;
/** Re-import the Claude Code history, then reload it. Safe to call twice at once. */
export function refreshArchive() {
  refreshing ||= (async () => {
    const snapshot = id => { const s = id && findSession(id); return s ? `${s.messageCount}|${s.updatedAt}` : ''; };
    const openBefore = snapshot(state.openId);
    state.syncing = true; notify('sync');
    await api.refresh();
    index = null; state.hits = null; details.clear();
    if (!await loadArchive()) throw Error('The archive was refreshed, but could not be loaded yet. Please try again.');
    state.openId = findSession(state.openId)?.id || state.openId;  // the open chat may have moved to a new transcript
    state.lastRefresh = Date.now();
    if (state.query) runSearch(state.query);
    if (state.openId && snapshot(state.openId) !== openBefore) notify('open-changed');
  })().finally(() => { refreshing = null; state.syncing = false; notify('sync'); });
  return refreshing;
}

/** True when chats and accounts were last synced more than five minutes ago. */
export const isStale = () => state.status === 'ready' && Date.now() - state.lastRefresh >= STALE_MS;

export async function loadAccounts() {
  try {
    const info = await api.accounts();
    state.targets = info.targets || [];
    state.everything = info.allWorkspaces || state.targets;
    state.workspaceLabels = info.workspaceLabels || {};
    state.currentAccount = info.currentAccount || '';
    state.currentLabel = info.currentAccountLabel || '';
    state.claudeRunning = !!info.claudeRunning;
    state.canIdentify = !!info.canIdentifyCurrent;
    state.accountsFailed = false;
  } catch {
    state.targets = []; state.everything = []; state.accountsFailed = true;
  }
}

export async function refreshAccountStatus() {
  const before = `${state.currentAccount}|${state.currentLabel}|${state.claudeRunning}|${state.accountsFailed}`;
  await loadAccounts();
  if (before !== `${state.currentAccount}|${state.currentLabel}|${state.claudeRunning}|${state.accountsFailed}`) notify('accounts');
}

/* ---------- Accounts and workspaces ---------- */

export const workspaceTitle = w => w.workspaceLabel || '';
export const accountName = id => state.everything.find(w => w.account === id && w.accountLabel)?.accountLabel
  || state.targets.find(t => t.account === id)?.accountLabel || '';
export const accountTitle = id => accountName(id) || unnamedTitle(id);
/** Accounts without a name still need telling apart: the signed-in one, then "Other account", "Other account 2"… */
function unnamedTitle(id) {
  if (id && id === state.currentAccount) return 'Your signed-in account';
  const others = [...new Set([...state.everything.map(w => w.account), ...state.all.flatMap(s => (s.desktopAccounts || []).map(a => a.account))])]
    .filter(x => x !== state.currentAccount && !accountName(x)).sort();
  return others.length > 1 ? `Other account ${others.indexOf(id) + 1}` : 'Other account';
}
export const initialOf = id => accountName(id) ? accountName(id).slice(0, 1).toUpperCase() : '?';
export const archivedIn = (account, organization) => state.all.filter(s => (s.desktopAccounts || []).some(a => a.account === account && (!organization || a.organization === organization))).length;

export async function nameWorkspace(workspace, label) {
  const result = await api.nameWorkspace(workspace.account, workspace.organization, label);
  workspace.workspaceLabel = result.label;
  state.workspaceLabels[workspace.account + ':' + workspace.organization] = result.label;
  notify('accounts');
  return result.label;
}

/** Accounts for the sidebar: each with its workspaces (including ones only known from archived chats). */
export function accountsModel() {
  const ids = [...new Set([
    ...state.everything.map(w => w.account),
    ...state.targets.map(t => t.account),
    ...state.all.flatMap(s => (s.desktopAccounts || []).map(a => a.account))
  ])];
  return ids.map(id => {
    const workspaces = state.everything.filter(w => w.account === id).map(w => ({ ...w, workspaceLabel: w.workspaceLabel || state.workspaceLabels[id + ':' + w.organization] || '' }));
    for (const session of state.all) for (const a of session.desktopAccounts || [])
      if (a.account === id && !workspaces.some(w => w.organization === a.organization))
        workspaces.push({ account: id, organization: a.organization, accountLabel: accountName(id), workspaceLabel: state.workspaceLabels[id + ':' + a.organization] || '' });
    return { id, name: accountName(id), count: archivedIn(id), current: id === state.currentAccount, workspaces };
  }).sort((a, b) => (b.current - a.current) || b.count - a.count);
}

/* ---------- Which accounts are shown (sidebar checkboxes) ---------- */
const saveHidden = () => { store.set('os-hidden-accounts', JSON.stringify([...state.hidden])); notify('scope'); };
export function showAccount(id, on) { on ? state.hidden.delete(id) : state.hidden.add(id); saveHidden(); }
export function onlyAccount(id) { state.hidden = new Set([...accountsModel().map(a => a.id), 'unlinked'].filter(x => x !== id)); saveHidden(); }
export function showAllAccounts() { state.hidden.clear(); saveHidden(); }
/** '' when every account is shown, otherwise a short description for the page subtitle. */
export function accountFilterLabel() {
  const ids = [...accountsModel().map(a => a.id), 'unlinked'];
  const shown = ids.filter(id => !state.hidden.has(id));
  if (shown.length === ids.length) return '';
  if (!shown.length) return 'No accounts selected';
  if (shown.length === 1) return `Only ${shown[0] === 'unlinked' ? 'chats not in Claude Desktop' : accountTitle(shown[0])}`;
  return `${shown.length} of ${ids.length} sources`;
}

/** How many chats the ticked accounts contain (ignores search and drill-downs). */
export const shownTotal = () => state.all.filter(s => { const e = s.desktopAccounts || []; return e.length ? e.some(a => !state.hidden.has(a.account)) : !state.hidden.has('unlinked'); }).length;

/** The Claude accounts that list a chat, most recently used first: [{ account, at }].
    All of them point at the same conversation; the first is the one you were last working in. */
export function chatAccounts(s) {
  const latest = new Map();
  for (const a of s.desktopAccounts || []) latest.set(a.account, Math.max(latest.get(a.account) || 0, a.lastActivityAt || 0));
  return [...latest].map(([account, at]) => ({ account, at })).sort((a, b) => b.at - a.at);
}

export const unlinkedCount = () => state.all.filter(s => !(s.desktopAccounts || []).length).length;

/* ---------- Filtering ---------- */

const searchText = value => String(value ?? '').toLowerCase().replace(/[`"“”]/g, '').replace(/\bsaved\b/g, 'save').replace(/\s+/g, ' ').trim();
const titleMatches = s => searchText(`${s.title} ${s.project} ${s.projectPath} ${s.worktree}`).includes(searchText(state.query));
export const matches = s => !state.query || (state.hits?.has(s.id) ?? false) || titleMatches(s);

function inAccount(s) {
  const { account, workspace } = state.scope;
  const entries = s.desktopAccounts || [];
  if (account !== 'all' && workspace !== 'all') return entries.some(a => a.account === account && a.organization === workspace);
  if (!entries.length) return !state.hidden.has('unlinked');
  if (account === 'all') return entries.some(a => !state.hidden.has(a.account));
  return entries.some(a => a.account === account && (workspace === 'all' || a.organization === workspace));
}
const inScope = s => (!state.scope.project || s.project === state.scope.project) && inAccount(s);

const byRecent = (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '');
export function recentSessions() {
  return state.all.filter(inAccount).flatMap(s => [s, ...(s.children || []).filter(c => !c.agentId)])
    .filter(s => Number.isFinite(Date.parse(s.updatedAt)))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
export const latestSession = () => recentSessions()[0];

/** What the middle column shows right now. */
export function visibleSessions() {
  if (state.scope.recent) return recentSessions().slice(0, 5);
  return state.all.filter(s => inScope(s) && (matches(s) || (s.children || []).some(matches))).sort(byRecent);
}

/** The sidebar tree: the account/workspace filter and search apply, the project filter doesn't (projects are the tree). */
export const treeSessions = () => state.all.filter(s => inAccount(s) && (matches(s) || (s.children || []).some(matches))).sort(byRecent);

export function scopeTitle() {
  const { recent, account, workspace, project } = state.scope;
  if (recent) return 'Recent';
  const parts = [];
  if (account !== 'all') {
    parts.push(accountTitle(account));
    if (workspace !== 'all') {
      const w = state.everything.find(x => x.account === account && x.organization === workspace);
      parts.push(w?.workspaceLabel || state.workspaceLabels[account + ':' + workspace] || 'Unnamed workspace');
    }
  }
  if (project) parts.push(project);
  return parts.join(' · ') || 'All Chats';
}

export function setScope(patch) {
  const next = { ...state.scope, ...patch };
  if (patch.account !== undefined && patch.workspace === undefined) next.workspace = 'all';
  state.scope = next;
  notify('scope');
}

/* ---------- Conversation details (cached) ---------- */

const details = new Map();
export function detail(id) {
  if (details.has(id)) { const hit = details.get(id); details.delete(id); details.set(id, hit); return hit; }
  const request = fetch(`data/sessions/${encodeURIComponent(id)}.json?v=${state.version}`, { cache: 'force-cache' })
    .then(r => { if (!r.ok) throw Error('This conversation file is missing. Try refreshing.'); return r.json(); })
    .catch(error => { details.delete(id); throw error; });
  details.set(id, request);
  while (details.size > 4) details.delete(details.keys().next().value);
  return request;
}

export function findSession(id) {
  for (const s of state.all) {
    if (s.id === id || s.formerIds?.includes(id)) return s;
    const child = (s.children || []).find(c => c.id === id);
    if (child) return child;
  }
  return null;
}

/* ---------- Full-text search ---------- */

let index = null;
function searchIndex() {
  index ||= fetch(`data/search.json?v=${state.version}`, { cache: 'force-cache' })
    .then(r => { if (!r.ok) throw Error('Search index unavailable'); return r.json(); })
    .then(docs => docs.map(d => ({ ...d, text: searchText(d.text) })))
    .catch(error => { index = null; throw error; });
  return index;
}

let searchRun = 0;
export async function runSearch(raw) {
  const run = ++searchRun;
  state.query = raw.trim().toLowerCase();
  state.hits = null;
  if (state.scope.recent && state.query) state.scope = { ...state.scope, recent: false };
  notify('search');
  if (!state.query) return;
  try {
    // An archive older than five minutes is refreshed first, so a search never misses a chat from today.
    if (Date.now() - state.lastRefresh >= 300000) { try { await refreshArchive(); } catch { notify('search-stale'); } }
    const docs = await searchIndex();
    if (run !== searchRun) return;
    const needle = searchText(state.query), hits = new Set(docs.filter(d => d.text.includes(needle)).map(d => d.id));
    for (const d of docs) if (d.parentId && hits.has(d.id)) hits.add(d.parentId);
    state.hits = hits;
    notify('search');
  } catch {
    if (run === searchRun) notify('search-failed');
  }
}
export const searchNeedle = () => searchText(state.query);
export { searchText };
