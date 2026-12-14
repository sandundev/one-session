#!/usr/bin/env python3
"""Preview or copy one Claude Desktop chat index to another local account."""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import uuid
from datetime import datetime
from pathlib import Path

UUID = re.compile(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')


def desktop_root():
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Application Support/Claude/claude-code-sessions'
    if os.name == 'nt' and os.environ.get('APPDATA'):
        return Path(os.environ['APPDATA']) / 'Claude/claude-code-sessions'
    return Path.home() / '.config/Claude/claude-code-sessions'


def open_desktop():
    if sys.platform == 'darwin':
        result = subprocess.run(['/usr/bin/open', '-b', 'com.anthropic.claudefordesktop'], capture_output=True, timeout=15)
        if result.returncode == 0:
            return
    elif os.name == 'nt':
        command = "$app = Get-StartApps | Where-Object { $_.Name -eq 'Claude' } | Select-Object -First 1; if ($app) { Start-Process explorer.exe -ArgumentList ('shell:AppsFolder\\' + $app.AppID); exit 0 }; exit 1"
        result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', command], capture_output=True, timeout=15)
        if result.returncode == 0:
            return
        local = os.environ.get('LOCALAPPDATA')
        if local:
            for relative in ('Programs/Claude/Claude.exe', 'AnthropicClaude/Claude.exe'):
                executable = Path(local) / relative
                if executable.is_file():
                    os.startfile(str(executable))
                    return
    else:
        raise RuntimeError('Opening Claude Desktop is supported on macOS and Windows.')
    raise RuntimeError('Could not open Claude Desktop. Check that it is installed and try opening it from your applications.')


def _claude_config():
    if sys.platform == 'darwin':
        config = Path.home() / 'Library/Application Support/Claude/config.json'
    elif os.name == 'nt' and os.environ.get('APPDATA'):
        config = Path(os.environ['APPDATA']) / 'Claude/config.json'
    else:
        config = Path.home() / '.config/Claude/config.json'
    try:
        data = json.loads(config.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def current_account_id():
    account = _claude_config().get('lastKnownAccountUuid')
    return account if isinstance(account, str) and UUID.fullmatch(account) else None


def home_organizations(root, config=None):
    """The workspace (Claude organization) each account really uses.
    Claude Desktop keeps chats per account *and* organization. Switching accounts can leave a folder for the other
    account's organization behind; Claude Desktop never shows chats from it. The real one is the organization Claude
    Desktop last reported for the signed-in account, otherwise the folder holding most of that account's chats."""
    config = _claude_config() if config is None else config
    counts = {}
    for account in (root.iterdir() if root.is_dir() else []):
        if account.is_dir() and UUID.fullmatch(account.name):
            counts[account.name] = {org.name: (len(list(org.glob('local_*.json'))), org.stat().st_mtime)
                                    for org in account.iterdir() if org.is_dir() and UUID.fullmatch(org.name)}
    homes = {}
    seen = config.get('sshTransportFlagLastAnswer')
    if isinstance(seen, dict) and seen.get('accountUuid') in counts and seen.get('orgUuid') in counts[seen['accountUuid']]:
        homes[seen['accountUuid']] = seen['orgUuid']
    for account, orgs in counts.items():
        if account not in homes and orgs:
            homes[account] = max(orgs, key=lambda org: orgs[org])
    return homes


def account_labels_path():
    # A test copy can keep its own account and workspace names (see README) without touching the real ones.
    if os.environ.get('ONESESSION_LABELS_DIR'):
        return Path(os.environ['ONESESSION_LABELS_DIR']) / 'claude-account-labels.json'
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Application Support/One Session/claude-account-labels.json'
    if os.name == 'nt' and os.environ.get('APPDATA'):
        return Path(os.environ['APPDATA']) / 'One Session/claude-account-labels.json'
    return Path.home() / '.config/one-session/claude-account-labels.json'


def account_labels():
    path = account_labels_path()
    try:
        if path.is_symlink():
            return {}
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {account: label for account, label in data.items()
            if isinstance(account, str) and UUID.fullmatch(account)
            and isinstance(label, str) and label.strip()}


def label_current_account(label):
    if not desktop_running():
        raise RuntimeError('Open Claude Desktop and sign in to the account before identifying it')
    account = current_account_id()
    if not account:
        raise ValueError('Claude Desktop does not expose a valid last-known account ID')
    label = label.strip() if isinstance(label, str) else ''
    if not label or len(label) > 80:
        raise ValueError('Enter a friendly name or email address (1–80 characters)')
    path = account_labels_path()
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if path.is_symlink():
        raise ValueError('Account label file cannot be a symbolic link')
    labels = account_labels()
    if any(key != account and value.casefold() == label.casefold() for key, value in labels.items()):
        raise ValueError('That name is already assigned to another account; use a distinct name')
    labels[account] = label
    temp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            json.dump(labels, out, ensure_ascii=False, indent=2)
        temp.replace(path)
    except OSError:
        temp.unlink(missing_ok=True)
        raise
    return label


def indexes(root):
    for path in root.glob('*/*/local_*.json'):
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(data, dict) and isinstance(data.get('cliSessionId'), str):
                yield path, data
        except (OSError, ValueError):
            continue


def desktop_running():
    if sys.platform == 'darwin':
        # pgrep skips the main Claude.app process on recent macOS, so read the process list from ps instead.
        names = subprocess.run(['ps', '-axo', 'ucomm='], capture_output=True, text=True).stdout.splitlines()
        return any(name.strip() == 'Claude' for name in names)
    if os.name == 'nt':
        result = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq Claude.exe', '/NH'], capture_output=True, text=True, check=True)
        return 'claude.exe' in result.stdout.lower()
    return False  # Claude Desktop isn't available on this platform


class AlreadyListed(ValueError):
    def __init__(self, organizations):
        super().__init__('This chat is already listed in the selected Claude account.')
        self.organizations = organizations


def recency(item):
    """Sort key for (path, entry): the entry's last activity, then the file's change time."""
    activity = item[1].get('lastActivityAt')
    return (activity if isinstance(activity, (int, float)) and not isinstance(activity, bool) else 0, item[0].stat().st_mtime)


# Every account's entry for a chat points at the same transcript, but each keeps its own record of how far the chat got
# (turn count, last reply, title, wrap-up). Syncing copies just these from the most recent entry; settings and
# permissions in the older entry stay as they are.
PROGRESS_FIELDS = ('completedTurns', 'lastActivityAt', 'lastAssistantUuid', 'lastAssistantCliSessionId', 'lastTurnEdgeAt',
                   'latestUserFrameAt', 'postTurnSummary', 'postTurnSummaryFor', 'turnWrapUp', 'title', 'titleSource', 'titleTurn')


def transcript_positions(transcript):
    """Map each record in a Claude Code transcript to (line, how many of your messages came up to it)."""
    order, mine = {}, 0
    try:
        with open(transcript, encoding='utf-8', errors='replace') as source:
            for line_number, line in enumerate(source):
                try:
                    record = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(record, dict):
                    continue
                if record.get('type') == 'user' and isinstance(record.get('origin'), dict) and record['origin'].get('kind') == 'human':
                    mine += 1
                if isinstance(record.get('uuid'), str):
                    order[record['uuid']] = (line_number, mine)
    except (OSError, TypeError):
        return {}, 0
    return order, mine


def lineage(data):
    """Every transcript ID a chat has had. Claude moves a chat to a new one now and then and lists the old ones."""
    prior = data.get('priorCliSessionIds')
    return {data['cliSessionId'], *(x for x in (prior if isinstance(prior, list) else []) if isinstance(x, str))}


def live_indexes(root):
    return [(p, d) for p, d in indexes(root) if not (p.parent / ('deleted_' + p.stem.removeprefix('local_'))).exists()]


def _live_entries(root, session):
    """Every account's entry for one chat, including entries still on an earlier (or later) transcript ID."""
    live = live_indexes(root)
    # A fork also remembers its parent's IDs, so those only count when no entry is on this ID now.
    seeds = [(p, d) for p, d in live if d['cliSessionId'] == session] or [(p, d) for p, d in live if session in lineage(d)]
    known = {(p.name, x) for p, d in seeds for x in lineage(d)}
    return [(p, d) for p, d in live if any((p.name, x) in known for x in lineage(d))]


def _place(order, item):
    """How far an entry got: transcript moves, then the line of its last reply (-1 if unknown), then last activity."""
    position = order.get(item[1].get('lastAssistantUuid'))
    return (len(lineage(item[1])), position[0] if position else -1) + recency(item)


def _is_behind(order, item, lead):
    if item[1]['cliSessionId'] != lead[1]['cliSessionId']:
        return item[1]['cliSessionId'] in lineage(lead[1])  # otherwise the two went separate ways: leave both
    mine, theirs = _place(order, item), _place(order, lead)
    return item[0] != lead[0] and (mine[1] < theirs[1] if theirs[1] >= 0 else mine[2] < theirs[2])


def chat_progress(root, session, transcript):
    """Which account's entry for a chat got furthest, and for each account whether it is behind that one."""
    order, total = transcript_positions(transcript) if transcript else ({}, 0)
    entries = _live_entries(root, session)
    if not entries:
        return {'accounts': {}, 'leader': None, 'totalMessages': total}
    lead = max(entries, key=lambda item: _place(order, item))
    best = {}
    for item in entries:
        account = item[0].parent.parent.name
        if account not in best or _place(order, item) > _place(order, best[account]):
            best[account] = item
    accounts = {}
    for account, item in best.items():
        same = item[1]['cliSessionId'] == lead[1]['cliSessionId']  # message counts only compare within one transcript
        position = order.get(item[1].get('lastAssistantUuid')) if same else None
        accounts[account] = {'messages': position[1] if position else None, 'activity': item[1].get('lastActivityAt'),
                             'behind': _is_behind(order, item, lead),
                             'diverged': item[1]['cliSessionId'] not in lineage(lead[1])}
    return {'accounts': accounts, 'leader': lead[0].parent.parent.name, 'totalMessages': total}


def sync_chat(root, session, account, apply=False, transcript=None):
    """Bring `account`'s entry for a chat up to date with the entry that got furthest in the conversation.
    "Furthest" is read from the transcript (where each entry's last reply sits); without it, the latest activity decides."""
    if not all(UUID.fullmatch(x) for x in (session, account)):
        raise ValueError('Session and account must be UUIDs')
    entries = _live_entries(root, session)
    if not entries:
        raise ValueError('No source chat index found for that session')
    order, total = transcript_positions(transcript) if transcript else ({}, 0)
    newest_path, newest = max(entries, key=lambda item: _place(order, item))
    mine = [(p, d) for p, d in entries if p.parent.parent.name == account]
    if not mine:
        raise ValueError('That account doesn’t have this chat yet')
    is_behind = lambda item: _is_behind(order, item, (newest_path, newest))
    behind = [item for item in mine if is_behind(item)]
    latest_mine = max(mine, key=lambda item: _place(order, item))
    same = latest_mine[1]['cliSessionId'] == newest['cliSessionId']
    at = lambda item: (order.get(item[1].get('lastAssistantUuid')) or (None, None))[1] if same else None
    result = {'title': newest.get('title') or '(untitled)', 'session': session,
              'fromAccount': newest_path.parent.parent.name, 'toAccount': account,
              'fromMessages': at((newest_path, newest)), 'toMessages': at(latest_mine), 'totalMessages': total or None,
              'fromActivity': newest.get('lastActivityAt'), 'toActivity': latest_mine[1].get('lastActivityAt'),
              'behind': is_behind(latest_mine), 'applied': False}
    if not apply or not behind:
        return result
    backup = Path(os.environ.get('ONESESSION_DATA_DIR', Path(__file__).resolve().parent)) / 'desktop-backups' / (datetime.now().strftime('%Y%m%d-%H%M%S') + '-sync-' + uuid.uuid4().hex[:8])
    backup.mkdir(parents=True, mode=0o700)
    (backup / 'manifest.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    for path, data in behind:
        shutil.copyfile(path, backup / (path.parent.name + '-' + path.name))
        updated = dict(data)
        moved = ('cliSessionId', 'priorCliSessionIds') if data['cliSessionId'] != newest['cliSessionId'] else ()
        for field in PROGRESS_FIELDS + moved:
            if field in newest:
                updated[field] = newest[field]
            else:
                updated.pop(field, None)
        temp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
        fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as out:
                json.dump(updated, out, ensure_ascii=False)
            temp.replace(path)  # atomic: Claude never sees a half-written file
        except OSError:
            temp.unlink(missing_ok=True)
            raise
    result['applied'] = True
    result['backup'] = str(backup)
    return result


def copy_chat(root, session, account, org, apply=False):
    if not all(UUID.fullmatch(x) for x in (session, account, org)):
        raise ValueError('Session, account and organization must be UUIDs')
    target = root / account / org
    if not target.is_dir() or (root / account).is_symlink() or target.is_symlink():
        raise ValueError('Target account and organization folder does not exist or is a link')
    for path in (root / account).glob("*/local_*.json"):
        try:
            existing = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(existing, dict):
                raise ValueError("not an object")
        except (OSError, ValueError):
            raise ValueError("A target index could not be read; refusing to copy")
    all_entries = list(indexes(root))
    live = _live_entries(root, session)
    existing_orgs = sorted({p.parent.name for p, d in live if p.parent.parent.name == account})
    if existing_orgs:
        raise AlreadyListed(existing_orgs)
    sources = live or [(p, d) for p, d in all_entries if d['cliSessionId'] == session]
    if not sources:
        raise ValueError('No source chat index found for that session')
    # Copy from the entry that got furthest, so the new one carries the latest transcript, title and progress.
    source, data = max(sources, key=lambda item: (len(lineage(item[1])),) + recency(item))
    old = [(p, d) for p, d in all_entries if p.parent == target
           and (d['cliSessionId'] == session or (p.name == source.name and lineage(d) & lineage(data)))]
    dest = max(old, key=recency)[0] if old else target / source.name
    marker = target / ('deleted_' + dest.stem.removeprefix('local_'))
    if dest.is_symlink() or marker.is_symlink() or (dest.exists() and not old):
        raise ValueError('That account already has a different chat saved under this chat’s ID, so nothing was copied')
    result = {'title': data.get('title') or '(untitled)', 'session': session, 'sourceAccount': source.parent.parent.name, 'sourceOrganization': source.parent.name, 'targetAccount': account, 'targetOrganization': org, 'indexFile': dest.name, 'restoring': marker.exists(), 'applied': False}
    if not apply:
        return result
    backup = Path(os.environ.get('ONESESSION_DATA_DIR', Path(__file__).resolve().parent)) / 'desktop-backups' / (datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:8])
    backup.mkdir(parents=True, mode=0o700)
    shutil.copyfile(source, backup / source.name)
    if dest.exists() and dest != source:
        shutil.copyfile(dest, backup / ('target-' + dest.name))
    if marker.exists():
        shutil.copyfile(marker, backup / marker.name)
    (backup / 'manifest.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    # Create or replace the deleted index before removing its marker.
    copied = dict(data)
    for key in ('interruptedByQuitAt', 'interruptedUnseenResume', 'interruptedAwaitingPerson'):
        copied.pop(key, None)
    temp = dest.with_name(dest.name + '.' + uuid.uuid4().hex + '.tmp')
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            json.dump(copied, out, ensure_ascii=False)
        if old:
            temp.replace(dest)
        else:
            os.link(temp, dest)  # Do not overwrite an index created concurrently.
            temp.unlink()
        marker.unlink(missing_ok=True)
    except (OSError, ValueError):
        temp.unlink(missing_ok=True)
        raise
    result['applied'] = True
    result['backup'] = str(backup)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--index-root', type=Path, default=desktop_root())
    sub = parser.add_subparsers(dest='action', required=True)
    sub.add_parser('list', help='List account folders and chat titles')
    copy = sub.add_parser('copy', help='Preview one copy; add --apply to perform it')
    copy.add_argument('--session', required=True, help='Claude Code session UUID')
    copy.add_argument('--account', required=True, help='Target Desktop account UUID')
    copy.add_argument('--organization', required=True, help='Target Desktop organization UUID')
    copy.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        if args.action == 'list':
            for account in sorted(p for p in args.index_root.glob('*') if p.is_dir() and UUID.fullmatch(p.name)):
                for org in sorted(p for p in account.iterdir() if p.is_dir() and UUID.fullmatch(p.name)):
                    print(f'Account {account.name}  organization {org.name}')
                    for path, data in indexes(args.index_root):
                        if path.parent == org:
                            print(f"  {data['cliSessionId']}  {data.get('title') or '(untitled)'}")
        else:
            print(json.dumps(copy_chat(args.index_root, args.session, args.account, args.organization, args.apply), indent=2))
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        raise SystemExit(str(error))


if __name__ == '__main__':
    main()
