# One Session

A private, read-only browser for Claude Code CLI conversation exports. It does not resume sessions or connect to a Claude account. The importer reads local transcript files, normalizes their messages into a portable archive, and the browser UI lets you search and inspect conversations.

## Quick start

1. Run `npm install` once to install the local Markdown renderer, then run `python3 import_sessions.py` (or pass a transcript root with `--source`). By default it scans `~/.claude/projects` and writes normalized files to `data/`.
2. Open `index.html` in a browser. If the browser blocks local JSON loading, run `python3 -m http.server 8000` here and visit `http://localhost:8000`.

After importing new transcripts, refresh the page to load the updated archive. The browser caches versioned archive data locally and automatically uses the new version after a refresh.

To prepare a handoff for a desktop agent, start `python3 handoff_server.py` in a separate terminal in this folder and leave it running. At the end of a conversation, choose an agent, prepare the handoff, and copy the prompt into that agent. Each handoff contains a brief guide, bounded recent excerpts, and the archive's normalized transcript. Preparing one makes no AI requests. The archive cannot determine which account is signed in or open an existing Claude session automatically.

The importer preserves source JSONL files untouched. It extracts common user/assistant messages and tool-use/result blocks while tolerating unknown records. Claude's JSONL format is internal and may change; review the importer if a Claude Code update changes record shapes.

## Privacy

Treat transcripts as sensitive. Keep this folder local or in a private, access-controlled location. Do not publish `data/` or raw transcripts to a public repository. Tool output may include secrets. This first version does not redact content automatically.
