import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./catalog_sync.py', import.meta.url));
const result = spawnSync(process.env.PYTHON ?? 'python', [script, ...process.argv.slice(2)], {
  env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  stdio: 'inherit',
});
if (result.error) console.error('Install Python 3.10+ or set PYTHON to its executable.', result.error.message);
process.exitCode = result.status ?? 1;
