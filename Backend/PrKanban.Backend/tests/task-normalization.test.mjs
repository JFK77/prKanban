import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    formatTaskCreationDate,
    normalizeColumnName,
    normalizeTaskFromAPI,
    normalizeTaskPayload
} from '../wwwroot/task-normalization.mjs';

test('task payload normalization preserves create/update timestamp and field semantics', () => {
    const original = { title: 'Review', column: 'InProgress', subColumn: 'Doing' };
    const created = normalizeTaskPayload(original);

    assert.equal(created.title, 'Review');
    assert.equal(created.columnName, 'InProgress');
    assert.equal(created.subColumnName, 'Doing');
    assert.equal('column' in created, false);
    assert.equal('subColumn' in created, false);
    assert.ok(Number.isFinite(Date.parse(created.createdAt)));
    assert.ok(Number.isFinite(Date.parse(created.updatedAt)));
    assert.equal('createdAt' in original, false);

    const updated = normalizeTaskPayload({ title: 'Review' }, true);
    assert.equal('createdAt' in updated, false);
    assert.ok(Number.isFinite(Date.parse(updated.updatedAt)));
});

test('assignee IDs preserve explicit null and omission semantics', () => {
    const explicitUnassigned = normalizeTaskPayload({ assigneeId: null }, true);
    const omitted = normalizeTaskPayload({ title: 'Leave assignment unchanged' }, true);
    assert.equal(explicitUnassigned.assigneeId, null);
    assert.equal(Object.hasOwn(omitted, 'assigneeId'), false);
});

test('API task normalization retains defaults, mapped columns and nullable values', () => {
    const backlog = normalizeTaskFromAPI({
        id: 'task-1',
        columnName: 'backlog',
        estimatedHours: 0,
        budgetHours: null,
        tags: null,
        checklists: {}
    });

    assert.equal(backlog.column, 'Backlog');
    assert.equal(backlog.subColumn, 'Backlog');
    assert.equal(backlog.assigneeId, null);
    assert.equal(backlog.owner, null);
    assert.equal(backlog.customer, 'No Customer');
    assert.equal(backlog.taskType, 'Task');
    assert.equal(backlog.estimatedHours, 0);
    assert.equal(backlog.budgetHours, null);
    assert.deepEqual(backlog.tags, []);
    assert.deepEqual(backlog.checklists, []);

    const task = normalizeTaskFromAPI({
        columnName: 'in progress', subColumnName: 'Review', assigneeId: 'user-1', owner: 'Assigned Name'
    });
    assert.equal(task.column, 'InProgress');
    assert.equal(task.subColumn, 'Review');
    assert.equal(task.assigneeId, 'user-1');
    assert.equal(task.owner, 'Assigned Name');
});

test('column normalization maps known aliases and leaves custom names unchanged', () => {
    assert.equal(normalizeColumnName(null), 'ToDo');
    assert.equal(normalizeColumnName('TO DO'), 'ToDo');
    assert.equal(normalizeColumnName('InProgress'), 'InProgress');
    assert.equal(normalizeColumnName('Quality Gate'), 'Quality Gate');
    assert.equal(normalizeColumnName(' quality gate '), ' quality gate ');
});

test('creation date normalization keeps UTC assumptions, offsets, invalid values and document locale', () => {
    const previousDocument = globalThis.document;
    globalThis.document = { documentElement: { lang: 'de-DE' } };
    try {
        const utcInput = '2026-03-08T01:30:00';
        assert.equal(
            formatTaskCreationDate(utcInput),
            new Date(`${utcInput}Z`).toLocaleString('de-DE')
        );

        const offsetInput = '2026-03-08T01:30:00+02:00';
        assert.equal(
            formatTaskCreationDate(offsetInput),
            new Date(offsetInput).toLocaleString('de-DE')
        );

        globalThis.document.documentElement.lang = 'en-US';
        assert.equal(
            formatTaskCreationDate(utcInput),
            new Date(`${utcInput}Z`).toLocaleString('en-US')
        );
        assert.equal(formatTaskCreationDate('invalid'), '—');
        assert.equal(formatTaskCreationDate(''), '—');
    } finally {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
    }
});
