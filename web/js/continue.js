// "Continue this chat": one sheet that checks which Claude account the chat lives in and offers the right next step.
// Flow: choose → Claude (open original / add to another account / new chat) | Codex | another app.
// Every screen ends in a real action (open an app, copy, save) — there are no dead ends.
import { h, icon, copyText, shortDate, plural, usedWhen } from './util.js';
import { api } from './api.js';
import { loadAccounts, notify, chatAccounts, accountTitle, refreshArchive } from './data.js';
import { openSheet, button, row, notice } from './sheet.js';
import { thankAfterSuccess } from './support.js';
import { signInScreen } from './account.js';

const CLAUDE = 'assets/claude-color.svg';
const CODEX = 'assets/codex-color.svg';

export function openContinue(session, { note = '', onNote } = {}) {
  const ctx = { session, note, onNote, sources: [...new Set((session.desktopAccounts || []).map(a => a.account))] };
  openSheet(view => chooseScreen(view, ctx));
}

/* ---------- Which Claude account is this chat in, and which copy got furthest? ----------
   Every account opens the same transcript, but each remembers its own last reply. Where that reply sits in the
   transcript (from the helper's chatProgress) says how far that account got; last activity is only a fallback. */

function standings(info, ctx) {
  const progress = info.chatProgress?.accounts || {}, used = new Map(chatAccounts(ctx.session).map(a => [a.account, a.at]));
  const ids = [...new Set([...Object.keys(progress), ...used.keys()])];
  const line = id => progress[id]?.line ?? -1;
  const leader = ids.sort((a, b) => (line(b) - line(a)) || ((used.get(b) || 0) - (used.get(a) || 0)))[0];
  const behind = id => id !== leader && (line(id) >= 0 && line(leader) >= 0 ? line(id) < line(leader) : (used.get(id) || 0) < (used.get(leader) || 0));
  const missing = id => Math.max(0, (progress[leader]?.messages ?? 0) - (progress[id]?.messages ?? 0));
  return { leader, behind, missing, total: info.chatProgress?.totalMessages || 0 };
}

/* ---------- Which Claude account is this chat in? ---------- */

async function checkClaude(ctx) {
  let info = {};
  try { info = await api.accounts(ctx.sources, ctx.session.id); } catch { /* helper unreachable: treated as "unknown" below */ }
  const listed = info.listedAccounts || ctx.sources, signedIn = info.currentAccount || '';
  return {
    info, listed, signedIn,
    mine: !!signedIn && listed.includes(signedIn),
    me: info.currentAccountLabel || 'your signed-in account',
    where: (info.sourceAccountLabels || []).join(', ') || 'another Claude account',
    canShare: !!signedIn && listed.length > 0,
    latest: standings(info, ctx).leader,
    latestName: listed.length > 1 && standings(info, ctx).behind(signedIn) ? accountTitle(standings(info, ctx).leader) : ''
  };
}

function statusLine(c) {
  if (c.mine && c.latestName && c.latest !== c.signedIn) return { tone: 'warn', text: `In ${c.me}, but behind ${c.latestName}` };
  if (c.mine) return { tone: 'ok', text: `Already in ${c.me}` };
  if (c.signedIn && c.listed.length) return { tone: '', text: `Listed in ${c.where}` };
  if (c.signedIn) return { tone: '', text: 'Not in Claude Desktop yet' };
  return { tone: '', text: 'Sign in to Claude Desktop to check' };
}

/* ---------- 1. Choose ---------- */

function chooseScreen(view, ctx) {
  const claudeDetail = h('small', null, 'Checking your account…');
  const note = h('textarea', { rows: 2, placeholder: 'Optional: tell the next assistant what to do next…', 'aria-label': 'Note for the next assistant', value: ctx.note });
  note.addEventListener('input', () => { ctx.note = note.value; ctx.onNote?.(note.value); });
  const claudeRow = h('button', { type: 'button', class: 'row primary-row', onclick: () => view.go(v => claudeScreen(v, ctx)) },
    h('img', { src: CLAUDE, alt: '', width: 30, height: 30 }),
    h('span', { class: 'row-text' }, h('b', null, 'Continue in Claude'), claudeDetail), icon('chevronRight', 16));
  view.show({
    title: 'Continue this chat',
    subtitle: ctx.session.title || 'Untitled session',
    body: [
      h('label', { class: 'field' }, h('span', null, 'Note for the next assistant'), note),
      h('div', { class: 'group' },
        claudeRow,
        row({ img: CODEX, title: 'Continue in Codex', detail: 'Starts a new chat with a ready-made prompt', onclick: () => view.go(v => handoffScreen(v, ctx, 'Codex')) }),
        row({ glyph: icon('external', 16), title: 'Another app', detail: 'Copy a prompt for any other assistant', onclick: () => view.go(v => handoffScreen(v, ctx, 'another desktop agent')) }))
    ]
  });
  checkClaude(ctx).then(c => { if (!view.alive) return; const s = statusLine(c); claudeDetail.textContent = s.text; claudeDetail.className = s.tone; });
}

/* ---------- 2. Claude ---------- */

function claudeScreen(view, ctx) {
  view.show({ title: 'Continue in Claude', subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Checking your Claude account…') });
  checkClaude(ctx).then(c => {
    if (!view.alive) return;
    const s = statusLine(c);
    const rows = [];
    if (c.mine && c.latestName && c.latest !== c.signedIn) rows.push(row({ glyph: h('span', { class: 'row-behind' }, icon('refresh', 15)), title: `Update ${c.me} first`, detail: `It’s behind ${c.latestName}. Bring it up to date, then continue.`, primary: true, onclick: () => view.go(v => syncScreen(v, ctx, c.info, { id: c.signedIn, name: c.info.currentAccountLabel || '', current: true })) }));
    if (c.mine) rows.push(row({ img: CLAUDE, title: 'Continue the original chat', detail: 'Opens Claude Desktop so you can pick up where you left off', primary: !(c.latestName && c.latest !== c.signedIn), onclick: () => view.go(v => openedScreen(v, ctx, c)) }));
    else if (c.canShare) rows.push(row({ img: CLAUDE, title: `Add to ${c.me}`, detail: 'Your signed-in account doesn’t have this chat yet', primary: true, onclick: () => view.go(v => shareScreen(v, ctx, c.signedIn)) }));
    else if (!c.signedIn) rows.push(row({ img: CLAUDE, title: 'Open Claude Desktop', detail: 'Sign in so One Session can find your account', primary: true, onclick: () => view.go(v => signInScreen(v, { next: () => claudeScreen(v, ctx), title: 'Sign in to Claude Desktop', cta: 'Open Claude Desktop' })) }));
    rows.push(row({ img: CLAUDE, title: 'Start a new Claude Code chat', detail: 'Prepares a handoff with the full history', primary: !c.mine && !c.canShare && !!c.signedIn, onclick: () => view.go(v => handoffScreen(v, ctx, 'Claude Code')) }));
    if (c.mine) rows.push(row({ img: CLAUDE, title: 'Add to another Claude account', detail: 'Both accounts will open the same chat', onclick: () => view.go(v => shareScreen(v, ctx)) }));
    view.show({
      title: 'Continue in Claude',
      subtitle: ctx.session.title,
      body: [notice(s.text, s.tone), h('div', { class: 'group' }, rows)]
    });
  });
}

function openedScreen(view, ctx, c) {
  const status = h('p', { class: 'status', role: 'status' }, 'Opening Claude Desktop…');
  const open = async () => {
    status.className = 'status'; status.textContent = 'Opening Claude Desktop…';
    try { await api.openClaude(); thankAfterSuccess(); if (view.alive) status.textContent = 'Claude Desktop is open.'; }
    catch (error) { if (view.alive) { status.className = 'status err'; status.textContent = error.message; } }
  };
  view.show({
    title: `Continue in ${c.me}`,
    subtitle: ctx.session.title,
    body: [
      h('ol', { class: 'steps' }, h('li', null, 'In Claude Desktop, choose ', h('b', null, 'Code'), '.'), h('li', null, 'Find ', h('b', null, `“${ctx.session.title || 'this chat'}”`), ' in the sidebar.'), h('li', null, 'Keep going — it has the full history.')),
      status
    ],
    actions: [button('Open Claude Desktop again', open, ''), button('Done', view.close, 'primary')]
  });
  open();
}

/* ---------- 3. Add this chat to another Claude account ----------
   One list of your Claude accounts, each saying plainly whether it already has this chat.
   Pick one → confirm → done. The workspace is chosen for you (the one you used most recently in that account);
   it's only mentioned, with a "Change" link, when the account has more than one. */

const avatar = name => h('span', { class: 'avatar row-avatar' }, (name || '?').slice(0, 1).toUpperCase());

function accountsFrom(info, ctx) {
  const listed = new Set(info.listedAccounts || ctx.sources);
  const used = new Map(chatAccounts(ctx.session).map(a => [a.account, a.at]));
  const byId = new Map();
  for (const w of info.allWorkspaces || []) {
    if (!byId.has(w.account)) byId.set(w.account, { id: w.account, name: w.accountLabel || '', current: w.account === info.currentAccount, has: listed.has(w.account), lastUsed: used.get(w.account) || 0, workspaces: [] });
    byId.get(w.account).workspaces.push(w);
  }
  for (const a of byId.values()) a.workspaces.sort((x, y) => (Date.parse(y.latestChatAt) || 0) - (Date.parse(x.latestChatAt) || 0));
  return [...byId.values()].sort((a, b) => (b.has - a.has) || (b.current - a.current) || a.name.localeCompare(b.name));
}

function shareScreen(view, ctx, preferred) {
  view.show({ title: 'Add to another Claude account', subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Looking at your Claude accounts…') });
  const reload = () => view.go(v => shareScreen(v, ctx));
  api.accounts(ctx.sources, ctx.session.id).then(info => {
    if (!view.alive) return;
    const accounts = accountsFrom(info, ctx);
    const pick = a => { const sel = { ws: a.workspaces[0] }; view.go(v => confirmScreen(v, ctx, a, sel)); };  // sel survives Back from 'Which workspace?'
    const direct = preferred && accounts.find(a => a.id === preferred && a.name && !a.has);
    if (direct) return pick(direct);  // "Add to <your signed-in account>" goes straight to the confirm step

    const holders = accounts.filter(a => a.has);
    const st = standings(info, ctx);
    const rows = accounts.map(a => {
      if (a.has && holders.length > 1 && st.behind(a.id)) return row({
        glyph: h('span', { class: 'row-behind' }, icon('refresh', 15)), title: a.name || 'Unnamed account',
        detail: st.missing(a.id) ? `Behind · missing your last ${plural(st.missing(a.id), 'message')}` : 'Behind · missing the latest replies', primary: true,
        trailing: h('span', { class: 'chip behind-chip' }, 'Update'), onclick: () => view.go(v => syncScreen(v, ctx, info, a))
      });
      if (a.has) return row({
        glyph: h('span', { class: 'row-check' }, icon('check', 16)), title: a.name || 'Unnamed account',
        detail: (holders.length > 1 ? 'Up to date' : 'Already has this chat') + (a.lastUsed ? ` · last used ${usedWhen(a.lastUsed)}` : ''),  // "behind" is checked above
        trailing: icon('chevronRight', 16), onclick: () => view.go(v => alreadyScreen(v, ctx, a))
      });
      if (!a.name && a.current) return row({ glyph: avatar('?'), title: 'Your signed-in account', detail: 'Give it a name to add this chat here', onclick: () => view.go(v => identifyScreen(v, ctx, info, reload)) });
      if (!a.name) return row({ glyph: avatar('?'), title: 'Unnamed account', detail: 'Sign in to it in Claude Desktop and name it to use it here', onclick: () => view.go(v => signInScreen(v, { next: reload, title: 'Sign in to that account', cta: 'Open Claude Desktop' })) });
      return row({ glyph: avatar(a.name), title: a.name, detail: a.current ? 'Signed in now · doesn’t have this chat yet' : 'Doesn’t have this chat yet', primary: true, trailing: h('span', { class: 'chip accent add-chip' }, 'Add'), onclick: () => pick(a) });
    });
    rows.push(row({ glyph: icon('plus', 16), title: 'Another Claude account', detail: 'Not listed? Sign in to it in Claude Desktop and it will appear here', onclick: () => view.go(v => signInScreen(v, { next: reload, title: 'Add another Claude account', cta: 'Open Claude Desktop' })) }));
    const missing = accounts.some(a => !a.has);
    const behind = holders.filter(a => holders.length > 1 && st.behind(a.id)), leader = holders.find(a => a.id === st.leader);
    view.show({
      title: 'Add to another Claude account',
      subtitle: ctx.session.title,
      body: [
        behind.length ? notice(`${behind.map(a => a.name || 'An unnamed account').join(' and ')} ${behind.length > 1 ? 'are' : 'is'} behind ${leader?.name || 'your latest account'}. Update ${behind.length > 1 ? 'them' : 'it'} so ${behind.length > 1 ? 'they open' : 'it opens'} the chat where you left off.`, 'warn') : null,
        h('p', { class: 'lede' }, missing ? 'Pick the account that should also have this chat. It stays where it is too.' : 'All your Claude accounts have this chat.'),
        h('div', { class: 'group' }, rows)]
    });
  }).catch(error => view.show({ title: 'Couldn’t read your accounts', body: notice(error.message, 'err'), actions: [button('Try again', reload, 'primary')] }));
}

const friendly = message => /No source chat index/.test(message) ? 'This chat isn’t in Claude Desktop, so there’s nothing to copy. Start a new Claude Code chat with its history instead.'
  : /deletion marker/.test(message) ? 'This chat was deleted in Claude Desktop, so it can’t be added back.' : message;

function confirmScreen(view, ctx, a, sel) {
  const request = { sessionId: ctx.session.id, account: a.id, organization: sel.ws.organization };
  view.show({ title: `Add to ${a.name}?`, subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Checking…') });
  api.preview(request).then(() => {
    if (!view.alive) return;
    const from = chatAccounts(ctx.session)[0];
    const status = h('p', { class: 'status', role: 'status' });
    const add = button(`Add to ${a.name}`, async () => {
      add.disabled = true; add.textContent = 'Adding…';
      try { await api.copy(request); view.go(v => addedScreen(v, ctx, a)); }
      catch (error) { add.disabled = false; add.textContent = `Add to ${a.name}`; status.className = 'status err'; status.textContent = friendly(error.message); }
    }, 'primary');
    const index = a.workspaces.indexOf(sel.ws);
    const wsName = sel.ws.workspaceLabel || (index === 0 ? 'the workspace you used most recently' : `an unnamed workspace (last used ${shortDate(sel.ws.latestChatAt) || 'never'})`);
    view.show({
      title: `Add to ${a.name}?`,
      subtitle: ctx.session.title,
      body: [
        h('div', { class: 'transfer' },
          h('div', { class: 'transfer-end' }, avatar(from ? accountTitle(from.account) : '?'), h('b', null, from ? accountTitle(from.account) : 'This Mac'), h('small', null, 'has it now')),
          h('span', { class: 'transfer-arrow', 'aria-hidden': 'true' }, icon('arrowRight', 18)),
          h('div', { class: 'transfer-end to' }, avatar(a.name), h('b', null, a.name), h('small', null, 'will have it too'))),
        a.workspaces.length > 1 ? h('p', { class: 'where' }, 'Goes into ', h('b', null, wsName), ' · ', h('button', { type: 'button', class: 'link-button', onclick: () => view.go(v => workspaceScreen(v, a, sel)) }, 'Change')) : null,
        h('p', { class: 'fine' }, 'Both accounts open the same conversation. Nothing is moved or deleted.'),
        status],
      actions: [add]
    });
  }).catch(error => {
    if (!view.alive) return;
    if (error.code === 'already_listed') return view.go(v => alreadyScreen(v, ctx, a));
    const startNew = /No source chat index/.test(error.message);
    view.show({ title: 'Can’t add this chat', subtitle: ctx.session.title, body: notice(friendly(error.message), 'err'),
      actions: startNew ? [button('Start a new Claude Code chat', () => view.go(v => handoffScreen(v, ctx, 'Claude Code')), 'primary')] : [button('Close', view.close)] });
  });
}

function workspaceScreen(view, a, sel) {
  view.show({
    title: 'Which workspace?',
    subtitle: a.name,
    body: [
      h('p', { class: 'lede' }, `${a.name} has ${a.workspaces.length} workspaces in Claude Desktop (for example, personal and team). Pick the one you use there — usually the most recent.`),
      h('div', { class: 'group' }, a.workspaces.map((w, i) => row({
        glyph: icon(i === 0 ? 'clock' : 'folder', 16),
        title: w.workspaceLabel || (i === 0 ? 'Most recently used' : 'Unnamed workspace'),
        detail: [plural(w.chatCount ?? 0, 'chat'), w.latestChatAt ? `last used ${usedWhen(w.latestChatAt)}` : 'not used yet', w.recentChatTitles?.[0] ? `e.g. “${w.recentChatTitles[0]}”` : ''].filter(Boolean).join(' · '),
        trailing: w.organization === sel.ws.organization ? h('span', { class: 'row-check small' }, icon('check', 14)) : icon('chevronRight', 16),
        onclick: () => { sel.ws = w; view.back(); }
      })))
    ]
  });
}

/** Bring an account that's behind up to date with the account where the chat was used last. */
function syncScreen(view, ctx, info, a) {
  const request = { sessionId: ctx.session.id, account: a.id };
  const toName = a.name || 'This account';
  view.show({ title: `Update ${toName}`, subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Comparing the two accounts…') });
  api.syncPreview(request).then(p => {
    if (!view.alive) return;
    if (!p.behind) return view.show({ title: `${toName} is up to date`, subtitle: ctx.session.title, body: notice('Nothing to update.', 'ok'), actions: [button('Done', view.close, 'primary')] });
    const fromName = accountTitle(p.fromAccount), extra = Math.max(0, (p.fromMessages ?? 0) - (p.toMessages ?? 0));
    const where = n => n == null ? '' : p.totalMessages ? `at message ${n} of ${p.totalMessages}` : `at message ${n}`;
    const status = h('p', { class: 'status', role: 'status' });
    let timer = null;
    const update = button(`Update ${toName}`, async () => {
      update.disabled = true; update.textContent = 'Updating…';
      try { await api.sync(request); clearInterval(timer); view.go(v => syncedScreen(v, ctx, a, fromName)); }
      catch (error) {
        update.disabled = false; update.textContent = `Update ${toName}`;
        if (error.code === 'quit_claude') waitForQuit(); else { status.className = 'status err'; status.textContent = error.message; }
      }
    }, 'primary');
    const blocker = notice(`Quit Claude Desktop first — it’s open on ${toName} and could undo the update. This button turns on when it’s closed.`, 'warn');
    const waitForQuit = () => {
      blocker.hidden = false; update.disabled = true;
      clearInterval(timer);
      timer = setInterval(async () => {
        if (!view.alive) return clearInterval(timer);
        try {
          const now = await api.accounts();
          if (!now.claudeRunning || now.currentAccount !== a.id) { clearInterval(timer); blocker.hidden = true; update.disabled = false; status.className = 'status ok'; status.textContent = 'Claude Desktop is closed. You can update now.'; }
        } catch { /* keep waiting */ }
      }, 2000);
    };
    view.show({
      title: `Update ${toName}`,
      subtitle: ctx.session.title,
      body: [
        h('div', { class: 'transfer' },
          h('div', { class: 'transfer-end' }, avatar(fromName), h('b', null, fromName), h('small', { class: 'good' }, 'Latest'), h('small', null, where(p.fromMessages))),
          h('span', { class: 'transfer-mid' }, h('span', { class: 'transfer-arrow', 'aria-hidden': 'true' }, icon('arrowRight', 18)), h('small', null, extra ? `+${plural(extra, 'message')}` : '+ latest replies')),
          h('div', { class: 'transfer-end' }, avatar(toName), h('b', null, toName), h('small', { class: 'warn' }, 'Behind'), h('small', null, where(p.toMessages)))),
        h('p', { class: 'lede' }, extra
          ? `${toName} stops ${plural(extra, 'message')} earlier. This brings ${toName} to the same point as ${fromName}, so it opens the chat where you left off.`
          : `${toName} is missing Claude’s latest replies. This brings it to the same point as ${fromName}.`),
        h('p', { class: 'fine' }, 'The conversation itself isn’t changed, and a backup of the old entry is kept.'),
        blocker, status],
      actions: [update]
    });
    if (a.current && info.claudeRunning) waitForQuit(); else blocker.hidden = true;
  }).catch(error => view.show({ title: 'Couldn’t compare the accounts', subtitle: ctx.session.title, body: notice(friendly(error.message), 'err'), actions: [button('Close', view.close)] }));
}

function syncedScreen(view, ctx, a, fromName) {
  thankAfterSuccess();
  refreshArchive().catch(() => {});
  const status = h('p', { class: 'status', role: 'status' });
  view.show({
    title: `${a.name || 'The account'} is up to date`,
    subtitle: ctx.session.title,
    body: [notice(`Updated from ${fromName}. Both accounts now open the chat at the same point.`, 'ok'), claudeSteps(ctx, a), status],
    actions: [openClaudeButton(status), button('Done', view.close, 'primary')]
  });
}

function claudeSteps(ctx, a) {
  return h('ol', { class: 'steps' },
    a.current ? null : h('li', null, 'In Claude Desktop, switch to ', h('b', null, a.name || 'that account'), '.'),
    h('li', null, 'Choose ', h('b', null, 'Code'), '.'),
    h('li', null, 'Find ', h('b', null, `“${ctx.session.title || 'this chat'}”`), ' in the list.'));
}

function openClaudeButton(status) {
  return button('Open Claude Desktop', async () => {
    status.className = 'status'; status.textContent = 'Opening Claude Desktop…';
    try { await api.openClaude(); status.textContent = 'Claude Desktop is open.'; } catch (error) { status.className = 'status err'; status.textContent = error.message; }
  });
}

function alreadyScreen(view, ctx, a) {
  const status = h('p', { class: 'status', role: 'status' });
  view.show({
    title: `${a.name || 'This account'} already has it`,
    subtitle: ctx.session.title,
    body: [notice('Nothing to add — it’s the same conversation in every account.', 'ok'), claudeSteps(ctx, a), status],
    actions: [openClaudeButton(status), button('Done', view.close, 'primary')]
  });
}

function addedScreen(view, ctx, a) {
  thankAfterSuccess();
  refreshArchive().catch(() => {});  // so cards and the sidebar show the new account straight away
  const status = h('p', { class: 'status', role: 'status' });
  view.show({
    title: `Added to ${a.name}`,
    subtitle: ctx.session.title,
    body: [notice(`${a.name} now has this chat.`, 'ok'), claudeSteps(ctx, a),
      h('p', { class: 'fine' }, 'Not there yet? Quit and reopen Claude Desktop so it picks up the change.'), status],
    actions: [openClaudeButton(status), button('Done', view.close, 'primary')]
  });
}

function identifyScreen(view, ctx, info, done) {
  const input = h('input', { type: 'text', maxLength: 80, autocomplete: 'off', placeholder: 'Email or a friendly name', 'aria-label': 'Account name', 'data-autofocus': true });
  const status = h('p', { class: 'status', role: 'status' });
  const save = async () => {
    if (!input.value.trim()) { status.className = 'status err'; status.textContent = 'Enter a name first.'; return; }
    status.className = 'status'; status.textContent = 'Saving…';
    try { await api.nameAccount(input.value.trim()); await loadAccounts(); notify('accounts'); done(); }
    catch (error) { status.className = 'status err'; status.textContent = error.message; }
  };
  if (!info.canIdentifyCurrent) {
    return view.show({
      title: 'Name your Claude account', subtitle: ctx.session.title,
      body: notice('Open Claude Desktop and sign in, so One Session knows which account to name.'),
      actions: [button('Open Claude Desktop', () => view.go(v => signInScreen(v, { next: done, title: 'Sign in to Claude Desktop', cta: 'Open Claude Desktop' })), 'primary')]
    });
  }
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  view.show({
    title: 'Name your Claude account', subtitle: ctx.session.title,
    body: [h('p', { class: 'lede' }, 'This names the account that is signed in to Claude Desktop right now.'), input, status],
    actions: [button('Save name', save, 'primary')]
  });
}


/* ---------- 4. Hand off to a new chat (Claude Code, Codex, any app) ---------- */

function handoffScreen(view, ctx, target) {
  const label = target === 'another desktop agent' ? 'another app' : target;
  const run = () => {
    view.show({ title: 'Preparing handoff', subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Saving a private copy of this chat on your Mac…') });
    api.handoff(ctx.session.id).then(result => {
      if (!view.alive) return;
      const name = ctx.session.title || 'Untitled session';
      const note = ctx.note.trim();
      const sep = result.path.includes('\\') && !result.path.includes('/') ? '\\' : '/';  // Windows paths use backslashes
      const file = f => result.path + sep + f;
      // The new chat has none of the old context, so the prompt says exactly what to read, in what order, and where the work is.
      const prompt = [
        `Please continue my earlier Claude Code conversation “${name}”.`,
        '',
        `Its full history is saved on this computer in ${result.path}`,
        'Read these in order:',
        `1. ${file('README.md')} — what the chat was about, the project folder, and every file in the handoff.`,
        `2. ${file('recent.md')} — the last few turns in full: where we stopped.`,
        `3. ${file('conversation.md')} — the entire conversation. Its contents list gives the line each turn starts on; open the turns you need rather than reading it all.`,
        '',
        ctx.session.projectPath ? `The project is in ${ctx.session.projectPath}. Check its current state before changing anything.` : 'Check the current state of the project before changing anything.',
        '',
        note ? `What I want now: ${note}` : 'When you have caught up, give me a short summary of where we left off and ask what I want to do next.',
        '',
        `If you can rename this chat, call it “${name} (one-session)”.`
      ].join('\n');
      thankAfterSuccess();
      const box = h('textarea', { readOnly: true, rows: 6, 'aria-label': 'Handoff prompt', value: prompt });
      const status = h('p', { class: 'status', role: 'status' });
      const copy = async () => { if (await copyText(prompt)) { status.className = 'status ok'; status.textContent = 'Copied. Paste it into your new chat.'; } else { box.focus(); box.select(); status.className = 'status'; status.textContent = 'Select the text above and copy it.'; } };
      const scheme = target === 'Codex' ? 'codex://new?prompt=' : target === 'Claude Code' ? 'claude://code/new?q=' : '';
      view.show({
        title: `Continue in ${label}`,
        subtitle: ctx.session.title,
        body: [notice(`Handoff ready. Open ${label} with this prompt, or copy it.`, 'ok'), box, status],
        actions: [button('Copy prompt', copy, scheme ? '' : 'primary'), scheme ? h('a', { class: 'btn primary', href: scheme + encodeURIComponent(prompt) }, `Open ${label}`) : null, button('Done', view.close)]
      });
    }).catch(error => view.show({ title: 'Couldn’t prepare the handoff', body: notice(error.message, 'err'), actions: [button('Try again', run, 'primary')] }));
  };
  run();
}

