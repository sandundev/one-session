// Sidebar: Library, Claude accounts (with workspaces), and the project tree (project → chats → side tasks).
// Clicking a chat opens it; clicking a project shows its chats as cards.
import { h, icon, $ } from './util.js';
import { state, setScope, accountsModel, unlinkedCount, loadAccounts, notify, treeSessions, showAccount, onlyAccount, showAllAccounts, shownTotal, accountTitle, initialOf } from './data.js';
import { workspaceItem } from './workspace.js';
import { openAccountSheet } from './account.js';

const expandedAccounts = new Set();
const collapsedProjects = new Set();
const openChat = id => document.dispatchEvent(new CustomEvent('open-chat', { detail: id }));

const item = ({ glyph, label, count, selected, onclick, dot, muted }) =>
  h('button', { type: 'button', class: 'nav-item' + (selected ? ' selected' : '') + (muted ? ' muted' : ''), 'aria-current': selected ? 'true' : null, onclick },
    glyph, h('span', { class: 'nav-label' }, label), dot ? h('span', { class: 'live-dot', title: 'Signed in to Claude Desktop' }) : null, count != null ? h('span', { class: 'nav-count' }, count) : null);

const disclosure = (open, toggle) => h('button', { type: 'button', class: 'disclosure' + (open ? ' open' : ''), 'aria-label': open ? 'Collapse' : 'Expand', 'aria-expanded': String(open), onclick: toggle }, icon('chevronRight', 14));

function chatRow(s, depth = 0) {
  const selected = s.id === state.openId;
  return h('button', { type: 'button', class: 'tree-chat' + (depth ? ' sub' : '') + (selected ? ' selected' : ''), 'aria-current': selected ? 'page' : null, title: s.title || 'Untitled session', onclick: () => openChat(s.id) },
    depth ? h('span', { class: 'sub-mark', 'aria-hidden': 'true' }, '↳') : null,
    h('span', { class: 'nav-label' }, s.title || (depth ? 'Side task' : 'Untitled session')));
}

function projectTree() {
  const sessions = treeSessions();
  const projects = [...new Set(sessions.map(s => s.project || 'Unknown project'))].sort((a, b) => a.localeCompare(b));
  if (!projects.length) return [h('p', { class: 'nav-hint' }, state.query ? 'No chats match your search.' : 'No chats here yet.')];
  return projects.map(name => {
    const rows = sessions.filter(s => (s.project || 'Unknown project') === name);
    const hasOpen = rows.some(s => s.id === state.openId || (s.children || []).some(c => c.id === state.openId));
    const open = hasOpen || state.scope.project === name || !collapsedProjects.has(name);
    const toggle = () => { open ? collapsedProjects.add(name) : collapsedProjects.delete(name); renderSidebar(); };
    return h('div', { class: 'tree-project' },
      h('div', { class: 'nav-group-head' }, disclosure(open, toggle),
        item({ glyph: icon('folder', 16), label: name, count: rows.length, selected: !state.scope.recent && state.scope.project === name && !state.openId, onclick: () => { collapsedProjects.delete(name); setScope({ recent: false, project: name }); document.dispatchEvent(new CustomEvent('show-cards')); } })),
      open ? h('div', { class: 'tree-chats' }, rows.map(s => [chatRow(s), (s.children || []).map(c => chatRow(c, 1))])) : null);
  });
}

export function renderSidebar() {
  const nav = $('#nav');
  const scroll = nav.scrollTop;
  const { scope } = state;
  const allSelected = !scope.recent && scope.account === 'all' && !scope.project && !state.openId;
  const accounts = accountsModel();
  const unlinked = unlinkedCount();
  const showCards = patch => { setScope(patch); document.dispatchEvent(new CustomEvent('show-cards')); };

  const library = h('section', { class: 'nav-section' },
    item({ glyph: icon('tray', 17), label: 'All chats', count: shownTotal(), selected: allSelected, onclick: () => showCards({ recent: false, account: 'all', workspace: 'all', project: null }) }),
    item({ glyph: icon('clock', 17), label: 'Recent', count: Math.min(5, state.all.length), selected: scope.recent && !state.openId, onclick: () => showCards({ recent: true, account: 'all', workspace: 'all', project: null }) }));

  // Each source is a checkbox: untick an account to hide its chats everywhere (tree and cards). "Only" shows just that one.
  const source = ({ id, glyph, label, muted, count, current, open, toggleOpen }) => {
    const on = !state.hidden.has(id);
    return h('div', { class: 'source' + (on ? '' : ' off') },
      toggleOpen ? disclosure(open, toggleOpen) : h('span', { class: 'disclosure-space' }),
      h('label', { class: 'source-check', title: on ? `Hide chats from ${label}` : `Show chats from ${label}` },
        h('input', { type: 'checkbox', checked: on, onchange: e => showAccount(id, e.target.checked) }),
        glyph, h('span', { class: 'nav-label' + (muted ? ' muted' : '') }, label),
        current ? h('span', { class: 'live-dot', title: 'Signed in to Claude Desktop' }) : null,
        h('span', { class: 'nav-count' }, count)),
      h('button', { type: 'button', class: 'only-btn', title: `Show only ${label}`, onclick: () => onlyAccount(id) }, 'Only'));
  };

  const accountItems = accounts.map(a => {
    const open = expandedAccounts.has(a.id) || scope.account === a.id;
    const toggleOpen = () => { open ? expandedAccounts.delete(a.id) : expandedAccounts.add(a.id); if (scope.account === a.id && open) setScope({ account: 'all' }); else renderSidebar(); };
    const kids = open ? h('div', { class: 'nav-children' },
      !a.name ? (a.current ? h('button', { type: 'button', class: 'nav-hint action', onclick: openAccountSheet }, 'This account has no name. Name it…')
        : h('p', { class: 'nav-hint' }, 'No name yet. Sign in to this account in Claude Desktop, then name it from your account in the top bar.')) : null,
      a.workspaces.filter(w => !(w.leftoverOf && !(w.chatCount ?? 0))).sort((x, y) => (y.home ? 1 : 0) - (x.home ? 1 : 0)).map(w => workspaceItem(w, { selected: !scope.recent && scope.account === a.id && scope.workspace === w.organization, onSelect: () => showCards({ recent: false, account: a.id, workspace: w.organization, project: null }) })),
      null) : null;
    return h('div', { class: 'nav-group' },
      source({ id: a.id, glyph: h('span', { class: 'avatar' }, initialOf(a.id)), label: accountTitle(a.id), muted: !a.name, count: a.count, current: a.current, open, toggleOpen }),
      kids);
  });

  const anyHidden = [...accounts.map(a => a.id), 'unlinked'].some(id => state.hidden.has(id));
  // Until accounts have names they are hard to tell apart, so ask once, right here.
  const unnamedCurrent = accounts.some(a => a.current && !a.name), unnamedOther = accounts.some(a => !a.current && !a.name);
  const namePrompt = unnamedCurrent || unnamedOther ? h('div', { class: 'name-prompt' },
    h('p', null, unnamedCurrent ? 'Give your Claude accounts names (an email or “Work”) so you can tell them apart.' : 'Name your other account too: sign in to it in Claude Desktop, then name it here.'),
    h('button', { type: 'button', class: 'btn small primary', onclick: openAccountSheet }, unnamedCurrent ? 'Name this account' : 'Switch account')) : null;
  const accountBlock = h('section', { class: 'nav-section' },
    h('div', { class: 'nav-heading' }, h('h3', null, 'Claude accounts'), anyHidden ? h('button', { type: 'button', class: 'link-button small', onclick: showAllAccounts }, 'Show all') : null),
    namePrompt,
    ...accountItems,
    unlinked ? source({ id: 'unlinked', glyph: icon('slash', 16), label: 'Not in Claude Desktop', count: unlinked }) : null,
    state.accountsFailed ? h('p', { class: 'nav-hint' }, 'Couldn’t read Claude Desktop. ', h('button', { type: 'button', class: 'link-button', onclick: async () => { await loadAccounts(); notify('accounts'); } }, 'Try again')) : null,
    !accounts.length && !state.accountsFailed ? h('p', { class: 'nav-hint' }, 'Open Claude Desktop and sign in to group chats by account.') : null);

  const projects = h('section', { class: 'nav-section' }, h('h3', null, 'Projects'), ...projectTree());

  nav.replaceChildren(library, accountBlock, projects);
  nav.scrollTop = scroll;
}

export function revealOpenChat() {
  document.querySelector('#nav .tree-chat.selected')?.scrollIntoView({ block: 'nearest' });
}

export function renderAccountChip() {
  const name = $('#chip-name'), caption = $('#chip-caption');
  if (state.accountsFailed) { name.textContent = 'Account unavailable'; caption.textContent = 'CLAUDE ACCOUNT'; return; }
  name.textContent = state.currentLabel || (state.currentAccount ? 'No name yet · click to name' : 'Not signed in');
  caption.textContent = state.claudeRunning ? 'CLAUDE ACCOUNT · SIGNED IN' : 'CLAUDE ACCOUNT · LAST KNOWN';
}
