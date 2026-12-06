import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('shared tags use the API and encode names', async () => {
    const calls = [];
    const window = {};
    const context = { window, fetch: async (url, options) => {
        calls.push({ url, options });
        return { ok: true, json: async () => [{ name: 'A/B', color: '#123456', sortOrder: 0 }] };
    } };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    assert.equal((await window.TagAPI.getTags())[0].name, 'A/B');
    await window.TagAPI.update('A/B', { name: 'A/B', color: '#abcdef', sortOrder: 0 });
    assert.equal(calls[1].url, '/api/v1/tags?name=A%2FB');
    await window.TagAPI.importTags([{ name: 'A/B', color: '#abcdef', sortOrder: 0 }]);
    assert.deepEqual(JSON.parse(calls[2].options.body), {
        configurations: [{ name: 'A/B', color: '#abcdef', sortOrder: 0 }]
    });
});

test('tag conflicts and malformed responses are surfaced', async () => {
    const window = {};
    let response = { ok: false, status: 409, headers: new Headers({ 'Content-Type': 'application/problem+json' }),
        json: async () => ({ code: 'ImportConflict', title: 'Conflict', conflictingNames: ['Existing'] }) };
    const context = { window, fetch: async () => response };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await assert.rejects(window.TagAPI.importTags([]), error =>
        error.code === 'ImportConflict' && error.conflictingNames[0] === 'Existing');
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
