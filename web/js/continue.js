// "Continue this chat": most people come here to carry a chat on in another Claude account, so the sheet opens on the
// accounts, each with one button (Open, Update or Add). Other assistants are a smaller second choice underneath.
// Every screen ends in a real action (open an app, copy, save) — there are no dead ends.
import { h, icon, copyText, shortDate, plural, usedWhen } from './util.js';
import { api } from './api.js';
import { loadAccounts, notify, chatAccounts, accountTitle, initialOf, refreshArchive } from './data.js';
import { openSheet, button, row, notice } from './sheet.js';
import { thankAfterSuccess } from './support.js';
import { signInScreen, namingScreen } from './account.js';

export function openContinue(session, { note = '', onNote } = {}) {
  const ctx = { session, note, onNote, sources: [...new Set((session.desktopAccounts || []).map(a => a.account))] };
  openSheet(view => accountsScreen(view, ctx));
}

/* ---------- Which Claude account is this chat in, and which copy got furthest? ----------
   Every account opens the same transcript, but each remembers its own last reply. Where that reply sits in the
   transcript (from the helper's chatProgress) says how far that account got; last activity is only a fallback. */

function standings(info) {
  const progress = info.chatProgress?.accounts || {}, leader = info.chatProgress?.leader;
  const behind = id => !!progress[id]?.behind;
  const missing = id => {
    const theirs = progress[leader]?.messages, mine = progress[id]?.messages;
    return theirs == null || mine == null ? 0 : Math.max(0, theirs - mine);
  };
  return { leader, behind, missing, total: info.chatProgress?.totalMessages || 0 };
}

/* ---------- Your Claude accounts ----------
   Pick the account to carry on in. Adding picks the workspace for you (the one used most recently in that account);
   it's only mentioned, with a "Change" link, when the account has more than one. */

const inline = title => /^(Your|Other) /.test(title) ? title[0].toLowerCase() + title.slice(1) : title;  // "…behind your signed-in account"
const avatar = id => h('span', { class: 'avatar row-avatar' }, initialOf(id));  // '?' for an account with no name

function accountsFrom(info, ctx) {
  const listed = new Set(info.listedAccounts || ctx.sources);
  const used = new Map(chatAccounts(ctx.session).map(a => [a.account, a.at]));
  const byId = new Map();
  for (const w of info.allWorkspaces || []) {
    if (!byId.has(w.account)) byId.set(w.account, { id: w.account, name: w.accountLabel || '', current: w.account === info.currentAccount, has: listed.has(w.account), lastUsed: used.get(w.account) || 0, workspaces: [] });
    byId.get(w.account).workspaces.push(w);
  }
  // Only real workspaces are destinations: the one Claude Desktop uses for the account first. Leftover folders (another
  // account's workspace left behind by switching) are skipped — Claude Desktop never shows chats put there.
  for (const a of byId.values()) {
    const real = a.workspaces.filter(w => !w.leftoverOf);
    a.workspaces = (real.length ? real : a.workspaces).sort((x, y) => (y.home - x.home) || ((Date.parse(y.latestChatAt) || 0) - (Date.parse(x.latestChatAt) || 0)));
  }
  return [...byId.values()].sort((a, b) => (b.has - a.has) || (b.current - a.current) || a.name.localeCompare(b.name));
}

const state = (tone, text) => h('span', { class: 'state ' + tone }, text);
const action = (label, solid) => h('span', { class: 'btn row-action' + (solid ? ' primary' : '') }, label);

/** One account: what state its copy of the chat is in, and the one thing to do about it. */
function accountRow(view, ctx, info, a, reload) {
  const st = standings(info), here = a.current ? 'Signed in now · ' : '';
  const line = (tone, text, rest = '') => [here, state(tone, text), rest];
  const make = (detail, label, solid, onclick) => row({ glyph: avatar(a.id), title: accountTitle(a.id), detail, trailing: action(label, solid), onclick });
  const open = () => view.go(v => continueScreen(v, ctx, a));

  if (a.has && st.behind(a.id)) return make(line('warn', 'Outdated', st.missing(a.id) ? ` · missing your last ${plural(st.missing(a.id), 'message')}` : ' · missing the latest replies'),
    'Update', true, () => view.go(v => syncScreen(v, ctx, info, a)));
  if (a.has && info.chatProgress?.accounts[a.id]?.diverged) return make(line('warn', 'Has its own replies', ' · left as it is'), 'Open', false, open);
  if (a.has) return make(line('ok', 'Up to date', a.lastUsed ? ` · last used ${usedWhen(a.lastUsed)}` : ''), 'Open', false, open);
  if (a.name) return make(here + 'Doesn’t have this chat yet', 'Add', true, () => {
    const sel = { ws: a.workspaces[0] };  // sel survives Back from 'Which workspace?'
    view.go(v => confirmScreen(v, ctx, a, sel));
  });
  if (a.current) return make(here + 'Give it a name to add this chat', 'Name it', true, () => view.go(v => namingScreen(v, { done: reload })));
  return make('No name yet · sign in to it once and name it', 'Sign in', false, () => view.go(v => signInScreen(v, { next: reload, title: 'Sign in to that account', cta: 'Open Claude Desktop' })));
}

/** The other ways to carry on: a fresh chat that is handed the full history. */
function otherWays(view, ctx, lead) {
  const way = (label, target) => h('button', { type: 'button', class: 'btn', onclick: () => view.go(v => handoffScreen(v, ctx, target)) }, label);
  return h('div', { class: 'other-ways' }, h('span', null, lead),
    h('div', null, way('New Claude chat', 'Claude Code'), way('Codex', 'Codex'), way('Another app', 'another desktop agent')));
}

function accountsScreen(view, ctx) {
  const show = (...body) => view.show({ title: 'Continue this chat', subtitle: ctx.session.title || 'Untitled session', body });
  const reload = () => view.go(v => accountsScreen(v, ctx));
  show(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Looking at your Claude accounts…'));
  api.accounts(ctx.sources, ctx.session.id).then(info => {
    if (!view.alive) return;
    const accounts = accountsFrom(info, ctx);
    // A chat Claude Desktop doesn't list has no entry to copy, so only a fresh chat can carry it on.
    if (!accounts.some(a => a.has)) return show(
      notice('This chat isn’t in Claude Desktop, so it can’t be added to an account.', 'warn'),
      otherWays(view, ctx, 'Carry it on with its full history in'));
    const st = standings(info);
    const rank = a => (a.has && st.behind(a.id) ? 0 : !a.has ? 1 : 2);  // whatever needs doing comes first
    accounts.sort((a, b) => rank(a) - rank(b) || b.current - a.current);
    show(
      h('p', { class: 'lede' }, 'Which Claude account do you want to carry on in?'),
      h('div', { class: 'group' }, accounts.map(a => accountRow(view, ctx, info, a, reload)),
        row({ glyph: icon('plus', 16), title: 'Another Claude account', detail: 'Sign in to it in Claude Desktop and it appears here', onclick: () => view.go(v => signInScreen(v, { next: reload, title: 'Add another Claude account', cta: 'Open Claude Desktop' })) })),
      otherWays(view, ctx, 'Or hand it to a new chat'));
  }).catch(error => view.alive && show(notice(`Couldn’t read your accounts: ${error.message}`, 'err'),
    button('Try again', reload, 'primary'), otherWays(view, ctx, 'Or hand it to a new chat')));
}

/** The account is ready: how to get to the chat in Claude Desktop. */
function continueScreen(view, ctx, a) {
  const status = h('p', { class: 'status', role: 'status' });
  const open = openClaudeButton(status);
  view.show({
    title: `Continue in ${accountTitle(a.id)}`,
    subtitle: ctx.session.title,
    body: [claudeSteps(ctx, a), status],
    actions: [open, button('Done', view.close, 'primary')]
  });
  if (a.current) { thankAfterSuccess(); open.click(); }
}

const friendly = message => /No source chat index/.test(message) ? 'This chat isn’t in Claude Desktop, so there’s nothing to copy. Start a new Claude Code chat with its history instead.' : message;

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
    const wsName = sel.ws.workspaceLabel || (sel.ws.home ? 'its own workspace' : `another workspace (last used ${shortDate(sel.ws.latestChatAt) || 'never'})`);
    view.show({
      title: `Add to ${a.name}?`,
      subtitle: ctx.session.title,
      body: [
        h('div', { class: 'transfer' },
          h('div', { class: 'transfer-end' }, avatar(from?.account), h('b', null, from ? accountTitle(from.account) : 'This Mac'), h('small', null, 'has it now')),
          h('span', { class: 'transfer-arrow', 'aria-hidden': 'true' }, icon('arrowRight', 18)),
          h('div', { class: 'transfer-end to' }, avatar(a.id), h('b', null, a.name), h('small', null, 'will have it too'))),
        a.workspaces.length > 1 ? h('p', { class: 'where' }, 'Goes into ', h('b', null, wsName), ' · ', h('button', { type: 'button', class: 'link-button', onclick: () => view.go(v => workspaceScreen(v, a, sel)) }, 'Change')) : null,
        h('p', { class: 'fine' }, 'Both accounts open the same conversation. Nothing is moved or deleted.'),
        status],
      actions: [add]
    });
  }).catch(error => {
    if (!view.alive) return;
    if (error.code === 'already_listed') return view.go(v => continueScreen(v, ctx, a));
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
      h('p', { class: 'lede' }, `${a.name} belongs to ${a.workspaces.length} workspaces (for example, personal and team). Pick the one you use in Claude Desktop.`),
      h('div', { class: 'group' }, a.workspaces.map((w, i) => row({
        glyph: icon(i === 0 ? 'clock' : 'folder', 16),
        title: w.workspaceLabel || (w.home ? 'Its own workspace' : 'Other workspace'),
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
  const toName = accountTitle(a.id);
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
          h('div', { class: 'transfer-end' }, avatar(p.fromAccount), h('b', null, fromName), h('small', { class: 'good' }, 'Latest'), h('small', null, where(p.fromMessages))),
          h('span', { class: 'transfer-mid' }, h('span', { class: 'transfer-arrow', 'aria-hidden': 'true' }, icon('arrowRight', 18)), h('small', null, extra ? `+${plural(extra, 'message')}` : '+ latest replies')),
          h('div', { class: 'transfer-end' }, avatar(a.id), h('b', null, toName), h('small', { class: 'warn' }, 'Outdated'), h('small', null, where(p.toMessages)))),
        h('p', { class: 'lede' }, extra
          ? `${toName} stops ${plural(extra, 'message')} earlier. This brings ${toName} to the same point as ${inline(fromName)}, so it opens the chat where you left off.`
          : `${toName} is missing Claude’s latest replies. This brings it to the same point as ${inline(fromName)}.`),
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
    title: `${accountTitle(a.id)} is up to date`,
    subtitle: ctx.session.title,
    body: [notice(`Updated from ${fromName}. Both accounts now open the chat at the same point.`, 'ok'), claudeSteps(ctx, a), status],
    actions: [openClaudeButton(status), button('Done', view.close, 'primary')]
  });
}

function claudeSteps(ctx, a) {
  return h('ol', { class: 'steps' },
    a.current ? null : h('li', null, 'In Claude Desktop, switch to ', h('b', null, accountTitle(a.id)), '.'),
    h('li', null, 'Choose ', h('b', null, 'Code'), '.'),
    h('li', null, 'Find ', h('b', null, `“${ctx.session.title || 'this chat'}”`), ' in the list.'));
}

function openClaudeButton(status) {
  return button('Open Claude Desktop', async () => {
    status.className = 'status'; status.textContent = 'Opening Claude Desktop…';
    try { await api.openClaude(); status.textContent = 'Claude Desktop is open.'; } catch (error) { status.className = 'status err'; status.textContent = error.message; }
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

/* ---------- 4. Hand off to a new chat (Claude Code, Codex, any app) ---------- */

function handoffScreen(view, ctx, target) {
  const label = target === 'another desktop agent' ? 'another app' : target;
  const run = () => {
    view.show({ title: 'Preparing handoff', subtitle: ctx.session.title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Saving a private copy of this chat on your Mac…') });
    api.handoff(ctx.session.id).then(result => {
      if (!view.alive) return;
      const name = ctx.session.title || 'Untitled session';
      const sep = result.path.includes('\\') && !result.path.includes('/') ? '\\' : '/';  // Windows paths use backslashes
      const file = f => result.path + sep + f;
      // The new chat has none of the old context, so the prompt says exactly what to read, in what order, and where the work is.
      const build = () => [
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
        ctx.note.trim() ? `What I want now: ${ctx.note.trim()}` : 'When you have caught up, give me a short summary of where we left off and ask what I want to do next.',
        '',
        `If you can rename this chat, call it “${name} (one-session)”.`
      ].join('\n');
      thankAfterSuccess();
      const box = h('textarea', { readOnly: true, rows: 6, 'aria-label': 'Handoff prompt', value: build() });
      const status = h('p', { class: 'status', role: 'status' });
      const copy = async () => { if (await copyText(box.value)) { status.className = 'status ok'; status.textContent = 'Copied. Paste it into your new chat.'; } else { box.focus(); box.select(); status.className = 'status'; status.textContent = 'Select the text above and copy it.'; } };
      const scheme = target === 'Codex' ? 'codex://new?prompt=' : target === 'Claude Code' ? 'claude://code/new?q=' : '';
      const link = scheme ? h('a', { class: 'btn primary', href: scheme + encodeURIComponent(box.value) }, `Open ${label}`) : null;
      const note = h('textarea', { rows: 2, placeholder: 'Optional: what should it do next?', 'aria-label': 'Note for the next assistant', value: ctx.note });
      note.addEventListener('input', () => { ctx.note = note.value; ctx.onNote?.(note.value); box.value = build(); if (link) link.href = scheme + encodeURIComponent(box.value); });
      view.show({
        title: `Continue in ${label}`,
        subtitle: ctx.session.title,
        body: [notice(`Handoff ready. Open ${label} with this prompt, or copy it.`, 'ok'), note, box, status],
        actions: [button('Copy prompt', copy, scheme ? '' : 'primary'), link, button('Done', view.close)]
      });
    }).catch(error => view.show({ title: 'Couldn’t prepare the handoff', body: notice(error.message, 'err'), actions: [button('Try again', run, 'primary')] }));
  };
  run();
}

