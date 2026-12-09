import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('master tags are readable and project tag updates encode project and tag names', async () => {
    const calls = [];
    const window = {};
    const context = { window, fetch: async (url, options) => {
        calls.push({ url, options });
        const data = [{ name: 'A/B', color: '#123456', sortOrder: 0 }];
        return { ok: true, json: async () => data, text: async () => JSON.stringify(data) };
    } };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    assert.equal((await window.TagAPI.getTags())[0].name, 'A/B');
    await window.ProjectBoardAPI.updateTag('project/1', 'A/B', { name: 'A/B', color: '#abcdef', sortOrder: 0 });
    assert.equal(calls[1].url, '/api/v1/project-boards/project%2F1/tags?name=A%2FB');
    assert.equal(calls[1].options.method, 'PUT');
    assert.deepEqual(JSON.parse(calls[1].options.body), { name: 'A/B', color: '#abcdef', sortOrder: 0 });
});

test('tag conflicts and malformed responses are surfaced', async () => {
    const window = {};
    let response = { ok: false, status: 409,
        text: async () => JSON.stringify({ code: 'InUse', title: 'Conflict' }) };
    const context = { window, fetch: async () => response };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await assert.rejects(window.ProjectBoardAPI.deleteTag('project-1', 'Existing'), error =>
        error.code === 'InUse' && error.status === 409);
    response = { ok: true, json: async () => [{ name: 'Invalid', color: 'red', sortOrder: 0 }] };
    await assert.rejects(window.TagAPI.getTags(), /Invalid shared tag configuration/);
});

test('historical tag sources are fetched without interpreting their original contents', async () => {
    const window = {};
    let response = { ok: true, json: async () => [
        { configId: 'config-1', userId: 'user-1', tagsConfigJson: '{not valid json' }
    ] };
    const calls = [];
    const context = { window, fetch: async url => { calls.push(url); return response; } };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    const sources = await window.TagAPI.getLegacySources();
    assert.equal(calls[0], '/api/v1/tags/legacy-sources');
    assert.equal(sources[0].tagsConfigJson, '{not valid json');
    response = { ok: true, json: async () => [{ configId: 'config-1', userId: 'user-1' }] };
    await assert.rejects(window.TagAPI.getLegacySources(), /Invalid legacy tag source response/);
});
