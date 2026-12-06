import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
if (Number(process.versions.node.split('.')[0]) !== 24)
  throw new Error('Node.js 24 is required for these tests.');
const backendRoot = resolve(root, '..');
const runs = join(root, '.runs');
const cache = join(root, '.cache');
await mkdir(runs, { recursive: true });
await mkdir(cache, { recursive: true });
const dir = await mkdtemp(join(runs, 'run-'));
const backend = join(dir, 'PrKanban.Backend');
const bootstrap = join(dir, 'PrKanban.AdminBootstrap');
const password = `Browser${randomBytes(12).toString('hex')}1`;
const email = 'browser-admin@example.test';
let child;
let output = '';

function command(executable, args, options = {}) {
  const result = spawnSync(executable, args, { encoding: 'utf8', ...options });
  if (result.status !== 0)
    throw new Error(`${executable} ${args.join(' ')} failed (${result.status}):\n${result.stdout ?? ''}${result.stderr ?? ''}${result.error ?? ''}`);
  return result.stdout;
}

async function copySource(project, target, entries) {
  await mkdir(target, { recursive: true });
  for (const entry of entries)
    await cp(join(backendRoot, project, entry), join(target, entry), { recursive: true });
}

async function stop() {
  if (child && child.exitCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
}

try {
  await copySource('PrKanban.Backend', backend, [
    'Controllers', 'Data', 'Migrations', 'Models', 'Services', 'wwwroot',
    'Program.cs', 'PrKanban.Backend.csproj'
  ]);
  await copySource('PrKanban.AdminBootstrap', bootstrap, ['Program.cs', 'PrKanban.AdminBootstrap.csproj']);

  // The factory in the source checkout names a real development DB. The copied
  // factory generates the same schema with an in-memory connection instead.
  const factory = join(backend, 'Data', 'PrKanbanContextFactory.cs');
  const factoryText = await readFile(factory, 'utf8');
  const safeFactory = factoryText.replace(/"Data Source=C:\\\\prKanban-migration\\\\Data\\\\prkanban\.db"/, '"Data Source=:memory:"');
  if (factoryText === safeFactory) throw new Error('Design-time factory changed; refusing to run.');
  await writeFile(factory, safeFactory);
  await writeFile(join(backend, 'appsettings.json'), JSON.stringify({ AllowedHosts: 'localhost;127.0.0.1' }));

  const temp = join(dir, 'temp');
  await mkdir(temp, { recursive: true });
  const env = {
    ...process.env,
    DOTNET_CLI_HOME: join(cache, 'dotnet-home'),
    NUGET_PACKAGES: join(cache, 'nuget'),
    NUGET_HTTP_CACHE_PATH: join(cache, 'nuget-http'),
    NUGET_PLUGINS_CACHE_PATH: join(cache, 'nuget-plugins'),
    NUGET_SCRATCH: join(cache, 'nuget-scratch'),
    USERPROFILE: dir, HOME: dir, APPDATA: join(dir, 'appdata'), LOCALAPPDATA: join(dir, 'localappdata'),
    TEMP: temp, TMP: temp, TMPDIR: temp,
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
    DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false',
    DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    MSBUILDDISABLENODEREUSE: '1',
    PLAYWRIGHT_BROWSERS_PATH: join(cache, 'ms-playwright')
  };
  const nugetConfig = join(root, 'NuGet.Config');
  console.log(command('dotnet', ['tool', 'restore', '--tool-manifest',
    join(root, '.config', 'dotnet-tools.json'), '--configfile', nugetConfig], { cwd: root, env }).trim());
  console.log(command('dotnet', ['restore', join(bootstrap, 'PrKanban.AdminBootstrap.csproj'),
    '--configfile', nugetConfig, '-p:NuGetAudit=false'], { cwd: root, env }).trim());
  command('dotnet', ['build', join(bootstrap, 'PrKanban.AdminBootstrap.csproj'), '--no-restore', '--disable-build-servers'], { cwd: root, env });
  const database = join(dir, 'test.db');

  child = spawn('dotnet', [join(backend, 'bin', 'Debug', 'net10.0', 'PrKanban.Backend.dll')], {
    cwd: backend, env: {
      ...env,
      ASPNETCORE_ENVIRONMENT: 'Development', ASPNETCORE_URLS: 'http://127.0.0.1:0',
      ConnectionStrings__DefaultConnection: `Data Source=${database}`,
      Logging__LogLevel__Default: 'Warning',
      'Logging__LogLevel__Microsoft.Hosting.Lifetime': 'Information'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  let ready = false;
  let base;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`Backend exited:\n${output}`);
    base = output.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    try { if (base && (await fetch(`${base}/api/v1/tasks`)).status === 401) { ready = true; break; } } catch {}
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  if (!ready) throw new Error(`Backend did not start:\n${output}`);

  command('dotnet', [join(bootstrap, 'bin', 'Debug', 'net10.0', 'PrKanban.AdminBootstrap.dll'),
    database, email, 'Browser Admin'], { cwd: root, env, input: `${password}\n${password}\n` });
  const test = spawnSync(process.execPath, [join(root, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...process.argv.slice(2)], {
    cwd: root, stdio: 'inherit', env: {
      ...env, BROWSER_TEST_BASE_URL: base, BROWSER_TEST_EMAIL: email,
      BROWSER_TEST_PASSWORD: password
    }
  });
  if (test.error) throw test.error;
  process.exitCode = test.status ?? 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
