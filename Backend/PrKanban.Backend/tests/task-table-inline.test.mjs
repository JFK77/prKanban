import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHoursInput, formatHoursValue, parseTableHoursInput } from '../wwwroot/hours.mjs';
import { assigneeOptions } from '../wwwroot/assignee-options.mjs';

const html = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
const start = html.indexOf('            let editingCell = null;');
const end = html.indexOf('            const table = document.createElement', start);
assert.ok(start >= 0 && end > start);
const code = html.slice(start, end) +
    '\nwindow.startEdit = startEdit;';

function harness(overrides = {}) {
    class Element {
        constructor() { this.children = []; this.childNodes = this.children; this.listeners = {}; this.style = {}; this.isConnected = true; this.value = ''; }
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = nodes; this.childNodes = this.children; }
        setAttribute() {}
        addEventListener(name, callback) { this.listeners[name] = callback; }
        focus() {}
        click() { return this.listeners.click?.(); }
    }
    const task = { id: 't1', title: 'Task', taskNumber: 'P-1', owner: 'A', assigneeId: 'a1', taskType: 'Task',
        projectId: 'p1', projectBoardColumnId: 'c1', deliverableId: 'd1', column: 'ToDo',
        subColumn: 'Doing', tags: [], estimatedHours: 4, budgetHours: null, billingType: null };
    const calls = [], notices = [];
    const panel = { classList: { contains: () => !overrides.panelOpen } };
    const window = {
        currentUser: { id: 'user' },
        viewTabs: { current: () => 'table' },
        TaskAPI: {
            getTask: async () => ({ ...task, ...overrides.current }),
            updateTask: async (...args) => { calls.push(args); if (overrides.failure) throw new Error('server error'); },
            moveTask: async (...args) => { calls.push(args); }
        }
    };
    const cell = new Element();
    cell.append(new Element());
    runInNewContext(code, {
        window, parseHoursInput, formatHoursValue, parseTableHoursInput, assigneeOptions,
        document: { createElement: () => new Element(), documentElement: { lang: 'en' }, getElementById: () => panel },
        tableBulkBusy: false, tableInlineBusy: false, tableInlineDraft: null, taskDataStatus: 'ready',
        isProject: false, boardColumns: ['ToDo', 'Done'], getColLabel: value => value,
        assignees: [
            { id: 'a1', name: 'A', active: true },
            { id: 'a2', name: 'B', active: true },
            { id: 'inactive', name: 'Former', active: false }
        ],
        assigneesAvailable: true,
        validateWorkflowMove: () => true,
        ensureAuthenticatedOrToast: () => true, activeProjectBoardId: '', tableUserId: () => 'user',
        tasks: [task], tagsConfig: {}, workflowPaths: { Task: { path: ['ToDo'] } },
        normalizeTaskFromAPI: value => value, loadTasksFromCloud: async () => calls.push('reload'),
        showToast: text => notices.push(text), t: (key, fallback, values = {}) =>
            fallback.replace(/\{(\w+)\}/g, (_, key) => values[key]), console
    });
    return { task, cell, window, calls, notices };
}

test('duration editing accepts flexible input and clears values without changing other fields', async () => {
    for (const [input, expected] of [['1d 2h', 10], ['', 0]]) {
        const h = harness();
        await h.window.startEdit(h.cell, h.task, 'estimatedHours', 'Estimate');
        const [editor, save] = h.cell.children[0].children;
        editor.value = input;
        await save.click();
        assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])), ['t1', { estimatedHours: expected }]);
        assert.equal(h.calls[1], 'reload');
    }
});

test('invalid durations are not saved and a failed save retains the input', async () => {
    const h = harness({ failure: true });
    await h.window.startEdit(h.cell, h.task, 'budgetHours', 'Budget');
    const [editor, save] = h.cell.children[0].children;
    editor.value = '-1h';
    await save.click();
    assert.equal(h.calls.length, 0);
    assert.match(h.notices[0], /valid duration/);
    editor.value = '2h';
    await save.click();
    assert.equal(editor.value, '2h');
    assert.equal(editor.disabled, false);
    assert.match(h.notices.at(-1), /server error/);
});

test('concurrent changes to the edited field are rejected', async () => {
    const h = harness({ current: { billingType: 'fixedPrice' } });
    await h.window.startEdit(h.cell, h.task, 'billingType', 'Billing type');
    const [editor, save] = h.cell.children[0].children;
    editor.value = 'timeAndMaterials';
    await save.click();
    assert.deepEqual(h.calls, []);
    assert.match(h.notices.at(-1), /changed elsewhere/);
});

test('inline editing does not open while the task form is open', async () => {
    const h = harness({ panelOpen: true });
    const original = h.cell.children[0];
    await h.window.startEdit(h.cell, h.task, 'title', 'Title');
    assert.equal(h.cell.children[0], original);
    assert.equal(h.calls.length, 0);
    assert.equal(h.notices.length, 1);
});

test('master-board status editing retains doing and done lanes', async () => {
    const h = harness();
    await h.window.startEdit(h.cell, h.task, 'status', 'Status');
    const [editor, save] = h.cell.children[0].children;
    assert.deepEqual(editor.children.map(option => option.textContent), [
        'Backlog', 'ToDo / Doing', 'ToDo / Done', 'Done / Doing', 'Done / Done'
    ]);
    editor.value = '2';
    await save.click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])), ['t1', 'ToDo', 'Done', null]);
});

test('saving an unchanged status does not move or reorder the task', async () => {
    const h = harness();
    await h.window.startEdit(h.cell, h.task, 'status', 'Status');
    const [editor, save] = h.cell.children[0].children;
    assert.equal(editor.value, '1');
    await save.click();
    assert.deepEqual(h.calls, []);
});

test('owner inline editing uses ID-backed options and submits only the selected assignee ID', async () => {
    const h = harness();
    await h.window.startEdit(h.cell, h.task, 'owner', 'Assignee');
    const [editor] = h.cell.children[0].children;
    assert.deepEqual(editor.children.map(option => option.value), ['', 'a1', 'a2']);
    editor.value = 'a2';
    await h.cell.children[0].children[1].click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])), ['t1', { assigneeId: 'a2' }]);
    assert.equal(h.calls[1], 'reload');
});
