import json, re, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import handoff_server  # noqa: E402


def message(role, text, stamp, work=()):
    return {'id': stamp, 'role': role, 'timestamp': stamp, 'text': text, 'work': list(work)}


class Handoff(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        handoff_server.ROOT = self.root
        sessions = self.root / 'data' / 'sessions'
        sessions.mkdir(parents=True)
        messages = [
            message('assistant', 'Picking up from the earlier session.', '2026-11-01T09:59:00Z'),
            message('user', 'Build the login page.\nUse the existing styles.', '2026-11-01T10:00:00Z'),
            message('assistant', 'Done: the login page is in place.', '2026-11-01T10:05:00Z',
                    [{'kind': 'assistant_update', 'content': 'Reading the styles first.'},
                     {'kind': 'tool_use', 'name': 'Read', 'description': 'Read styles.css', 'content': '{}'},
                     {'kind': 'tool_result', 'name': 'Tool result', 'failed': False, 'content': 'ok'}]),
            message('user', 'Now add a password reset link.', '2026-11-02T09:00:00Z'),
            message('assistant', 'Added the reset link.\n\nIt opens the reset form.', '2026-11-02T09:02:00Z'),
            message('user', 'Ship it.', '2026-11-03T08:00:00Z'),
        ]
        session = {'id': 'abc-1', 'sourceSessionId': 'abc', 'title': 'Login page', 'projectPath': '/work/app', 'messages': messages,
                   'startedAt': '2026-11-01T10:00:00Z', 'updatedAt': '2026-11-03T08:00:00Z', 'desktopAccounts': []}
        child = {'id': 'kid-1', 'title': 'Check styles', 'messages': [message('user', 'Check the CSS', '2026-11-01T10:01:00Z')]}
        (sessions / 'abc-1.json').write_text(json.dumps(session))
        (sessions / 'kid-1.json').write_text(json.dumps(child))
        (self.root / 'data' / 'index.json').write_text(json.dumps([{'id': 'abc-1', 'children': [{'id': 'kid-1', 'title': 'Check styles'}]}]))

    def test_handoff_has_full_navigable_history(self):
        folder = Path(handoff_server.create_handoff('abc-1'))
        for name in ('README.md', 'conversation.md', 'recent.md', 'transcript.json', 'side-tasks/kid-1.md'):
            self.assertTrue((folder / name).is_file(), name)
        lines = (folder / 'conversation.md').read_text().split('\n')
        entries = [l for l in lines if l.startswith('- Turn ')]
        self.assertEqual(len(entries), 4)
        for entry in entries:  # every contents entry points at the line where that turn starts
            number, line = re.search(r'Turn (\d+) · .* · line (\d+) ·', entry).groups()
            self.assertTrue(lines[int(line) - 1].startswith(f'## Turn {number} — '), entry)
        text = '\n'.join(lines)
        for expected in ('Use the existing styles.', 'Reading the styles first.', 'Tools used: Read', 'It opens the reset form.', 'Ship it.'):
            self.assertIn(expected, text)
        readme = (folder / 'README.md').read_text()
        for expected in ('/work/app', 'conversation.md', 'recent.md', 'transcript.json', 'side-tasks/kid-1.md', '4 turns, 6 messages'):
            self.assertIn(expected, readme)
        self.assertIn('Ship it.', (folder / 'recent.md').read_text())


if __name__ == '__main__':
    unittest.main()
