import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const tools = path.join(root, '.nimi/local/python-tools');
const bin = path.join(tools, windows ? 'Scripts' : 'bin');
const executable = path.join(bin, windows ? 'uv.exe' : 'uv');
const python = path.join(bin, windows ? 'python.exe' : 'python');
const options = { cwd: root, stdio: 'inherit', windowsHide: true };

// The hosted desktop runner can start without uv. Keep its tools outside the worker.
if (!existsSync(executable)) {
  execFileSync(windows ? 'python' : 'python3', ['-I', '-B', '-X', 'utf8', '-m', 'venv', tools], options);
  execFileSync(python, ['-I', '-B', '-X', 'utf8', '-m', 'pip', 'install', 'uv==0.12.22'], options);
}
const result = spawnSync(executable, process.argv.slice(2), options);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
