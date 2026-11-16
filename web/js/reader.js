// The conversation reader: header, side tasks, messages, and collapsed tool activity.
import { h, icon, $, $$, plural, longDate, usedWhen } from './util.js';
import { detail, searchNeedle, searchText, findSession, accountTitle, chatAccounts } from './data.js';

marked.use({ renderer: { html: token => token.text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) } });
const markdown = text => {
  const box = h('div', { class: 'md' });
  box.innerHTML = DOMPurify.sanitize(marked.parse(String(text ?? ''), { breaks: true }), { FORBID_TAGS: ['img', 'style'] });
  return box;
};

const LONG = 700;
function userBubble(text) {
  const bubble = h('div', { class: 'bubble' });
  if (text.length <= LONG) { bubble.append(markdown(text)); return bubble; }
  const body = h('div', { class: 'collapsed' }, markdown(text.slice(0, LONG)));
  const toggle = h('button', { type: 'button', class: 'link-button' }, 'Show more');
  toggle.onclick = () => {
    const open = body.classList.toggle('expanded');
    body.replaceChildren(markdown(open ? text : text.slice(0, LONG)));
    body.classList.toggle('collapsed', !open);
    toggle.textContent = open ? 'Show less' : 'Show more';
  };
  bubble.append(body, toggle);
  bubble.dataset.long = '1';
  bubble.fullText = text;
  return bubble;
}

/** Folds a run of tool calls into one quiet line: "Ran 2 commands, read 4 files". */
function workNodes(work) {
  const nodes = [];
  let group = [];
  const flush = () => {
    const calls = group.filter(x => x.kind === 'tool_use');
    if (calls.length) {
      const commands = calls.filter(x => x.name === 'Bash').length, reads = calls.filter(x => x.name === 'Read').length, other = calls.length - commands - reads;
      const parts = [];
      if (commands) parts.push(`Ran ${commands === 1 ? 'a command' : commands + ' commands'}`);
      if (reads) parts.push(`read ${reads === 1 ? 'a file' : reads + ' files'}`);
      if (other) parts.push(`used ${other === 1 ? 'a tool' : other + ' tools'}`);
      const failed = group.filter(x => x.kind === 'tool_result' && x.failed).length;
      const label = (calls.length === 1 && calls[0].description ? calls[0].description : parts.join(', ')) + (failed ? ` (${failed} failed)` : '');
      const items = group, list = h('div', { class: 'tools' });
      const details = h('details', { class: 'work' }, h('summary', null, icon('chevronRight', 14), h('span', null, label)), list);
      details.addEventListener('toggle', () => {
        if (!details.open || list.childElementCount) return;
        list.append(...items.map(t => h('details', { class: 'tool' }, h('summary', null, t.name || t.kind), h('pre', null, t.content || ''))));
      });
      nodes.push(details);
    }
    group = [];
  };
  for (const item of work || []) {
    if (item.kind === 'assistant_update') { flush(); nodes.push(h('div', { class: 'progress' }, markdown(item.content))); }
    else if (item.kind === 'tool_use') {
      if (item.name === 'mcp__ccd_turn__wrap_up') { flush(); continue; }
      if (item.description || group.some(x => x.kind === 'tool_use' && x.description)) flush();
      group.push(item);
    } else if (item.kind === 'tool_result') group.push(item);
  }
  flush();
  return nodes;
}

function message(m, index) {
  const id = `message-${m.id || index}`;
  if (m.role === 'user') {
    return h('article', { class: 'msg user', id, title: longDate(m.timestamp) }, userBubble(m.text));
  }
  return h('article', { class: 'msg assistant', id, title: longDate(m.timestamp) },
    h('div', { class: 'who' }, h('span', { class: 'avatar' }, icon('spark', 13)), 'Claude'),
    ...workNodes(m.work),
    m.text ? h('div', { class: 'answer' }, markdown(m.text)) : null);
}

export async function renderReader(id, { onOpenChild }) {
  const root = $('#reader-body');
  root.replaceChildren(h('div', { class: 'reader-loading' }, h('span', { class: 'spinner' }), 'Opening conversation…'));
  const session = await detail(id);
  const children = (findSession(id)?.children || []);
  const accounts = chatAccounts(session);
  const shown = (session.messages || []).filter(m => m.text || (m.role === 'assistant' && m.work?.some(w => w.kind === 'assistant_update' || w.kind === 'tool_use')));
  const header = h('header', { class: 'doc-head' },
    h('h1', null, session.title || 'Untitled session'),
    h('p', { class: 'doc-meta' },
      h('span', null, icon('folder', 14), session.projectPath || session.project),
      session.worktree ? h('span', null, `worktree ${session.worktree}`) : null,
      h('span', null, icon('clock', 14), `Last used ${longDate(session.updatedAt)}`),
      h('span', null, icon('chat', 14), plural(session.messageCount ?? shown.length, 'message'))),
    accounts.length ? h('p', { class: 'doc-tags' }, accounts.map(({ account, at }, i) => accounts.length > 1 && i === 0 && at
      ? h('span', { class: 'tag lead', title: 'Every account opens the same conversation; this is where you last continued it.' }, h('i'), `Last used in ${accountTitle(account)} · ${usedWhen(at)}`)
      : h('span', { class: 'tag' + (accounts.length > 1 ? ' older' : '') }, accounts.length > 1 ? `Also in ${accountTitle(account)}` : accountTitle(account)))) : null);
  const kids = children.length ? h('section', { class: 'side-tasks' },
    h('h2', null, 'Side tasks'),
    children.map(c => h('button', { type: 'button', class: 'side-task', onclick: () => onOpenChild(c.id) }, h('span', null, c.title || 'Side task'), h('small', null, plural(c.messageCount || 0, 'message')), icon('chevronRight', 14)))) : null;
  const fragment = document.createDocumentFragment();
  fragment.append(header, kids || '', ...shown.map(message));
  if (!shown.length) fragment.append(h('p', { class: 'empty-note' }, 'This conversation has no readable messages.'));
  root.replaceChildren(fragment);
  return session;
}

export function scrollToHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (!el) return false;
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
  el.scrollIntoView({ block: 'start' });
  el.classList.add('flash');
  return true;
}

/** Jump to the first place the current search appears, like Find in Pages. */
export function highlightSearch() {
  $$('.found').forEach(el => el.classList.remove('found'));
  const needle = searchNeedle();
  if (!needle) return;
  const candidates = $$('#reader-body .bubble, #reader-body .answer, #reader-body .progress, #reader-body .work > summary');
  let match = candidates.find(el => searchText(el.textContent).includes(needle) || (el.fullText && searchText(el.fullText).includes(needle)));
  if (!match) return;
  if (match.dataset.long && !searchText(match.querySelector('.collapsed')?.textContent).includes(needle)) match.querySelector('.link-button')?.click();
  const inner = [...match.querySelectorAll('p,li,td,th,h1,h2,h3,h4')].filter(el => searchText(el.textContent).includes(needle));
  if (inner.length) match = inner.find(el => !inner.some(c => c !== el && el.contains(c))) || match;
  match.classList.add('found');
  match.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
