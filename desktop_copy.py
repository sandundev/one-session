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


def current_account_id():
    if sys.platform == 'darwin':
        config = Path.home() / 'Library/Application Support/Claude/config.json'
    elif os.name == 'nt' and os.environ.get('APPDATA'):
        config = Path(os.environ['APPDATA']) / 'Claude/config.json'
    else:
        config = Path.home() / '.config/Claude/config.json'
    try:
        account = json.loads(config.read_text(encoding='utf-8')).get('lastKnownAccountUuid')
    except (OSError, ValueError, AttributeError):
        return None
    return account if isinstance(account, str) and UUID.fullmatch(account) else None


def account_labels_path():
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
        return subprocess.run(['pgrep', '-x', 'Claude'], stdout=subprocess.DEVNULL).returncode == 0
    if os.name == 'nt':
        result = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq Claude.exe', '/NH'], capture_output=True, text=True, check=True)
        return 'claude.exe' in result.stdout.lower()
    raise RuntimeError('Automatic Claude shutdown detection is supported only on macOS and Windows')


class AlreadyListed(ValueError):
    def __init__(self, organizations):
        super().__init__('This chat is already listed in the selected Claude account.')
        self.organizations = organizations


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
    existing_orgs = sorted({p.parent.name for p, d in all_entries if p.parent.parent.name == account and d['cliSessionId'] == session})
    if existing_orgs:
        raise AlreadyListed(existing_orgs)
    sources = [(p, d) for p, d in all_entries if d['cliSessionId'] == session]
    if not sources:
        raise ValueError('No source chat index found for that session')
    source, data = max(sources, key=lambda item: item[0].stat().st_mtime)
    alias = source.stem.removeprefix('local_')
    deleted = {p.name.removeprefix('deleted_') for p in root.glob('*/*/deleted_*') if p.is_file()}
    if any(p.stem.removeprefix('local_') in deleted for p, d in all_entries if d['cliSessionId'] == session):
        raise ValueError('A deletion marker exists for this conversation; refusing to restore it')
    dest = target / source.name
    if dest.exists() or (target / ('deleted_' + alias)).exists():
        raise ValueError('The target already has this local ID or a deletion marker')
    result = {'title': data.get('title') or '(untitled)', 'session': session, 'sourceAccount': source.parent.parent.name, 'sourceOrganization': source.parent.name, 'targetAccount': account, 'targetOrganization': org, 'indexFile': source.name, 'applied': False}
    if not apply:
        return result
    backup = Path(os.environ.get('ONESESSION_DATA_DIR', Path(__file__).resolve().parent)) / 'desktop-backups' / (datetime.now().strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:8])
    backup.mkdir(parents=True, mode=0o700)
    shutil.copyfile(source, backup / source.name)
    (backup / 'manifest.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    # Exclusive creation avoids replacing an index Claude or another process created.
    copied = dict(data)
    for key in ('interruptedByQuitAt', 'interruptedUnseenResume', 'interruptedAwaitingPerson'):
        copied.pop(key, None)
    fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            json.dump(copied, out, ensure_ascii=False)
    except OSError:
        dest.unlink(missing_ok=True)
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
