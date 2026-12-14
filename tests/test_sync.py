import json, os, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import desktop_copy  # noqa: E402

SESSION = '11111111-1111-1111-1111-111111111111'
NEW_ACC, OLD_ACC = '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333'
ORG_A, ORG_B = '44444444-4444-4444-4444-444444444444', '55555555-5555-5555-5555-555555555555'


class Sync(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        os.environ['ONESESSION_DATA_DIR'] = tempfile.mkdtemp()
        for account, org, turns, at, extra in ((NEW_ACC, ORG_A, 22, 2000, {'permissionMode': 'auto'}),
                                               (OLD_ACC, ORG_B, 14, 1000, {'permissionMode': 'ask', 'postTurnSummary': {'old': True}})):
            folder = self.root / account / org
            folder.mkdir(parents=True)
            entry = {'cliSessionId': SESSION, 'title': f'Chat after {turns} turns', 'completedTurns': turns, 'lastActivityAt': at,
                     'lastAssistantUuid': f'reply-{turns}', **extra}
            (folder / 'local_abc.json').write_text(json.dumps(entry))
        self.old_file = self.root / OLD_ACC / ORG_B / 'local_abc.json'

    def test_preview_then_apply_updates_only_progress(self):
        preview = desktop_copy.sync_chat(self.root, SESSION, OLD_ACC)
        self.assertEqual((preview['behind'], preview['fromAccount'], preview['applied']), (True, NEW_ACC, False))
        self.assertEqual(json.loads(self.old_file.read_text())['completedTurns'], 14)  # preview changes nothing

        result = desktop_copy.sync_chat(self.root, SESSION, OLD_ACC, apply=True)
        updated = json.loads(self.old_file.read_text())
        self.assertTrue(result['applied'])
        self.assertEqual((updated['completedTurns'], updated['lastAssistantUuid'], updated['title']), (22, 'reply-22', 'Chat after 22 turns'))
        self.assertEqual(updated['permissionMode'], 'ask')          # settings stay as they were
        self.assertNotIn('postTurnSummary', updated)                 # the newer entry has none, so the stale one goes
        self.assertTrue(any(Path(result['backup']).glob('*local_abc.json')))

        again = desktop_copy.sync_chat(self.root, SESSION, OLD_ACC, apply=True)
        self.assertEqual((again['behind'], again['applied']), (False, False))  # nothing left to do

    def test_position_in_the_transcript_beats_last_activity(self):
        # The account used most recently (NEW_ACC) actually stopped earlier in the conversation than OLD_ACC.
        transcript = Path(tempfile.mkdtemp()) / 'chat.jsonl'
        lines = []
        for n in range(1, 31):
            lines.append({'type': 'user', 'uuid': f'u{n}', 'origin': {'kind': 'human'}})
            lines.append({'type': 'assistant', 'uuid': f'reply-{n}'})
        transcript.write_text('\n'.join(json.dumps(l) for l in lines))
        for account, org, reply in ((NEW_ACC, ORG_A, 'reply-12'), (OLD_ACC, ORG_B, 'reply-30')):
            path = self.root / account / org / 'local_abc.json'
            entry = json.loads(path.read_text()); entry['lastAssistantUuid'] = reply; path.write_text(json.dumps(entry))
        progress = desktop_copy.chat_progress(self.root, SESSION, transcript)
        self.assertEqual((progress['totalMessages'], progress['accounts'][NEW_ACC]['messages'], progress['accounts'][OLD_ACC]['messages']), (30, 12, 30))
        result = desktop_copy.sync_chat(self.root, SESSION, NEW_ACC, transcript=transcript)
        self.assertEqual((result['behind'], result['fromAccount'], result['fromMessages'], result['toMessages']), (True, OLD_ACC, 30, 12))
        self.assertFalse(desktop_copy.sync_chat(self.root, SESSION, OLD_ACC, transcript=transcript)['behind'])

    def test_a_chat_that_moved_to_a_new_transcript_is_updated_not_added(self):
        moved = '66666666-6666-6666-6666-666666666666'
        path = self.root / NEW_ACC / ORG_A / 'local_abc.json'
        entry = json.loads(path.read_text()); entry.update(cliSessionId=moved, priorCliSessionIds=[SESSION]); path.write_text(json.dumps(entry))
        for session in (moved, SESSION):
            progress = desktop_copy.chat_progress(self.root, session, None)
            self.assertEqual((progress['leader'], progress['accounts'][OLD_ACC]['behind']), (NEW_ACC, True))
            with self.assertRaises(desktop_copy.AlreadyListed):
                desktop_copy.copy_chat(self.root, session, OLD_ACC, ORG_B)
        self.assertFalse(desktop_copy.sync_chat(self.root, moved, NEW_ACC)['behind'])
        self.assertTrue(desktop_copy.sync_chat(self.root, moved, OLD_ACC, apply=True)['applied'])
        updated = json.loads(self.old_file.read_text())
        self.assertEqual((updated['cliSessionId'], updated['priorCliSessionIds'], updated['permissionMode']), (moved, [SESSION], 'ask'))

    def test_newest_account_is_never_overwritten(self):
        before = (self.root / NEW_ACC / ORG_A / 'local_abc.json').read_text()
        result = desktop_copy.sync_chat(self.root, SESSION, NEW_ACC, apply=True)
        self.assertFalse(result['behind'])
        self.assertEqual((self.root / NEW_ACC / ORG_A / 'local_abc.json').read_text(), before)

    def test_restore_deleted_target_and_keep_other_accounts_live(self):
        marker = self.old_file.with_name('deleted_abc')
        marker.write_text('deleted')
        self.assertIn(NEW_ACC, desktop_copy.chat_progress(self.root, SESSION, None)['accounts'])
        preview = desktop_copy.copy_chat(self.root, SESSION, OLD_ACC, ORG_B)
        self.assertTrue(preview['restoring'])
        self.assertTrue(marker.exists())
        result = desktop_copy.copy_chat(self.root, SESSION, OLD_ACC, ORG_B, apply=True)
        self.assertFalse(marker.exists())
        self.assertEqual(json.loads(self.old_file.read_text())['completedTurns'], 22)
        self.assertEqual((Path(result['backup']) / 'deleted_abc').read_text(), 'deleted')
        self.assertEqual(json.loads((Path(result['backup']) / 'target-local_abc.json').read_text())['completedTurns'], 14)

    def test_copy_when_marker_exists_in_another_account(self):
        (self.root / OLD_ACC / ORG_B / 'deleted_abc').write_text('deleted')
        dest = self.root / '66666666-6666-6666-6666-666666666666' / ORG_B
        dest.mkdir(parents=True)
        result = desktop_copy.copy_chat(self.root, SESSION, dest.parent.name, ORG_B, apply=True)
        self.assertTrue(result['applied'])
        self.assertEqual(json.loads((dest / 'local_abc.json').read_text())['completedTurns'], 22)

    def test_restore_marker_without_remaining_target_index(self):
        self.old_file.unlink()
        marker = self.old_file.with_name('deleted_abc')
        marker.write_text('deleted')
        desktop_copy.copy_chat(self.root, SESSION, OLD_ACC, ORG_B, apply=True)
        self.assertTrue(self.old_file.exists())
        self.assertFalse(marker.exists())



class Workspaces(unittest.TestCase):
    def test_home_workspace_and_leftovers(self):
        root = Path(tempfile.mkdtemp())
        # Each account has its own workspace plus a stray folder for the other account's workspace.
        for account, org, chats in ((NEW_ACC, ORG_A, 8), (NEW_ACC, ORG_B, 1), (OLD_ACC, ORG_B, 56), (OLD_ACC, ORG_A, 0)):
            folder = root / account / org
            folder.mkdir(parents=True)
            for n in range(chats):
                (folder / f'local_{n}.json').write_text('{}')
        self.assertEqual(desktop_copy.home_organizations(root, config={}), {NEW_ACC: ORG_A, OLD_ACC: ORG_B})
        # What Claude Desktop reports for the signed-in account wins over chat counts.
        reported = {'sshTransportFlagLastAnswer': {'accountUuid': NEW_ACC, 'orgUuid': ORG_B}}
        self.assertEqual(desktop_copy.home_organizations(root, config=reported)[NEW_ACC], ORG_B)


if __name__ == '__main__':
    unittest.main()
