import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortTasksByPriority, computeNewOrder } from '../wwwroot/task-order.mjs';

test('task ordering uses position, creation time and id as tie breakers', () => {
    const tasks = [
        { id: 'later', createdAt: '2026-02-01' },
        { id: 'b', order: 10, createdAt: '2026-01-01' },
        { id: 'a', order: 10, createdAt: '2026-01-01' },
        { id: 'first', order: 1 }
    ];
    assert.deepEqual(tasks.sort(sortTasksByPriority).map(task => task.id), ['first', 'a', 'b', 'later']);
});

test('new positions retain empty, append, insert and fallback behavior', () => {
    const lane = [{ id: 'a', order: 1024 }, { id: 'b', order: 2048 }];
    assert.equal(computeNewOrder([], null), 1024);
    assert.equal(computeNewOrder(lane, null), 3072);
    assert.equal(computeNewOrder(lane, 'a'), 0);
    assert.equal(computeNewOrder(lane, 'b'), 1536);
    assert.equal(computeNewOrder(lane, 'missing'), 0);
    assert.equal(computeNewOrder([{ id: 'a' }, { id: 'b' }], 'b'), 1536);
    assert.equal(computeNewOrder([{ id: 'a', order: 5 }, { id: 'b', order: 5 }], 'b'), 5.5);
});
