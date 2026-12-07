import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    assigneeLabel,
    assigneeOptions,
    createAssigneeLabels,
    validateAssigneeList
} from '../wwwroot/assignee-options.mjs';

const users = [
    { id: 'a1b2c3d4-active', name: 'Same Name', active: true },
    { id: 'z9y8x7w6-active', name: 'Same Name', active: true },
    { id: 'inactive-id', name: 'Former User', active: false }
];

test('assignee list validation rejects malformed or duplicate identities', () => {
    assert.deepEqual(validateAssigneeList(users), users);
    assert.throws(() => validateAssigneeList({}), /Invalid assignee list/);
    assert.throws(() => validateAssigneeList([{ id: 'x', name: 'X', active: 'true' }]), /Invalid assignee list/);
    assert.throws(() => validateAssigneeList([
        { id: 'x', name: 'One', active: true },
        { id: 'x', name: 'Two', active: true }
    ]), /Invalid assignee list/);
});

test('duplicate display names include identity suffixes and selection options keep inactive assignments display-only', () => {
    const labels = createAssigneeLabels(users);
    assert.equal(labels.get(users[0].id), 'Same Name (a1b2c3d4)');
    assert.equal(labels.get(users[1].id), 'Same Name (z9y8x7w6)');
    assert.deepEqual(assigneeOptions(users, null, 'Not Assigned').map(option => option.id),
        ['', users[0].id, users[1].id]);
    assert.deepEqual(assigneeOptions(users, users[2].id, 'Not Assigned').map(option => option.id),
        ['', users[0].id, users[1].id, users[2].id]);
    assert.equal(assigneeOptions(users, users[2].id, 'Not Assigned').at(-1).active, false);
    assert.equal(assigneeLabel(users, null, 'Not Assigned'), 'Not Assigned');
});
