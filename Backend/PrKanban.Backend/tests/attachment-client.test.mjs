import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

for (const [status, language, expected] of [
    [422, 'de', 'Die Sicherheitsprüfung hat die Datei abgelehnt oder ist fehlgeschlagen.'],
    [503, 'en', 'The security scan is unavailable. The file was not uploaded.']
]) {
    test(`attachment scan error ${status} is shown in ${language}`, async () => {
        const window = {};
        const context = {
            window,
            document: { documentElement: { lang: language } },
            FormData: class { append() {} },
            fetch: async () => ({ status, ok: false, json: async () => ({ title: 'server error' }) })
        };
        runInNewContext(source, context);
        window.apiFetch = context.fetch;
        await assert.rejects(window.TaskAPI.uploadTaskAttachment('task', { name: 'file.txt' }), { message: expected });
    });
}
