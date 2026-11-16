// A workspace row with inline naming. Used in the sidebar and in the "add to account" sheet.
// Claude Desktop only labels a workspace with a code, so every unnamed row offers "Name…" right where you see it.
import { h, icon, plural, shortDate } from './util.js';
import { archivedIn, nameWorkspace, accountTitle } from './data.js';

export function workspaceItem(w, { selected = false, onSelect, badge = '', variant = 'sidebar' }) {
  const root = h('div', { class: `ws ws-${variant}` + (selected ? ' selected' : '') });
  const chats = w.chatCount ?? archivedIn(w.account, w.organization);

  // What a workspace is: the account's own (where Claude Desktop shows its chats), or a leftover folder for another
  // account's workspace that switching accounts left behind.
  const title = () => w.workspaceLabel || (w.home ? 'Its own workspace' : w.leftoverOf ? `Leftover from ${accountTitle(w.leftoverOf)}` : 'Other workspace');
  const paint = () => {
    root.classList.toggle('unnamed', !w.workspaceLabel && !w.home);
    root.classList.toggle('leftover', !!w.leftoverOf);
    const hint = (w.recentChatTitles || []).slice(0, 2).join(' · ');
    const main = h('button', { type: 'button', class: 'ws-main', 'aria-pressed': String(selected), onclick: () => onSelect?.(w), title: 'Workspace ID …' + w.organization.slice(-6) },
      h('span', { class: 'ws-name' }, title()),
      h('span', { class: 'ws-sub' }, [plural(chats, 'chat'), w.latestChatAt ? `last ${shortDate(w.latestChatAt)}` : ''].filter(Boolean).join(' · ')),
      w.leftoverOf ? h('span', { class: 'ws-hint' }, 'Claude Desktop doesn’t show chats from here') : !w.workspaceLabel && !w.home && hint ? h('span', { class: 'ws-hint' }, `Includes ${hint}`) : null,
      badge ? h('span', { class: 'ws-badge' }, icon('check', 12), badge) : null);
    const edit = w.leftoverOf ? null : h('button', { type: 'button', class: 'icon-button ws-edit', 'aria-label': 'Name this workspace', title: 'Name this workspace', onclick: startEdit }, icon('pencil', 14));
    root.replaceChildren(...[main, edit].filter(Boolean));
  };

  function startEdit() {
    const input = h('input', { type: 'text', maxLength: 80, autocomplete: 'off', placeholder: 'Work, Personal, Client A…', value: w.workspaceLabel || '', 'aria-label': 'Workspace name' });
    const status = h('p', { class: 'ws-status', role: 'status' });
    const save = async value => {
      status.textContent = 'Saving…';
      try { await nameWorkspace(w, value); paint(); } catch (error) { status.textContent = error.message; }
    };
    const form = h('form', { class: 'ws-form', onsubmit: e => { e.preventDefault(); save(input.value); } },
      input,
      h('div', { class: 'ws-form-actions' },
        h('button', { type: 'submit', class: 'btn small primary' }, 'Save'),
        h('button', { type: 'button', class: 'btn small', onclick: paint }, 'Cancel'),
        w.workspaceLabel ? h('button', { type: 'button', class: 'btn small quiet', onclick: () => save('') }, 'Remove name') : null),
      status);
    input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); paint(); } });
    root.replaceChildren(form);
    input.focus();
    input.select();
  }

  paint();
  return root;
}
