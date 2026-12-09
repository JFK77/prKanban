import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';

const root = fileURLToPath(new URL('../../PrKanban.Backend/wwwroot/', import.meta.url));

async function setup(page, options = {}) {
  const columns = id => [
    { id: `${id}-backlog`, name: 'Backlog', masterColumnName: 'Backlog', sortOrder: 0 },
    { id: `${id}-todo`, name: 'Offen', masterColumnName: 'ToDo', sortOrder: 1 },
    { id: `${id}-work`, name: 'Arbeit', masterColumnName: 'InProgress', sortOrder: 2 },
    ...(options.sameMaster && id === 'p1'
      ? [{ id: 'p1-work2', name: 'Arbeit 2', masterColumnName: 'InProgress', sortOrder: 3 }]
      : [])
  ];
  const types = [
    { projectId: 'p1', name: 'Bug', color: '#ff0000', path: options.sameMaster ? ['p1-todo', 'p1-work2'] : ['p1-backlog', 'p1-todo'] },
    { projectId: 'p2', name: 'Bug', color: '#0000ff', path: ['p2-work'] },
    { projectId: 'p2', name: 'Feature', color: '#008800', path: ['p2-todo'] }
  ];
  const tags = [
    { projectId: 'p1', name: 'Urgent', color: '#aa0000', sortOrder: 0 },
    { projectId: 'p2', name: 'Urgent', color: '#0000aa', sortOrder: 0 },
    { projectId: 'p2', name: 'Other', color: '#008800', sortOrder: 1 }
  ];
  const tasks = ['p1', 'p2'].map((projectId, index) => ({
    id: `t${index + 1}`, title: `Task ${index + 1}`, taskType: 'Bug',
    projectId, projectBoardColumnId: `${projectId}-todo`, deliverableId: `d${index + 1}`,
    columnName: 'ToDo', subColumnName: 'Doing', tags: index === 0 && options.unknownTag ? ['Retired'] : ['Urgent'], userId: 'u1'
  }));
  if (options.chartHistory) {
    const time = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString();
    Object.assign(tasks[0], {
      taskNumber: 'P1-1', columnName: 'Done', createdAt: time(4),
      statusHistory: [
        { id: 1, columnName: 'InProgress', occurredAt: time(3) },
        { id: 2, columnName: 'Done', occurredAt: time(1) }
      ]
    });
    Object.assign(tasks[1], {
      taskNumber: 'P2-2', createdAt: time(4),
      statusHistory: [{ id: 3, columnName: 'ToDo', occurredAt: time(2) }]
    });
  }
  if (options.budgetCharts) {
    Object.assign(tasks[0], { taskNumber: 'P1-1', title: 'Fix <urgent> issue', budgetHours: 4, estimatedHours: 3 });
    Object.assign(tasks[1], { budgetHours: 8, estimatedHours: 6 });
  }
  const writes = [];
  let projectConfigReads = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/v1/auth/user') return json({ data: { userId: 'u1', email: 'admin@example.test', isAdmin: true, language: options.language || 'de' } });
      if (url.pathname === '/api/v1/auth/antiforgery') return json({ requestToken: 'token' });
      if (url.pathname === '/api/v1/translations') return json([]);
      if (url.pathname === '/api/v1/assignees' || url.pathname === '/api/v1/admin/users') return json([]);
      if (url.pathname === '/api/v1/board-wip-limits') return json({ limits: {} });
      if (url.pathname === '/api/v1/hierarchy') return json({
        customers: [{ id: 'c1', name: 'Customer' }],
        projects: ['p1', 'p2'].map(id => ({ id, name: id.toUpperCase(), shortKey: id.toUpperCase(), customerId: 'c1' })),
        deliverables: ['p1', 'p2'].map((id, i) => ({ id: `d${i + 1}`, name: `D${i + 1}`, projectId: id }))
      });
      if (url.pathname === '/api/v1/tasks') return json({ tasks, pagination: { total: tasks.length } });
      if (options.budgetCharts && /^\/api\/tasks\/t[12]\/time-entries$/.test(url.pathname))
        return json({ entries: [{ durationHours: 5, isBillable: true, startTime: '2026-12-01T10:00:00Z' }] });
      if (/^\/api\/v1\/tasks\/t[12]$/.test(url.pathname) && method === 'PUT') {
        const body = route.request().postDataJSON();
        writes.push({ kind: 'task-update', body });
        Object.assign(tasks.find(task => task.id === url.pathname.split('/').pop()), body);
        return json({ data: body });
      }
      if (url.pathname === '/api/v1/task-types') return json(types);
      if (url.pathname === '/api/v1/tags') return options.tagsUnavailable ? json({ title: 'Tags unavailable' }, 503) : json(tags);
      if (/\/comments$/.test(url.pathname)) return json([]);
      if (/\/api\/v1\/tasks\/.*\/position$/.test(url.pathname) && method === 'PUT') {
        writes.push({ kind: 'master-move', body: route.request().postDataJSON() });
        return route.fulfill({ status: 204 });
      }
      if (/\/api\/v1\/project-boards\/p[12]\/tasks\/.*\/position$/.test(url.pathname)) {
        writes.push({ kind: 'move', body: route.request().postDataJSON() });
        return route.fulfill({ status: 204 });
      }
      const match = url.pathname.match(/^\/api\/v1\/project-boards\/(p[12])(?:\/(task-types|tags))?$/);
      if (match) {
        const [, id, kind] = match;
        if (!kind) return json({
          projectId: id, projectName: id.toUpperCase(), canManage: true, leads: [],
          columns: columns(id), masterColumns: [{ name: 'ToDo', label: 'To Do' }]
        });
        const collection = kind === 'tags' ? tags : types;
        if (method === 'GET') {
          if (options.configReadFailure) return json({ detail: 'Konfiguration nicht verfügbar' }, 503);
          if (options.configRefreshFailure && ++projectConfigReads > 2)
            return json({ detail: 'Refresh unavailable' }, 503);
          return json(collection.filter(item => item.projectId === id));
        }
        const name = url.searchParams.get('name');
        const body = method === 'DELETE' ? null : route.request().postDataJSON();
        writes.push({ id, kind, method, name, body });
        if (options.configWriteFailure) return json(options.conflictCode
          ? { title: 'Project board configuration operation failed.', code: options.conflictCode }
          : { detail: 'Eintrag wird verwendet' }, 409);
        const index = collection.findIndex(item => item.projectId === id && item.name === name);
        if (method === 'POST') collection.push({ projectId: id, ...body });
        if (method === 'PUT' && index >= 0) collection[index] = { projectId: id, ...body };
        if (kind === 'task-types' && method === 'PUT') {
          for (const task of tasks.filter(task => task.projectId === id && task.taskType === name))
            task.taskType = body.name;
        }
        if (method === 'DELETE' && index >= 0) collection.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
      return json([]);
    }
    const path = resolve(root, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
    if (!path.startsWith(root)) return route.abort();
    const contentType = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css' }[extname(path)];
    try { return await route.fulfill({ path, contentType }); } catch { return route.abort(); }
  });
  await page.goto('http://project.test/index.html');
  await expect(page.locator('[data-task-id="t1"]').first()).toBeVisible();
  return writes;
}

test('same names keep their project colours, filters and editor choices', async ({ page }) => {
  await setup(page);
  const first = page.locator('.board-task-card[data-task-id="t1"]');
  const second = page.locator('.board-task-card[data-task-id="t2"]');
  await expect(first).toHaveCSS('border-left-color', 'rgb(255, 0, 0)');
  await expect(second).toHaveCSS('border-left-color', 'rgb(0, 0, 255)');
  await expect(first.locator('span').filter({ hasText: 'Urgent' }).first()).toHaveCSS('color', 'rgb(170, 0, 0)');
  await expect(second.locator('span').filter({ hasText: 'Urgent' }).first()).toHaveCSS('color', 'rgb(0, 0, 170)');
  await page.locator('#filter-type-trigger').click();
  await page.locator('#filter-type-dropdown label').filter({ hasText: 'Bug — P1' }).locator('input').check();
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await page.locator('#filter-type-dropdown button').first().click();
  await page.locator('#filter-tags-trigger').click();
  await page.locator('#filter-tags-dropdown label').filter({ hasText: 'Urgent — P2' }).locator('input').check();
  await expect(first).toHaveCount(0);
  await expect(second).toBeVisible();
  await page.locator('#filter-tags-dropdown button').first().click();
  await second.click();
  await expect(page.locator('#modal-project')).toHaveValue('p2');
  await expect(page.locator('#modal-type option')).toHaveText(['Bitte auswählen', 'Bug', 'Feature']);
  await expect(page.locator('#modal-tags-selection')).toContainText('Urgent');
  await page.locator('#modal-tags-trigger').click();
  await expect(page.locator('#modal-tags-options')).toContainText('Other');
});

test('historical charts include task titles in point and aging labels', async ({ page }) => {
  await setup(page, { chartHistory: true });
  await page.locator('#tab-dashboard').click();
  const charts = page.locator('#kanban-kpis article');
  for (const title of ['Control Chart', 'Cycle Time Scatterplot']) {
    const chart = charts.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const point = chart.locator('circle[role="button"]');
    await expect(point.locator('title')).toContainText('P1-1 — Task 1');
    await expect(point).toHaveAttribute('aria-label', /P1-1 — Task 1/);
  }
  const aging = charts.filter({ has: page.getByRole('heading', { name: 'Aging WIP Chart', exact: true }) });
  const bar = aging.getByRole('button', { name: /P2-2 — Task 2/ });
  await expect(bar).toContainText('P2-2 — Task 2');
  await expect(bar).toHaveAttribute('title', /P2-2 — Task 2/);
  await bar.click();
  await expect(page.locator('#modal-title')).toHaveValue('Task 2');
});

test('budget charts show task titles in rankings and scatter tooltips', async ({ page }) => {
  await setup(page, { budgetCharts: true });
  await page.locator('#tab-dashboard').click();
  await page.locator('#tab-budget-kpis').click();
  const charts = page.locator('#budget-kpis article');
  const ranking = charts.filter({ has: page.getByRole('heading', { name: 'Überschreitungs-Ranking', exact: true }) });
  const bar = ranking.getByRole('button', { name: /P1-1 — Fix <urgent> issue/ });
  await expect(bar).toContainText('P1-1 — Fix <urgent> issue');
  await expect(bar).toHaveAttribute('title', /P1-1 — Fix <urgent> issue.*Budget/);
  await expect(ranking.getByRole('button', { name: /Task 2/ })).toBeVisible();
  const scatter = charts.filter({ has: page.getByRole('heading', { name: 'Schätzung vs. Ist', exact: true }) });
  const point = scatter.locator('circle[role="button"]').filter({ has: page.locator('title', { hasText: 'P1-1 — Fix <urgent> issue' }) });
  await expect(point.locator('title')).toContainText('Schätzung');
  await expect(point.locator('title')).toContainText('Ist');
  await expect(point).toHaveAttribute('aria-label', /P1-1 — Fix <urgent> issue/);
  await expect(scatter.locator('circle title').filter({ hasText: 'Task 2' })).toHaveCount(1);
  await bar.click();
  await expect(page.locator('#modal-title')).toHaveValue('Fix <urgent> issue');
});

test('task tag picker filters, toggles, saves and isolates project choices', async ({ page }) => {
  const writes = await setup(page);
  await page.locator('.board-task-card[data-task-id="t2"]').click();
  const trigger = page.locator('#modal-tags-trigger');
  const search = page.locator('#modal-tags-search');
  const options = page.locator('#modal-tags-options');
  const chips = page.locator('#modal-tags-selection');
  await expect(chips).toContainText('Urgent');
  await trigger.click();
  await expect(search).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(options.getByRole('button', { name: 'Urgent' })).toHaveAttribute('aria-pressed', 'true');
  await search.fill('oth');
  await expect(options.getByRole('button', { name: 'Urgent' })).toHaveCount(0);
  await options.getByRole('button', { name: 'Other' }).click();
  await expect(chips).toContainText('Other');
  await expect(page.locator('#modal-tags-count')).toHaveText('2 ausgewählt');
  expect(writes).toEqual([]);
  await search.fill('missing');
  await expect(options).toContainText('Keine passenden Tags');
  await search.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await chips.getByRole('button', { name: 'Tag entfernen: Urgent' }).click();
  await expect(chips).not.toContainText('Urgent');
  await page.locator('#task-panel-save-btn').click();
  await expect.poll(() => writes.find(write => write.kind === 'task-update')?.body.tags).toEqual(['Other']);
  await page.locator('.board-task-card[data-task-id="t2"]').click();
  await expect(chips).toContainText('Other');
  await trigger.click();
  await expect(search).toHaveValue('');
  await page.locator('#modal-title').click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#task-hierarchy-section summary').click();
  await page.locator('#modal-project').selectOption('p1');
  await expect(chips.getByRole('button')).toHaveCount(0);
  await trigger.click();
  await expect(options).toContainText('Urgent');
  await expect(options).not.toContainText('Other');
});

test('task tag picker supports English and preserves unknown tags', async ({ page }) => {
  await setup(page, { language: 'en', unknownTag: true });
  await page.locator('.board-task-card[data-task-id="t1"]').click();
  await expect(page.locator('#modal-tags-label')).toHaveText('Assigned tags');
  await expect(page.locator('#modal-tags-selection').getByRole('button', { name: 'Remove tag: Retired' })).toBeVisible();
  await page.locator('#modal-tags-trigger').click();
  await expect(page.locator('#modal-tags-search')).toHaveAttribute('placeholder', 'Filter tags...');
  await expect(page.locator('#modal-tags-count')).toHaveText('1 selected');
  await expect(page.locator('#modal-tags-options').getByRole('button', { name: 'Retired' })).toHaveAttribute('aria-pressed', 'true');
});

test('task tag picker remains usable in a small panel and translates an open selection', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 550 });
  await setup(page);
  await page.locator('.board-task-card[data-task-id="t2"]').click();
  await page.locator('#modal-tags-trigger').click();
  const search = page.locator('#modal-tags-search');
  await expect(search).toBeFocused();
  await search.press('Tab');
  const urgent = page.locator('#modal-tags-options').getByRole('button', { name: 'Urgent' });
  await expect(urgent).toBeFocused();
  await urgent.press('Space');
  await expect(urgent).toHaveAttribute('aria-pressed', 'false');
  await expect(urgent).toBeFocused();
  await page.evaluate(() => window.i18n.setUser({ language: 'en' }));
  await expect(page.locator('#modal-tags-label')).toHaveText('Assigned tags');
  await expect(page.locator('#modal-tags-count')).toHaveText('0 selected');
  await page.locator('#modal-tags-options').getByRole('button', { name: 'Other' }).click();
  await expect(page.locator('#modal-tags-selection')).toContainText('Other');
});

test('project manager writes local column ids and encoded names', async ({ page }) => {
  const writes = await setup(page);
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.locator('#project-board-manage-button').click();
  const row = page.locator('#project-task-types > div').filter({ has: page.getByRole('textbox', { name: 'Name' }) }).first();
  await expect(row).toBeVisible();
  await expect(row.getByLabel('Backlog (immer erlaubt)')).toBeChecked();
  await expect(row.getByLabel('Backlog (immer erlaubt)')).toBeDisabled();
  await row.locator('input[type="text"]').fill('Bug & fix');
  await row.getByLabel('Arbeit').check();
  await row.getByRole('button', { name: 'Speichern' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({
    id: 'p1', kind: 'task-types', method: 'PUT', name: 'Bug',
    body: { name: 'Bug & fix', color: '#ff0000', path: ['p1-todo', 'p1-work'] }
  });
  await expect(page.locator('#project-task-types input[type="text"]').first()).toHaveValue('Bug & fix');
  await page.locator('#project-add-tag').click();
  const tag = page.locator('#project-tags > div').last();
  await tag.getByRole('textbox', { name: 'Name' }).fill('A & B');
  await tag.getByRole('spinbutton', { name: 'Reihenfolge' }).fill('4');
  await tag.getByRole('button', { name: 'Erstellen' }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({
    id: 'p1', kind: 'tags', method: 'POST', name: null,
    body: { name: 'A & B', color: '#64748b', sortOrder: 4 }
  });
  await expect(page.locator('#project-tags input[type="text"]').last()).toHaveValue('A & B');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#project-tags > div').last().getByRole('button', { name: 'Löschen' }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toMatchObject({ id: 'p1', kind: 'tags', method: 'DELETE', name: 'A & B' });
  await page.locator('[data-board-action="close-project-manager"]').first().click();
  await expect(page.locator('.board-task-card[data-task-id="t1"]')).toContainText('Bug & fix');
});

test('workflow blocks project moves outside the local type path', async ({ page }) => {
  const writes = await setup(page);
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.evaluate(() => window.manualMoveProjectTask('t1', 'p1-work'));
  await expect(page.locator('#toast-message')).toContainText('darf die Spalte');
  expect(writes).toEqual([]);
});

test('master moves choose an allowed local mapping and permit backlog', async ({ page }) => {
  const writes = await setup(page, { sameMaster: true });
  await page.evaluate(() => window.manualMoveTask('t1', 'InProgress', 'Doing'));
  expect(writes[0]).toMatchObject({ kind: 'master-move', body: { columnName: 'InProgress' } });
  await page.evaluate(() => window.manualMoveTask('t1', 'Backlog', 'Backlog'));
  expect(writes[1]).toMatchObject({ kind: 'master-move', body: { columnName: 'Backlog' } });
});

test('project configuration read and write failures remain visible', async ({ page }) => {
  await setup(page, { configReadFailure: true });
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.locator('#project-board-manage-button').click();
  await expect(page.locator('#project-board-modal-error')).toContainText('Konfiguration nicht verfügbar');
  await expect(page.locator('#project-add-type')).toBeDisabled();
  await expect(page.locator('#project-add-tag')).toBeDisabled();
});

test('conflicting changes keep the draft and display the server error', async ({ page }) => {
  const writes = await setup(page, { configWriteFailure: true });
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.locator('#project-board-manage-button').click();
  const row = page.locator('#project-task-types > div').first();
  await expect(row.getByRole('textbox', { name: 'Name' })).toHaveValue('Bug');
  await row.getByRole('textbox', { name: 'Name' }).fill('Changed');
  await row.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('#project-board-modal-error')).toContainText('Eintrag wird verwendet');
  await expect(row.getByRole('textbox', { name: 'Name' })).toHaveValue('Changed');
  expect(writes).toHaveLength(1);
});

test('successful write followed by failed refresh reports partial success', async ({ page }) => {
  const writes = await setup(page, { configRefreshFailure: true });
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.locator('#project-board-manage-button').click();
  const row = page.locator('#project-task-types > div').first();
  await row.getByRole('textbox', { name: 'Name' }).fill('Changed');
  await row.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('#project-board-modal-error')).toContainText('Änderung gespeichert, aber Aktualisierung fehlgeschlagen');
  await expect(page.locator('#project-add-type')).toBeDisabled();
  expect(writes).toHaveLength(1);
});

test('unknown task tags survive display when configuration is unavailable', async ({ page }) => {
  await setup(page, { unknownTag: true, tagsUnavailable: true });
  await expect(page.locator('#tags-unavailable-notice')).toBeVisible();
  await page.locator('.board-task-card[data-task-id="t1"]').click();
  await expect(page.locator('#modal-tags-selection')).toContainText('Retired');
  await expect(page.locator('#modal-tags-selection')).not.toContainText('Urgent');
  await page.locator('#modal-tags-trigger').click();
  await expect(page.locator('#modal-tags-options')).toContainText('Tags konnten nicht geladen werden.');
  await expect(page.locator('#modal-tags-options')).toContainText('Retired');
});

test('English manager reports a specific duplicate-name conflict', async ({ page }) => {
  await setup(page, { language: 'en', configWriteFailure: true, conflictCode: 'Duplicate' });
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await expect(page.locator('#project-board-manage-button')).toContainText('Manage project board');
  await page.locator('#project-board-manage-button').click();
  const row = page.locator('#project-task-types > div').first();
  await expect(row.getByRole('button', { name: 'Save' })).toBeVisible();
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#project-board-modal-error')).toContainText('This name already exists in the project.');
});

test('changing language translates the manager without discarding a draft', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.selectProjectBoard('p1'));
  await page.locator('#project-board-manage-button').click();
  const row = page.locator('#project-task-types > div').first();
  await row.getByRole('textbox', { name: 'Name' }).fill('Draft');
  await page.evaluate(() => {
    document.documentElement.lang = 'en';
    window.dispatchEvent(new Event('languagechange'));
  });
  await expect(row.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(row.getByRole('textbox', { name: 'Name' })).toHaveValue('Draft');
});

test('global administration has no type or tag management navigation', async ({ page }) => {
  await setup(page);
  await page.goto('http://project.test/admin.html');
  await expect(page.locator('[data-view="types"], [data-view="tags"], #types-view, #tags-view')).toHaveCount(0);
});

test('global configuration clients retain reads and do not expose writes', async ({ page }) => {
  await setup(page);
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({
    json: [{ configId: 'legacy', userId: 'u1', tagsConfigJson: '{}' }]
  }));
  const result = await page.evaluate(async () => ({
    types: await window.TaskTypeAPI.getTypes(),
    tags: await window.TagAPI.getTags(),
    sources: await window.TagAPI.getLegacySources(),
    typeWrites: ['create', 'update', 'remove'].map(key => typeof window.TaskTypeAPI[key]),
    tagWrites: ['create', 'update', 'remove', 'importTags'].map(key => typeof window.TagAPI[key])
  }));
  expect(result.types).toHaveLength(3);
  expect(result.tags).toHaveLength(3);
  expect(result.sources).toEqual([{ configId: 'legacy', userId: 'u1', tagsConfigJson: '{}' }]);
  expect(result.typeWrites).toEqual(['undefined', 'undefined', 'undefined']);
  expect(result.tagWrites).toEqual(['undefined', 'undefined', 'undefined', 'undefined']);
  await page.unroute('**/api/v1/tags/legacy-sources');
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({ json: [{ configId: 'bad' }] }));
  expect(await page.evaluate(async () => {
    try { await window.TagAPI.getLegacySources(); return ''; } catch (error) { return error.message; }
  })).toContain('Invalid legacy tag source response');
});

test('user, translation and database administration remain operational', async ({ page }) => {
  await setup(page);
  const writes = [];
  await page.route('**/api/v1/admin/**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = body => route.fulfill({ json: body });
    if (method !== 'GET') {
      const body = route.request().postDataJSON();
      writes.push({ path: url.pathname, method, body });
      return json(url.pathname.includes('/translations/') ? { key: 'greet', ...body } : body);
    }
    if (url.pathname.endsWith('/users'))
      return json([{ id: 'u1', name: 'Alice', email: 'alice@example.test', role: 'Admin', active: true }]);
    if (url.pathname.endsWith('/translations'))
      return json([{ key: 'greet', category: 'general', german: 'Hallo', english: 'Hello' }]);
    if (url.pathname.endsWith('/database'))
      return json({ provider: 'SQLite', location: 'test.db' });
    return route.fulfill({ status: 404 });
  });
  await page.goto('http://project.test/admin.html');
  await expect(page.locator('#user-list')).toContainText('Alice');
  await page.locator('#user-list button').click();
  await page.locator('#user-form input[name="name"]').fill('Alice Updated');
  await page.locator('#save-user').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    path: '/api/v1/admin/users/u1', method: 'PUT', body: { name: 'Alice Updated', active: true }
  });
  await page.locator('[data-view="translations"]').click();
  await page.locator('#translation-list input[aria-label="Deutsch greet"]').fill('Guten Tag');
  await page.locator('#translation-list button').first().click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({
    path: '/api/v1/admin/translations/greet', method: 'PUT', body: { german: 'Guten Tag' }
  });
  await page.locator('[data-view="database"]').click();
  await expect(page.locator('#provider')).toHaveText('SQLite');
  await expect(page.locator('#location')).toHaveText('test.db');
});
