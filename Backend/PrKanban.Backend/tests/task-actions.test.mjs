import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
const start = html.indexOf('        let taskActionsMenu = null;');
const end = html.indexOf('        window.createTaskActionsButton = createTaskActionsButton;', start);
assert.ok(start >= 0 && end > start);
const code = html.slice(start, end) + '\nwindow.create = createTaskActionsButton;';

function harness(task, projectBoard = null, language = 'en', editTitle = null) {
    class Element {
        constructor() { this.children = []; this.attributes = {}; this.listeners = {}; this.style = {}; this.isConnected = true; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        append(child) { this.children.push(child); }
        remove() {}
        focus() {}
        getBoundingClientRect() { return { right: 200, top: 20, bottom: 40, width: 180, height: 100 }; }
        querySelector(selector) { return selector === '[role="menuitem"]' ? this.children.find(item => item.attributes.role === 'menuitem') : null; }
    }
    const body = new Element();
    const calls = [];
    const window = {
        innerWidth: 800, innerHeight: 600,
        manualMoveTask: (...args) => calls.push(['master', ...args]),
        manualMoveProjectTask: (...args) => calls.push(['project', ...args]),
        toggleArchiveTask: (...args) => calls.push(['archive', ...args]),
        deleteTask: (...args) => calls.push(['delete', ...args]),
        deepLinks: { copy: (...args) => calls.push(['copy', ...args]) }
    };
    runInNewContext(code, {
        window, document: { createElement: () => new Element(), body, documentElement: { lang: language } },
        getTaskById: () => task, boardColumns: ['ToDo', 'Analysis', 'InProgress', 'Done'],
        projectBoardsById: new Map(),
        masterTargetId: (item, column) => column,
        typeAllows: (item, type, column) => ['Backlog', 'ToDo', 'Done', 'a', 'b'].includes(column),
        activeProjectBoardId: projectBoard ? 'project' : '', activeProjectBoard: projectBoard,
        t: (key, fallback) => fallback, getColLabel: column => column, showToast() {}
    });
    const trigger = window.create(task.id, editTitle);
    trigger.listeners.click({ stopPropagation() {} });
    return { trigger, menu: body.children[0], items: body.children[0].children.filter(item => item.attributes.role === 'menuitem'), calls };
}

test('master-board actions omit the current lane and move the correct task', () => {
    const h = harness({ id: 'one', title: 'Task one', taskType: 'Feature', column: 'ToDo', subColumn: 'Doing' });
    assert.equal(h.trigger.attributes['aria-label'], 'Task actions: Task one');
    assert.deepEqual(h.items.map(item => item.textContent),
        ['Backlog', 'ToDo (Done)', 'Done (Doing)', 'Done (Done)', 'Copy Link', 'Archivieren', 'Endgültig Löschen']);
    h.items[1].listeners.click();
    assert.deepEqual(h.calls, [['master', 'one', 'ToDo', 'Done']]);
    const copy = harness({ id: 'one', title: 'Task one', taskType: 'Feature', column: 'ToDo', subColumn: 'Doing' });
    copy.items.find(item => item.textContent === 'Copy Link').listeners.click();
    assert.deepEqual(copy.calls, [['copy', 'task', 'one']]);
});

test('project destinations use project column IDs and archived tasks only offer restore and delete', () => {
    const project = { columns: [
        { id: 'a', name: 'Work', masterColumnName: 'ToDo', showSubLanes: true },
        { id: 'b', name: 'Finish', masterColumnName: 'Done', showSubLanes: false }
    ] };
    const task = { id: 'two', title: 'Task two', taskType: 'Feature', projectId: 'project', projectBoardColumnId: 'a', subColumn: 'Doing' };
    const h = harness(task, project);
    assert.deepEqual(h.items.map(item => item.textContent), ['Work (Done)', 'Finish', 'Copy Link', 'Archivieren', 'Endgültig Löschen']);
    h.items[0].listeners.click();
    assert.deepEqual(h.calls, [['project', 'two', 'a', 'Done']]);
    const archived = harness({ ...task, isArchived: true }, project);
    assert.deepEqual(archived.items.map(item => item.textContent), ['Copy Link', 'Wiederherstellen', 'Endgültig Löschen']);
    archived.items[1].listeners.click();
    assert.deepEqual(archived.calls, [['archive', 'two', false]]);
});

test('a task outside the selected project is not offered invalid project moves', () => {
    const h = harness(
        { id: 'other', title: 'Other task', taskType: 'Feature', projectId: 'other-project' },
        { columns: [{ id: 'a', name: 'Work', masterColumnName: 'ToDo' }] }
    );
    assert.deepEqual(h.items.map(item => item.textContent), ['Copy Link', 'Archivieren', 'Endgültig Löschen']);
    assert.ok(h.menu.children.some(item => item.textContent === "Select this task's project board to move it."));
});

test('copy link action uses the selected language', () => {
    const task = { id: 'one', title: 'Task one', taskType: 'Feature', column: 'ToDo', subColumn: 'Doing' };
    assert.ok(harness(task, null, 'de').items.some(item => item.textContent === 'Link kopieren'));
    assert.ok(harness(task, null, 'en').items.some(item => item.textContent === 'Copy Link'));
});

test('table actions can edit the title without adding an action in other views', () => {
    const task = { id: 'one', title: 'Task one', taskType: 'Feature', column: 'ToDo', subColumn: 'Doing' };
    let edited = false;
    const table = harness(task, null, 'en', () => { edited = true; });
    table.items.find(item => item.textContent === 'Edit title').listeners.click();
    assert.equal(edited, true);
    assert.ok(!harness(task).items.some(item => item.textContent === 'Edit title'));
    assert.ok(harness(task, null, 'de', () => {}).items.some(item => item.textContent === 'Titel bearbeiten'));
});
