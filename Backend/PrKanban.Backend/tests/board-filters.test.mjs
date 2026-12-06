import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterBoardTasks, getContextTasks } from '../wwwroot/board-filters.mjs';

const noFilters = {
    selectedFilterOwners: [],
    selectedFilterCreators: [],
    selectedFilterTypes: [],
    selectedFilterTags: [],
    showArchived: false
};

test('board context keeps project precedence and customer project membership', () => {
    const tasks = [
        { id: 'one', projectId: 'p1' },
        { id: 'two', projectId: 'p2' },
        { id: 'none', projectId: '' }
    ];
    const projects = [
        { id: 'p1', customerId: 'c1' },
        { id: 'p2', customerId: 'c2' }
    ];

    assert.deepEqual(
        getContextTasks(tasks, '', 'c1', projects).map(task => task.id),
        ['one']
    );
    assert.deepEqual(
        getContextTasks(tasks, 'p2', 'c1', projects).map(task => task.id),
        ['two']
    );
    assert.equal(getContextTasks(tasks, '', '', projects), tasks);
});

test('archive and absent archive values retain their strict legacy behavior', () => {
    const tasks = [
        { id: 'active', isArchived: false },
        { id: 'missing' },
        { id: 'null', isArchived: null },
        { id: 'archived', isArchived: true }
    ];
    const context = { activeProjectBoardId: '', activeCustomerId: '', projectBoardOptions: [] };

    assert.deepEqual(filterBoardTasks(tasks, context, noFilters).map(task => task.id),
        ['active', 'missing', 'null']);
    assert.deepEqual(filterBoardTasks(tasks, context, { ...noFilters, showArchived: true })
        .map(task => task.id), ['archived']);
});

test('owner, creator, type and any-selected-tag filters combine with AND', () => {
    const tasks = [
        { id: 'match', owner: 'A', userId: 'u1', taskType: 'Bug', tags: ['red'] },
        { id: 'wrong-tag', owner: 'A', userId: 'u1', taskType: 'Bug', tags: ['green'] },
        { id: 'wrong-type', owner: 'A', userId: 'u1', taskType: 'Task', tags: ['red'] },
        { id: 'wrong-creator', owner: 'A', userId: 'u2', taskType: 'Bug', tags: ['red'] },
        { id: 'wrong-owner', owner: '', userId: 'u1', taskType: 'Bug', tags: ['red'] },
        { id: 'malformed-tags', owner: 'A', userId: 'u1', taskType: 'Bug', tags: null }
    ];
    const context = { activeProjectBoardId: '', activeCustomerId: '', projectBoardOptions: [] };
    const filters = {
        selectedFilterOwners: ['A'],
        selectedFilterCreators: ['u1'],
        selectedFilterTypes: ['Bug'],
        selectedFilterTags: ['blue', 'red'],
        showArchived: false
    };

    assert.deepEqual(filterBoardTasks(tasks, context, filters).map(task => task.id), ['match']);
});

test('empty filter values remain exact matches when explicitly selected', () => {
    const task = { id: 'empty-owner', owner: '', userId: 'u1', taskType: 'Task', tags: [''] };
    const context = { activeProjectBoardId: '', activeCustomerId: '', projectBoardOptions: [] };
    const filters = {
        selectedFilterOwners: [''],
        selectedFilterCreators: ['u1'],
        selectedFilterTypes: ['Task'],
        selectedFilterTags: [''],
        showArchived: false
    };

    assert.deepEqual(filterBoardTasks([task], context, filters).map(item => item.id), ['empty-owner']);
});
