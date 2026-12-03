import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dll = join(backend, 'bin', 'Debug', 'net10.0', 'PrKanban.Backend.dll');

async function unusedPort() {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    await new Promise(resolveClose => server.close(resolveClose));
    return port;
}

test('task creation metadata identifies the creator and survives another user editing', async t => {
    const build = spawnSync('dotnet', ['build', join(backend, 'PrKanban.Backend.csproj'), '--no-restore'], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    const schema = spawnSync('dotnet', ['ef', 'dbcontext', 'script', '--project',
        join(backend, 'PrKanban.Backend.csproj'), '--no-build'], { encoding: 'utf8' });
    if (schema.status !== 0 && /dotnet-ef|Could not execute/i.test(schema.stdout + schema.stderr)) {
        t.skip('dotnet-ef is required to generate the isolated schema');
        return;
    }
    assert.equal(schema.status, 0, schema.stdout + schema.stderr);
    const dir = await mkdtemp(join(tmpdir(), 'prkanban-creator-test-'));
    const databasePath = join(dir, 'test.db');
    const initialDb = new DatabaseSync(databasePath);
    initialDb.exec(schema.stdout);
    initialDb.exec('CREATE TABLE "__EFMigrationsHistory" ("MigrationId" TEXT PRIMARY KEY, "ProductVersion" TEXT NOT NULL)');
    const record = initialDb.prepare('INSERT INTO "__EFMigrationsHistory" VALUES (?, ?)');
    for (const migration of await readdir(join(backend, 'Migrations'))) {
        if (/^\d{14}_.*\.cs$/.test(migration) && !migration.endsWith('.Designer.cs'))
            record.run(migration.slice(0, -3), '10.0.15');
    }
    initialDb.close();
    const base = `http://127.0.0.1:${await unusedPort()}`;
    const child = spawn('dotnet', [dll], {
        cwd: backend,
        env: {
            ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ASPNETCORE_URLS: base,
            Logging__LogLevel__Default: 'Warning', ConnectionStrings__DefaultConnection: `Data Source=${databasePath}`
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', data => { output += data.toString(); });
    child.stderr.on('data', data => { output += data.toString(); });
    t.after(async () => {
        if (child.exitCode === null) {
            const exited = once(child, 'exit');
            child.kill();
            await exited;
        }
        await rm(dir, { recursive: true, force: true });
    });
    for (let i = 0; i < 100; i++) {
        if (child.exitCode !== null) throw new Error(`Backend exited: ${output}`);
        try {
            if ((await fetch(`${base}/api/v1/tasks`)).status === 401) break;
        } catch { /* Waiting for startup. */ }
        if (i === 99) throw new Error(`Backend did not start: ${output}`);
        await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
    async function request(path, method = 'GET', body, cookie) {
        const response = await fetch(`${base}${path}`, {
            method,
            headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
        return response;
    }
    const password = 'TestPass123';
    for (const email of ['creator@example.test', 'editor@example.test']) {
        const response = await request('/api/v1/auth/register', 'POST', { email, password, confirmPassword: password });
        assert.equal(response.status, 200, await response.text());
    }
    const db = new DatabaseSync(databasePath);
    db.exec(`INSERT OR IGNORE INTO "AspNetUserRoles" ("UserId", "RoleId")
        SELECT u."Id", r."Id" FROM "AspNetUsers" u, "AspNetRoles" r
        WHERE u."Email" = 'creator@example.test' AND r."Name" = 'Admin';`);
    db.close();
    async function login(email) {
        const response = await request('/api/v1/auth/login', 'POST', { email, password });
        assert.equal(response.status, 200, await response.clone().text());
        return response.headers.getSetCookie().find(value => value.startsWith('.AspNetCore.Identity.Application=')).split(';')[0];
    }
    const creator = await login('creator@example.test');
    const editor = await login('editor@example.test');
    async function create(path, body) {
        const response = await request(path, 'POST', body, creator);
        assert.equal(response.status, 201, await response.clone().text());
        return response.json();
    }
    const customer = await create('/api/v1/hierarchy/customers', { name: 'Customer' });
    const project = await create('/api/v1/hierarchy/projects', { name: 'Project', customerId: customer.id, shortKey: 'META' });
    const deliverable = await create('/api/v1/hierarchy/deliverables', { name: 'Deliverable', projectId: project.id, budgetHours: 0 });
    const created = (await create('/api/v1/tasks', {
        title: 'Metadata task', deliverableId: deliverable.id, userId: 'spoofed'
    })).data;
    assert.equal(created.createdBy, 'creator');
    assert.notEqual(created.userId, 'spoofed');
    assert.ok(created.createdAt);
    assert.equal(created.user, undefined);
    const updatedResponse = await request(`/api/v1/tasks/${created.id}`, 'PUT', { title: 'Changed', userId: 'spoofed' }, editor);
    assert.equal(updatedResponse.status, 200, await updatedResponse.clone().text());
    const updated = (await updatedResponse.json()).data;
    for (const task of [
        updated,
        (await (await request(`/api/v1/tasks/${created.id}`, 'GET', undefined, editor)).json()).data,
        (await (await request('/api/v1/tasks', 'GET', undefined, editor)).json()).data.tasks[0]
    ]) {
        assert.equal(task.userId, created.userId);
        assert.equal(task.createdBy, created.createdBy);
        assert.equal(task.createdAt.replace(/Z$/, ''), created.createdAt.replace(/Z$/, ''));
        assert.equal(task.user, undefined);
    }
});

test('shared board settings migrate, persist across users and restart, and validate their scope', async t => {
    const build = spawnSync('dotnet', ['build', join(backend, 'PrKanban.Backend.csproj'), '--no-restore'], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);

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
                ConnectionStrings__DefaultConnection: `Data Source=${databasePath}`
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
        return fetch(`${base}${path}`, {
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
    for (const email of ['one@example.test', 'two@example.test']) {
        const response = await request('/api/v1/auth/register', {
            method: 'POST', body: { email, password: 'TestPass123', confirmPassword: 'TestPass123' }
        });
        assert.equal(response.status, 200, await response.text());
    }
    const roleDb = new DatabaseSync(databasePath);
    roleDb.exec(`INSERT INTO "AspNetUserRoles" ("UserId", "RoleId")
        SELECT u."Id", r."Id" FROM "AspNetUsers" u, "AspNetRoles" r
        WHERE u."Email" = 'one@example.test' AND r."Name" = 'Admin';`);
    roleDb.close();
    const first = await login('one@example.test');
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
    assert.equal((await request(`${typesUrl}/import`, { method: 'POST', cookie: first, body: {
        types: [{ ...custom, color: '#ffffff' }, { ...custom, name: 'Invalid', path: ['Done', 'ToDo'] }]
    } })).status, 400);
    assert.equal((await getTypes(second)).find(type => type.name === custom.name).color, '#123456');
    assert.equal((await request(`${typesUrl}/import`, { method: 'POST', cookie: first, body: {
        types: [{ ...custom, color: '#ffffff' }, { ...custom, name: 'Imported' }]
    } })).status, 200);
    types = await getTypes(second);
    assert.equal(types.find(type => type.name === custom.name).color, '#ffffff');
    assert.ok(types.some(type => type.name === 'Imported'));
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
