# One Session

**Your conversations, all in one place.** One Session is a free local browser for your Claude Code history. Find an old conversation, pick up the thread, and prepare a handoff when you want another coding agent to continue.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95%20Support%20the%20project-FFDD66?style=for-the-badge)](https://buymeacoffee.com/sandun)

Already use more than one Claude account? One Session helps you find your local Claude Code conversations and explore sharing a chat between accounts. Use the subscriptions that suit you; the tool is free and works with your existing accounts.

## Get started

You need Node.js, npm, and Python 3.9 or newer. Clone this repository, then:

```sh
git clone https://github.com/sandundev/one-session.git
cd one-session
npm install
npm start
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). One Session imports your local Claude Code sessions on startup. Press Ctrl+C to stop it.

Choose a different port or history folder:

```sh
npm start -- --port 8080
npm start -- --source /path/to/.claude/projects
npm start -- --port 8080 --source /path/to/.claude/projects
```

The default history folder is `~/.claude/projects`. On Windows, if `python3` is not available, run `py serve.py --port 8000` after `npm install`. You can refresh the archive by restarting the server or running `npm run import` (add `-- --source /path/to/projects` for a custom folder).

The server listens on `127.0.0.1` and serves your archive on your own computer. The coffee badge opens an external page only when clicked.

The header shows Claude Desktop’s last-known account label. Click it to name the account currently open in Claude Desktop; labels are stored locally in `~/Library/Application Support/One Session/claude-account-labels.json` on macOS. The label refreshes automatically when Claude updates its last-known account. Verify the signed-in account in Claude Desktop, especially after signing out.

## Continue a conversation

Open a chat and use the controls fixed below the conversation. Type an optional next request to include it in a new handoff. The account and organization identifiers shown are abbreviated folder IDs for Desktop indexes that point to the conversation. They show where the chat is listed, not who originally created it; missing entries do not prove the chat is unavailable. If Claude already lists the original chat in your current account, continue there. Otherwise choose Claude Code, Codex, or another agent and prepare a handoff.

The handoff copies the normalized transcript to a private local folder and includes a small recent excerpt and instructions to search the transcript selectively. It does not call an AI or generate a summary. Review the prompt, then open the agent or copy the prompt into it. The receiving agent needs access to the local handoff folder. Attachments and some raw activity may be missing.

## Mac app preview

After installing dependencies, install Apple's command-line developer tools if needed (`xcode-select --install`), then run `./desktop/build-mac.sh` and open `desktop/One Session.app`. The app opens the same local website in a window and starts the local services if they are not already running. **Continue in browser** opens the same page in your browser. The preview refers to this folder on this Mac, requires Python 3, and is not a signed distributable app. Rebuild it if the project folder moves.

## Data and privacy

`data/`, `exports/`, and `handoffs/` can contain private conversation content and are excluded from Git. The Desktop account IDs in generated data are also local metadata. Import reads the indexes without altering them, and ignores unreadable entries. Local Claude formats are undocumented and can change. The archive does not import cloud-only Claude chats, saved account credentials, or usage information.

## Experimental: make an existing Claude chat visible to another account

In the browser or Mac app, open the chat and choose **Share with another Claude account**. One Session never offers an unnamed account. Sign in to each Claude Desktop account you want to use, then identify it by its email or a friendly name when prompted. If you switch accounts later, sign out and back in through Claude Desktop, then identify the newly active account. Only named accounts appear as share destinations, using your chosen labels. These labels are stored locally in the One Session application-support folder.

Selecting a named account and workspace previews the share. Quit Claude Desktop completely, reopen the chooser, and select the destination to apply it. The local One Session server must be running. Claude's local last-known account ID is only a folder identifier; confirm that you have signed into the intended account before naming it. One Session cannot verify or display the account's email unless you enter it.

This copies a Desktop chat-list entry; both entries point to the same local transcript. It does not transfer a cloud chat or copy login credentials. Project grouping and automatic recovery are not copied. Quit Claude Desktop before applying a copy. This uses undocumented Claude files and may stop working after an update.

1. Run `python3 desktop_copy.py list` and find the chat's session UUID and the destination account and organization UUIDs. Confirm the destination in Claude; the IDs alone do not identify an email address.
2. Preview with `python3 desktop_copy.py copy --session SESSION_UUID --account TARGET_ACCOUNT_UUID --organization TARGET_ORG_UUID`.
3. Quit Claude Desktop completely, then repeat the command with `--apply`. The command backs up the source entry and creates a new target entry without replacing existing entries.
4. Reopen Claude on the destination account and look for the chat. To undo, quit Claude and remove the copied index file from the target folder identified in the printed result.

The backup and its manifest are in `desktop-backups/`, which is excluded from Git. The copy refuses known deleted or duplicate chats and does not copy interrupted-turn markers. Do not continue the same transcript in both accounts at once.
