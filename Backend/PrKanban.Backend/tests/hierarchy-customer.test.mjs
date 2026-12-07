import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/hierarchy.js', import.meta.url), 'utf8');

class Element {
    constructor(tagName = '') {
        this.tagName = tagName;
        this.listeners = {};
        this.children = [];
        this.attributes = {};
        this.dataset = {};
        this.style = { setProperty() {} };
        const classes = new Set(['hidden']);
        this.classList = {
            add: name => classes.add(name), remove: name => classes.delete(name),
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
            contains: name => classes.has(name)
        };
        this.value = '';
        this.textContent = '';
    }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    append(...children) { children.forEach(child => { child.parentElement = this; }); this.children.push(...children); }
    add(child) { this.append(child); }
    replaceChildren(...children) { this.children = children; }
    querySelectorAll(selector) {
        const matches = [];
        const visit = element => {
            if ((selector === '[data-item-key]' && element.dataset?.itemKey) ||
                (selector === '.tree-name' && element.className === 'tree-name') ||
                selector === element.tagName) matches.push(element);
            (element.children || []).forEach(visit);
        };
        this.children.forEach(visit);
        return matches;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() { this.focused = true; }
    cloneNode() { return new Element(this.tagName); }
    replaceWith() {}
    remove() { this.parentElement.children = this.parentElement.children.filter(child => child !== this); }
    contains(target) { return this === target || this.children.some(child => child.contains?.(target)); }
    getBoundingClientRect() { return { right: 200, bottom: 100 }; }
    click() { return this.listeners.click({ preventDefault() {}, stopPropagation() {} }); }
    reset() {}
}

function setup(customerId, projectId = '', options = {}) {
    const elements = new Map();
    const get = id => {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
    };
    const form = get('details');
    form.elements = Object.fromEntries([
        'name', 'parent', 'debitorNo', 'crmUrl', 'crmLink', 'shortKey',
        'internalOrderNumber', 'customerOrderNumber', 'defaultAssigneeId',
        'initialEstimateHours', 'budgetHours'
    ].map(name => [name, new Element()]));
    const document = {
        documentElement: { lang: options.language || 'de' },
        getElementById: get,
        createElement: tag => new Element(tag),
        createElementNS: (_, tag) => new Element(tag),
        createTextNode: text => ({ textContent: text }),
        querySelectorAll: selector => selector === '#tree [data-item-key]' ? get('tree').querySelectorAll('[data-item-key]') : [],
        body: new Element('body')
    };
    const customers = [{ id: 'existing', name: 'Existing' }];
    const hierarchy = { customers, projects: options.projects || [], deliverables: options.deliverables || [] };
    const tasks = options.tasks || [];
    const view = { customerId, projectId, matchesTask: () => true, rows: tasks => [{ type: 'lane', tasks }] };
    let resetCount = 0;
    const links = [];
    const copies = [];
    const openedTasks = [];
    const requests = [];
    const requestBodies = [];
    const listeners = {};
    const window = {
        i18n: { text: (_, fallback) => fallback, ready: Promise.resolve() },
        AssigneeAPI: { getAssignees: async () => {
            if (options.assigneeError) throw new Error('Assignees unavailable');
            return options.assignees || [
                { id: 'assignee-1', name: 'Assignee', active: true },
                { id: 'inactive-1', name: 'Former Assignee', active: false }
            ];
        } },
        getHierarchyBoardView: () => view,
        selectBoardCustomer: id => { view.customerId = id; view.projectId = ''; resetCount++; },
        selectProjectBoard: async id => { view.projectId = id; },
        refreshProjectBoardOptions() {},
        viewTabs: { current: () => options.currentView || 'list' },
        deepLinks: options.noDeepLinks ? undefined : {
            set: (...args) => links.push(args),
            copy: async (...args) => copies.push(args)
        },
        confirm: () => options.confirm !== false,
        openHierarchyTask: async id => { openedTasks.push(id); return options.taskResult !== false; },
        closeDetailsPanel: () => options.closeResult !== false,
        innerWidth: 1000, innerHeight: 800,
        addEventListener(type, handler) { (listeners[type] ||= []).push(handler); }
    };
    const fetch = async (path, options = {}) => {
        requests.push(path);
        requestBodies.push({ path, options });
        let body;
        if (path.endsWith('/auth/user')) body = { data: { isAdmin: true } };
        else if (path.includes('/tasks?')) body = { data: { tasks, pagination: { total: tasks.length } } };
        else if (path.endsWith('/time-entries')) body = { entries: [] };
        else if (path.endsWith('/hierarchy')) body = { ...hierarchy, customers: [...customers] };
        else if (path.endsWith('/hierarchy/customers') && options.method === 'POST') {
            body = { id: 'new', ...JSON.parse(options.body) };
            customers.push(body);
        } else if (path.endsWith('/hierarchy/customers/existing') && options.method === 'PUT') {
            body = { id: 'existing', ...JSON.parse(options.body) };
            customers[0] = body;
        } else if (path.endsWith('/hierarchy/projects/project') && options.method === 'PUT') {
            body = { id: 'project', ...JSON.parse(options.body) };
        } else throw new Error(`Unexpected request: ${path}`);
        return { ok: true, json: async () => body };
    };
    window.apiFetch = fetch;
    runInNewContext(source, { window, document, fetch, console, Map, Option: class {
        constructor(text, value) { this.textContent = text; this.value = value; this.disabled = false; }
    } });
    const namesInTree = () => {
        const names = [];
        const visit = node => {
            if (node.className === 'tree-name') names.push(node.textContent);
            (node.children || []).forEach(visit);
        };
        visit(get('tree'));
        return names;
    };
    return { window, document, get, form, view, namesInTree, links, copies, openedTasks, requests,
        requestBodies, listeners, resetCount: () => resetCount };
}

for (const [label, customer, project] of [
    ['without a filter', '', ''],
    ['with a customer filter', 'existing', ''],
    ['with a project filter', 'existing', 'project']
]) {
    test(`new customer is visible ${label}`, async () => {
        const ui = setup(customer, project);
        await ui.window.hierarchyView.activate();
        ui.get('new-customer').listeners.click();
        ui.form.elements.name.value = 'New customer';
        await ui.form.listeners.submit({ preventDefault() {} });
        assert.ok(ui.namesInTree().includes('New customer'));
        assert.equal(ui.view.customerId, '');
        assert.equal(ui.view.projectId, '');
        assert.equal(ui.resetCount(), customer ? 1 : 0);
    });
}

test('editing a customer preserves the active filter', async () => {
    const ui = setup('existing');
    await ui.window.hierarchyView.activate();
    const customerButton = ui.get('tree').children[0].children[0].children.find(child => child.className === 'tree-name');
    customerButton.listeners.click({ preventDefault() {}, stopPropagation() {} });
    ui.form.elements.name.value = 'Renamed customer';
    await ui.form.listeners.submit({ preventDefault() {} });
    assert.deepEqual(ui.namesInTree(), ['Renamed customer']);
    assert.equal(ui.view.customerId, 'existing');
    assert.equal(ui.resetCount(), 0);
    assert.deepEqual(ui.links.at(-1), ['customer', 'existing']);
});

test('project default assignment saves the selected system user ID', async () => {
    const ui = setup('', '', nested);
    await ui.window.hierarchyView.activate();
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), true);
    ui.form.elements.defaultAssigneeId.value = 'assignee-1';
    await ui.form.listeners.submit({ preventDefault() {} });
    const save = ui.requestBodies.find(item => item.path.endsWith('/hierarchy/projects/project'));
    assert.equal(JSON.parse(save.options.body).defaultAssigneeId, 'assignee-1');
});

test('project default assignment is omitted after authoritative user-list failure', async () => {
    const data = {
        ...nested,
        projects: [{ ...nested.projects[0], defaultAssigneeId: 'inactive-1' }]
    };
    const ui = setup('', '', { ...data, assigneeError: true });
    await ui.window.hierarchyView.activate();
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), true);
    assert.equal(ui.form.elements.defaultAssigneeId.disabled, true);
    await ui.form.listeners.submit({ preventDefault() {} });
    const save = ui.requestBodies.find(item => item.path.endsWith('/hierarchy/projects/project'));
    assert.equal(Object.hasOwn(JSON.parse(save.options.body), 'defaultAssigneeId'), false);
});

const nested = {
    projects: [{ id: 'project', customerId: 'existing', name: 'Project', shortKey: 'PR' }],
    deliverables: [{ id: 'deliverable', projectId: 'project', name: 'Deliverable' }],
    tasks: [{ id: 'task', deliverableId: 'deliverable', title: 'Task' }]
};
const editEvent = { preventDefault() {}, stopPropagation() {} };
const findRow = (ui, key) => ui.get('tree').querySelectorAll('[data-item-key]').find(row => row.dataset.itemKey === key);

for (const [kind, id] of [['customer', 'existing'], ['project', 'project'], ['deliverable', 'deliverable'], ['task', 'task']]) {
    test(`deep link loads and selects ${kind}, expanding ancestors without changing view`, async () => {
        const ui = setup('other', 'other-project', { ...nested, currentView: 'kanban' });
        await ui.window.hierarchyView.activate();
        ui.window.hierarchyView.setAllExpanded(false);
        assert.equal(await ui.window.hierarchyView.openDeepLink(kind, id), true);
        const row = findRow(ui, `${kind}s:${id}`);
        assert.ok(row.classList.contains('is-selected'));
        if (kind !== 'task') assert.deepEqual(ui.links.at(-1), [kind, id]);
        else assert.deepEqual(ui.openedTasks, ['task']);
        const ancestors = kind === 'customer' ? [] : ['customers:existing'];
        if (kind === 'deliverable' || kind === 'task') ancestors.push('projects:project');
        if (kind === 'task') ancestors.push('deliverables:deliverable');
        for (const key of ancestors) assert.equal(findRow(ui, key).parentElement.open, true);
        assert.equal(ui.window.viewTabs.current(), 'kanban');
    });
}

test('deep link awaits in-flight activation rather than fetching twice', async () => {
    const ui = setup('');
    const loading = ui.window.hierarchyView.activate();
    assert.equal(await ui.window.hierarchyView.openDeepLink('customer', 'existing'), true);
    await loading;
    assert.equal(ui.requests.filter(path => path.endsWith('/hierarchy')).length, 1);
});

test('sidebar deep link can preserve conflicting shared board context', async () => {
    const ui = setup('other', 'other-project', { ...nested, currentView: 'kanban' });
    assert.equal(await ui.window.hierarchyView.openDeepLink('deliverable', 'deliverable', { preserveBoardContext: true }), true);
    assert.equal(ui.view.customerId, 'other');
    assert.equal(ui.view.projectId, 'other-project');
    assert.equal(ui.resetCount(), 0);
    assert.equal(ui.form.elements.name.value, 'Deliverable');
    assert.deepEqual(ui.links.at(-1), ['deliverable', 'deliverable']);
    assert.equal(ui.window.viewTabs.current(), 'kanban');
    assert.equal(await ui.window.hierarchyView.openDeepLink('deliverable', 'deliverable'), true);
    assert.equal(ui.view.customerId, '');
    assert.equal(ui.view.projectId, '');
    assert.ok(findRow(ui, 'deliverables:deliverable').classList.contains('is-selected'));
});

test('deep link activates an unloaded hierarchy and rejects missing or unsupported targets without URL changes', async () => {
    const ui = setup('');
    assert.equal(await ui.window.hierarchyView.openDeepLink('invalid', 'existing'), false);
    assert.equal(await ui.window.hierarchyView.openDeepLink('__proto__', 'existing'), false);
    assert.equal(ui.requests.length, 0);
    assert.equal(await ui.window.hierarchyView.openDeepLink('customer', 'missing'), false);
    assert.equal(ui.links.length, 0);
    assert.equal(await ui.window.hierarchyView.openDeepLink('customer', 'existing'), true);
});

test('declining dirty changes preserves form, selection, filters and URL for entity and task links', async () => {
    const ui = setup('existing', '', { ...nested, confirm: false });
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.form.elements.name.value = 'Unsaved';
    ui.form.listeners.input({ target: ui.form.elements.name });
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), false);
    assert.equal(await ui.window.hierarchyView.openDeepLink('task', 'task'), false);
    assert.equal(ui.form.elements.name.value, 'Unsaved');
    assert.equal(findRow(ui, 'customers:existing').classList.contains('is-selected'), true);
    assert.equal(ui.view.customerId, 'existing');
    assert.deepEqual(ui.links, [['customer', 'existing']]);
    assert.deepEqual(ui.openedTasks, []);
});

test('reopening selected entity preserves dirty edits without prompting', async () => {
    const ui = setup('', '', { confirm: false });
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.form.elements.name.value = 'Unsaved';
    ui.form.listeners.input({ target: ui.form.elements.name });
    assert.equal(await ui.window.hierarchyView.openDeepLink('customer', 'existing'), true);
    assert.equal(ui.form.elements.name.value, 'Unsaved');
});

test('accepting dirty changes selects the linked entity and updates its URL', async () => {
    const ui = setup('', '', nested);
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.form.elements.name.value = 'Unsaved';
    ui.form.listeners.input({ target: ui.form.elements.name });
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), true);
    assert.equal(ui.form.elements.name.value, 'Project');
    assert.deepEqual(ui.links.at(-1), ['project', 'project']);
});

test('task panel refusal preserves hierarchy form and URL across views', async () => {
    const ui = setup('', '', { ...nested, currentView: 'table', closeResult: false, taskResult: false });
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.get('task-details-panel').classList.remove('hidden');
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), false);
    assert.equal(await ui.window.hierarchyView.openDeepLink('task', 'task'), false);
    assert.deepEqual(ui.links, [['customer', 'existing']]);
    assert.equal(ui.form.elements.name.value, 'Existing');
    assert.equal(findRow(ui, 'customers:existing').classList.contains('is-selected'), true);
});

test('failed task opening retains dirty changes and previous selection', async () => {
    const options = { ...nested, taskResult: false };
    const ui = setup('', '', options);
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.form.elements.name.value = 'Unsaved';
    ui.form.listeners.input({ target: ui.form.elements.name });
    assert.equal(await ui.window.hierarchyView.openDeepLink('task', 'task'), false);
    assert.equal(ui.form.elements.name.value, 'Unsaved');
    assert.equal(findRow(ui, 'customers:existing').classList.contains('is-selected'), true);
    options.confirm = false;
    assert.equal(await ui.window.hierarchyView.openDeepLink('project', 'project'), false);
    assert.deepEqual(ui.links, [['customer', 'existing']]);
});

test('new entity clears selection URL, but lifecycle reset preserves a deep link', async () => {
    const ui = setup('');
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.get('new-customer').listeners.click();
    assert.deepEqual(ui.links.at(-1), [null, null]);
    await ui.window.hierarchyView.openDeepLink('customer', 'existing');
    ui.window.hierarchyView.reset();
    assert.deepEqual(ui.links.at(-1), ['customer', 'existing']);
});

test('selection works before optional deepLinks API is available', async () => {
    const ui = setup('', '', { noDeepLinks: true });
    assert.equal(await ui.window.hierarchyView.openDeepLink('customer', 'existing'), true);
});

for (const [kind, id] of [['customer', 'existing'], ['project', 'project'], ['deliverable', 'deliverable']]) {
    test(`${kind} ellipsis menu copies its link without changing selection and supports Escape`, async () => {
        const ui = setup('', '', nested);
        await ui.window.hierarchyView.activate();
        const row = findRow(ui, `${kind}s:${id}`);
        const trigger = row.children.at(-1).children.at(-1);
        assert.equal(trigger.attributes['aria-haspopup'], 'menu');
        trigger.click();
        const menu = ui.document.body.children[0];
        assert.equal(menu.attributes.role, 'menu');
        assert.equal(menu.children[0].textContent, 'Link kopieren');
        await menu.children[0].click();
        assert.deepEqual(ui.copies, [[kind, id]]);
        assert.deepEqual(ui.links, []);
        assert.equal(ui.document.body.children.length, 0);
        trigger.click();
        ui.listeners.keydown[0]({ key: 'Escape', preventDefault() {} });
        assert.equal(trigger.attributes['aria-expanded'], 'false');
        assert.equal(trigger.focused, true);
    });

    test(`${kind} copy link menu uses English when selected`, async () => {
        const ui = setup('', '', { ...nested, language: 'en' });
        await ui.window.hierarchyView.activate();
        findRow(ui, `${kind}s:${id}`).children.at(-1).children.at(-1).click();
        assert.equal(ui.document.body.children[0].children[0].textContent, 'Copy Link');
    });
}
