import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/index.html', import.meta.url), 'utf8');
const start = source.indexOf('        function renderTaskPanelHeading(');
const end = source.indexOf('        window.openAddTaskModal', start);
assert.ok(start >= 0 && end > start);

function render(taskId, title, tasks = [], column = 'ToDo') {
    const heading = {};
    const document = {
        documentElement: { lang: 'en' },
        getElementById: () => heading,
        createElement: tag => ({
            tag, style: {}, children: [],
            append(...children) { this.children.push(...children); }
        })
    };
    heading.replaceChildren = (...children) => { heading.children = children; };
    const context = {
        document, tasks, newTaskColumn: column,
        t: (key, fallback) => ({ 'task.createBacklog': 'New backlog task' }[key] || fallback)
    };
    runInNewContext(source.slice(start, end), context);
    context.renderTaskPanelHeading(taskId, title);
    return heading.children[1];
}

test('task heading shows the table task number and complete title as separate wrapping text', () => {
    const id = 'PROJECT-T-0123456789abcdef0123456789abcdef';
    const taskNumber = 'PROJECT-123';
    const title = 'A long task title with <markup> and an unbroken string '.repeat(5);
    const content = render(id, title, [{ id, taskNumber }]);
    assert.equal(content.children.length, 2);
    assert.equal(content.children[0].textContent, taskNumber);
    assert.equal(content.children[1].textContent, title);
    assert.match(content.children[0].className, /break-all/);
    assert.equal(content.children[1].style.overflowWrap, 'anywhere');
});

test('tasks without a task number use the same placeholder as the table', () => {
    const id = 'PROJECT-T-0123456789abcdef0123456789abcdef';
    const content = render(id, 'Title', [{ id }]);
    assert.equal(content.children[0].textContent, '—');
});

test('a new task retains its creation heading', () => {
    assert.equal(render('', '', [], 'Backlog').textContent, 'New backlog task');
});
