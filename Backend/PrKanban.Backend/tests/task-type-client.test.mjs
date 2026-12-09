import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/api-client.js', import.meta.url), 'utf8');

test('task-type client reads master definitions and encodes project and type names for updates', async () => {
    const calls = [];
    const window = {};
    const context = {
        window,
        fetch: async (url, options) => {
            calls.push({ url, options });
            const data = [{ name: 'A/B', color: '#123456', path: ['column-id'] }];
            return { ok: true, json: async () => data, text: async () => JSON.stringify(data) };
        }
    };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    assert.equal((await window.TaskTypeAPI.getTypes())[0].name, 'A/B');
    await window.ProjectBoardAPI.updateTaskType('project/1', 'A/B', { name: 'C', color: '#123456', path: ['column-id'] });
    assert.equal(calls[1].url, '/api/v1/project-boards/project%2F1/task-types?name=A%2FB');
    assert.equal(calls[1].options.method, 'PUT');
    assert.equal(calls[1].options.credentials, 'include');
});

test('task-type client reports API and malformed response errors', async () => {
    const window = {};
    let response = { ok: false, status: 409, headers: new Headers({ 'Content-Type': 'application/problem+json' }),
        json: async () => ({ code: 'InUse', title: 'In use' }) };
    const context = { window, fetch: async () => response };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    await assert.rejects(window.TaskTypeAPI.getTypes(), error => error.code === 'InUse');
    response = { ok: true, json: async () => ({}) };
    await assert.rejects(window.TaskTypeAPI.getTypes(), /Invalid task types response/);
});

test('assignee client reads the authoritative ID-keyed directory and rejects invalid identities', async () => {
    const calls = [];
    let response = { ok: true, json: async () => [{ id: 'user-1', name: 'Owner', active: true }] };
    const window = {};
    const context = {
        window,
        fetch: async (url, options) => {
            calls.push({ url, options });
            return response;
        }
    };
    runInNewContext(source, context);
    window.apiFetch = context.fetch;
    assert.deepEqual(await window.AssigneeAPI.getAssignees(), [
        { id: 'user-1', name: 'Owner', active: true }
    ]);
    assert.equal(calls[0].url, '/api/v1/assignees');
    assert.equal(calls[0].options.credentials, 'include');
    response = { ok: true, json: async () => [{ id: 'user-1', name: 'Owner', active: 'yes' }] };
    await assert.rejects(window.AssigneeAPI.getAssignees(), /Invalid assignee list/);
});
