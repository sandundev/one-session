#!/usr/bin/env node
// `npm start`: find Python 3.9+ on macOS, Windows or Linux, start the local server, and open the browser when it is ready.
// Flags are passed to serve.py (e.g. `npm start -- --port 8002 --source ~/my-projects`); add `--no-open` to skip the browser.
import { spawn } from 'node:child_process';
import { findPython } from './python.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const openBrowser = !args.includes('--no-open');
const serverArgs = args.filter(a => a !== '--no-open');

const python = findPython();
if (!python) {
  console.error('One Session needs Python 3.9 or newer. Install it from https://www.python.org/downloads/ and run `npm start` again.');
  process.exit(1);
}

const [cmd, pre] = python;
const server = spawn(cmd, [...pre, join(root, 'serve.py'), ...serverArgs], { cwd: root, stdio: ['inherit', 'pipe', 'inherit'] });
let opened = false;
server.stdout.on('data', chunk => {
  process.stdout.write(chunk);
  const url = String(chunk).match(/One Session: (http:\/\/\S+)/)?.[1];
  if (url && openBrowser && !opened) {
    opened = true;
    const [opener, ...rest] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
    spawn(opener, [...rest, url], { stdio: 'ignore', detached: true }).on('error', () => console.log(`Open ${url} in your browser.`)).unref();
  }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', code => process.exit(code ?? 0));
