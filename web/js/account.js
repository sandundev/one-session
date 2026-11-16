// The signed-in Claude account: find it, name it, switch to another one.
// One Session reads which account Claude Desktop is signed in to (not the email — Claude doesn't keep that on disk),
// so naming is "this is the account you're signed in to right now; what should we call it?".
import { h, icon } from './util.js';
import { api } from './api.js';
import { state, loadAccounts, notify } from './data.js';
import { openSheet, button, row, notice } from './sheet.js';

const POLL_MS = 3000;

/** Open Claude Desktop, then wait until the signed-in account changes (or the user taps Check again). */
export function signInScreen(view, { next, title = 'Switch Claude account', cta = 'Open Claude Desktop' }) {
  const baseline = state.currentAccount;
  const live = h('p', { class: 'status', role: 'status' }, 'Waiting for Claude Desktop…');
  let timer = null, changed = false;

  const check = async (manual = false) => {
    let info;
    try { info = await api.accounts(); } catch (error) { if (view.alive) { live.className = 'status err'; live.textContent = error.message; } return; }
    if (!view.alive) return;
    const account = info.currentAccount || '';
    if (account && account !== baseline) {
      changed = true; clearInterval(timer);
      await loadAccounts(); notify('accounts');
      view.show({
        title: 'Account changed', subtitle: '',
        body: notice(info.currentAccountLabel ? `Claude Desktop is now signed in to ${info.currentAccountLabel}.` : 'Claude Desktop is signed in to a different account. Give it a name next.', 'ok'),
        actions: [button(info.currentAccountLabel ? 'Continue' : 'Name it', () => next(), 'primary')]
      });
    } else if (manual) {
      live.className = 'status'; live.textContent = account ? 'Still the same account. Switch it in Claude Desktop, then check again.' : 'No signed-in account found yet.';
    }
  };

  const open = async () => {
    try { await api.openClaude(); live.className = 'status'; live.textContent = 'Claude Desktop is open. Waiting for the new sign-in…'; }
    catch (error) { live.className = 'status err'; live.textContent = error.message; }
  };

  view.show({
    title,
    body: [
      h('ol', { class: 'steps' },
        h('li', null, 'Open Claude Desktop, then sign out from your account menu.'),
        h('li', null, 'Sign in to the other Claude account.'),
        h('li', null, 'Come back here. One Session notices the change by itself.')),
      live
    ],
    actions: [button('Check again', () => check(true)), button(cta, open, 'primary')]
  });
  timer = setInterval(() => { if (!view.alive || changed) clearInterval(timer); else check(false); }, POLL_MS);
}

/** The sheet behind the account button in the top bar. */
export function openAccountSheet() {
  openSheet(view => accountScreen(view));
}

/** Not signed in (or Claude Desktop closed): say so plainly, and notice the sign-in by itself. */
function notFoundScreen(view, retry, title) {
  const status = h('p', { class: 'status', role: 'status' });
  view.show({
    title,
    body: [
      notice('We can’t see a signed-in Claude account yet.', 'warn'),
      h('ol', { class: 'steps' },
        h('li', null, 'Open Claude Desktop and sign in.'),
        h('li', null, 'Come back here — this page updates by itself.')),
      status],
    actions: [button('Check again', retry), button('Open Claude Desktop', async () => {
      status.className = 'status'; status.textContent = 'Opening Claude Desktop…';
      try { await api.openClaude(); status.textContent = 'Claude Desktop is open. Sign in there.'; } catch (error) { status.className = 'status err'; status.textContent = error.message; }
    }, 'primary')]
  });
  const timer = setInterval(async () => {
    if (!view.alive) return clearInterval(timer);
    try { const info = await api.accounts(); if (info.canIdentifyCurrent) { clearInterval(timer); retry(); } } catch { /* keep waiting */ }
  }, POLL_MS);
}

/**
 * Name the account Claude Desktop is signed in to. Used from the top bar and from the "add to account" flow.
 * `done(label)` runs after saving; without it the sheet shows a short confirmation.
 */
export function namingScreen(view, { done, title = 'Name your Claude account' } = {}) {
  view.show({ title, body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Looking for your Claude account…') });
  api.accounts().then(info => {
    if (!view.alive) return;
    if (!info.canIdentifyCurrent) return notFoundScreen(view, () => namingScreen(view, { done, title }), title);
    const renaming = !!info.currentAccountLabel;
    const input = h('input', { type: 'text', maxLength: 80, autocomplete: 'off', value: info.currentAccountLabel || '', placeholder: 'e.g. Oliver Personal', 'aria-label': 'Account name', 'data-autofocus': true });
    const status = h('p', { class: 'status', role: 'status' });
    const save = async () => {
      const label = input.value.trim();
      if (!label) { status.className = 'status err'; status.textContent = 'Type a name first.'; input.focus(); return; }
      status.className = 'status'; status.textContent = 'Saving…';
      try {
        await api.nameAccount(label); await loadAccounts(); notify('accounts');
        if (done) return done(label);
        view.show({
          title: 'Saved',
          body: [notice(`This account is now “${label}”.`, 'ok'),
            h('p', { class: 'lede' }, 'Have another Claude account? Switch to it in Claude Desktop and name it too.')],
          actions: [button('Name another account', () => view.go(v => signInScreen(v, { next: () => v.go(w => namingScreen(w)) }))), button('Done', view.close, 'primary')]
        });
      } catch (error) { status.className = 'status err'; status.textContent = error.message; }
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    view.show({
      title: renaming ? 'Rename your Claude account' : title,
      body: [
        notice(renaming ? `You’re signed in to “${info.currentAccountLabel}” in Claude Desktop.` : 'We found the account you’re signed in to in Claude Desktop.', 'ok'),
        h('ul', { class: 'points' },
          h('li', null, 'Give it a name you’ll recognise later.'),
          h('li', null, 'For example, if you sign in as ', h('b', null, 'oliver.personal@gmail.com'), ', call it ', h('b', null, '“Oliver Personal”'), ' or ', h('b', null, '“My personal Claude”'), '.')),
        input, status],
      actions: [button(renaming ? 'Save' : 'Save name', save, 'primary')]
    });
  }).catch(error => view.show({ title, body: notice(error.message, 'err'), actions: [button('Try again', () => namingScreen(view, { done, title }), 'primary')] }));
}

function accountScreen(view) {
  view.show({ title: 'Claude account', body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Checking Claude Desktop…') });
  api.accounts().then(info => {
    if (!view.alive) return;
    if (!info.canIdentifyCurrent) return notFoundScreen(view, () => accountScreen(view), 'Claude account');
    if (!info.currentAccountLabel) return namingScreen(view);  // signed in but unnamed: go straight to naming
    view.show({
      title: 'Claude account',
      subtitle: 'Signed in to Claude Desktop',
      body: [
        h('div', { class: 'account-card' }, h('span', { class: 'avatar big' }, info.currentAccountLabel.slice(0, 1).toUpperCase()), h('div', null, h('b', null, info.currentAccountLabel), h('small', null, 'The account Claude Desktop is using now'))),
        h('div', { class: 'group' },
          row({ glyph: icon('pencil', 16), title: 'Rename this account', detail: 'Shown in the sidebar and when sharing chats', onclick: () => view.go(v => namingScreen(v)) }),
          row({ glyph: icon('person', 16), title: 'Switch or add a Claude account', detail: 'Sign in to another account in Claude Desktop, then name it', onclick: () => view.go(v => signInScreen(v, { next: () => v.go(w => namingScreen(w)) })) }))
      ]
    });
  }).catch(error => view.show({ title: 'Claude account', body: notice(error.message, 'err'), actions: [button('Try again', () => accountScreen(view), 'primary')] }));
}
