import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const temp = join(root, '.cache', 'temp');
mkdirSync(temp, { recursive: true });
const result = spawnSync(process.execPath, [
  join(root, 'node_modules', '@playwright', 'test', 'cli.js'), 'install', 'chromium'
], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: join(root, '.cache', 'ms-playwright'),
    TEMP: temp, TMP: temp, TMPDIR: temp
  }
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
