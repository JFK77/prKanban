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

test('assignee swimlanes are keyed by identity rather than duplicate display names', () => {
    const first = { assigneeId: 'id-1', owner: 'Same Name' };
    const second = { assigneeId: 'id-2', owner: 'Same Name' };
    const unassigned = { assigneeId: null, owner: null };
    const key = task => task.assigneeId || '';
    const label = (task, _, id) => id ? `${task.owner} (${id})` : 'Not Assigned';
    const rows = buildSwimlaneRows([first, second, unassigned], [first, second, unassigned],
        'owner', 'NONE', new Set(), key, label);
    assert.deepEqual(rows.filter(row => row.type === 'group').map(row => [row.id, row.value]), [
        ['p-owner-', 'Not Assigned'],
        ['p-owner-id-1', 'Same Name (id-1)'],
        ['p-owner-id-2', 'Same Name (id-2)']
    ]);
});
