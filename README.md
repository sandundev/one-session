# One Session

**Why pay for Claude Max or Ultra when you can use 2× Claude Pro?**

Carry on across accounts with One Session. Plans differ in usage limits and features; see [Claude pricing](https://claude.com/pricing).

Browse your local Claude Code conversations and prepare a handoff to Claude Code, Codex, or another coding agent. Free and local to your computer.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95%20Support%20the%20project-FFDD66?style=for-the-badge)](https://buymeacoffee.com/sandun)

## Download

[Download for macOS (Apple Silicon)](https://github.com/sandundev/one-session/releases/download/v0.3.0-preview/One-Session-Apple-Silicon.dmg) — preview build for Apple Silicon. It is not notarized by Apple.

## Get started

1. Install Node.js, npm, and Python 3.9 or newer.
2. Clone and start One Session:

   ```sh
   git clone https://github.com/sandundev/one-session.git
   cd one-session
   npm install
   npm start
   ```

3. Open the local address shown in the terminal. Press Ctrl+C to stop.

On Windows, run `py serve.py` after `npm install` if `python3` is unavailable.

## Your conversations

- By default, One Session reads `~/.claude/projects`. To use another folder, run `npm start -- --source /path/to/projects`.
- Open a conversation to read it or prepare a handoff for another agent.
- Sharing a Claude Code chat between accounts is experimental. If a shared chat does not appear, restart Claude Desktop and check the selected workspace.
- Your archive and handoffs stay on your computer. Cloud-only chats are not imported.

## Themes

Use the **Theme** button at the top right to pick a colour theme (Indigo, Orchid, Ocean, Sunset, Rose or Graphite) and a mode (Auto, Light or Dark). The choice is saved on your device. To add a theme, add three values (`--h`, `--a`, `--b`) in `styles.css` and one entry in `theme.js`.

## Build the Mac installer

```sh
npm run build:mac
```

This runs `desktop/build-mac.sh`, which packages the app and writes `dist/One-Session-Apple-Silicon-current.dmg`. It needs Xcode's command line tools; PyInstaller is installed into a local `.build-venv` the first time.

## Uninstall on Mac

Quit One Session and move it from Applications to the Trash. Your local archive remains in `~/Library/Application Support/One Session`; remove that folder separately if you also want to delete your saved data.
