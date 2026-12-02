import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/hierarchy.js', import.meta.url), 'utf8');

class Element {
    constructor() {
        this.listeners = {};
        this.children = [];
        this.dataset = {};
        this.style = { setProperty() {} };
        this.classList = { add() {}, remove() {}, toggle() {}, contains() { return true; } };
        this.value = '';
        this.textContent = '';
    }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    querySelectorAll() { return []; }
    setAttribute() {}
    focus() {}
    reset() {}
}

function setup(customerId, projectId = '') {
    const elements = new Map();
    const get = id => {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
    };
    const form = get('details');
    form.elements = Object.fromEntries([
        'name', 'parent', 'debitorNo', 'crmUrl', 'crmLink', 'shortKey',
        'internalOrderNumber', 'customerOrderNumber', 'defaultAssignee',
        'initialEstimateHours', 'budgetHours'
    ].map(name => [name, new Element()]));
    const document = {
        getElementById: get,
        createElement: () => new Element(),
        createElementNS: () => new Element(),
        createTextNode: text => ({ textContent: text }),
        querySelectorAll: () => []
    };
    const customers = [{ id: 'existing', name: 'Existing' }];
    const view = { customerId, projectId, matchesTask: () => true, rows: () => [] };
    let resetCount = 0;
    const window = {
        i18n: { text: (_, fallback) => fallback, ready: Promise.resolve() },
        getHierarchyBoardView: () => view,
        selectBoardCustomer: id => { view.customerId = id; view.projectId = ''; resetCount++; },
        refreshProjectBoardOptions() {},
        viewTabs: { current: () => 'list' },
        addEventListener() {}
    };
    const fetch = async (path, options = {}) => {
        let body;
        if (path.endsWith('/auth/user')) body = { data: { isAdmin: true } };
        else if (path.includes('/tasks?')) body = { data: { tasks: [], pagination: { total: 0 } } };
        else if (path.endsWith('/hierarchy')) body = { customers: [...customers], projects: [], deliverables: [] };
        else if (path.endsWith('/hierarchy/customers') && options.method === 'POST') {
            body = { id: 'new', ...JSON.parse(options.body) };
            customers.push(body);
        } else if (path.endsWith('/hierarchy/customers/existing') && options.method === 'PUT') {
            body = { id: 'existing', ...JSON.parse(options.body) };
            customers[0] = body;
        } else throw new Error(`Unexpected request: ${path}`);
        return { ok: true, json: async () => body };
    };
    runInNewContext(source, { window, document, fetch, console, Map, Option: class {} });
    const namesInTree = () => {
        const names = [];
        const visit = node => {
            if (node.className === 'tree-name') names.push(node.textContent);
            (node.children || []).forEach(visit);
        };
        visit(get('tree'));
        return names;
    };
    return { window, get, form, view, namesInTree, resetCount: () => resetCount };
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
});
