import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/toast.js', import.meta.url), 'utf8');
const { createToast } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function setup() {
    const message = { textContent: '' };
    const icon = { className: '' };
    const classes = new Set();
    const toast = {
        dataset: {},
        querySelector: selector => selector === '#toast-message' ? message : icon,
        classList: {
            add: value => classes.add(value),
            remove: value => classes.delete(value)
        }
    };
    return { show: createToast(toast), toast, message, icon, classes };
}

test('displays the specified notification type and icon', () => {
    const { show, toast, message, icon, classes } = setup();
    for (const [type, iconName] of [
        ['success', 'fa-circle-check'],
        ['warning', 'fa-triangle-exclamation'],
        ['error', 'fa-circle-exclamation']
    ]) {
        show(`Message ${type}`, type);
        assert.equal(toast.dataset.type, type);
        assert.equal(message.textContent, `Message ${type}`);
        assert.ok(icon.className.includes(iconName));
        assert.ok(classes.has('show'));
    }
    show('Deleted');
    assert.equal(toast.dataset.type, 'error');
    assert.throws(() => show('Bad type', 'other'), /Unknown toast type/);
});

test('a new notification keeps its full display time', () => {
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    const pending = new Map();
    let nextId = 0;
    globalThis.setTimeout = (callback, delay) => {
        assert.equal(delay, 3500);
        pending.set(++nextId, callback);
        return nextId;
    };
    globalThis.clearTimeout = id => pending.delete(id);
    try {
        const { show, message, classes } = setup();
        show('First', 'warning');
        show('Second', 'success');
        assert.equal(pending.size, 1);
        assert.equal(message.textContent, 'Second');
        assert.ok(classes.has('show'));
        [...pending.values()][0]();
        assert.ok(!classes.has('show'));
    } finally {
        globalThis.setTimeout = originalSetTimeout;
        globalThis.clearTimeout = originalClearTimeout;
    }
});
