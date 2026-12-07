import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dll = join(backend, 'bin', 'Debug', 'net10.0', 'PrKanban.Backend.dll');
const bootstrapProject = resolve(backend, '..', 'PrKanban.AdminBootstrap', 'PrKanban.AdminBootstrap.csproj');
const bootstrapDll = resolve(backend, '..', 'PrKanban.AdminBootstrap', 'bin', 'Debug', 'net10.0', 'PrKanban.AdminBootstrap.dll');
const scannerCheckProject = resolve(backend, '..', 'PrKanban.AttachmentSecurityChecks', 'PrKanban.AttachmentSecurityChecks.csproj');
const fakeScanner = resolve(backend, '..', 'PrKanban.AttachmentSecurityChecks', 'bin', 'Debug', 'net10.0', 'PrKanban.AttachmentSecurityChecks.exe');

function csrfWriteRoute(method, swaggerPath, actor, requirement, {
    pathParameters = {}, query = '', multipart = false
} = {}) {
    const placeholders = [...swaggerPath.matchAll(/\{([^}]+)\}/g)].map(([, name]) => name);
    assert.deepEqual([...new Set(Object.keys(pathParameters))].sort(), [...new Set(placeholders)].sort(),
        `test-path parameters must exactly match ${method} ${swaggerPath}`);
    const path = swaggerPath.replace(/\{([^}]+)\}/g, (_, name) => encodeURIComponent(pathParameters[name])) + query;
    return { method, swaggerPath, path, actor, requirement, ...(multipart ? { multipart } : {}) };
}

// Concrete write-route inventory. swaggerPath is compared to Development Swagger;
// pathParameters explicitly map each OpenAPI placeholder to a harmless test value.
const csrfWriteRoutes = [
    csrfWriteRoute('POST', '/api/v1/auth/register', 'anonymous', 'anonymous'),
    csrfWriteRoute('POST', '/api/v1/auth/login', 'anonymous', 'anonymous'),
    csrfWriteRoute('POST', '/api/v1/auth/logout', 'user', 'authenticated'),
    csrfWriteRoute('PUT', '/api/v1/auth/language', 'user', 'authenticated'),

    csrfWriteRoute('POST', '/api/v1/tasks', 'user', 'Admin or User'),
    csrfWriteRoute('PUT', '/api/v1/tasks/{id}', 'user', 'Admin or User', { pathParameters: { id: 'csrf-task' } }),
    csrfWriteRoute('DELETE', '/api/v1/tasks/{id}', 'user', 'Admin or User', { pathParameters: { id: 'csrf-task' } }),
    csrfWriteRoute('PUT', '/api/v1/tasks/{id}/position', 'user', 'Admin or User', { pathParameters: { id: 'csrf-task' } }),
    csrfWriteRoute('PUT', '/api/v1/tasks/{id}/archive', 'user', 'Admin or User', { pathParameters: { id: 'csrf-task' } }),
    csrfWriteRoute('PUT', '/api/v1/tasks/{id}/restore', 'user', 'Admin or User', { pathParameters: { id: 'csrf-task' } }),
    csrfWriteRoute('POST', '/api/v1/tasks/{taskId}/comments', 'user', 'Admin or User', { pathParameters: { taskId: 'csrf-task' } }),
    csrfWriteRoute('PUT', '/api/v1/tasks/{taskId}/comments/{id}', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', id: 'csrf-comment' } }),
    csrfWriteRoute('DELETE', '/api/v1/tasks/{taskId}/comments/{id}', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', id: 'csrf-comment' } }),
    csrfWriteRoute('POST', '/api/v1/tasks/{taskId}/attachments', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task' }, multipart: true }),
    csrfWriteRoute('DELETE', '/api/v1/tasks/{taskId}/attachments/{attachmentId}', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', attachmentId: 'csrf-attachment' } }),

    csrfWriteRoute('POST', '/api/v1/hierarchy/customers', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/hierarchy/customers/{id}', 'admin', 'Admin role', { pathParameters: { id: 'csrf-customer' } }),
    csrfWriteRoute('POST', '/api/v1/hierarchy/projects', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/hierarchy/projects/{id}', 'admin', 'Admin role', { pathParameters: { id: 'csrf-project' } }),
    csrfWriteRoute('POST', '/api/v1/hierarchy/deliverables', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/hierarchy/deliverables/{id}', 'admin', 'Admin role', { pathParameters: { id: 'csrf-deliverable' } }),
    csrfWriteRoute('PUT', '/api/v1/hierarchy/{kind}/{id}/position', 'user', 'Admin or User',
        { pathParameters: { kind: 'tasks', id: 'csrf-task' } }),

    csrfWriteRoute('POST', '/api/v1/project-boards/{projectId}/columns', 'user', 'Admin or User',
        { pathParameters: { projectId: 'csrf-project' } }),
    csrfWriteRoute('PUT', '/api/v1/project-boards/{projectId}/columns/{columnId}', 'user', 'Admin or User',
        { pathParameters: { projectId: 'csrf-project', columnId: 'csrf-column' } }),
    csrfWriteRoute('DELETE', '/api/v1/project-boards/{projectId}/columns/{columnId}', 'user', 'Admin or User',
        { pathParameters: { projectId: 'csrf-project', columnId: 'csrf-column' } }),
    csrfWriteRoute('PUT', '/api/v1/project-boards/{projectId}/columns/order', 'user', 'Admin or User',
        { pathParameters: { projectId: 'csrf-project' } }),
    csrfWriteRoute('PUT', '/api/v1/project-boards/{projectId}/leads', 'admin', 'Admin role',
        { pathParameters: { projectId: 'csrf-project' } }),
    csrfWriteRoute('PUT', '/api/v1/project-boards/{projectId}/tasks/{taskId}/position', 'user', 'Admin or User',
        { pathParameters: { projectId: 'csrf-project', taskId: 'csrf-task' } }),

    csrfWriteRoute('POST', '/api/tasks/{taskId}/time-entries', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task' } }),
    csrfWriteRoute('POST', '/api/tasks/{taskId}/time-entries/week', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task' } }),
    csrfWriteRoute('PUT', '/api/tasks/{taskId}/time-entries/{timeEntryId}', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', timeEntryId: 'csrf-entry' } }),
    csrfWriteRoute('PUT', '/api/tasks/{taskId}/time-entries/{timeEntryId}/lock', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', timeEntryId: 'csrf-entry' } }),
    csrfWriteRoute('DELETE', '/api/tasks/{taskId}/time-entries/{timeEntryId}', 'user', 'Admin or User',
        { pathParameters: { taskId: 'csrf-task', timeEntryId: 'csrf-entry' } }),
    csrfWriteRoute('POST', '/api/time-entries/lock-period', 'user', 'Admin or User'),

    csrfWriteRoute('POST', '/api/v1/admin/users', 'admin', 'Admin checked in action'),
    csrfWriteRoute('PUT', '/api/v1/admin/users/{id}', 'admin', 'Admin checked in action', { pathParameters: { id: 'csrf-user' } }),
    csrfWriteRoute('POST', '/api/v1/admin/translations/{key}', 'admin', 'Admin checked in action', { pathParameters: { key: 'csrf-key' } }),
    csrfWriteRoute('PUT', '/api/v1/admin/translations/{key}', 'admin', 'Admin checked in action', { pathParameters: { key: 'csrf-key' } }),
    csrfWriteRoute('DELETE', '/api/v1/admin/translations/{key}', 'admin', 'Admin checked in action', { pathParameters: { key: 'csrf-key' } }),
    csrfWriteRoute('POST', '/api/v1/admin/database/backups', 'admin', 'Admin role'),

    csrfWriteRoute('POST', '/api/v1/task-types', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/task-types', 'admin', 'Admin role', { query: '?name=csrf-type' }),
    csrfWriteRoute('DELETE', '/api/v1/task-types', 'admin', 'Admin role', { query: '?name=csrf-type' }),
    csrfWriteRoute('POST', '/api/v1/tags', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/tags', 'admin', 'Admin role', { query: '?name=csrf-tag' }),
    csrfWriteRoute('DELETE', '/api/v1/tags', 'admin', 'Admin role', { query: '?name=csrf-tag' }),
    csrfWriteRoute('POST', '/api/v1/tags/import', 'admin', 'Admin role'),
    csrfWriteRoute('PUT', '/api/v1/board-wip-limits', 'user', 'Admin or User'),
    csrfWriteRoute('POST', '/api/v1/billing-report/export', 'user', 'Admin or User'),
    csrfWriteRoute('POST', '/api/v1/task-table/export', 'user', 'Admin or User')
];

function openApiWriteOperations(document) {
    const writeMethods = ['post', 'put', 'patch', 'delete'];
    return Object.entries(document.paths)
        .filter(([path]) => path.startsWith('/api/'))
        .flatMap(([path, operations]) => writeMethods
            .filter(method => operations[method])
            .map(method => `${method.toUpperCase()} ${path}`))
        .sort();
}

function matrixWriteOperations(routes = csrfWriteRoutes) {
    return routes.map(route => `${route.method} ${route.swaggerPath}`).sort();
}

function buildBootstrap() {
    const build = spawnSync('dotnet', ['build', bootstrapProject], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
}

function bootstrapAdmin(databasePath, email, input = 'TestPass123\nTestPass123\n') {
    return spawnSync('dotnet', [bootstrapDll, databasePath, email, email.split('@')[0]], {
        encoding: 'utf8', input
    });
}

async function unusedPort() {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    await new Promise(resolveClose => server.close(resolveClose));
    return port;
}

async function csrfToken(base, cookie) {
    const response = await fetch(`${base}/api/v1/auth/antiforgery`, {
        headers: cookie ? { Cookie: cookie } : {}
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/i);
    const antiforgeryCookie = response.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Antiforgery.'));
    assert.ok(antiforgeryCookie);
    assert.match(antiforgeryCookie, /;\s*httponly(?:;|$)/i);
    assert.match(antiforgeryCookie, /;\s*samesite=strict(?:;|$)/i);
    return { token: (await response.json()).requestToken, cookie: antiforgeryCookie.split(';')[0] };
}

async function protectedRequest(base, path, options = {}) {
    const headers = { ...options.headers };
    if (!['GET', 'HEAD', 'OPTIONS'].includes(options.method || 'GET')) {
        const token = await csrfToken(base, headers.Cookie);
        headers.Cookie = [headers.Cookie, token.cookie].filter(Boolean).join('; ');
        headers['X-CSRF-TOKEN'] = token.token;
    }
    return fetch(`${base}${path}`, { ...options, headers });
}

async function oversizedRequestLimitUpload(base, path, cookie, size) {
    const token = await csrfToken(base, cookie);
    const boundary = 'prkanban-test-boundary';
    const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="oversized.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`);
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
    return new Promise((resolveResponse, reject) => {
        let responseReceived = false;
        const request = httpRequest(`${base}${path}`, {
            method: 'POST',
            headers: {
                Cookie: `${cookie}; ${token.cookie}`,
                'X-CSRF-TOKEN': token.token,
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': prefix.length + size + suffix.length,
                Expect: '100-continue'
            }
        }, response => {
            responseReceived = true;
            let body = '';
            response.setEncoding('utf8');
            response.on('data', chunk => { body += chunk; });
            response.on('error', reject);
            response.on('end', () => resolveResponse({ status: response.statusCode, body }));
        });
        request.on('continue', () => request.end(Buffer.concat([prefix, Buffer.alloc(size), suffix])));
        request.on('error', error => { if (!responseReceived) reject(error); });
        request.setTimeout(30000, () => request.destroy(new Error('Oversized upload timed out')));
        request.flushHeaders();
    });
}

test('auth, CSRF, task metadata and backup integration', async t => {
    const build = spawnSync('dotnet', ['build', join(backend, 'PrKanban.Backend.csproj'), '--no-restore'], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    buildBootstrap();
    if (process.platform === 'win32') {
        const scannerBuild = spawnSync('dotnet', ['build', scannerCheckProject], { encoding: 'utf8' });
        assert.equal(scannerBuild.status, 0, scannerBuild.stdout + scannerBuild.stderr);
        assert.ok(existsSync(fakeScanner), 'isolated fake scanner apphost must exist');
    }
    const dir = await mkdtemp(join(tmpdir(), 'prkanban-creator-test-'));
    let child;
    t.after(async () => {
        if (child && child.exitCode === null && child.signalCode === null) {
            const exited = once(child, 'exit');
            child.kill();
            await exited;
        }
        await rm(dir, { recursive: true, force: true });
    });
    const databasePath = join(dir, 'test.db');
    const backupDirectory = join(dir, 'backups');
    await mkdir(backupDirectory);
    const missingDb = join(dir, 'missing.db');
    assert.notEqual(bootstrapAdmin(missingDb, 'missing@example.test').status, 0);
    assert.equal(existsSync(missingDb), false);
    const invalidProxy = spawnSync('dotnet', [dll], {
        cwd: backend,
        env: {
            ...process.env, ASPNETCORE_ENVIRONMENT: 'Development',
            ConnectionStrings__DefaultConnection: `Data Source=${databasePath};Default Timeout=15`,
            ReverseProxy__TrustedProxies__0: 'not-an-ip'
        },
        encoding: 'utf8',
        timeout: 10000
    });
    assert.notEqual(invalidProxy.status, 0);
    assert.match(invalidProxy.stderr + invalidProxy.stdout, /Invalid trusted proxy IP address/);
    const base = `http://127.0.0.1:${await unusedPort()}`;
    let output = '';
    async function start(database, environment = 'Development', trustedProxy = '127.0.0.2') {
        output = '';
        child = spawn('dotnet', [dll], {
            cwd: backend,
            env: {
                ...process.env, ASPNETCORE_ENVIRONMENT: environment, ASPNETCORE_URLS: base,
                Logging__LogLevel__Default: 'Warning', ConnectionStrings__DefaultConnection: `Data Source=${database};Default Timeout=15`,
                ReverseProxy__TrustedProxies__0: trustedProxy,
                Backups__Directory: backupDirectory,
                ...(process.platform === 'win32' ? { AttachmentScanning__DefenderPath: fakeScanner } : {})
            },
            stdio: ['ignore', 'pipe', 'pipe']
        });
        child.stdout.on('data', data => { output += data.toString(); });
        child.stderr.on('data', data => { output += data.toString(); });
        for (let i = 0; i < 100; i++) {
            if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Backend exited: ${output}`);
            try {
                if ((await fetch(`${base}/api/v1/tasks`)).status === 401) return;
            } catch { /* Waiting for startup. */ }
            await new Promise(resolveWait => setTimeout(resolveWait, 100));
        }
        throw new Error(`Backend did not start: ${output}`);
    }
    await start(databasePath);
    const walCheck = new DatabaseSync(databasePath, { readOnly: true });
    try {
        assert.equal(walCheck.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    } finally {
        walCheck.close();
    }
    async function request(path, method = 'GET', body, cookie) {
        const response = await protectedRequest(base, path, {
            method,
            headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
        return response;
    }
    async function assertCsrfPassed(path, method, body, cookie, expectedStatus, label) {
        const response = await request(path, method, body, cookie);
        assert.equal(response.status, expectedStatus, `${label}: ${await response.clone().text()}`);
        return response;
    }
    const developmentSwagger = await request('/swagger/v1/swagger.json');
    assert.equal(developmentSwagger.status, 200);
    const developmentSwaggerDocument = await developmentSwagger.json();
    assert.ok(developmentSwaggerDocument.openapi);
    assert.ok(developmentSwaggerDocument.paths['/api/tasks/{taskId}/time-entries']?.get);
    assert.ok(developmentSwaggerDocument.paths['/api/tasks/{taskId}/time-entries/{timeEntryId}']?.get);
    const swaggerOperations = openApiWriteOperations(developmentSwaggerDocument);
    assert.deepEqual(matrixWriteOperations(), swaggerOperations,
        'write-route matrix and Development Swagger must match bidirectionally');
    const concreteOperations = csrfWriteRoutes.map(route => `${route.method} ${route.path}`);
    assert.equal(new Set(concreteOperations).size, concreteOperations.length,
        'test-path mappings must not collapse distinct operations (including columns/order vs. {columnId})');
    const developmentPreflight = await fetch(`${base}/api/v1/tasks`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'GET' }
    });
    assert.equal(developmentPreflight.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.equal(developmentPreflight.headers.get('access-control-allow-credentials'), 'true');
    const stylesheet = await request('/board.css?v=1');
    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers.get('content-type'), /^text\/css/);
    assert.match(await stylesheet.text(), /\.board-column-toggle/);
    for (const path of ['/', '/api/v1/tasks']) {
        const response = await request(path);
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
        assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    }
    const password = 'TestPass123';
    const anonymousWithoutToken = await fetch(`${base}/api/v1/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'creator@example.test', password })
    });
    assert.equal(anonymousWithoutToken.status, 400);
    assert.match(anonymousWithoutToken.headers.get('content-type'), /^application\/problem\+json/);
    const anonymousToken = await csrfToken(base);
    const blocked = await request('/api/v1/auth/register', 'POST', {
        email: 'blocked@example.test', password, confirmPassword: password
    });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error.code, 'REGISTRATION_DISABLED');
    assert.notEqual(bootstrapAdmin(databasePath, 'creator@example.test', 'TestPass123\nDifferentPass123\n').status, 0);
    const bootstrap = bootstrapAdmin(databasePath, 'creator@example.test');
    assert.equal(bootstrap.status, 0, bootstrap.stdout + bootstrap.stderr);
    const duplicateBootstrap = bootstrapAdmin(databasePath, 'another-admin@example.test');
    assert.notEqual(duplicateBootstrap.status, 0);
    async function forwardedLogin() {
        return protectedRequest(base, '/api/v1/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
            body: JSON.stringify({ email: 'creator@example.test', password })
        });
    }
    const spoofedLogin = await forwardedLogin();
    assert.equal(spoofedLogin.status, 200);
    const spoofedCookie = spoofedLogin.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Identity.Application='));
    assert.doesNotMatch(spoofedCookie, /;\s*secure(?:;|$)/i);
    async function login(email) {
        const response = await request('/api/v1/auth/login', 'POST', { email, password });
        assert.equal(response.status, 200, await response.clone().text());
        return response.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Identity.Application=')).split(';')[0];
    }
    const creator = await login('creator@example.test');
    const staleToken = await fetch(`${base}/api/v1/tasks`, {
        method: 'POST',
        headers: {
            Cookie: `${creator}; ${anonymousToken.cookie}`,
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': anonymousToken.token
        },
        body: JSON.stringify({ title: 'stale token' })
    });
    assert.equal(staleToken.status, 400);
    const csrf = await csrfToken(base, creator);
    const form = new FormData();
    form.append('file', new Blob(['test']), 'test.txt');
    const validMultipart = await fetch(`${base}/api/v1/tasks/missing/attachments`, {
        method: 'POST', headers: { Cookie: `${creator}; ${csrf.cookie}`, 'X-CSRF-TOKEN': csrf.token },
        body: form
    });
    assert.equal(validMultipart.status, 404);
    const validMinimalApi = await fetch(`${base}/api/tasks/missing/time-entries`, {
        method: 'POST',
        headers: { Cookie: `${creator}; ${csrf.cookie}`, 'X-CSRF-TOKEN': csrf.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startTime: new Date().toISOString(), durationHours: 1 })
    });
    assert.equal(validMinimalApi.status, 404);
    const editorResponse = await request('/api/v1/admin/users', 'POST', {
        email: 'editor@example.test', name: 'Editor', password, role: 'User'
    }, creator);
    assert.equal(editorResponse.status, 201, await editorResponse.clone().text());
    const editorAccount = await editorResponse.json();
    const editor = await login('editor@example.test');
    const rawLegacyTags = '{"Old tag":"#123456"}';
    const legacyDatabase = new DatabaseSync(databasePath);
    try {
        legacyDatabase.prepare(`
            INSERT INTO "BoardConfigs" ("Id", "UserId", "TagsConfigJson", "Theme", "CreatedAt", "UpdatedAt")
            VALUES (?, ?, ?, 'light', '2026-01-01', '2026-01-01')
        `).run('legacy-tags-config', editorAccount.id, rawLegacyTags);
    } finally {
        legacyDatabase.close();
    }
    assert.equal((await request('/api/v1/tags/legacy-sources')).status, 401);
    assert.equal((await request('/api/v1/tags/legacy-sources', 'GET', undefined, editor)).status, 403);
    const legacySourcesResponse = await request('/api/v1/tags/legacy-sources', 'GET', undefined, creator);
    assert.equal(legacySourcesResponse.status, 200);
    assert.match(legacySourcesResponse.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await legacySourcesResponse.json(), [
        { configId: 'legacy-tags-config', userId: editorAccount.id, tagsConfigJson: rawLegacyTags }
    ]);
    const roleChangeUserResponse = await request('/api/v1/admin/users', 'POST', {
        email: 'role-change@example.test', name: 'Role change', password, role: 'Admin'
    }, creator);
    assert.equal(roleChangeUserResponse.status, 201);
    const roleChangeUser = await roleChangeUserResponse.json();
    const roleChangeSession = await login('role-change@example.test');
    const roleTag = { name: 'Role change tag', color: '#123456', sortOrder: 0 };
    assert.equal((await request('/api/v1/tags', 'POST', roleTag, roleChangeSession)).status, 201);
    const roleChangePath = `/api/v1/admin/users/${roleChangeUser.id}`;
    const roleChangeBody = { email: roleChangeUser.email, name: roleChangeUser.name, active: true };
    assert.equal((await request(roleChangePath, 'PUT', { ...roleChangeBody, role: 'User' }, creator)).status, 200);
    assert.equal((await request('/api/v1/tags?name=Role%20change%20tag', 'DELETE', undefined, roleChangeSession)).status, 403);
    assert.equal((await request('/api/v1/tasks', 'GET', undefined, roleChangeSession)).status, 200);
    assert.equal((await request(roleChangePath, 'PUT', { ...roleChangeBody, role: 'Admin' }, creator)).status, 200);
    assert.equal((await request('/api/v1/tags?name=Role%20change%20tag', 'DELETE', undefined, roleChangeSession)).status, 204);
    assert.equal((await request(roleChangePath, 'PUT', { ...roleChangeBody, role: 'User' }, creator)).status, 200);
    const anotherUsersToken = await fetch(`${base}/api/v1/tasks`, {
        method: 'POST',
        headers: {
            Cookie: `${editor}; ${csrf.cookie}`, 'X-CSRF-TOKEN': csrf.token,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ title: 'wrong user token' })
    });
    assert.equal(anotherUsersToken.status, 400);
    assert.equal((await request('/api/v1/admin/users', 'GET', undefined, editor)).status, 403);
    assert.equal((await request('/api/v1/admin/database/backups', 'POST')).status, 401);
    assert.equal((await request('/api/v1/admin/database/backups', 'POST', undefined, editor)).status, 403);

    const userCsrf = await csrfToken(base, editor);
    const sessions = {
        anonymous: { authCookie: '', csrf: anonymousToken },
        user: { authCookie: editor, csrf: userCsrf },
        admin: { authCookie: creator, csrf }
    };
    for (const route of csrfWriteRoutes) {
        const session = sessions[route.actor];
        const cookie = [session.authCookie, session.csrf.cookie].filter(Boolean).join('; ');
        for (const tokenCase of ['missing', 'invalid']) {
            const headers = { Cookie: cookie };
            let body;
            if (route.multipart) {
                const upload = new FormData();
                upload.append('file', new Blob(['blocked before handler']), 'csrf.txt');
                body = upload;
            } else {
                headers['Content-Type'] = 'application/json';
                body = JSON.stringify({});
            }
            if (tokenCase === 'invalid') headers['X-CSRF-TOKEN'] = 'invalid';
            const response = await fetch(`${base}${route.path}`, { method: route.method, headers, body });
            const label = `${route.method} ${route.path} (${route.requirement}; ${route.actor}; ${tokenCase} CSRF token)`;
            assert.equal(response.status, 400, label);
            assert.match(response.headers.get('content-type') || '', /^application\/problem\+json/i, label);
            const problem = await response.json();
            assert.equal(problem.title, 'Invalid or missing antiforgery token.', label);
        }
    }
    const languageResponse = await assertCsrfPassed('/api/v1/auth/language', 'PUT', { language: 'en' },
        editor, 200, 'PUT /api/v1/auth/language');
    assert.equal((await languageResponse.json()).language, 'en');
    // Logout uses a separate login cookie so later assertions keep their own session.
    const logoutSession = await login('editor@example.test');
    await assertCsrfPassed('/api/v1/auth/logout', 'POST', undefined, logoutSession, 200,
        'POST /api/v1/auth/logout');

    async function create(path, body) {
        const response = await request(path, 'POST', body, creator);
        assert.equal(response.status, 201, await response.clone().text());
        return response.json();
    }
    const customer = await create('/api/v1/hierarchy/customers', { name: 'Customer' });
    const project = await create('/api/v1/hierarchy/projects', { name: 'Project', customerId: customer.id, shortKey: 'META' });
    const deliverable = await create('/api/v1/hierarchy/deliverables', { name: 'Deliverable', projectId: project.id, budgetHours: 0 });
    function lastTaskNumber() {
        const database = new DatabaseSync(databasePath, { readOnly: true });
        try {
            return database.prepare('SELECT "LastTaskNumber" FROM "ProjectDetails" WHERE "ProjectId" = ?')
                .get(project.id).LastTaskNumber;
        } finally {
            database.close();
        }
    }
    const lastTaskNumberBeforeCreate = lastTaskNumber();
    const createTaskResponse = await request('/api/v1/tasks', 'POST', {
        title: 'Metadata task', deliverableId: deliverable.id, userId: 'spoofed'
    }, creator);
    assert.equal(createTaskResponse.status, 201, await createTaskResponse.clone().text());
    assert.match(createTaskResponse.headers.get('content-type') || '', /^application\/json/i);
    const createTaskBody = await createTaskResponse.json();
    assert.deepEqual(Object.keys(createTaskBody).sort(), ['data', 'success']);
    assert.equal(createTaskBody.success, true);
    const created = createTaskBody.data;
    assert.equal(new URL(createTaskResponse.headers.get('location'), base).pathname, `/api/v1/tasks/${created.id}`);
    assert.equal(created.taskNumber, `META-${lastTaskNumberBeforeCreate + 1}`);
    assert.equal(created.taskType, 'task');
    assert.equal(created.columnName, 'ToDo');
    assert.equal(created.subColumnName, 'Doing');
    assert.equal(created.deliverableId, deliverable.id);
    assert.equal(created.createdBy, 'creator');
    assert.notEqual(created.userId, 'spoofed');
    assert.ok(created.createdAt);
    assert.equal(created.user, undefined);
    assert.equal(lastTaskNumber(), lastTaskNumberBeforeCreate + 1);

    const createEffects = new DatabaseSync(databasePath, { readOnly: true });
    try {
        const hierarchyPosition = createEffects.prepare(
            'SELECT "ParentId", "SortOrder" FROM "HierarchyPositions" WHERE "ItemKind" = ? AND "ItemId" = ?'
        ).get('tasks', created.id);
        assert.equal(hierarchyPosition.ParentId, deliverable.id);
        assert.equal(hierarchyPosition.SortOrder, 0);

        const initialStatus = createEffects.prepare(
            'SELECT "ColumnName", "SubColumnName" FROM "TaskStatusEvents" WHERE "TaskId" = ?'
        ).get(created.id);
        assert.equal(initialStatus.ColumnName, 'ToDo');
        assert.equal(initialStatus.SubColumnName, 'Doing');

        const boardPosition = createEffects.prepare(`SELECT columns."MasterColumnName", positions."SortOrder"
                FROM "ProjectBoardTaskPositions" AS positions
                JOIN "ProjectBoardColumns" AS columns ON columns."Id" = positions."ProjectBoardColumnId"
                WHERE positions."TaskId" = ?`).get(created.id);
        assert.equal(boardPosition.MasterColumnName, 'ToDo');
        assert.equal(boardPosition.SortOrder, 1024);
    } finally {
        createEffects.close();
    }

    const taskListPath = '/api/v1/tasks';
    const taskPath = id => `${taskListPath}/${encodeURIComponent(id)}`;
    async function assertTaskNotFound(response, label) {
        assert.equal(response.status, 404, `${label}: ${await response.clone().text()}`);
        assert.deepEqual(await response.json(), {
            success: false,
            error: { code: 'NOT_FOUND', message: 'Task not found' }
        });
    }
    assert.equal((await request(taskListPath)).status, 401);
    assert.equal((await request(taskPath(created.id))).status, 401);

    const lastTaskNumberBeforeRejectedCreates = lastTaskNumber();
    const invalidCreateCases = [
        {
            body: { title: '  ', deliverableId: deliverable.id },
            error: { code: 'INVALID_REQUEST', message: 'Title is required' }
        },
        {
            body: { title: 'P12 invalid deliverable', deliverableId: 'missing-deliverable' },
            error: { code: 'INVALID_DELIVERABLE', message: 'A valid deliverable is required.' }
        },
        {
            body: { title: 'P12 invalid type', deliverableId: deliverable.id, taskType: 'P12 unknown type' },
            error: { code: 'INVALID_TASK_TYPE', message: 'The selected task type no longer exists. Reload the board.' }
        }
    ];
    for (const { body, error } of invalidCreateCases) {
        const response = await request(taskListPath, 'POST', body, creator);
        assert.equal(response.status, 400, await response.clone().text());
        assert.deepEqual(await response.json(), { success: false, error });
    }
    const invalidProjectColumn = await request(taskListPath, 'POST', {
        title: 'P12 invalid project column',
        deliverableId: deliverable.id,
        projectBoardColumnId: 'missing-project-column'
    }, creator);
    assert.equal(invalidProjectColumn.status, 400);
    assert.match(invalidProjectColumn.headers.get('content-type') || '', /^application\/problem\+json/i);
    const invalidProjectColumnProblem = await invalidProjectColumn.json();
    assert.equal(invalidProjectColumnProblem.status, 400);
    assert.equal(invalidProjectColumnProblem.title, 'The selected project-board column is invalid.');
    assert.equal(lastTaskNumber(), lastTaskNumberBeforeRejectedCreates);

    const anonymousCreate = await request(taskListPath, 'POST', {
        title: 'P12 anonymous create', deliverableId: deliverable.id
    });
    assert.equal(anonymousCreate.status, 401);
    assert.equal(lastTaskNumber(), lastTaskNumberBeforeRejectedCreates);
    for (const title of ['P12 invalid type', 'P12 invalid project column', 'P12 anonymous create']) {
        const database = new DatabaseSync(databasePath, { readOnly: true });
        try {
            assert.equal(database.prepare('SELECT COUNT(*) AS count FROM "Tasks" WHERE "Title" = ?').get(title).count, 0);
        } finally {
            database.close();
        }
    }
    for (const [method, path, body] of [
        ['PUT', taskPath(created.id), { title: 'P12 anonymous update' }],
        ['PUT', `${taskPath(created.id)}/archive`, undefined],
        ['PUT', `${taskPath(created.id)}/restore`, undefined]
    ]) {
        const response = await request(path, method, body);
        assert.equal(response.status, 401, `${method} ${path}: ${await response.clone().text()}`);
    }

    for (const [role, cookie] of [['Admin', creator], ['User', editor]]) {
        const listResponse = await request(taskListPath, 'GET', undefined, cookie);
        assert.equal(listResponse.status, 200, `${role} task list: ${await listResponse.clone().text()}`);
        const listBody = await listResponse.json();
        assert.deepEqual(Object.keys(listBody).sort(), ['data', 'success']);
        assert.equal(listBody.success, true);
        assert.deepEqual(Object.keys(listBody.data).sort(), ['pagination', 'tasks']);
        assert.ok(Array.isArray(listBody.data.tasks));

        const taskResponse = await request(taskPath(created.id), 'GET', undefined, cookie);
        assert.equal(taskResponse.status, 200, `${role} task detail: ${await taskResponse.clone().text()}`);
        const taskBody = await taskResponse.json();
        assert.deepEqual(Object.keys(taskBody).sort(), ['data', 'success']);
        assert.equal(taskBody.success, true);
        assert.equal(taskBody.data.id, created.id);
        assert.equal(taskBody.data.title, 'Metadata task');
        assert.equal(taskBody.data.isArchived, false);
    }

    const missingTaskResponse = await request(taskPath('p12-characterization-missing'), 'GET', undefined, editor);
    await assertTaskNotFound(missingTaskResponse, 'GET missing task');

    assert.equal((await request('/api/v1/assignees')).status, 401);
    for (const cookie of [creator, editor]) {
        const directory = await request('/api/v1/assignees', 'GET', undefined, cookie);
        assert.equal(directory.status, 200);
        const users = await directory.json();
        assert.ok(users.some(user => user.id === editorAccount.id && user.name === 'Editor' && user.active));
        assert.deepEqual(Object.keys(users[0]).sort(), ['active', 'id', 'name']);
    }
    const assigneeResponse = await request('/api/v1/admin/users', 'POST', {
        email: 'assignee@example.test', name: 'Assignee test', password, role: 'User'
    }, creator);
    assert.equal(assigneeResponse.status, 201);
    const assignee = await assigneeResponse.json();
    const projectPath = `/api/v1/hierarchy/projects/${project.id}`;
    const projectBody = { name: project.name, customerId: customer.id, shortKey: 'META' };
    assert.equal((await request(projectPath, 'PUT', { ...projectBody, defaultAssigneeId: 'missing' }, creator)).status, 400);
    assert.equal((await request(projectPath, 'PUT', { ...projectBody, defaultAssignee: 'old name' }, creator)).status, 400);
    assert.equal((await request(projectPath, 'PUT', { ...projectBody, defaultAssignee: null }, creator)).status, 400);
    const setDefault = await request(projectPath, 'PUT', { ...projectBody, defaultAssigneeId: assignee.id }, creator);
    assert.equal(setDefault.status, 200);
    assert.equal((await setDefault.json()).defaultAssigneeId, assignee.id);
    const assigned = (await create(taskListPath, { title: 'Assignment default', deliverableId: deliverable.id })).data;
    assert.equal(assigned.assigneeId, assignee.id);
    assert.equal(assigned.owner, 'Assignee test');
    const unassigned = (await create(taskListPath, {
        title: 'Explicit unassigned', deliverableId: deliverable.id, assigneeId: null
    })).data;
    assert.equal(unassigned.assigneeId, null);
    assert.equal((await request(taskPath(assigned.id), 'PUT', { assigneeId: 'missing' }, editor)).status, 400);
    assert.equal((await request(taskPath(assigned.id), 'PUT', { owner: 'old name' }, editor)).status, 400);
    assert.equal((await request(taskPath(assigned.id), 'PUT', { owner: null }, editor)).status, 400);
    assert.equal((await request(taskListPath + '?owner=old', 'GET', undefined, editor)).status, 400);
    assert.equal((await request(taskListPath + '?owner=', 'GET', undefined, editor)).status, 400);
    const partial = await request(taskPath(assigned.id), 'PUT', { title: 'Assignment kept' }, editor);
    assert.equal((await partial.json()).data.assigneeId, assignee.id);
    const archive = await request(`${taskPath(assigned.id)}/archive`, 'PUT', undefined, editor);
    assert.equal((await archive.json()).data.owner, 'Assignee test');
    const restore = await request(`${taskPath(assigned.id)}/restore`, 'PUT', undefined, editor);
    assert.equal((await restore.json()).data.owner, 'Assignee test');
    assert.equal((await request(`/api/v1/admin/users/${assignee.id}`, 'PUT', {
        email: assignee.email, name: assignee.name, active: false, role: 'User'
    }, creator)).status, 200);
    const inactiveUsers = await (await request('/api/v1/assignees', 'GET', undefined, editor)).json();
    assert.equal(inactiveUsers.find(user => user.id === assignee.id).active, false);
    assert.equal((await request(taskPath(assigned.id), 'PUT', { assigneeId: assignee.id }, editor)).status, 200);
    assert.equal((await request(taskPath(unassigned.id), 'PUT', { assigneeId: assignee.id }, editor)).status, 400);
    assert.equal((await request(taskListPath, 'POST', {
        title: 'Inactive assignee', deliverableId: deliverable.id, assigneeId: assignee.id
    }, editor)).status, 400);
    assert.equal((await request(taskListPath, 'POST', {
        title: 'Inactive default', deliverableId: deliverable.id
    }, editor)).status, 400);
    assert.equal((await request(taskListPath, 'POST', {
        title: 'Override inactive default', deliverableId: deliverable.id, assigneeId: null
    }, editor)).status, 201);
    const cleared = await request(taskPath(assigned.id), 'PUT', { assigneeId: null }, editor);
    const clearedTask = (await cleared.json()).data;
    assert.equal(clearedTask.assigneeId, null);
    assert.equal(clearedTask.owner, null);
    assert.equal((await request(projectPath, 'PUT', { ...projectBody, defaultAssigneeId: null }, creator)).status, 200);

    const pageAssigneeId = roleChangeUser.id;
    const pageTasks = [];
    for (const title of ['P12 older', 'P12 tie A', 'P12 tie B']) {
        const response = await create(taskListPath, {
            title, assigneeId: pageAssigneeId, deliverableId: deliverable.id
        });
        pageTasks.push(response.data);
    }
    const tieUpdatedAt = '2026-01-02 00:00:00.0000000';
    const olderUpdatedAt = '2026-01-01 00:00:00.0000000';
    const pageDatabase = new DatabaseSync(databasePath);
    try {
        pageDatabase.prepare('UPDATE "Tasks" SET "UpdatedAt" = ? WHERE "Id" = ?')
            .run(olderUpdatedAt, pageTasks[0].id);
        for (const task of pageTasks.slice(1)) {
            pageDatabase.prepare('UPDATE "Tasks" SET "UpdatedAt" = ? WHERE "Id" = ?')
                .run(tieUpdatedAt, task.id);
        }
    } finally {
        pageDatabase.close();
    }

    const tiedIds = pageTasks.slice(1).map(task => task.id).sort();
    const expectedTaskIds = [...tiedIds, pageTasks[0].id];
    const pageQuery = `?assigneeId=${encodeURIComponent(pageAssigneeId)}`;
    const orderedResponse = await request(`${taskListPath}${pageQuery}`, 'GET', undefined, editor);
    assert.equal(orderedResponse.status, 200);
    const orderedBody = await orderedResponse.json();
    assert.deepEqual(orderedBody.data.tasks.map(task => task.id), expectedTaskIds);
    assert.deepEqual(orderedBody.data.pagination, { total: 3, returned: 3, skip: 0, take: 100 });

    const pageResponse = await request(`${taskListPath}${pageQuery}&skip=1&take=1`, 'GET', undefined, editor);
    assert.equal(pageResponse.status, 200);
    const pageBody = await pageResponse.json();
    assert.deepEqual(pageBody.data.tasks.map(task => task.id), [expectedTaskIds[1]]);
    assert.deepEqual(pageBody.data.pagination, { total: 3, returned: 1, skip: 1, take: 1 });

    // Exercise the complementary positive CSRF matrix only on fresh resources in
    // this test's temporary SQLite database; the existing fixtures remain intact.
    const csrfCustomer = await create('/api/v1/hierarchy/customers', { name: 'CSRF matrix customer' });
    const csrfProject = await create('/api/v1/hierarchy/projects', {
        name: 'CSRF matrix project', customerId: csrfCustomer.id, shortKey: 'CSRF'
    });
    const csrfDeliverable = await create('/api/v1/hierarchy/deliverables', {
        name: 'CSRF matrix deliverable', projectId: csrfProject.id, budgetHours: 8
    });
    await assertCsrfPassed(`/api/v1/hierarchy/customers/${csrfCustomer.id}`, 'PUT',
        { name: 'CSRF matrix customer updated' }, creator, 200, 'PUT hierarchy customer');
    await assertCsrfPassed(`/api/v1/hierarchy/projects/${csrfProject.id}`, 'PUT',
        { name: 'CSRF matrix project updated', customerId: csrfCustomer.id, shortKey: 'CSRF' },
        creator, 200, 'PUT hierarchy project');
    await assertCsrfPassed(`/api/v1/hierarchy/deliverables/${csrfDeliverable.id}`, 'PUT',
        { name: 'CSRF matrix deliverable updated', projectId: csrfProject.id, budgetHours: 9 },
        creator, 200, 'PUT hierarchy deliverable');
    await assertCsrfPassed(`/api/v1/hierarchy/customers/${csrfCustomer.id}/position`, 'PUT',
        { parentId: null, index: 0 }, editor, 200, 'PUT hierarchy customer position');
    await assertCsrfPassed(`/api/v1/hierarchy/projects/${csrfProject.id}/position`, 'PUT',
        { parentId: csrfCustomer.id, index: 0 }, editor, 200, 'PUT hierarchy project position');
    await assertCsrfPassed(`/api/v1/hierarchy/deliverables/${csrfDeliverable.id}/position`, 'PUT',
        { parentId: csrfProject.id, index: 0 }, editor, 200, 'PUT hierarchy deliverable position');

    const csrfTask = (await (await assertCsrfPassed('/api/v1/tasks', 'POST', {
        title: 'CSRF matrix task', deliverableId: csrfDeliverable.id
    }, editor, 201, 'POST /api/v1/tasks')).json()).data;
    await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}`, 'PUT',
        { title: 'CSRF matrix task updated' }, editor, 200, 'PUT /api/v1/tasks/{id}');
    const taskPositionPath = `/api/v1/tasks/${csrfTask.id}/position`;
    const positionAnchorResponse = await assertCsrfPassed('/api/v1/tasks', 'POST', {
        title: 'CSRF task position anchor', deliverableId: csrfDeliverable.id
    }, editor, 201, 'POST task position anchor');
    const positionAnchor = (await positionAnchorResponse.json()).data;
    await assertCsrfPassed(`/api/v1/tasks/${positionAnchor.id}/position`, 'PUT',
        { columnName: 'InProgress', subColumnName: 'Doing' }, creator, 204,
        'Admin PUT task position');
    await assertCsrfPassed(taskPositionPath, 'PUT', {
        columnName: 'InProgress', subColumnName: 'Doing', beforeTaskId: positionAnchor.id
    }, editor, 204, 'User PUT task position before another task');

    const movedTaskState = new DatabaseSync(databasePath, { readOnly: true });
    try {
        const movedTask = movedTaskState.prepare(`SELECT tasks."ColumnName", tasks."SubColumnName", taskOrder."Value"
                FROM "Tasks" AS tasks
                JOIN "TaskOrder" AS taskOrder ON taskOrder."TaskId" = tasks."Id"
                WHERE tasks."Id" = ?`).get(csrfTask.id);
        const anchorTask = movedTaskState.prepare('SELECT "Value" FROM "TaskOrder" WHERE "TaskId" = ?')
            .get(positionAnchor.id);
        assert.equal(movedTask.ColumnName, 'InProgress');
        assert.equal(movedTask.SubColumnName, 'Doing');
        assert.equal(movedTask.Value, 1024);
        assert.equal(anchorTask.Value, 2048);
    } finally {
        movedTaskState.close();
    }

    const invalidTaskPosition = await assertCsrfPassed(taskPositionPath, 'PUT',
        { columnName: 'NotAColumn', subColumnName: 'Doing' }, editor, 400,
        'PUT task position with invalid target lane');
    assert.equal((await invalidTaskPosition.json()).title, 'Invalid target lane.');
    const conflictingTaskPosition = await assertCsrfPassed(taskPositionPath, 'PUT', {
        columnName: 'InProgress', subColumnName: 'Doing', beforeTaskId: 'p12-missing-position-anchor'
    }, editor, 409, 'PUT task position with unavailable target position');
    assert.equal((await conflictingTaskPosition.json()).title, 'The target position is no longer available.');
    const unchangedTaskState = new DatabaseSync(databasePath, { readOnly: true });
    try {
        const unchangedTask = unchangedTaskState.prepare(`SELECT tasks."ColumnName", tasks."SubColumnName", taskOrder."Value"
                FROM "Tasks" AS tasks
                JOIN "TaskOrder" AS taskOrder ON taskOrder."TaskId" = tasks."Id"
                WHERE tasks."Id" = ?`).get(csrfTask.id);
        assert.equal(unchangedTask.ColumnName, 'InProgress');
        assert.equal(unchangedTask.SubColumnName, 'Doing');
        assert.equal(unchangedTask.Value, 1024);
    } finally {
        unchangedTaskState.close();
    }
    assert.equal((await request(taskPositionPath, 'PUT',
        { columnName: 'Done', subColumnName: 'Doing' })).status, 401,
        'task position requires an authenticated Admin or User');
    await assertCsrfPassed(`/api/v1/hierarchy/tasks/${csrfTask.id}/position`, 'PUT',
        { parentId: csrfDeliverable.id, index: 0 }, editor, 200, 'PUT hierarchy task position');
    const csrfComment = await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/comments`, 'POST',
        { body: '<p>CSRF matrix comment</p>' }, editor, 201, 'POST task comment');
    const csrfCommentId = (await csrfComment.json()).id;
    await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/comments/${csrfCommentId}`, 'PUT',
        { body: '<p>Updated CSRF matrix comment</p>' }, editor, 200, 'PUT task comment');
    await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/comments/${csrfCommentId}`, 'DELETE',
        undefined, editor, 204, 'DELETE task comment');

    const oversizedForm = new FormData();
    oversizedForm.append('file', new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]), 'oversized.bin');
    const oversizedResponse = await protectedRequest(base,
        `/api/v1/tasks/${csrfTask.id}/attachments`, {
            method: 'POST', headers: { Cookie: editor }, body: oversizedForm
        });
    assert.equal(oversizedResponse.status, 413,
        `oversized file: ${await oversizedResponse.clone().text()}`);
    assert.equal((await oversizedResponse.json()).title, 'Files must be 20 MB or smaller.');
    const requestLimitResponse = await oversizedRequestLimitUpload(base,
        `/api/v1/tasks/${csrfTask.id}/attachments`, editor, 20 * 1024 * 1024 + 128 * 1024 + 1);
    assert.equal(requestLimitResponse.status, 400, requestLimitResponse.body);
    assert.match(JSON.parse(requestLimitResponse.body).errors[''].join(' '), /request body too large/i);
    const attachmentsAfterOversized = await request(`/api/v1/tasks/${csrfTask.id}/attachments`,
        'GET', undefined, editor);
    assert.equal(attachmentsAfterOversized.status, 200);
    assert.deepEqual(await attachmentsAfterOversized.json(), []);

    const maximumForm = new FormData();
    maximumForm.append('file', new Blob([new Uint8Array(20 * 1024 * 1024)]), 'maximum.bin');
    const maximumResponse = await protectedRequest(base,
        `/api/v1/tasks/${csrfTask.id}/attachments`, {
            method: 'POST', headers: { Cookie: editor }, body: maximumForm
        });
    assert.equal(maximumResponse.status, process.platform === 'win32' ? 201 : 503,
        `maximum-sized upload: ${await maximumResponse.clone().text()}`);
    if (process.platform === 'win32') {
        const maximumAttachment = await maximumResponse.json();
        assert.equal(maximumAttachment.sizeBytes, 20 * 1024 * 1024);
        await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/attachments/${maximumAttachment.id}`,
            'DELETE', undefined, editor, 204, 'DELETE maximum-sized attachment');
    }

    const csrfAttachmentForm = new FormData();
    csrfAttachmentForm.append('file', new Blob(['isolated csrf matrix attachment']), 'csrf-matrix.txt');
    const csrfAttachmentResponse = await protectedRequest(base,
        `/api/v1/tasks/${csrfTask.id}/attachments`, {
            method: 'POST', headers: { Cookie: editor }, body: csrfAttachmentForm
        });
    assert.equal(csrfAttachmentResponse.status, process.platform === 'win32' ? 201 : 503,
        `POST task attachment: ${await csrfAttachmentResponse.clone().text()}`);
    if (process.platform === 'win32') {
        const csrfAttachment = await csrfAttachmentResponse.json();
        await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/attachments/${csrfAttachment.id}`, 'DELETE',
            undefined, editor, 204, 'DELETE task attachment');
    } else {
        await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/attachments/missing`, 'DELETE',
            undefined, editor, 404, 'DELETE missing task attachment');
    }

    const csrfTimeEntryResponse = await assertCsrfPassed(`/api/tasks/${csrfTask.id}/time-entries`, 'POST', {
        startTime: new Date().toISOString(), durationHours: 1, comment: 'CSRF matrix time entry'
    }, editor, 201, 'POST time entry');
    const csrfTimeEntry = await csrfTimeEntryResponse.json();
    const csrfWeekResponse = await assertCsrfPassed(`/api/tasks/${csrfTask.id}/time-entries/week`, 'POST', {
        entries: [{ startTime: new Date().toISOString(), durationHours: 2 }],
        replaceDays: [], expectedEntries: []
    }, editor, 200, 'POST atomic weekly entries');
    assert.equal((await csrfWeekResponse.json()).createdCount, 1);
    await assertCsrfPassed(`/api/tasks/${csrfTask.id}/time-entries/${csrfTimeEntry.id}`, 'PUT',
        { durationHours: 1.5, comment: 'Updated CSRF matrix time entry' }, editor, 200, 'PUT time entry');
    const periodFrom = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const periodTo = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await assertCsrfPassed('/api/time-entries/lock-period', 'POST', {
        taskIds: [csrfTask.id], from: periodFrom, to: periodTo, lockedPeriod: 'csrf-matrix'
    }, editor, 200, 'POST time-entry lock period');
    await assertCsrfPassed(`/api/tasks/${csrfTask.id}/time-entries/${csrfTimeEntry.id}/lock`, 'PUT',
        { locked: false }, editor, 200, 'PUT time-entry lock');
    await assertCsrfPassed(`/api/tasks/${csrfTask.id}/time-entries/${csrfTimeEntry.id}`, 'DELETE',
        undefined, editor, 204, 'DELETE time entry');

    const csrfEditorId = editorAccount.id;
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/leads`, 'PUT',
        { userIds: [csrfEditorId] }, creator, 200, 'PUT project-board leads');
    const csrfColumnResponse = await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/columns`, 'POST',
        { name: 'CSRF matrix column', masterColumnName: 'ToDo', showSubLanes: false },
        editor, 201, 'POST project-board column');
    const csrfColumn = await csrfColumnResponse.json();
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/columns/${csrfColumn.id}`, 'PUT',
        { name: 'CSRF matrix column updated', masterColumnName: 'ToDo', showSubLanes: false },
        editor, 200, 'PUT project-board column');
    const csrfBoard = await (await request(`/api/v1/project-boards/${csrfProject.id}`, 'GET', undefined, creator)).json();
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/columns/order`, 'PUT',
        { columnIds: csrfBoard.columns.map(column => column.id) }, editor, 204, 'PUT project-board column order');
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/tasks/${csrfTask.id}/position`, 'PUT',
        { projectBoardColumnId: csrfColumn.id }, editor, 204, 'PUT project-board task position');
    await assertCsrfPassed('/api/v1/board-wip-limits', 'PUT', {
        projectId: csrfProject.id, columnId: csrfColumn.id, lane: 'All', limit: 5
    }, editor, 200, 'PUT board WIP limit');
    const csrfInProgressColumn = csrfBoard.columns.find(column => column.masterColumnName === 'InProgress');
    assert.ok(csrfInProgressColumn, 'isolated project has its default InProgress board column');
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/tasks/${csrfTask.id}/position`, 'PUT',
        { projectBoardColumnId: csrfInProgressColumn.id }, editor, 204, 'PUT project-board task position');
    await assertCsrfPassed(`/api/v1/project-boards/${csrfProject.id}/columns/${csrfColumn.id}`, 'DELETE',
        undefined, editor, 204, 'DELETE project-board column');

    const csrfAdminUserResponse = await assertCsrfPassed('/api/v1/admin/users', 'POST', {
        email: 'csrf-matrix-user@example.test', name: 'CSRF matrix user', password, role: 'User'
    }, creator, 201, 'POST admin user');
    const csrfAdminUser = await csrfAdminUserResponse.json();
    await assertCsrfPassed(`/api/v1/admin/users/${csrfAdminUser.id}`, 'PUT', {
        email: csrfAdminUser.email, name: 'CSRF matrix user updated', role: 'User', active: true
    }, creator, 200, 'PUT admin user');
    const csrfTranslation = { category: 'Test', german: 'CSRF matrix', english: 'CSRF matrix' };
    await assertCsrfPassed('/api/v1/admin/translations/csrf.matrix', 'POST',
        csrfTranslation, creator, 201, 'POST admin translation');
    await assertCsrfPassed('/api/v1/admin/translations/csrf.matrix', 'PUT',
        { ...csrfTranslation, english: 'Updated CSRF matrix' }, creator, 200, 'PUT admin translation');
    await assertCsrfPassed('/api/v1/admin/translations/csrf.matrix', 'DELETE',
        undefined, creator, 204, 'DELETE admin translation');

    const csrfTaskType = { name: 'CSRF matrix type', color: '#123456', path: ['ToDo', 'InProgress', 'Done'] };
    await assertCsrfPassed('/api/v1/task-types', 'POST', csrfTaskType,
        creator, 201, 'POST task type');
    await assertCsrfPassed('/api/v1/task-types?name=CSRF%20matrix%20type', 'PUT',
        { ...csrfTaskType, name: 'CSRF matrix type updated' }, creator, 200, 'PUT task type');
    await assertCsrfPassed('/api/v1/task-types?name=CSRF%20matrix%20type%20updated', 'DELETE',
        undefined, creator, 204, 'DELETE task type');
    assert.equal((await request('/api/v1/task-types/import', 'POST', {
        types: [{ name: 'Local only', color: '#654321', path: ['ToDo', 'Done'] }]
    }, creator)).status, 405, 'browser-local task-type import is no longer available');

    const csrfTag = { name: 'CSRF tag', color: '#123456', sortOrder: 0 };
    await assertCsrfPassed('/api/v1/tags', 'POST', csrfTag, creator, 201, 'POST tag');
    await assertCsrfPassed('/api/v1/tags?name=CSRF%20tag', 'PUT',
        { ...csrfTag, color: '#654321' }, creator, 200, 'PUT tag');
    await assertCsrfPassed('/api/v1/tags/import', 'POST', {
        configurations: [{ name: 'CSRF imported tag', color: '#123456', sortOrder: 0 }]
    }, creator, 200, 'POST tag import');
    await assertCsrfPassed('/api/v1/tags?name=CSRF%20tag', 'DELETE', undefined, creator, 204, 'DELETE tag');
    await assertCsrfPassed('/api/v1/tags?name=CSRF%20imported%20tag', 'DELETE',
        undefined, creator, 204, 'DELETE imported tag');

    const preservedTaskTags = JSON.stringify(['Task-only historical tag']);
    const beforeLegacyImport = new DatabaseSync(databasePath);
    try {
        beforeLegacyImport.prepare('UPDATE "Tasks" SET "Tags" = ?, "TagsJson" = ? WHERE "Id" = ?')
            .run(preservedTaskTags, preservedTaskTags, created.id);
    } finally {
        beforeLegacyImport.close();
    }
    assert.equal((await request('/api/v1/tags/import', 'POST', {
        configurations: [{ name: 'Old tag', color: '#123456', sortOrder: 0 }]
    }, editor)).status, 403);
    const legacyImport = await request('/api/v1/tags/import', 'POST', {
        configurations: [{ name: 'Old tag', color: '#123456', sortOrder: 0 }]
    }, creator);
    assert.equal(legacyImport.status, 200, await legacyImport.clone().text());
    const repeatedLegacyImport = await request('/api/v1/tags/import', 'POST', {
        configurations: [{ name: 'Old tag', color: '#123456', sortOrder: 0 }]
    }, creator);
    assert.equal(repeatedLegacyImport.status, 200, await repeatedLegacyImport.clone().text());
    const rejectedBatch = await request('/api/v1/tags/import', 'POST', {
        configurations: [
            { name: 'Atomic rejected tag', color: '#abcdef', sortOrder: 0 },
            { name: 'Old tag', color: '#ffffff', sortOrder: 0 }
        ]
    }, creator);
    assert.equal(rejectedBatch.status, 409);
    const rejectedDetails = await rejectedBatch.text();
    assert.ok(rejectedDetails, 'Import conflict response must identify the conflicting tags.');
    assert.deepEqual(JSON.parse(rejectedDetails).conflictingNames, ['Old tag']);
    const sharedTagsResponse = await request('/api/v1/tags', 'GET', undefined, creator);
    const sharedTagsBody = await sharedTagsResponse.text();
    assert.ok(sharedTagsBody, `Shared tag response is empty (HTTP ${sharedTagsResponse.status}).`);
    const sharedTagsAfterLegacyImport = JSON.parse(sharedTagsBody);
    assert.equal(sharedTagsAfterLegacyImport.filter(tag => tag.name === 'Old tag').length, 1);
    assert.equal(sharedTagsAfterLegacyImport.find(tag => tag.name === 'Old tag').color, '#123456');
    assert.ok(!sharedTagsAfterLegacyImport.some(tag => tag.name === 'Atomic rejected tag'));
    const afterLegacyImport = new DatabaseSync(databasePath);
    try {
        assert.equal(afterLegacyImport.prepare(
            'SELECT "TagsConfigJson" FROM "BoardConfigs" WHERE "Id" = ?'
        ).get('legacy-tags-config').TagsConfigJson, rawLegacyTags);
        const preservedTags = afterLegacyImport.prepare(
            'SELECT "Tags", "TagsJson" FROM "Tasks" WHERE "Id" = ?'
        ).get(created.id);
        assert.equal(preservedTags.Tags, preservedTaskTags);
        assert.equal(preservedTags.TagsJson, preservedTaskTags);
    } finally {
        afterLegacyImport.close();
    }

    const billingExport = await assertCsrfPassed('/api/v1/billing-report/export', 'POST', {
        title: 'CSRF matrix', metadata: [], summary: [], headers: ['Task'], rows: [['CSRF matrix task']]
    }, editor, 200, 'POST billing-report export');
    assert.match(billingExport.headers.get('content-type') || '', /spreadsheetml/);
    const taskTableExport = await assertCsrfPassed('/api/v1/task-table/export', 'POST', {
        headers: ['Task'], rows: [['CSRF matrix task']]
    }, editor, 200, 'POST task-table export');
    assert.match(taskTableExport.headers.get('content-type') || '', /spreadsheetml/);

    const missingWriteId = 'p12-characterization-missing-write';
    await assertTaskNotFound(await request(taskPath(missingWriteId), 'PUT', { title: 'Missing task' }, editor),
        'PUT missing task');
    await assertTaskNotFound(await request(`${taskPath(missingWriteId)}/archive`, 'PUT', undefined, editor),
        'PUT archive missing task');
    await assertTaskNotFound(await request(`${taskPath(missingWriteId)}/restore`, 'PUT', undefined, editor),
        'PUT restore missing task');

    const archiveResponse = await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/archive`, 'PUT', undefined,
        creator, 200, 'Admin archives User-created task');
    const archiveBody = await archiveResponse.json();
    assert.deepEqual(Object.keys(archiveBody).sort(), ['data', 'success']);
    assert.equal(archiveBody.success, true);
    assert.equal(archiveBody.data.id, csrfTask.id);
    assert.equal(archiveBody.data.isArchived, true);
    assert.equal(archiveBody.data.userId, editorAccount.id);
    const archivedIds = (await (await request('/api/v1/tasks?archived=true', 'GET', undefined, editor)).json())
        .data.tasks.map(task => task.id);
    const activeIds = (await (await request('/api/v1/tasks?archived=false', 'GET', undefined, editor)).json())
        .data.tasks.map(task => task.id);
    assert.ok(archivedIds.includes(csrfTask.id));
    assert.ok(!activeIds.includes(csrfTask.id));

    const restoreResponse = await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}/restore`, 'PUT', undefined,
        editor, 200, 'User restores archived task');
    const restoreBody = await restoreResponse.json();
    assert.deepEqual(Object.keys(restoreBody).sort(), ['data', 'success']);
    assert.equal(restoreBody.success, true);
    assert.equal(restoreBody.data.id, csrfTask.id);
    assert.equal(restoreBody.data.isArchived, false);
    const activeAfterRestore = (await (await request('/api/v1/tasks?archived=false', 'GET', undefined, editor)).json())
        .data.tasks.map(task => task.id);
    const archivedAfterRestore = (await (await request('/api/v1/tasks?archived=true', 'GET', undefined, editor)).json())
        .data.tasks.map(task => task.id);
    assert.ok(activeAfterRestore.includes(csrfTask.id));
    assert.ok(!archivedAfterRestore.includes(csrfTask.id));

    await assertCsrfPassed(`/api/v1/tasks/${csrfTask.id}`, 'DELETE', undefined,
        editor, 200, 'DELETE task');

    const unsafeHtml = '<p><strong>Legacy</strong><script>alert(1)</script><img src="/image" onerror="alert(1)"></p>';
    const attachmentContent = Buffer.from([0, 1, 2, 255]);
    const legacy = new DatabaseSync(databasePath);
    try {
        legacy.prepare('UPDATE "Tasks" SET "Description" = ? WHERE "Id" = ?').run(unsafeHtml, created.id);
        legacy.prepare(`INSERT INTO "TaskComments" ("Id", "TaskId", "UserId", "Body", "CreatedAt", "UpdatedAt")
            VALUES (?, ?, ?, ?, ?, ?)`).run('legacy-comment', created.id, created.userId, unsafeHtml,
            '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z');
        legacy.prepare(`INSERT INTO "TaskAttachments"
            ("Id", "TaskId", "FileName", "SizeBytes", "IsInlineImage", "CreatedAt", "CreatedByUserId", "Content")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('backup-attachment', created.id, 'backup.bin',
            attachmentContent.length, 0, '2026-12-01T10:00:00Z', created.userId, attachmentContent);
    } finally {
        legacy.close();
    }
    const invalidUpdate = await request(taskPath(created.id), 'PUT', {
        title: 'P12 rejected title', deliverableId: 'missing-deliverable'
    }, editor);
    assert.equal(invalidUpdate.status, 400);
    assert.deepEqual(await invalidUpdate.json(), {
        success: false,
        error: { code: 'INVALID_DELIVERABLE', message: 'A valid deliverable is required.' }
    });
    const unchangedAfterRejectedUpdate = await request(taskPath(created.id), 'GET', undefined, editor);
    assert.equal(unchangedAfterRejectedUpdate.status, 200);
    assert.equal((await unchangedAfterRejectedUpdate.json()).data.title, 'Metadata task');
    await assertTaskNotFound(await request(taskPath('p12-characterization-missing-update'), 'PUT',
        { title: 'Missing task' }, editor), 'PUT missing task');

    const updatedResponse = await request(taskPath(created.id), 'PUT', { title: 'Changed', userId: 'spoofed' }, editor);
    assert.equal(updatedResponse.status, 200, await updatedResponse.clone().text());
    const updatedBody = await updatedResponse.json();
    assert.deepEqual(Object.keys(updatedBody).sort(), ['data', 'success']);
    assert.equal(updatedBody.success, true);
    const updated = updatedBody.data;
    assert.equal(updated.title, 'Changed');
    for (const task of [
        updated,
        (await (await request(`/api/v1/tasks/${created.id}`, 'GET', undefined, editor)).json()).data,
        (await (await request('/api/v1/tasks', 'GET', undefined, editor)).json()).data.tasks[0]
    ]) {
        assert.equal(task.userId, created.userId);
        assert.equal(task.createdBy, created.createdBy);
        assert.equal(task.createdAt.replace(/Z$/, ''), created.createdAt.replace(/Z$/, ''));
        assert.equal(task.user, undefined);
        assert.match(task.description, /<strong>Legacy<\/strong>/);
        assert.doesNotMatch(task.description, /script|onerror/);
    }
    const comments = await (await request(`/api/v1/tasks/${created.id}/comments`, 'GET', undefined, editor)).json();
    assert.match(comments[0].body, /<strong>Legacy<\/strong>/);
    assert.doesNotMatch(comments[0].body, /script|onerror/);
    const unchangedLegacy = new DatabaseSync(databasePath);
    try {
        assert.equal(unchangedLegacy.prepare('SELECT "Description" FROM "Tasks" WHERE "Id" = ?').get(created.id).Description, unsafeHtml);
    } finally {
        unchangedLegacy.close();
    }
    const deactivate = await request(`/api/v1/admin/users/${editorAccount.id}`, 'PUT', {
        email: 'editor@example.test', name: 'Editor', role: 'User', active: false
    }, creator);
    assert.equal(deactivate.status, 200, await deactivate.clone().text());
    assert.equal((await request('/api/v1/auth/user', 'GET', undefined, editor)).status, 401);
    assert.equal((await request('/api/v1/auth/login', 'POST', {
        email: 'editor@example.test', password
    })).status, 403);
    const backupResponse = await request('/api/v1/admin/database/backups', 'POST', undefined, creator);
    assert.equal(backupResponse.status, 200, await backupResponse.clone().text());
    const backupResult = await backupResponse.json();
    assert.match(backupResult.fileName, /^prkanban-\d{8}-\d{6}-[a-f0-9]{32}\.db$/);
    assert.ok(backupResult.createdAt);
    assert.deepEqual(Object.keys(backupResult).sort(), ['createdAt', 'fileName']);
    const backupPath = join(backupDirectory, backupResult.fileName);
    const backup = new DatabaseSync(backupPath, { readOnly: true });
    try {
        assert.equal(backup.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
        assert.equal(backup.prepare('SELECT "Title" FROM "Tasks" WHERE "Id" = ?').get(created.id).Title, 'Changed');
        assert.deepEqual(Buffer.from(backup.prepare('SELECT "Content" FROM "TaskAttachments" WHERE "Id" = ?')
            .get('backup-attachment').Content), attachmentContent);
    } finally {
        backup.close();
    }
    const accounts = new DatabaseSync(databasePath);
    try {
        const creatorId = accounts.prepare('SELECT "Id" FROM "AspNetUsers" WHERE "Email" = ?').get('creator@example.test').Id;
        accounts.prepare('INSERT INTO "AspNetUserClaims" ("UserId", "ClaimType", "ClaimValue") VALUES (?, ?, ?)')
            .run(creatorId, 'prkanban:disabled', 'true');
    } finally {
        accounts.close();
    }
    assert.equal((await request('/api/v1/auth/user', 'GET', undefined, creator)).status, 401);
    assert.notEqual(bootstrapAdmin(databasePath, 'creator@example.test').status, 0);
    const recovery = bootstrapAdmin(databasePath, 'recovery@example.test');
    assert.equal(recovery.status, 0, recovery.stdout + recovery.stderr);
    const recovered = await login('recovery@example.test');
    assert.equal((await request(`/api/v1/tasks/${created.id}`, 'GET', undefined, recovered)).status, 200);
    const exited = once(child, 'exit');
    child.kill();
    await exited;
    await start(backupPath, 'Production', '127.0.0.1');
    assert.equal((await request('/swagger/v1/swagger.json')).status, 404);
    assert.equal((await request('/swagger/index.html')).status, 404);
    const productionPreflight = await fetch(`${base}/api/v1/tasks`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'GET' }
    });
    assert.equal(productionPreflight.headers.get('access-control-allow-origin'), null);
    const productionCrossOrigin = await fetch(`${base}/api/v1/auth/user`, {
        headers: { Origin: 'http://localhost:3000' }
    });
    assert.equal(productionCrossOrigin.headers.get('access-control-allow-origin'), null);
    const proxiedLogin = await forwardedLogin();
    assert.equal(proxiedLogin.status, 200);
    const proxiedCookie = proxiedLogin.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Identity.Application='));
    assert.match(proxiedCookie, /;\s*secure(?:;|$)/i);
    assert.match(proxiedCookie, /;\s*httponly(?:;|$)/i);
    assert.match(proxiedCookie, /;\s*samesite=lax(?:;|$)/i);
    const restored = await login('creator@example.test');
    assert.equal((await request('/api/v1/auth/register', 'POST', {
        email: 'blocked-production@example.test', password, confirmPassword: password
    })).status, 403);
    const restoredTask = await request(`/api/v1/tasks/${created.id}`, 'GET', undefined, restored);
    assert.equal(restoredTask.status, 200);
    assert.equal((await restoredTask.json()).data.title, 'Changed');
    const restoredAttachment = await request(`/api/v1/tasks/${created.id}/attachments/backup-attachment/content`,
        'GET', undefined, restored);
    assert.equal(restoredAttachment.status, 200);
    assert.deepEqual(Buffer.from(await restoredAttachment.arrayBuffer()), attachmentContent);
    const broken = new DatabaseSync(backupPath);
    try {
        broken.exec('ALTER TABLE "Tasks" RENAME TO "TestBrokenTasks"');
    } finally {
        broken.close();
    }
    const failed = await request('/api/v1/tasks', 'GET', undefined, restored);
    assert.equal(failed.status, 500);
    assert.equal(failed.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(failed.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(failed.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(failed.headers.get('content-type'), /^application\/problem\+json/);
    const problem = await failed.text();
    assert.doesNotMatch(problem, /SqliteException|no such table|stack trace|TestBrokenTasks/i);
    assert.doesNotMatch(problem, /backup\.db/i);
    assert.equal(JSON.parse(problem).status, 500);
    const htmlAccept = await fetch(`${base}/api/v1/tasks`, {
        headers: { Cookie: restored, Accept: 'text/html' }
    });
    assert.equal(htmlAccept.status, 500);
    assert.match(htmlAccept.headers.get('content-type'), /^application\/problem\+json/);
    assert.equal((await htmlAccept.json()).status, 500);
});

test('shared board settings migrate, persist across users and restart, and validate their scope', async t => {
    const build = spawnSync('dotnet', ['build', join(backend, 'PrKanban.Backend.csproj'), '--no-restore'], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    buildBootstrap();

    const dir = await mkdtemp(join(tmpdir(), 'prkanban-wip-test-'));
    const databasePath = join(dir, 'test.db');
    const port = await unusedPort();
    const base = `http://127.0.0.1:${port}`;
    let child;
    let output = '';

    async function stop() {
        if (child && child.exitCode === null) {
            const exited = once(child, 'exit');
            child.kill();
            await exited;
        }
        child = null;
    }

    t.after(async () => {
        await stop();
        await rm(dir, { recursive: true, force: true });
    });

    async function start() {
        output = '';
        child = spawn('dotnet', [dll], {
            cwd: backend,
            env: {
                ...process.env,
                ASPNETCORE_ENVIRONMENT: 'Development',
                ASPNETCORE_URLS: base,
                Logging__LogLevel__Default: 'Warning',
                ConnectionStrings__DefaultConnection: `Data Source=${databasePath};Default Timeout=15`,
                Backups__Directory: ''
            },
            stdio: ['ignore', 'pipe', 'pipe']
        });
        child.stdout.on('data', data => { output += data.toString(); });
        child.stderr.on('data', data => { output += data.toString(); });
        for (let i = 0; i < 100; i++) {
            if (child.exitCode !== null) throw new Error(`Backend exited: ${output}`);
            try {
                const response = await fetch(`${base}/api/v1/board-wip-limits`);
                if (response.status === 401) return;
            } catch {
                // The server is still starting.
            }
            await new Promise(resolveWait => setTimeout(resolveWait, 100));
        }
        throw new Error(`Backend did not start: ${output}`);
    }

    async function request(path, { method = 'GET', body, cookie } = {}) {
        return protectedRequest(base, path, {
            method,
            headers: {
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...(cookie ? { Cookie: cookie } : {})
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
    }

    async function login(email) {
        const response = await request('/api/v1/auth/login', {
            method: 'POST', body: { email, password: 'TestPass123' }
        });
        assert.equal(response.status, 200, `${await response.clone().text()}\n${output}`);
        const cookie = response.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Identity.Application='));
        assert.ok(cookie);
        return cookie.split(';')[0];
    }

    async function put(cookie, body) {
        return request('/api/v1/board-wip-limits', { method: 'PUT', cookie, body });
    }

    const before = new DatabaseSync(databasePath);
    before.exec(`
        CREATE TABLE "__EFMigrationsHistory" ("MigrationId" TEXT PRIMARY KEY, "ProductVersion" TEXT NOT NULL);
        CREATE TABLE "AspNetRoles" ("Id" TEXT PRIMARY KEY, "Name" TEXT, "NormalizedName" TEXT, "ConcurrencyStamp" TEXT);
        CREATE TABLE "AspNetUsers" (
            "Id" TEXT PRIMARY KEY, "FullName" TEXT, "ProfilePictureUrl" TEXT, "CreatedAt" TEXT NOT NULL,
            "UpdatedAt" TEXT NOT NULL, "LastLoginAt" TEXT, "UserName" TEXT, "NormalizedUserName" TEXT,
            "Email" TEXT, "NormalizedEmail" TEXT, "EmailConfirmed" INTEGER NOT NULL, "PasswordHash" TEXT,
            "SecurityStamp" TEXT, "ConcurrencyStamp" TEXT, "PhoneNumber" TEXT, "PhoneNumberConfirmed" INTEGER NOT NULL,
            "TwoFactorEnabled" INTEGER NOT NULL, "LockoutEnd" TEXT, "LockoutEnabled" INTEGER NOT NULL,
            "AccessFailedCount" INTEGER NOT NULL);
        CREATE TABLE "AspNetUserRoles" ("UserId" TEXT NOT NULL, "RoleId" TEXT NOT NULL, PRIMARY KEY ("UserId", "RoleId"));
        CREATE TABLE "AspNetUserClaims" ("Id" INTEGER PRIMARY KEY AUTOINCREMENT, "UserId" TEXT NOT NULL, "ClaimType" TEXT, "ClaimValue" TEXT);
        CREATE TABLE "AspNetRoleClaims" ("Id" INTEGER PRIMARY KEY AUTOINCREMENT, "RoleId" TEXT NOT NULL, "ClaimType" TEXT, "ClaimValue" TEXT);
        CREATE TABLE "AppTranslations" ("Key" TEXT PRIMARY KEY, "Category" TEXT NOT NULL, "German" TEXT NOT NULL, "English" TEXT NOT NULL);
        CREATE TABLE "Tasks" ("Id" TEXT PRIMARY KEY, "TaskType" TEXT);
        INSERT INTO "Tasks" VALUES ('legacy-task', 'Legacy / Support'), ('untyped-task', NULL);
        CREATE TABLE "Customers" ("Id" TEXT PRIMARY KEY, "Name" TEXT NOT NULL);
        CREATE TABLE "Projects" ("Id" TEXT PRIMARY KEY, "Name" TEXT NOT NULL, "CustomerId" TEXT NOT NULL,
            FOREIGN KEY ("CustomerId") REFERENCES "Customers" ("Id"));
        CREATE TABLE "ProjectBoardColumns" ("Id" TEXT PRIMARY KEY, "ProjectId" TEXT NOT NULL, "Name" TEXT NOT NULL,
            "MasterColumnName" TEXT NOT NULL, "SortOrder" INTEGER NOT NULL, "ShowSubLanes" INTEGER NOT NULL,
            FOREIGN KEY ("ProjectId") REFERENCES "Projects" ("Id") ON DELETE CASCADE);
    `);
    const migrations = (await readdir(join(backend, 'Migrations')))
        .filter(name => /^\d{14}_.*\.cs$/.test(name) && !name.endsWith('.Designer.cs') &&
            !name.endsWith('_AddSharedBoardWipLimits.cs') && !name.endsWith('_AddSharedTaskTypes.cs') &&
            !name.endsWith('_AddTaskComments.cs'));
    const record = before.prepare('INSERT INTO "__EFMigrationsHistory" VALUES (?, ?)');
    for (const migration of migrations) record.run(migration.slice(0, -3), '10.0.15');
    before.close();

    await start();
    assert.equal((await request('/api/v1/board-wip-limits')).status, 401);
    const bootstrap = bootstrapAdmin(databasePath, 'one@example.test');
    assert.equal(bootstrap.status, 0, bootstrap.stdout + bootstrap.stderr);
    const first = await login('one@example.test');
    assert.equal((await request('/api/v1/admin/database/backups', { method: 'POST', cookie: first })).status, 503);
    const createSecond = await request('/api/v1/admin/users', { method: 'POST', cookie: first, body: {
        email: 'two@example.test', name: 'Second user', password: 'TestPass123', role: 'User'
    } });
    assert.equal(createSecond.status, 201, await createSecond.clone().text());
    const second = await login('two@example.test');

    const commentsUrl = '/api/v1/tasks/legacy-task/comments';
    assert.equal((await request(commentsUrl)).status, 401);
    assert.equal((await request('/api/v1/tasks/missing/comments', { cookie: first })).status, 404);
    assert.equal((await request(commentsUrl, { method: 'POST', cookie: first, body: { body: '<p>&nbsp;</p>' } })).status, 400);
    assert.equal((await request(commentsUrl, { method: 'POST', cookie: first, body: { body: '<script>alert(1)</script>' } })).status, 400);
    const createdResponse = await request(commentsUrl, { method: 'POST', cookie: first, body: {
        body: '<p><strong>Hello</strong><script>alert(1)</script><img src="/api/v1/tasks/legacy-task/attachments/image/content" width="100" onerror="alert(1)"></p>'
    } });
    assert.equal(createdResponse.status, 201);
    const comment = await createdResponse.json();
    assert.ok(createdResponse.headers.get('location').endsWith(comment.id));
    assert.equal(comment.createdAt, comment.updatedAt);
    assert.match(comment.body, /<strong>Hello<\/strong>/);
    assert.match(comment.body, /width="100"/);
    assert.doesNotMatch(comment.body, /script|onerror/);
    let sharedComments = await (await request(commentsUrl, { cookie: second })).json();
    assert.equal(sharedComments.length, 1);
    assert.equal(sharedComments[0].id, comment.id);
    assert.equal((await request(`/api/v1/tasks/other/comments/${comment.id}`, { cookie: second })).status, 404);
    const edited = await request(`${commentsUrl}/${comment.id}`, {
        method: 'PUT', cookie: second, body: { body: '<p><em>Edited</em></p>' }
    });
    assert.equal(edited.status, 200);
    const editedComment = await edited.json();
    assert.equal(editedComment.userId, comment.userId);
    assert.equal(editedComment.createdAt, comment.createdAt);
    assert.match(editedComment.body, /<em>Edited<\/em>/);

    const typesUrl = '/api/v1/task-types';
    const getTypes = async cookie => (await (await request(typesUrl, { cookie })).json());
    const saveType = async (cookie, name, body) => request(`${typesUrl}?name=${encodeURIComponent(name)}`, {
        method: 'PUT', cookie, body
    });
    const deleteType = async (cookie, name) => request(`${typesUrl}?name=${encodeURIComponent(name)}`, {
        method: 'DELETE', cookie
    });
    assert.equal((await request(typesUrl)).status, 401);
    let types = await getTypes(second);
    assert.deepEqual(types.find(type => type.name === 'Legacy / Support').path,
        ['ToDo', 'Analysis', 'InProgress', 'Done']);
    assert.ok(types.some(type => type.name === 'Task'));
    assert.ok(types.some(type => type.name === 'Installation'));
    const custom = { name: 'New / Type', color: '#123456', path: ['ToDo', 'InProgress', 'Done'] };
    assert.equal((await request(typesUrl, { method: 'POST', cookie: second, body: custom })).status, 403);
    assert.equal((await request(typesUrl, { method: 'POST', cookie: first, body: custom })).status, 201);
    assert.equal((await request(typesUrl, { method: 'POST', cookie: first, body: custom })).status, 409);
    assert.equal((await getTypes(second)).find(type => type.name === custom.name).color, '#123456');
    types = await getTypes(second);
    assert.ok(types.some(type => type.name === 'Legacy / Support'));
    assert.equal((await deleteType(first, 'Legacy / Support')).status, 409);
    assert.equal((await saveType(first, 'Legacy / Support', {
        name: 'Renamed / Legacy', color: '#abcdef', path: ['ToDo', 'Done']
    })).status, 200);
    const checkDb = new DatabaseSync(databasePath);
    assert.equal(checkDb.prepare('SELECT "TaskType" FROM "Tasks" WHERE "Id" = ?').get('legacy-task').TaskType, 'Renamed / Legacy');
    assert.equal(checkDb.prepare('SELECT COUNT(*) AS count FROM "Tasks"').get().count, 2);
    checkDb.close();
    assert.equal((await deleteType(first, 'Renamed / Legacy')).status, 409);
    assert.equal((await deleteType(first, custom.name)).status, 204);

    const db = new DatabaseSync(databasePath);
    db.exec(`PRAGMA foreign_keys = ON;
        INSERT INTO "Customers" ("Id", "Name") VALUES ('customer', 'Customer');
        INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES
            ('project1', 'Project 1', 'customer'), ('project2', 'Project 2', 'customer');
        INSERT INTO "ProjectBoardColumns" ("Id", "ProjectId", "Name", "MasterColumnName", "SortOrder", "ShowSubLanes") VALUES
            ('column1', 'project1', 'One', 'InProgress', 1, 0),
            ('column2', 'project2', 'Two', 'InProgress', 1, 1);`);
    db.close();

    let limits = (await (await request('/api/v1/board-wip-limits', { cookie: first })).json()).limits;
    assert.deepEqual(limits, { ToDo: 5, Analysis: 4, InProgress: 3 });
    for (const body of [
        { projectId: null, columnId: 'ToDo', lane: 'Doing', limit: 7 },
        { projectId: null, columnId: 'ToDo', lane: 'Done', limit: 2 },
        { projectId: 'project1', columnId: 'column1', lane: 'All', limit: 4 },
        { projectId: 'project2', columnId: 'column2', lane: 'Doing', limit: 8 },
        { projectId: 'project2', columnId: 'column2', lane: 'Done', limit: 9 }
    ]) assert.equal((await put(first, body)).status, 200);

    for (const body of [
        { projectId: 'project2', columnId: 'column1', lane: 'All', limit: 1 },
        { projectId: 'project1', columnId: 'column1', lane: 'Doing', limit: 1 },
        { projectId: null, columnId: 'ToDo', lane: 'All', limit: 1 },
        { projectId: null, columnId: 'ToDo', lane: 'Doing', limit: -1 },
        { projectId: null, columnId: 'ToDo', lane: 'Doing' }
    ]) assert.equal((await put(first, body)).status, 400);

    limits = (await (await request('/api/v1/board-wip-limits', { cookie: second })).json()).limits;
    assert.equal(limits.ToDo, 7);
    assert.equal(limits['ToDo:Done'], 2);
    assert.equal(limits['project:project1:column1:All'], 4);
    assert.equal(limits['project:project2:column2:Doing'], 8);
    assert.equal(limits['project:project2:column2:Done'], 9);
    assert.equal((await put(second, { projectId: null, columnId: 'ToDo', lane: 'Doing', limit: null })).status, 200);
    await stop();
    await start();
    const afterRestart = await login('one@example.test');
    sharedComments = await (await request(commentsUrl, { cookie: afterRestart })).json();
    assert.equal(sharedComments[0].id, comment.id);
    assert.equal((await request(`${commentsUrl}/${comment.id}`, { method: 'DELETE', cookie: afterRestart })).status, 204);
    assert.equal((await request(`${commentsUrl}/${comment.id}`, { method: 'DELETE', cookie: afterRestart })).status, 404);
    types = await getTypes(afterRestart);
    assert.ok(types.some(type => type.name === 'Renamed / Legacy' && type.color === '#abcdef'));
    assert.ok(!types.some(type => type.name === custom.name));
    limits = (await (await request('/api/v1/board-wip-limits', { cookie: afterRestart })).json()).limits;
    assert.equal(limits.ToDo, null);
    assert.equal(limits['project:project1:column1:All'], 4);
    assert.equal(limits['project:project2:column2:Doing'], 8);

    const cleanupDb = new DatabaseSync(databasePath);
    cleanupDb.exec(`PRAGMA foreign_keys = ON; DELETE FROM "ProjectBoardColumns" WHERE "Id" = 'column1';`);
    cleanupDb.close();
    limits = (await (await request('/api/v1/board-wip-limits', { cookie: afterRestart })).json()).limits;
    assert.equal(Object.hasOwn(limits, 'project:project1:column1:All'), false);
    assert.equal(limits['project:project2:column2:Doing'], 8);

    assert.equal((await request(commentsUrl, { method: 'POST', cookie: afterRestart, body: { body: 'Cascade test' } })).status, 201);
    const cascadeDb = new DatabaseSync(databasePath);
    cascadeDb.exec(`PRAGMA foreign_keys = ON; DELETE FROM "Tasks" WHERE "Id" = 'legacy-task';`);
    assert.equal(cascadeDb.prepare('SELECT COUNT(*) AS count FROM "TaskComments"').get().count, 0);
    cascadeDb.close();
});
