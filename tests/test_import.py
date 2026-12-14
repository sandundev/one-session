import json, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import import_sessions
from import_sessions import normalize

def write(lines):
    f = Path(tempfile.mkdtemp()) / "abc.jsonl"
    f.write_text("\n".join(json.dumps(l) for l in lines), encoding="utf-8")
    return f

class Normalize(unittest.TestCase):
    def test_turn_folding_and_title(self):
        s = normalize(write([
            {"type": "custom-title", "customTitle": "  My title "},
            {"type": "custom-title", "customTitle": ""},
            {"type": "user", "uuid": "1", "origin": {"kind": "human"}, "timestamp": "2026-01-01T00:00:00Z",
             "message": {"content": "hi <system-reminder>x</system-reminder>"}},
            {"type": "assistant", "uuid": "2", "message": {"stop_reason": "tool_use", "content": [
                {"type": "tool_use", "name": "Bash", "input": {"description": "ls"}}]}},
            {"type": "user", "uuid": "3", "message": {"content": [{"type": "tool_result", "content": "out"}]}},
            {"type": "assistant", "uuid": "4", "message": {"stop_reason": "end_turn", "content": [{"type": "text", "text": "done"}]}},
        ]))
        self.assertEqual(s["title"], "My title")
        self.assertEqual([m["role"] for m in s["messages"]], ["user", "assistant"])
        self.assertEqual(s["messages"][0]["text"], "hi")
        self.assertEqual(s["messages"][1]["text"], "done")
        self.assertEqual(len(s["messages"][1]["work"]), 2)

    def test_a_chat_split_across_transcripts_becomes_one_card(self):
        base = Path(tempfile.mkdtemp()); projects = base / "projects/p"; projects.mkdir(parents=True)
        entry = base / "desktop/acc/org"; entry.mkdir(parents=True)
        def say(n, day):
            return {"type": "user", "uuid": f"m{n}", "origin": {"kind": "human"}, "timestamp": f"2026-01-0{day}T00:00:00Z", "message": {"content": f"say {n}"}}
        def transcript(name, records):
            (projects / f"{name}.jsonl").write_text("\n".join(json.dumps({**r, "sessionId": name}) for r in records))
        transcript("old", [say(1, 1), say(2, 2)])
        transcript("new", [say(2, 2), say(3, 3)])   # Claude copies some records into the next file
        (entry / "local_x.json").write_text(json.dumps({"cliSessionId": "new", "priorCliSessionIds": ["old"]}))
        import_sessions.main(["--source", str(base / "projects"), "--output", str(base / "out"), "--desktop-index", str(base / "desktop")])
        (card,) = json.loads((base / "out/index.json").read_text())
        session = json.loads((base / "out/sessions" / (card["id"] + ".json")).read_text())
        self.assertEqual([m["text"] for m in session["messages"]], ["say 1", "say 2", "say 3"])
        self.assertEqual((card["sourceSessionId"], card["messageCount"], len(card["formerIds"]), len(session["sourcePaths"])), ("new", 3, 1, 2))
        self.assertEqual(card["desktopAccounts"][0]["account"], "acc")
        # A fork that lists a live chat's transcript as its history must not swallow that chat.
        (entry / "local_y.json").write_text(json.dumps({"cliSessionId": "fork", "priorCliSessionIds": ["new"]}))
        transcript("fork", [say(4, 4)])
        import_sessions.main(["--source", str(base / "projects"), "--output", str(base / "out"), "--desktop-index", str(base / "desktop")])
        cards = json.loads((base / "out/index.json").read_text())
        self.assertEqual(sorted(c["sourceSessionId"] for c in cards), ["fork", "new"])

    def test_empty_returns_none(self):
        self.assertIsNone(normalize(write([{"type": "summary", "summary": "x"}])))

if __name__ == "__main__":
    unittest.main()
