import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

function client(fetch) {
    const window = { location: new URL('https://app.example.test/') };
    runInNewContext(source, { window, fetch, URL, Headers });
    return window.apiFetch;
}

test('writes fetch fresh tokens and preserve request headers and bodies', async () => {
    const calls = [];
    let tokens = 0;
    const apiFetch = client(async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith('/antiforgery'))
            return { ok: true, json: async () => ({ requestToken: `token-${++tokens}` }) };
        return { ok: true };
    });
    await apiFetch('/api/v1/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title":"x"}'
    });
    await apiFetch('/api/tasks/1/time-entries', { method: 'DELETE' });
    assert.equal(calls[0].url, '/api/v1/auth/antiforgery');
    assert.equal(calls[1].options.headers.get('X-CSRF-TOKEN'), 'token-1');
    assert.equal(calls[1].options.headers.get('Content-Type'), 'application/json');
    assert.equal(calls[1].options.body, '{"title":"x"}');
    assert.equal(calls[3].options.headers.get('X-CSRF-TOKEN'), 'token-2');
});

test('token failures and cross-origin writes never send the API request', async () => {
    const calls = [];
    const apiFetch = client(async (url) => {
        calls.push(url);
        return { ok: false, status: 503 };
    });
    await assert.rejects(apiFetch('/api/v1/tasks', { method: 'POST' }), /503/);
    await assert.rejects(apiFetch('https://other.example.test/api/tasks', { method: 'POST' }), /same-origin/);
    assert.deepEqual(calls, ['/api/v1/auth/antiforgery']);
});

test('concurrent writes serialize token acquisition and recover after a token error', async () => {
    let active = 0;
    let maximum = 0;
    let attempts = 0;
    const apiFetch = client(async url => {
        if (!url.endsWith('/antiforgery')) return { ok: true };
        active++;
        maximum = Math.max(maximum, active);
        const attempt = ++attempts;
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
        if (attempt === 1) return { ok: false, status: 503 };
        return { ok: true, json: async () => ({ requestToken: 'token' }) };
    });
    const results = await Promise.allSettled([
        apiFetch('/api/v1/tasks', { method: 'POST' }),
        apiFetch('/api/v1/tasks', { method: 'POST' })
    ]);
    assert.equal(results[0].status, 'rejected');
    assert.equal(results[1].status, 'fulfilled');
    assert.equal(maximum, 1);
});
