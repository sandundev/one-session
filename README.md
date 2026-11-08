# One Session

Browse your local Claude Code conversations, see which Claude Desktop account indexes list them, and prepare a small handoff for another desktop agent. One Session runs locally. It does not sign in to Claude, switch accounts, or modify Claude's data.

## Start in a browser

1. Install Python 3 and Node.js, then open a terminal in this folder.
2. Run `npm install` once.
3. Run `python3 import_sessions.py`. This reads Claude Code transcripts and Claude Desktop's local chat indexes. Repeat it when you want to refresh the archive.
4. Run `python3 -m http.server 8000 --bind 127.0.0.1` and open http://127.0.0.1:8000/.
5. To use the continuation buttons, open a second terminal in this folder and run `python3 handoff_server.py`.

On Windows, use `py` instead of `python3` if that is how Python is installed. The browser and helper must run on the same computer as the archive and the agent receiving the handoff. For a custom transcript folder, use `python3 import_sessions.py --source /path/to/projects`; use `--desktop-index /path/to/claude-code-sessions` to select a different Desktop index.

## Continue a conversation

Open a chat and use the controls fixed below the conversation. Type an optional next request to include it in a new handoff. The account and organization identifiers shown are abbreviated folder IDs for Desktop indexes that point to the conversation. They show where the chat is listed, not who originally created it; missing entries do not prove the chat is unavailable. If Claude already lists the original chat in your current account, continue there. Otherwise choose Claude Code, Codex, or another agent and prepare a handoff.

The handoff copies the normalized transcript to a private local folder and includes a small recent excerpt and instructions to search the transcript selectively. It does not call an AI or generate a summary. Review the prompt, then open the agent or copy the prompt into it. The receiving agent needs access to the local handoff folder. Attachments and some raw activity may be missing.

## Mac app preview

After completing steps 1–3 above, install Apple's command-line developer tools if needed (`xcode-select --install`), then run `./desktop/build-mac.sh` and open `desktop/One Session.app`. The app opens the same local website in a window and starts the local services if they are not already running. **Continue in browser** opens the same page in your browser. The preview refers to this folder on this Mac, requires Python 3, and is not a signed distributable app. Rebuild it if the project folder moves.

## Data and privacy

`data/`, `exports/`, and `handoffs/` can contain private conversation content and are excluded from Git. The Desktop account IDs in generated data are also local metadata. Import reads the indexes without altering them, and ignores unreadable entries. Local Claude formats are undocumented and can change. The archive does not import cloud-only Claude chats, saved account credentials, or usage information.

## Experimental: make an existing Claude chat visible to another account

In the browser or Mac app, open the chat and choose **Share with another Claude account**. One Session never offers an unnamed account. Sign in to each Claude Desktop account you want to use, then identify it by its email or a friendly name when prompted. If you switch accounts later, sign out and back in through Claude Desktop, then identify the newly active account. Only named accounts appear as share destinations, using your chosen labels. These labels are stored locally in the One Session application-support folder.

Selecting a named account and workspace previews the share. Quit Claude Desktop completely, reopen the chooser, and select the destination to apply it. The companion (`python3 handoff_server.py`) must be running. Claude's local last-known account ID is only a folder identifier; confirm that you have signed into the intended account before naming it. One Session cannot verify or display the account's email unless you enter it.

This copies a Desktop chat-list entry; both entries point to the same local transcript. It does not transfer a cloud chat or copy login credentials. Project grouping and automatic recovery are not copied. Quit Claude Desktop before applying a copy. This uses undocumented Claude files and may stop working after an update.

1. Run `python3 desktop_copy.py list` and find the chat's session UUID and the destination account and organization UUIDs. Confirm the destination in Claude; the IDs alone do not identify an email address.
2. Preview with `python3 desktop_copy.py copy --session SESSION_UUID --account TARGET_ACCOUNT_UUID --organization TARGET_ORG_UUID`.
3. Quit Claude Desktop completely, then repeat the command with `--apply`. The command backs up the source entry and creates a new target entry without replacing existing entries.
4. Reopen Claude on the destination account and look for the chat. To undo, quit Claude and remove the copied index file from the target folder identified in the printed result.

The backup and its manifest are in `desktop-backups/`, which is excluded from Git. The copy refuses known deleted or duplicate chats and does not copy interrupted-turn markers. Do not continue the same transcript in both accounts at once.
