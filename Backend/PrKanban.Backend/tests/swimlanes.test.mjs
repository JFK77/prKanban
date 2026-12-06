import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSwimlaneRows, primarySwimlaneId, secondarySwimlaneId } from '../wwwroot/swimlanes.mjs';

const a = { owner: 'Alice Smith', type: 'Feature' };
const b = { owner: 'Alice Smith', type: 'Bug' };
const c = { owner: 'Bob', type: 'Feature' };

test('ungrouped and same-field grouping retain all filtered tasks', () => {
    const active = [a, b];
    assert.deepEqual(buildSwimlaneRows(active, [a, b, c], 'NONE', 'type', new Set()), [
        { type: 'lane', tasks: active }
    ]);
    const rows = buildSwimlaneRows(active, [a, b, c], 'owner', 'owner', new Set());
    assert.deepEqual(rows.map(row => [row.type, row.value, row.tasks]), [
        ['group', 'Alice Smith', [a, b]], ['lane', undefined, [a, b]],
        ['group', 'Bob', []], ['lane', undefined, []]
    ]);
});

test('nested groups respect filtered tasks, ordering and collapsed lanes', () => {
    const aliceId = primarySwimlaneId('owner', 'Alice Smith');
    const featureId = secondarySwimlaneId(aliceId, 'type', 'Feature');
    assert.equal(aliceId, 'p-owner-Alice-Smith');
    assert.equal(featureId, 's-p-owner-Alice-Smith-type-Feature');
    const rows = buildSwimlaneRows([a, b], [c, a, b], 'owner', 'type', new Set([featureId]));
    assert.deepEqual(rows.map(row => [row.type, row.level, row.value, row.tasks]), [
        ['group', 1, 'Alice Smith', [a, b]],
        ['group', 2, 'Bug', [b]],
        ['lane', undefined, undefined, [b]],
        ['group', 2, 'Feature', [a]],
        ['group', 1, 'Bob', []]
    ]);
    const closed = buildSwimlaneRows([a, b], [c, a, b], 'owner', 'type', new Set([aliceId]));
    assert.deepEqual(closed.map(row => [row.level, row.value]), [[1, 'Alice Smith'], [1, 'Bob']]);
});
