import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = await readFile(new URL('../wwwroot/index.html', import.meta.url), 'utf8');
const start = html.indexOf('        function renderTableBulkToolbar()');
const end = html.indexOf('        let tableExportBusy', start);
const hoursStart = html.indexOf('        function parseHoursInput(text)');
const hoursEnd = html.indexOf('        // Shared with hierarchy.js', hoursStart);
assert.ok(start >= 0 && end > start && hoursStart >= 0 && hoursEnd > hoursStart);
const code = html.slice(hoursStart, hoursEnd) + html.slice(start, end) +
    '\nwindow.renderToolbar = renderTableBulkToolbar; window.applyBulk = applyTableBulk;';

function harness(initial, failureId = null) {
    class Element {
        constructor() {
            this.children = []; this.listeners = {}; this.attributes = {}; this.hidden = false;
            this.value = ''; this.isConnected = true; this.classList = { add() {} };
        }
        append(...nodes) { this.children.push(...nodes); }
        replaceChildren(...nodes) { this.children = nodes; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        focus() {}
        click() { if (!this.disabled) return this.listeners.click?.(); }
        querySelector(selector) {
            if (selector !== 'button') return null;
            for (const child of this.children) {
                if (child.type === 'button') return child;
                const nested = child.querySelector(selector);
                if (nested) return nested;
            }
            return null;
        }
    }
    const toolbar = new Element(), result = new Element(), calls = [], notices = [];
    const tasks = initial.map((item, index) => ({ id: `t${index + 1}`, taskNumber: `P-${index + 1}`, ...item }));
    const selected = new Set(tasks.map(task => task.id));
    const window = {
        viewTabs: { current: () => 'table' },
        TaskAPI: {
            getTask: async id => ({ ...tasks.find(task => task.id === id) }),
            updateTask: async (id, payload) => {
                calls.push([id, payload]);
                if (id === failureId) throw new Error('test failure');
            }
        }
    };
    const document = {
        documentElement: { lang: 'en' },
        createElement: () => new Element(),
        getElementById: id => id === 'task-table-bulk-toolbar' ? toolbar
            : id === 'task-table-bulk-result' ? result
            : { classList: { contains: () => true } }
    };
    runInNewContext(code, {
        window, document, selectedTableTasks: selected, tasks, owners: [], workflowPaths: {}, tagsConfig: {},
        tableBulkBusy: false, tableInlineBusy: false, taskDataStatus: 'ready',
        tableUserId: () => 'user', activeProjectBoardId: '', ensureAuthenticatedOrToast: () => true,
        closeTableBulkFlyouts() {}, renderBoard() {}, normalizeTaskFromAPI: value => value,
        loadTasksFromCloud: async () => {}, showToast: value => notices.push(value),
        executeTableBulk: async (items, action) => {
            const completed = [], failed = [];
            for (const item of items) {
                try { completed.push({ item, changed: await action(item) }); }
                catch (error) { failed.push({ item, error }); }
            }
            return { completed, failed };
        },
        t: (key, fallback, values = {}) => fallback.replace(/\{(\w+)\}/g, (_, key) => values[key]),
        console: { error() {} }
    });
    window.renderToolbar();
    function menu(label) {
        const wrapper = toolbar.children.find(item => item.children[0]?.textContent === `${label} ▾`);
        assert.ok(wrapper, `missing toolbar entry ${label}`);
        const [trigger, menu] = wrapper.children;
        trigger.click();
        return { search: menu.children[0], options: menu.children[1] };
    }
    return { window, menu, calls, selected, notices, result };
}

test('duration actions accept flexible input, reject invalid values and explicitly clear', async () => {
    const h = harness([{ estimatedHours: 4 }, { estimatedHours: null }]);
    const { search, options } = h.menu('Estimate');
    search.value = '-2h';
    search.listeners.input();
    options.children[0].children[0].click();
    assert.equal(h.calls.length, 0);
    assert.match(h.notices[0], /valid duration/);
    search.value = '1d 2h';
    search.listeners.input();
    await options.children[0].children[0].click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [
        ['t1', { estimatedHours: 10 }], ['t2', { estimatedHours: 10 }]
    ]);

    const clear = harness([{ budgetHours: 5 }, { budgetHours: null }]);
    const clearMenu = clear.menu('Contracted time budget');
    await clearMenu.options.children[0].children[1].click();
    assert.deepEqual(JSON.parse(JSON.stringify(clear.calls)), [['t1', { budgetHours: 0 }]]);
});

test('billing type supports clear and preserves failed selections', async () => {
    const h = harness([{ billingType: 'fixedPrice' }, { billingType: null }, { billingType: 'timeAndMaterials' }], 't3');
    const { options } = h.menu('Billing type');
    await options.children[0].children[0].click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [
        ['t1', { billingType: '' }], ['t3', { billingType: '' }]
    ]);
    assert.deepEqual([...h.selected], ['t3']);
    assert.match(h.result.children[0].children[0].textContent, /1 geändert, 1 unverändert, 1 fehlgeschlagen/);
});

test('duration input does not silently lose values from complex expressions', async () => {
    for (const value of ['1d2h', '1h 2h']) {
        const h = harness([{ estimatedHours: 4 }, { estimatedHours: null }]);
        const { search, options } = h.menu('Estimate');
        search.value = value;
        search.listeners.input();
        await options.children[0].children[0].click();
        assert.equal(h.calls.length, 0, value);
        assert.match(h.notices[0], /valid duration/);
    }

    const h = harness([{ estimatedHours: 4 }, { estimatedHours: 14.5 }]);
    const { search, options } = h.menu('Estimate');
    search.value = '1,5d 2,5h';
    search.listeners.input();
    await options.children[0].children[0].click();
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [['t1', { estimatedHours: 14.5 }]]);
});
