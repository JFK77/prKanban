import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('comments client encodes task IDs and sends formatted content', async () => {
    const calls = [];
    const window = {};
    const context = {
        window, fetch: async (url, options) => {
            calls.push({ url, options });
            return { ok: true, status: 201, json: async () => ({ id: 'comment' }) };
        }
    };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await window.TaskCommentAPI.create('task/1', '<b>test</b>');
    assert.equal(calls[0].url, '/api/v1/tasks/task%2F1/comments');
    assert.equal(calls[0].options.credentials, 'include');
    assert.deepEqual(JSON.parse(calls[0].options.body), { body: '<b>test</b>' });
});

test('comments client reports server failures instead of returning an empty list', async () => {
    const window = {};
    const context = { window, fetch: async () => ({
        ok: false, status: 503, headers: new Headers({ 'Content-Type': 'application/problem+json' }),
        json: async () => ({ title: 'Unavailable' })
    }) };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await assert.rejects(window.TaskCommentAPI.list('task'), /Unavailable/);
});

test('opening a saved task loads comments without a comments tab', async () => {
    const html = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
    const start = html.indexOf('        function resetComments(taskId)');
    const end = html.indexOf('        async function loadComments()', start);
    assert.ok(start >= 0 && end > start);
    const elements = Object.fromEntries(
        ['comment-submit', 'comment-editor', 'comment-upload-status', 'comment-list',
            'comment-save-task-first', 'comments-content']
            .map(id => [id, { classList: { add() {}, toggle() {} }, replaceChildren() {} }])
    );
    let loads = 0;
    const context = {
        commentTaskId: '', commentRevision: 0, commentLoadRevision: 0,
        commentUploads: 0, commentBusy: false,
        resetCommentEditor() {}, loadComments() { loads++; },
        document: { getElementById: id => elements[id] }
    };
    runInNewContext(html.slice(start, end), context);
    context.resetComments('task');
    assert.equal(loads, 1);
    context.resetComments('');
    assert.equal(loads, 1);
});
