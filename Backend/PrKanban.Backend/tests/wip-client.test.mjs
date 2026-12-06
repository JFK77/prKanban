import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('WIP client reads shared limits and writes one scoped limit', async () => {
    const calls = [];
    const window = {};
    const context = {
        window,
        fetch: async (url, options) => {
            calls.push({ url, options });
            return { ok: true, json: async () => ({ limits: { ToDo: 5 } }) };
        }
    };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    const limits = await window.BoardWipLimitsAPI.getLimits();
    assert.equal(limits.ToDo, 5);
    await window.BoardWipLimitsAPI.updateLimit('project', 'column', 'Done', null);
    assert.equal(calls[1].url, '/api/v1/board-wip-limits');
    assert.equal(calls[1].options.method, 'PUT');
    assert.equal(calls[1].options.credentials, 'include');
    assert.deepEqual(JSON.parse(calls[1].options.body), {
        projectId: 'project', columnId: 'column', lane: 'Done', limit: null
    });
});

test('WIP client surfaces server failures and invalid limits', async () => {
    const window = {};
    let response = { ok: false, status: 503 };
    const context = { window, fetch: async () => response };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await assert.rejects(window.BoardWipLimitsAPI.getLimits(), /503/);
    await assert.rejects(window.BoardWipLimitsAPI.updateLimit(null, 'ToDo', 'Doing', 4), /503/);
    response = { ok: true, json: async () => ({ limits: { ToDo: -1 } }) };
    await assert.rejects(window.BoardWipLimitsAPI.getLimits(), /Invalid WIP limits response/);
});
