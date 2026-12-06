import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showDayConflictDialog } from '../wwwroot/day-conflict-dialog.mjs';

class FakeNode {
    constructor(tagName = '') {
        this.tagName = tagName;
        this.children = [];
        this.parentNode = null;
        this.listeners = new Map();
        this.className = '';
        this.type = '';
        this._text = '';
    }

    append(...nodes) {
        for (const node of nodes) {
            node.parentNode = this;
            this.children.push(node);
        }
    }

    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
    }

    addEventListener(type, listener) {
        const listeners = this.listeners.get(type) ?? [];
        listeners.push(listener);
        this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter(item => item !== listener));
    }

    dispatch(type) {
        for (const listener of this.listeners.get(type) ?? []) listener();
    }

    set textContent(value) {
        this.children = [];
        this._text = String(value);
    }

    get textContent() {
        return this._text + this.children.map(child => child.textContent).join('');
    }
}

function createDocument() {
    const body = new FakeNode('body');
    return {
        body,
        createElement: tagName => new FakeNode(tagName),
        createTextNode: text => {
            const node = new FakeNode('#text');
            node.textContent = text;
            return node;
        }
    };
}

function buttonsIn(node) {
    return [
        ...(node.tagName === 'button' ? [node] : []),
        ...node.children.flatMap(buttonsIn)
    ];
}

async function withFakeDom(run) {
    const previousDocument = globalThis.document;
    globalThis.document = createDocument();
    try {
        return await run(globalThis.document);
    } finally {
        globalThis.document = previousDocument;
    }
}

test('cancel resolves immediately and removes the dialog', async () => {
    await withFakeDom(async document => {
        let timerCleared = false;
        const originalSetTimeout = globalThis.setTimeout;
        const originalClearTimeout = globalThis.clearTimeout;
        globalThis.setTimeout = () => 1;
        globalThis.clearTimeout = id => { timerCleared = id === 1; };
        try {
            const result = showDayConflictDialog('Montag', 8);
            buttonsIn(document.body)[0].dispatch('click');
            assert.equal(await result, 'cancel');
            assert.equal(document.body.children.length, 0);
            assert.equal(timerCleared, true);
        } finally {
            globalThis.setTimeout = originalSetTimeout;
            globalThis.clearTimeout = originalClearTimeout;
        }
    });
});

for (const [label, expected] of [['Ergänzen', 'append'], ['Ersetzen', 'replace']]) {
    test(`${label} resolves with ${expected}`, async () => {
        await withFakeDom(async document => {
            const originalSetTimeout = globalThis.setTimeout;
            const originalClearTimeout = globalThis.clearTimeout;
            globalThis.setTimeout = () => 1;
            globalThis.clearTimeout = () => {};
            try {
                const result = showDayConflictDialog('Dienstag', 8.5);
                buttonsIn(document.body).find(button => button.textContent === label).dispatch('click');
                assert.equal(await result, expected);
                assert.equal(document.body.children.length, 0);
            } finally {
                globalThis.setTimeout = originalSetTimeout;
                globalThis.clearTimeout = originalClearTimeout;
            }
        });
    });
}

test('timeout resolves cancel, removes the dialog, and clears its timer', async () => {
    await withFakeDom(async document => {
        let timeoutCallback;
        let timeoutDelay;
        let clearedTimer;
        const originalSetTimeout = globalThis.setTimeout;
        const originalClearTimeout = globalThis.clearTimeout;
        globalThis.setTimeout = (callback, delay) => {
            timeoutCallback = callback;
            timeoutDelay = delay;
            return 42;
        };
        globalThis.clearTimeout = id => { clearedTimer = id; };
        try {
            const result = showDayConflictDialog('Mittwoch', 9);
            assert.equal(timeoutDelay, 60000);
            timeoutCallback();
            assert.equal(await result, 'cancel');
            assert.equal(document.body.children.length, 0);
            assert.equal(clearedTimer, 42);
        } finally {
            globalThis.setTimeout = originalSetTimeout;
            globalThis.clearTimeout = originalClearTimeout;
        }
    });
});

test('parallel dialogs resolve independently and render day names as text', async () => {
    await withFakeDom(async document => {
        const originalSetTimeout = globalThis.setTimeout;
        const originalClearTimeout = globalThis.clearTimeout;
        globalThis.setTimeout = () => 1;
        globalThis.clearTimeout = () => {};
        try {
            const first = showDayConflictDialog('<img src=x onerror=alert(1)>', 8);
            const firstOverlay = document.body.children[0];
            const second = showDayConflictDialog('Freitag', 10);
            assert.equal(document.body.children.length, 2);
            assert.match(firstOverlay.textContent, /<img src=x onerror=alert\(1\)>/);
            assert.equal(buttonsIn(firstOverlay).length, 3);

            buttonsIn(firstOverlay).find(button => button.textContent === 'Ersetzen').dispatch('click');
            assert.equal(await first, 'replace');
            assert.equal(document.body.children.length, 1);
            buttonsIn(document.body.children[0]).find(button => button.textContent === 'Abbrechen').dispatch('click');
            assert.equal(await second, 'cancel');
            assert.equal(document.body.children.length, 0);
        } finally {
            globalThis.setTimeout = originalSetTimeout;
            globalThis.clearTimeout = originalClearTimeout;
        }
    });
});
