import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
const start = source.indexOf('        let workflowPaths = {};');
const end = source.indexOf("\n        window.dispatchEvent(new Event('tasktypecolorschanged'));", start);
const code = source.slice(start, end);

test('board uses shared types and does not fall back to browser-local types on failure', async () => {
    const messages = [];
    let response = [{ name: 'Shared', color: '#123456', path: ['ToDo', 'Done'] }];
    const window = {
        currentUser: { userId: 'user' },
        TaskTypeAPI: { getTypes: async () => {
            if (response instanceof Error) throw response;
            return response;
        } },
        dispatchEvent() {}
    };
    const context = {
        window, Event: class {}, console: { error() {} },
        localStorage: { getItem: () => JSON.stringify({ LocalOnly: { color: '#ffffff', path: ['ToDo', 'Done'] } }) },
        getTaskTypeColor() {},
        t: (key, fallback) => fallback,
        showToast: (message, type) => messages.push({ message, type })
    };
    runInNewContext(code + '\nwindow.load = loadSharedTaskTypes; window.state = () => ({ workflowPaths, taskTypesAvailable });', context);
    await window.load();
    assert.equal(window.state().taskTypesAvailable, true);
    assert.equal(window.state().workflowPaths.Shared.color, '#123456');
    assert.equal(window.state().workflowPaths.LocalOnly, undefined);
    response = new Error('offline');
    await window.load();
    assert.equal(window.state().taskTypesAvailable, false);
    assert.equal(Object.keys(window.state().workflowPaths).length, 0);
    assert.equal(messages.at(-1).type, 'warning');
});

test('a type refresh is not authoritative until its response succeeds', async () => {
    let resolveRefresh;
    let getTypes = async () => [{ name: 'Existing', color: '#123456', path: [] }];
    const window = {
        currentUser: { userId: 'user' },
        TaskTypeAPI: { getTypes: () => getTypes() },
        dispatchEvent() {}
    };
    const context = {
        window, Event: class {}, console, getTaskTypeColor() {},
        t: (key, fallback) => fallback, showToast() {}
    };
    runInNewContext(code + '\nwindow.load = loadSharedTaskTypes; window.available = () => taskTypesAvailable;', context);
    await window.load();
    assert.equal(window.available(), true);
    getTypes = () => new Promise(resolve => { resolveRefresh = resolve; });
    const refresh = window.load();
    assert.equal(window.available(), false);
    resolveRefresh([{ name: 'Existing', color: '#123456', path: [] }]);
    await refresh;
    assert.equal(window.available(), true);
});
