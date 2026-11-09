import json, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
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

    def test_empty_returns_none(self):
        self.assertIsNone(normalize(write([{"type": "summary", "summary": "x"}])))

if __name__ == "__main__":
    unittest.main()
