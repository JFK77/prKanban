import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/index.html', import.meta.url), 'utf8');
const formCode = source.slice(source.indexOf("        const wipDialog ="),
    source.indexOf('        function validateWorkflowMove'));
assert.ok(formCode.includes("document.getElementById('wip-form').addEventListener"));

function harness(updateLimit) {
    const listeners = {};
    const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; },
        addEventListener(name, callback) { listeners[`dialog:${name}`] = callback; } };
    const input = { value: '', valueAsNumber: NaN, focus() {}, select() {} };
    const submit = { disabled: false };
    const form = {
        addEventListener(name, callback) { listeners[`form:${name}`] = callback; },
        querySelector() { return submit; }
    };
    const elements = {
        'wip-dialog': dialog, 'wip-input': input, 'wip-form': form, 'wip-dialog-label': {},
        'wip-cancel': { addEventListener() {} }
    };
    const messages = [];
    const window = { currentUser: { userId: 'user' }, BoardWipLimitsAPI: { updateLimit } };
    const context = {
        window, document: { getElementById: id => elements[id], documentElement: { lang: 'en' } },
        wipLimitsAvailable: true, wipLimits: { ToDo: 5 }, wipLoadRevision: 0,
        activeProjectBoardId: 'project', activeProjectBoard: { columns: [{ id: 'column', name: 'Work' }] },
        getProjectWipLimitKey: (project, column, lane) => `project:${project}:${column}:${lane || 'All'}`,
        getWipLimitKey: (column, lane) => lane === 'Doing' ? column : `${column}:Done`,
        getColLabel: column => column,
        ensureAuthenticatedOrToast: () => true,
        t: (key, fallback) => fallback,
        showToast: (message, type) => messages.push({ message, type }),
        renderBoard() {},
        console: { error() {} }
    };
    runInNewContext(formCode, context);
    return { window, context, dialog, input, form, submit, messages, listeners };
}

test('WIP form saves a project lane before updating the displayed value', async () => {
    const calls = [];
    const h = harness(async (...args) => { calls.push(args); });
    h.window.configureWipLimit('InProgress', 'Done', 'column');
    h.input.value = '4';
    h.input.valueAsNumber = 4;
    await h.listeners['form:submit']({ preventDefault() {}, currentTarget: h.form });
    assert.deepEqual(calls, [['project', 'column', 'Done', 4]]);
    assert.equal(h.context.wipLimits['project:project:column:Done'], 4);
    assert.equal(h.dialog.open, false);
    assert.equal(h.submit.disabled, false);
});

test('WIP form leaves the old limit and dialog intact when saving fails', async () => {
    const h = harness(async () => { throw new Error('offline'); });
    h.window.configureWipLimit('ToDo', 'Doing');
    h.input.value = '8';
    h.input.valueAsNumber = 8;
    await h.listeners['form:submit']({ preventDefault() {}, currentTarget: h.form });
    assert.equal(h.context.wipLimits.ToDo, 5);
    assert.equal(h.dialog.open, true);
    assert.equal(h.submit.disabled, false);
    assert.equal(h.messages.at(-1).type, 'warning');
});

test('failed WIP load marks limits unavailable instead of using browser-local values', async () => {
    const start = source.indexOf('        let wipLimits = {};');
    const end = source.indexOf('        function getWipLimitKey', start);
    const loadCode = source.slice(start, end);
    assert.ok(loadCode.includes('async function loadSharedWipLimits'));
    const messages = [];
    const window = {
        currentUser: { userId: 'user' },
        BoardWipLimitsAPI: { getLimits: async () => { throw new Error('offline'); } }
    };
    const context = {
        window, console: { error() {} },
        localStorage: { getItem: () => JSON.stringify({ ToDo: 99 }) },
        document: { getElementById: () => ({ addEventListener() {} }) },
        t: (key, fallback) => fallback,
        showToast: (message, type) => messages.push({ message, type })
    };
    runInNewContext(loadCode + '\nwindow.load = loadSharedWipLimits; window.state = () => ({ wipLimits, wipLimitsAvailable });', context);
    await window.load();
    assert.equal(window.state().wipLimitsAvailable, false);
    assert.equal(window.state().wipLimits.ToDo, undefined);
    assert.equal(messages.at(-1).type, 'warning');
});
