import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/deep-links.js', import.meta.url), 'utf8');
const { deepLinkUrl, readDeepLink } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('links preserve the selected view and board context and safely encode IDs', () => {
    for (const kind of ['task', 'deliverable', 'project', 'customer']) {
        const href = deepLinkUrl('https://example.test/kanban/index.html?view=kanban&other=keep#anchor', {
            kind, id: 'value /&?', view: 'table', customer: 'customer id', project: 'project&id'
        });
        const url = new URL(href);
        assert.equal(url.searchParams.get('view'), 'table');
        assert.equal(url.searchParams.get('other'), 'keep');
        assert.equal(url.hash, '#anchor');
        assert.deepEqual(readDeepLink(href), {
            kind, id: 'value /&?', customer: 'customer id', project: 'project&id'
        });
    }
});

test('clearing a selection removes stale item and board parameters', () => {
    const href = deepLinkUrl('https://example.test/?view=table&item=task&id=one&boardCustomer=c&boardProject=p', {
        kind: null, id: null, view: 'kanban', customer: '', project: ''
    });
    const url = new URL(href);
    assert.equal(url.search, '');
    assert.equal(readDeepLink(href), null);
});

test('malformed item links are reported instead of opening a different item', () => {
    assert.throws(() => readDeepLink('https://example.test/?item=task'), /Invalid deep link/);
    assert.throws(() => readDeepLink('https://example.test/?item=unknown&id=one'), /Invalid deep link/);
});
