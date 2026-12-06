import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('only an unauthorized current-user response means signed out', async () => {
    const window = {};
    let response = { ok: false, status: 401 };
    const context = { window, fetch: async () => response, console: { error() {} } };
    runInNewContext(source, context);
    assert.equal(await window.AuthAPI.getCurrentUser(), null);
    response = { ok: false, status: 503 };
    await assert.rejects(window.AuthAPI.getCurrentUser(), /HTTP 503/);
    response = { ok: true, status: 200, json: async () => ({}) };
    await assert.rejects(window.AuthAPI.getCurrentUser(), /Invalid current user response/);
    response = { ok: true, status: 200, json: async () => ({ data: { userId: 'user' } }) };
    assert.equal((await window.AuthAPI.getCurrentUser()).userId, 'user');
});
