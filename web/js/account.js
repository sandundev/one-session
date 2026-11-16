// The signed-in Claude account: see it, name it, and switch to another one.
// One Session can't sign you out of Claude Desktop, so "switch" opens the app and then watches for the change itself.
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
      const name = info.currentAccountLabel || 'an account with no name yet';
      view.show({
        title: 'Account changed', subtitle: '',
        body: notice(`Claude Desktop is now signed in to ${name}.`, 'ok'),
        actions: [button('Continue', () => next(), 'primary')]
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

/** The sheet behind the sidebar's account chip. */
export function openAccountSheet() {
  openSheet(view => accountScreen(view));
}

function accountScreen(view) {
  view.show({ title: 'Claude account', body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Checking Claude Desktop…') });
  api.accounts().then(info => {
    if (!view.alive) return;
    const name = info.currentAccountLabel;
    const rename = () => view.go(v => renameScreen(v, info));
    const rows = [];
    if (info.canIdentifyCurrent) rows.push(row({ glyph: icon('pencil', 16), title: name ? 'Rename account' : 'Name this account', detail: 'Shown in the sidebar and when sharing chats', onclick: rename, primary: !name }));
    rows.push(row({ glyph: icon('person', 16), title: 'Switch Claude account', detail: 'Open Claude Desktop and sign in to another account', onclick: () => view.go(v => signInScreen(v, { next: () => v.go(w => accountScreen(w)) })) }));
    if (!info.claudeRunning) rows.push(row({ img: 'assets/claude-color.svg', title: 'Open Claude Desktop', detail: 'It must be open to name or check an account', onclick: async () => {
      view.show({ title: 'Claude account', body: h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Opening Claude Desktop…') });
      try { await api.openClaude(); setTimeout(() => { if (view.alive) accountScreen(view); }, 2500); }
      catch (error) { view.show({ title: 'Claude account', body: notice(error.message, 'err'), actions: [button('Try again', () => accountScreen(view), 'primary')] }); }
    } }));
    view.show({
      title: 'Claude account',
      subtitle: info.claudeRunning ? 'Claude Desktop is open' : 'Claude Desktop is closed',
      body: [
        h('div', { class: 'account-card' }, h('span', { class: 'avatar big' }, (name || '?').slice(0, 1).toUpperCase()), h('div', null, h('b', null, name || 'Unnamed account'), h('small', null, info.currentAccount ? 'Last signed in on this Mac' : 'No account found yet'))),
        !name && info.canIdentifyCurrent ? notice('This account has no name yet. Add one so you can tell your accounts apart.') : null,
        h('div', { class: 'group' }, rows)
      ]
    });
  }).catch(error => view.show({ title: 'Claude account', body: notice(error.message, 'err'), actions: [button('Try again', () => accountScreen(view), 'primary')] }));
}

function renameScreen(view, info) {
  const input = h('input', { type: 'text', maxLength: 80, autocomplete: 'off', value: info.currentAccountLabel || '', placeholder: 'Email or a friendly name', 'aria-label': 'Account name', 'data-autofocus': true });
  const status = h('p', { class: 'status', role: 'status' });
  const save = async () => {
    status.className = 'status'; status.textContent = 'Saving…';
    try { await api.nameAccount(input.value.trim()); await loadAccounts(); notify('accounts'); view.close(); }
    catch (error) { status.className = 'status err'; status.textContent = error.message; }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
  view.show({
    title: info.currentAccountLabel ? 'Rename account' : 'Name this account',
    body: [h('p', { class: 'lede' }, 'This names the account that is signed in to Claude Desktop right now.'), input, status],
    actions: [button('Save', save, 'primary')]
  });
}
