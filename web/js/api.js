// Every call to the local helper goes through here.
export async function post(path, data = {}) {
  const response = await fetch('/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  let result = {};
  try { result = await response.json(); } catch { /* an empty body is fine for errors below */ }
  if (!response.ok) {
    const error = new Error(result.error || 'Something went wrong. Please try again.');
    error.code = result.code;
    error.workspaces = result.workspaces;
    throw error;
  }
  return result;
}

export const api = {
  accounts: (sourceAccounts = [], sessionId) => post('desktop-targets', sessionId ? { sourceAccounts, sessionId } : { sourceAccounts }),
  nameAccount: label => post('desktop-account-label', { label }),
  nameWorkspace: (account, organization, label) => post('workspace-label', { account, organization, label }),
  handoff: sessionId => post('handoff', { sessionId }),
  preview: request => post('desktop-preview', request),
  copy: request => post('desktop-copy', request),
  syncPreview: request => post('desktop-sync-preview', request),
  sync: request => post('desktop-sync', request),
  openClaude: () => post('open-claude', {}),
  refresh: () => post('archive-refresh', {})
};
