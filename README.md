# One Session

**All your Claude Code chats in one place — and carry any of them on, in any account.**

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95%20Support%20the%20project-FFDD66?style=for-the-badge)](https://buymeacoffee.com/sandun)

## What it does

- Shows every Claude Code conversation on your computer as a card, grouped by project in the sidebar.
- Searches every message, not just titles.
- Continues any chat in Claude, Codex or another assistant, with the full history handed over.
- Copies a chat into another Claude account, and brings an account that's behind up to date.
- Free, private and local: nothing leaves your computer.

## Install

**Mac app (Apple Silicon):** download the notarized installer from [Releases](https://github.com/sandundev/one-session/releases/latest), open it and drag One Session to Applications.

**Web app (Mac, Windows, Linux):** needs [Node.js](https://nodejs.org/) and [Python 3.9+](https://www.python.org/downloads/).

```sh
git clone https://github.com/sandundev/one-session.git
cd one-session
npm start
```

It opens in your browser at http://127.0.0.1:8000/.

## Use a chat in another Claude account

1. Open a chat and click **Continue this chat → Continue in Claude → Add to another Claude account**.
2. Every account is listed with where it stands:
   - **Doesn't have this chat yet** → click **Add**, then confirm.
   - **Behind** (missing your latest messages) → click **Update** to bring it to the same point.
   - **Up to date** → nothing to do; it shows how to find the chat in Claude.
3. In Claude Desktop, switch to that account, choose **Code**, and open the chat.

Tips: name each account once (click your account in the top bar) so they're easy to tell apart. To update the account Claude Desktop is open on, quit Claude Desktop first — One Session waits for it.

## Hand a chat to a new assistant

**Continue this chat → Start a new Claude Code chat**, **Continue in Codex**, or **Another app**. One Session saves the whole conversation as readable files and gives you a ready-made prompt that tells the new chat what to read.

## For developers

- `npm test` runs the tests.
- `sh desktop/build-mac.sh` builds the Mac app into `dist/`.
- To sign and notarize a release, set `SIGNING_IDENTITY` to a Developer ID Application identity and `NOTARY_PROFILE` to a configured notarytool Keychain profile before running the build.
