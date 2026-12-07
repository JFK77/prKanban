import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTaskCreationDate } from '../wwwroot/task-normalization.mjs';
import { matchesBoardFilters } from '../wwwroot/board-filters.mjs';

const source = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
function extract(start, end) {
    const first = source.indexOf(start), last = source.indexOf(end, first);
    assert.ok(first >= 0 && last > first);
    return source.slice(first, last);
}
const functions = [
    extract('        function renderCreatorFilterDropdown(', '        function renderTypeFilterDropdown('),
    extract('        function getBoardFilterState(', '        function getFilteredTasks('),
    extract('        function renderTaskCreationInfo(', '        window.openAddTaskModal')
].join('\n');

function harness(tasks) {
    const elements = new Map();
    function element() {
        return {
            children: [], listeners: {}, textContent: '', checked: false,
            classList: { toggle(name, value) { this[name] = value; } },
            append(...items) { this.children.push(...items); },
            replaceChildren(...items) { this.children = items; },
            addEventListener(name, callback) { this.listeners[name] = callback; }
        };
    }
    const document = {
        documentElement: { lang: 'en' },
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, element());
            return elements.get(id);
        },
        createElement: element
    };
    const dropdown = element(), storage = {};
    let rerenders = 0;
    const context = {
        document, tasks, filterCreatorDropdown: dropdown, selectedFilterCreators: [], matchesBoardFilters,
        selectedFilterAssignees: [], selectedFilterTypes: [], selectedFilterTags: [],
        formatTaskCreationDate: value => {
            const previousDocument = globalThis.document;
            globalThis.document = document;
            try {
                return formatTaskCreationDate(value);
            } finally {
                if (previousDocument === undefined) delete globalThis.document;
                else globalThis.document = previousDocument;
            }
        },
        saveToStorage: (key, value) => { storage[key] = value; },
        fitFilterDropdown() {}, renderBoard() { rerenders++; },
        t: (key, fallback) => fallback
    };
    runInNewContext(functions, context);
    return { context, document, dropdown, storage, get rerenders() { return rerenders; } };
}

test('creator filter selects user IDs rather than duplicate display names across board views', () => {
    const tasks = [
        { userId: 'one', createdBy: 'Same <Name>', owner: 'A', taskType: 'task' },
        { userId: 'two', createdBy: 'Same <Name>', owner: 'A', taskType: 'task' },
        { userId: 'three', createdBy: null, owner: 'A', taskType: 'task' }
    ];
    const h = harness(tasks);
    h.context.renderCreatorFilterDropdown();
    assert.equal(h.document.getElementById('filter-creator-label').textContent, 'All creators');
    assert.equal(h.dropdown.children[1].children[1].textContent, 'Same <Name>');
    const checkbox = h.dropdown.children[1].children[0];
    checkbox.checked = true;
    checkbox.listeners.change();
    assert.deepEqual([...h.storage.kanban_selectedFilterCreators], ['one']);
    assert.equal(h.context.matchesBoardFilters(tasks[0], h.context.getBoardFilterState()), true);
    assert.equal(h.context.matchesBoardFilters(tasks[1], h.context.getBoardFilterState()), false);
    assert.equal(h.rerenders, 1);
    h.dropdown.children[0].listeners.click();
    assert.equal(h.context.matchesBoardFilters(tasks[1], h.context.getBoardFilterState()), true);
    assert.equal(h.dropdown.children[3].children[1].textContent, 'Unknown');
});

test('task details show creation metadata and clear it for a new task', () => {
    const h = harness([]);
    h.context.renderTaskCreationInfo({ createdBy: 'Creator', createdAt: '2026-12-03T10:15:00Z' });
    assert.equal(h.document.getElementById('task-created-by').textContent, 'Creator');
    assert.notEqual(h.document.getElementById('task-created-at').textContent, '—');
    assert.equal(h.document.getElementById('task-created-by-label').textContent, 'Created by');
    h.document.documentElement.lang = 'de';
    h.context.renderTaskCreationInfo({ createdBy: null, createdAt: 'invalid' });
    assert.equal(h.document.getElementById('task-created-by').textContent, '—');
    assert.equal(h.document.getElementById('task-created-at').textContent, '—');
    assert.equal(h.document.getElementById('task-created-by-label').textContent, 'Erstellt von');
    h.context.renderTaskCreationInfo(null);
    assert.equal(h.document.getElementById('task-creation-info').classList.hidden, true);
});
