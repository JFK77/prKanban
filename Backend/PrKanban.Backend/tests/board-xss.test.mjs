import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskCardRenderer } from '../wwwroot/task-card.mjs';
import { createMultiFilterDropdown } from '../wwwroot/multi-filter-dropdown.mjs';

const source = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
const safetyModule = await readFile(new URL('../wwwroot/html-safety.js', import.meta.url), 'utf8');
function extract(start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert.ok(first >= 0 && last > first);
    return source.slice(first, last);
}

function element() {
    return {
        children: [], listeners: {}, attributes: {}, style: {}, dataset: {}, value: '', innerHTML: '', textContent: '',
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, callback) { this.listeners[name] = callback; },
        append(...items) { this.children.push(...items); },
        replaceChildren(...items) { this.children = items; },
        focus() {},
        querySelector() { return element(); },
        querySelectorAll() { return []; }
    };
}

function harness() {
    const elements = new Map();
    const warnings = [];
    const cardEvents = [];
    const actionCalls = [];
    const document = {
        documentElement: { lang: 'de' },
        createElement: element,
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, element());
            return elements.get(id);
        }
    };
    const context = {
        document, URL, TypeError, console: { warn: message => warnings.push(message) },
        window: { location: { href: 'https://kanban.example.test/' } },
        tagsConfig: {}, selectedModalTags: [], tagsAvailable: true,
        t: (key, fallback) => fallback,
        getTaskTypeColor: (name, projectId) => projectId === 'p1' ? '#abcdef' : '#123456',
        handleDragStart: (...args) => cardEvents.push(['dragstart', ...args]),
        handleDragEnd: (...args) => cardEvents.push(['dragend', ...args]),
        selectTask: (...args) => cardEvents.push(['click', ...args]),
        createTaskActionsButton: taskId => {
            actionCalls.push(taskId);
            return element();
        },
        fitFilterDropdown() {}
    };
    context.projectTags = () => context.tagsConfig;
    context.orderedProjectTags = () => Object.keys(context.tagsConfig).map(name => ({ name }));
    const code = [
        safetyModule.replace(/^export /gm, ''),
        extract('        function renderModalTagsSelection(', '        function updateConfiguredDropdowns(')
    ].join('\n');
    runInNewContext(code, context);
    context.renderMultiFilterDropdown = createMultiFilterDropdown({
        document, t: context.t, fitFilterDropdown: context.fitFilterDropdown
    });
    context.createCard = createTaskCardRenderer({
        document,
        getTaskTypeColor: context.getTaskTypeColor,
        safeTagColor: context.safeTagColor,
        escapeHtml: context.escapeHtml,
        safeExternalUrl: context.safeExternalUrl,
        t: context.t,
        handleDragStart: context.handleDragStart,
        handleDragEnd: context.handleDragEnd,
        selectTask: context.selectTask,
        createTaskActionsButton: context.createTaskActionsButton,
        getTagsConfig: () => context.tagsConfig
    });
    return { context, document, warnings, cardEvents, actionCalls };
}

test('task cards escape stored text and reject unsafe links and tag colors', () => {
    const { context, warnings } = harness();
    const payload = `"><img src=x onerror=alert(1)>`;
    context.tagsConfig[payload] = `red"; onmouseover="alert(1)`;
    const card = context.createCard({
        id: 'one', title: payload, owner: payload, customer: payload,
        taskType: 'Task', tags: [payload], d365Link: 'javascript:alert(1)',
        timeLink: 'https://example.test/time?a=1&b=2'
    });
    assert.doesNotMatch(card.innerHTML, /<img|href="javascript:|onmouseover=/);
    assert.match(card.innerHTML, /&lt;img/);
    assert.match(card.innerHTML, /href="https:\/\/example\.test\/time\?a=1&amp;b=2"/);
    assert.match(card.innerHTML, /rel="noopener noreferrer"/);
    assert.doesNotMatch(card.innerHTML, /onclick=/);
    assert.match(card.innerHTML, /#475569/);
    assert.equal(warnings.length, 2);
});

test('external task links stop the card click without preventing navigation', () => {
    const { context, document } = harness();
    const link = element();
    document.createElement = () => {
        const card = element();
        card.querySelectorAll = selector => selector === '[data-task-external-link]' ? [link] : [];
        return card;
    };
    context.createCard({ id: 'one', title: 'Task', taskType: 'Task',
        d365Link: 'https://example.test/task' });
    let stopped = false;
    link.listeners.click({ stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
});

test('rendered cards preserve archived drag behavior, task IDs and delegated actions', () => {
    const { context, cardEvents, actionCalls } = harness();
    const card = context.createCard({
        id: 'archived-task', title: 'Archived task', taskType: 'Task', projectId: 'p1',
        isArchived: true, taskTypeColor: '#abcdef'
    });
    const dragEvent = {};
    const clickEvent = {};

    assert.equal(card.attributes['data-task-id'], 'archived-task');
    assert.equal(card.attributes.draggable, false);
    assert.match(card.className, /card-archived/);
    assert.equal(card.style.borderLeft, '4px solid #abcdef');
    assert.deepEqual(actionCalls, ['archived-task']);

    card.listeners.dragstart(dragEvent);
    card.listeners.dragend(dragEvent);
    card.listeners.click(clickEvent);
    assert.equal(cardEvents[0][0], 'dragstart');
    assert.equal(cardEvents[0][1], dragEvent);
    assert.equal(cardEvents[0][2], 'archived-task');
    assert.equal(cardEvents[1][0], 'dragend');
    assert.equal(cardEvents[1][1], dragEvent);
    assert.equal(cardEvents[2][0], 'click');
    assert.equal(cardEvents[2][1], 'archived-task');
    assert.equal(cardEvents[2][2], clickEvent);
});

test('filter options use text and callbacks instead of injecting inline handlers', () => {
    const { context } = harness();
    const dropdown = element();
    const payload = `x');alert(1);//<img src=x>`;
    let selected;
    let reset = false;
    context.renderMultiFilterDropdown({
        dropdownEl: dropdown, selectedItems: [], options: [payload],
        onReset: () => { reset = true; }, onToggle: value => { selected = value; },
        resetLabel: 'All', labelId: 'label', allLabel: 'All',
        singularSuffix: 'item', pluralSuffix: 'items'
    });
    assert.equal(dropdown.children[1].children[1].textContent, payload);
    dropdown.children[1].children[0].listeners.change();
    assert.equal(selected, payload);
    dropdown.children[0].listeners.click();
    assert.equal(reset, true);
});

test('multi-filter rendering preserves selection labels, empty text and fitting', () => {
    const { document } = harness();
    const dropdown = element();
    const fitted = [];
    let language = 'de';
    const render = createMultiFilterDropdown({
        document,
        t: () => language === 'de' ? 'Keine Einträge' : 'No entries',
        fitFilterDropdown: element => fitted.push(element)
    });
    const config = {
        dropdownEl: dropdown, selectedItems: [], options: [], onReset() {}, onToggle() {},
        resetLabel: 'Reset', labelId: 'selection', allLabel: 'All',
        singularSuffix: 'item', pluralSuffix: 'items'
    };
    render(config);
    assert.equal(dropdown.children[0].children[0].checked, true);
    assert.equal(dropdown.children[1].textContent, 'Keine Einträge');
    assert.equal(document.getElementById('selection').textContent, 'All');

    language = 'en';
    render({ ...config, selectedItems: ['<one>'], options: ['<one>', 'two'] });
    assert.equal(dropdown.children[0].children[0].checked, false);
    assert.equal(dropdown.children[1].children[0].checked, true);
    assert.equal(dropdown.children[2].children[0].checked, false);
    assert.equal(document.getElementById('selection').textContent, '<one>');
    render({ ...config, selectedItems: ['<one>', 'two'], options: [] });
    assert.equal(dropdown.children[1].textContent, 'No entries');
    assert.equal(document.getElementById('selection').textContent, '2 items');
    assert.deepEqual(fitted, [dropdown, dropdown, dropdown]);
});

test('modal tags preserve literal text and toggle the intended tag', () => {
    const { context, document } = harness();
    const payload = `'><img src=x onerror=alert(1)>`;
    context.tagsConfig[payload] = '#abcdef';
    context.renderModalTagsSelection();
    const container = document.getElementById('modal-tags-selection');
    const options = document.getElementById('modal-tags-options');
    assert.equal(options.children[0].children[1].textContent, payload);
    options.children[0].listeners.click();
    assert.deepEqual([...context.selectedModalTags], [payload]);
    assert.equal(container.children[0].children[0].textContent, payload);
    assert.equal(container.children[0].style.backgroundColor, '#abcdef');
    assert.equal(container.children[0].style.color, '#000000');
    container.children[0].listeners.click();
    assert.deepEqual([...context.selectedModalTags], []);
});

test('time-entry text is escaped and action handlers retain the original IDs', async () => {
    const { context, document } = harness();
    const payload = `"><img src=x onerror=alert(1)>`;
    const entries = [
        { id: payload, startTime: '2026-12-01T10:00:00Z', durationHours: 1,
          userEmail: payload, comment: payload, locked: false, isBillable: true },
        { id: 'locked', startTime: '2026-12-01T10:00:00Z', durationHours: 2,
          locked: true, lockedPeriod: payload, isBillable: false }
    ];
    const lockButton = element();
    lockButton.dataset = { timeEntryLock: '0' };
    const deleteButton = element();
    deleteButton.dataset = { timeEntryDelete: '0' };
    const list = document.getElementById('task-time-entries-list');
    list.querySelectorAll = selector => selector === '[data-time-entry-lock]' ? [lockButton] : [deleteButton];
    document.getElementById('modal-task-id').value = 'task';
    context.window.i18n = { text: (key, fallback) => key === 'task.date' ? payload : fallback };
    context.fetch = async () => ({ ok: true, json: async () => ({ entries }) });
    let locked;
    let deleted;
    context.toggleTimeEntryLock = (id, value) => { locked = { id, value }; };
    context.deleteTimeEntry = id => { deleted = id; };
    runInNewContext(extract('        async function loadTimeEntries()', '        async function deleteTimeEntry('), context);
    await context.loadTimeEntries();
    assert.doesNotMatch(list.innerHTML, /<img|onclick=/);
    assert.match(list.innerHTML, /&lt;img/);
    lockButton.listeners.click();
    deleteButton.listeners.click();
    assert.equal(locked.id, payload);
    assert.equal(locked.value, true);
    assert.equal(deleted, payload);
});
