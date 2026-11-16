// Finds Python 3.9+ the way each platform names it (python3 on macOS/Linux, py -3 or python on Windows).
// Run directly to pass arguments through: `node scripts/python.mjs -m unittest …`.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function findPython() {
  const candidates = process.platform === 'win32'
    ? [['py', ['-3']], ['python', []], ['python3', []]]
    : [['python3', []], ['python', []]];
  const check = 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)';
  return candidates.find(([cmd, pre]) => spawnSync(cmd, [...pre, '-c', check], { stdio: 'ignore' }).status === 0) || null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const python = findPython();
  if (!python) { console.error('Python 3.9 or newer is required: https://www.python.org/downloads/'); process.exit(1); }
  const [cmd, pre] = python;
  process.exit(spawnSync(cmd, [...pre, ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1);
}
