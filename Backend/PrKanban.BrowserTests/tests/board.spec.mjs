import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/assignees') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ id: 'browser-assignee', name: 'Browser Assignee', active: true }])
      });
    }
    if (url.origin === process.env.BROWSER_TEST_BASE_URL) return route.continue();
    return route.abort();
  });
});

async function login(page) {
  await page.goto('/');
  await page.locator('#auth-login').click();
  await page.locator('#login-email').fill(process.env.BROWSER_TEST_EMAIL);
  await page.locator('#login-password').fill(process.env.BROWSER_TEST_PASSWORD);
  await page.locator('#login-submit-btn').click();
  await expect(page.locator('#auth-user-pill')).toContainText(process.env.BROWSER_TEST_EMAIL);
  await expect(page.locator('#login-modal')).toBeHidden();
}

async function createFixture(request, path, body) {
  const tokenResponse = await request.get('/api/v1/auth/antiforgery');
  expect(tokenResponse.status()).toBe(200);
  const { requestToken } = await tokenResponse.json();
  const response = await request.post(path, { data: body, headers: { 'X-CSRF-TOKEN': requestToken } });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

test('theme initializes from system preference and stored override', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.evaluate(() => localStorage.setItem('theme', 'light'));
  await page.reload();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('login via UI survives a reload', async ({ page, context }) => {
  const authRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/v1\/auth\/(?:login|logout)$/.test(request.url()))
      authRequests.push(new URL(request.url()).pathname);
  });
  await login(page);
  await createFixture(context.request, '/api/v1/tags', { name: 'Logout tag', color: '#123456', sortOrder: 0 });
  await page.evaluate(() => localStorage.setItem('kanban_tagsConfig', JSON.stringify({ Legacy: '#123456' })));
  await page.reload();
  await expect(page.locator('#auth-user-pill')).toContainText(process.env.BROWSER_TEST_EMAIL);
  await expect(page.locator('#filter-tags-dropdown')).toContainText('Logout tag');
  await expect(page.locator('#tags-legacy-notice')).toHaveCount(0);
  await expect(page.locator('#auth-logout')).toBeVisible();
  const logout = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/auth/logout') && response.request().method() === 'POST');
  await page.locator('#auth-logout').click();
  expect((await logout).status()).toBe(200);
  await expect(page.locator('#auth-login')).toBeVisible();
  await expect(page.locator('#filter-tags-dropdown')).not.toContainText('Logout tag');
  await page.locator('#auth-login').click();
  await page.locator('#login-email').fill(process.env.BROWSER_TEST_EMAIL);
  await page.locator('#login-password').fill(process.env.BROWSER_TEST_PASSWORD);
  await page.locator('#login-submit-btn').click();
  await expect(page.locator('#auth-logout')).toBeVisible();
  expect(authRequests).toEqual(['/api/v1/auth/login', '/api/v1/auth/logout', '/api/v1/auth/login']);
});

test('assignee selection is native, keyboard-accessible and starts with Not Assigned', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('kanban_selectedFilterOwners', JSON.stringify(['legacy owner'])));
  await login(page);
  await page.locator('[data-board-action="add-task"]').click();
  const select = page.locator('#modal-assigneeId');
  await expect(select.locator('option').first()).toHaveText('Nicht zugewiesen');
  await expect(select.locator('option').nth(1)).toHaveText('Browser Assignee');
  await select.focus();
  await select.press('ArrowDown');
  await expect(select).toHaveValue('browser-assignee');
  expect(await page.evaluate(() => localStorage.getItem('kanban_selectedFilterOwners'))).toBe('["legacy owner"]');
});

test('assignee fetch failure is visible and disables assignment editing', async ({ page }) => {
  await page.route('**/api/v1/assignees', route => route.fulfill({ status: 503 }));
  await login(page);
  await expect(page.locator('#assignees-unavailable-notice')).toBeVisible();
  await page.locator('[data-board-action="add-task"]').click();
  await expect(page.locator('#modal-assigneeId')).toBeDisabled();
});

test('task creation submits the selected assignee ID to the task API', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', {
    name: 'Assignee payload customer'
  });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Assignee payload project', customerId: customer.id, shortKey: 'ASGN'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Assignee payload deliverable', projectId: project.id, budgetHours: 0
  });
  let payload;
  await page.route('**/api/v1/tasks', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    payload = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ data: {
        ...payload, id: 'mock-assignee-task', columnName: 'ToDo', owner: 'Browser Assignee'
      } })
    });
  });
  await page.locator('[data-board-action="add-task"]').click();
  await page.locator('#modal-title').fill('Assigned task');
  await page.locator('#task-hierarchy-section summary').click();
  await page.locator('#modal-customer').selectOption(customer.id);
  await page.locator('#modal-project').selectOption(project.id);
  await page.locator('#modal-deliverable').selectOption(deliverable.id);
  await page.locator('#modal-assigneeId').selectOption('browser-assignee');
  await page.locator('#task-panel-save-btn').click();
  await expect.poll(() => payload?.assigneeId).toBe('browser-assignee');
  expect(payload).not.toHaveProperty('owner');
});

test('task load failures never display the historical browser cache', async ({ page }) => {
  await login(page);
  await page.evaluate(() => localStorage.removeItem('kanban_tasks'));
  await page.reload();
  await expect(page.locator('#auth-user-pill')).toContainText(process.env.BROWSER_TEST_EMAIL);
  expect(await page.evaluate(() => localStorage.getItem('kanban_tasks'))).toBeNull();
  const cached = JSON.stringify([{ id: 'legacy-cache', title: 'Legacy cached task', column: 'ToDo', subColumn: 'Doing' }]);
  await page.evaluate(value => localStorage.setItem('kanban_tasks', value), cached);
  await page.route('**/api/v1/tasks?*', route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Unavailable' })
  }));
  await page.reload();
  await expect(page.getByText('Tasks konnten nicht geladen werden. Bitte erneut versuchen.')).toBeVisible();
  await expect(page.getByText('Legacy cached task')).toHaveCount(0);
  await page.locator('#tab-table').click();
  await expect(page.locator('#task-table-content')).toContainText('Aufgaben konnten nicht geladen werden. Bitte erneut versuchen.');
  await expect(page.locator('#task-table-content')).not.toContainText('lokale Sicherung');
  expect(await page.evaluate(() => localStorage.getItem('kanban_tasks'))).toBe(cached);
});

test('a task response started before logout cannot repopulate the board', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Pending load customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Pending load project', customerId: customer.id, shortKey: 'PND'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Pending load deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Pending load task', deliverableId: deliverable.id, columnName: 'ToDo', subColumnName: 'Doing'
  })).data;
  let release;
  let started;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  await page.route('**/api/v1/tasks?*', async route => {
    const response = await route.fetch();
    started();
    await gate;
    await route.fulfill({ response });
  });
  await page.evaluate(() => { window.pendingAuthLoad = window.initAuth_internal(); });
  await ready;
  await page.locator('#auth-logout').click();
  await expect(page.locator('#auth-login')).toBeVisible();
  release();
  await page.evaluate(() => window.pendingAuthLoad);
  await expect(page.locator(`.board-task-card[data-task-id="${task.id}"]`)).toHaveCount(0);
});

test('a user response started before logout cannot restore the old session in the UI', async ({ page }) => {
  await login(page);
  let release;
  let started;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  await page.route('**/api/v1/auth/user', async route => {
    const response = await route.fetch();
    started();
    await gate;
    await route.fulfill({ response });
  });
  await page.evaluate(() => { window.pendingAuthLoad = window.initAuth_internal(); });
  await ready;
  await page.locator('#auth-logout').click();
  await expect(page.locator('#auth-login')).toBeVisible();
  release();
  await page.evaluate(() => window.pendingAuthLoad);
  await expect(page.locator('#auth-login')).toBeVisible();
  await expect(page.locator('#auth-logout')).toBeHidden();
});

test('logout closes the task editor only after confirmation', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Logout editor customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Logout editor project', customerId: customer.id, shortKey: 'LOG'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Logout editor deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Logout editor task', deliverableId: deliverable.id, columnName: 'ToDo', subColumnName: 'Doing'
  })).data;
  await page.reload();
  await page.locator(`.board-task-card[data-task-id="${task.id}"]`).click();
  await expect(page.locator('#task-details-panel')).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('#auth-logout').click();
  await expect(page.locator('#auth-logout')).toBeVisible();
  await expect(page.locator('#task-details-panel')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#auth-logout').click();
  await expect(page.locator('#auth-login')).toBeVisible();
  await expect(page.locator('#task-details-panel')).toBeHidden();
});

test('a task deep link waits for task loading after login', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Pending link customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Pending link project', customerId: customer.id, shortKey: 'LNK'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Pending link deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Pending link task', deliverableId: deliverable.id
  })).data;
  await page.locator('#auth-logout').click();
  await expect(page.locator('#auth-login')).toBeVisible();
  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  let release;
  let started;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  await page.route('**/api/v1/tasks?*', async route => {
    const response = await route.fetch();
    started();
    await gate;
    await route.fulfill({ response });
  });
  await page.locator('#auth-login').click();
  await page.locator('#login-email').fill(process.env.BROWSER_TEST_EMAIL);
  await page.locator('#login-password').fill(process.env.BROWSER_TEST_PASSWORD);
  await page.locator('#login-submit-btn').click();
  await ready;
  await page.evaluate(() => window.deepLinks.restore());
  release();
  await expect(page.locator('#task-details-panel')).toBeVisible();
  await expect(page.locator('#modal-title')).toHaveValue('Pending link task');
});

test('local styles, icons and PDF export work without external requests', async ({ page, context }) => {
  const externalRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).origin !== process.env.BROWSER_TEST_BASE_URL)
      externalRequests.push(request.url());
  });
  await login(page);
  const bodyStyle = await page.locator('body').evaluate(element => ({
    display: getComputedStyle(element).display,
    direction: getComputedStyle(element).flexDirection
  }));
  expect(bodyStyle).toEqual({ display: 'flex', direction: 'column' });
  await expect(page.locator('link[href^="/assets/tailwind.css"]')).toHaveCount(1);
  await expect(page.locator('link[href^="/assets/fontawesome/css/"]')).toHaveCount(1);
  const icon = await page.locator('.fa-solid').first().evaluate(element => getComputedStyle(element).fontFamily);
  expect(icon).toContain('Font Awesome');
  expect(await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('900 16px "Font Awesome 6 Free"');
  })).toBe(true);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'PDF customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'PDF project', customerId: customer.id, shortKey: 'PDF'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'PDF deliverable', projectId: project.id, budgetHours: 10
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'PDF task', deliverableId: deliverable.id
  })).data;
  await createFixture(context.request, `/api/tasks/${task.id}/time-entries`, {
    startTime: new Date().toISOString(), durationHours: 1
  });
  await page.reload();
  await page.locator('#tab-dashboard').click();
  await page.locator('#tab-budget-kpis').click();
  await page.getByRole('button', { name: /Abrechnungsreport-Assistent|Billing report assistant/i }).click();
  const pdfButton = page.locator('#billing-report-modal').getByRole('button', { name: /Export als PDF|Export PDF/i });
  await expect(pdfButton).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await pdfButton.click();
  const download = await downloadPromise;
  expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe('%PDF-');
  await page.goto('/admin.html');
  await expect(page.locator('#users-view')).toBeVisible();
  await expect(page.locator('link[href^="/assets/tailwind.css"]')).toHaveCount(1);
  await expect(page.locator('link[href^="admin.css"]')).toHaveCount(1);
  expect(await page.locator('aside').first().evaluate(element => getComputedStyle(element).paddingTop)).toBe('20px');
  await page.setViewportSize({ width: 600, height: 800 });
  expect(await page.locator('#user-panel').evaluate(element => getComputedStyle(element).position)).toBe('fixed');
  expect(externalRequests).toEqual([]);
});

test('stored task title is rendered as text, not executable markup', async ({ page, context }) => {
  await page.addInitScript(() => { window.__taskTitleXss = false; });
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'XSS customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'XSS project', customerId: customer.id, shortKey: 'XSS'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'XSS deliverable', projectId: project.id, budgetHours: 0
  });
  const payload = 'Title <img id="xss-title-probe" src="/xss-test-missing.png" onerror="window.__taskTitleXss=true">';
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: payload, deliverableId: deliverable.id, columnName: 'ToDo', subColumnName: 'Doing'
  })).data;
  const stored = await context.request.get(`/api/v1/tasks/${task.id}`);
  expect(stored.status()).toBe(200);
  expect((await stored.json()).data.title).toBe(payload);

  await page.reload();
  const title = page.locator(`.board-task-card[data-task-id="${task.id}"] h4`);
  await expect(title).toBeVisible();
  await expect(title).toHaveText(payload);
  await expect(page.locator('#xss-title-probe')).toHaveCount(0);
  expect(await page.evaluate(() => window.__taskTitleXss)).toBe(false);
});

test('global WIP buttons configure the selected lane with and without a limit', async ({ page }) => {
  await login(page);
  const button = page.locator('[data-board-column="ToDo"] [data-global-wip-edit="Done"]').first();
  await expect(button).toBeVisible();
  await expect(button).not.toHaveAttribute('onclick');
  await button.click();
  await expect(page.locator('#wip-dialog')).toBeVisible();
  await expect(page.locator('#wip-dialog-label')).toContainText('Done');
  await page.locator('#wip-input').fill('3');
  const updated = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/board-wip-limits') && response.request().method() === 'PUT');
  await page.locator('#wip-form button[type="submit"]').click();
  expect((await updated).status()).toBe(200);
  await expect(button).toContainText('/3 WIP');
  await button.click();
  await expect(page.locator('#wip-input')).toHaveValue('3');
  await page.locator('#wip-cancel').click();
});

test('rendered task cards retain selection and accessible action-menu integration', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Card integration customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Card integration project', customerId: customer.id, shortKey: 'CARD'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Card integration deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Card integration task', deliverableId: deliverable.id, columnName: 'ToDo', subColumnName: 'Doing'
  })).data;

  await page.reload();
  const card = page.locator(`.board-task-card[data-task-id="${task.id}"]`);
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('draggable', 'true');
  await expect(card.locator('h4')).toHaveText('Card integration task');
  const actions = card.locator('.task-actions-trigger');
  await expect(actions).toHaveAttribute('aria-label', /Task-Aktionen: Card integration task|Task actions: Card integration task/);
  await actions.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  await card.locator('h4').click();
  await expect(page.locator('#task-details-panel')).toBeVisible();
  await expect(page.locator('#modal-task-id')).toHaveValue(task.id);
});

test('swimlane grouping preserves task visibility when a group is collapsed', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Swimlane customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Swimlane project', customerId: customer.id, shortKey: 'SWM'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Swimlane deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Swimlane task', deliverableId: deliverable.id,
    columnName: 'ToDo', subColumnName: 'Doing'
  })).data;
  await page.reload();
  await page.locator('#group-primary-trigger').click();
  await page.locator('#group-primary-dropdown').getByRole('option', { name: 'Zugewiesen an' }).click();
  const card = page.locator(`.board-task-card[data-task-id="${task.id}"]`);
  const header = page.locator('[data-board-column="ToDo"] [data-swimlane-id="p-owner-"]').first();
  await expect(header).toBeVisible();
  await expect(card).toBeVisible();
  await header.click();
  await expect(card).toHaveCount(0);
  await page.locator('[data-board-column="ToDo"] [data-swimlane-id="p-owner-"]').first().click();
  await expect(card).toBeVisible();
});

test('board and hierarchy views apply the unassigned and archive filters', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Filter customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Filter project', customerId: customer.id, shortKey: 'FLTR'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Filter deliverable', projectId: project.id, budgetHours: 0
  });
  const active = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Active filtered task', deliverableId: deliverable.id
  })).data;
  const archived = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Archived filtered task', deliverableId: deliverable.id
  })).data;
  const otherOwner = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Other owner task', deliverableId: deliverable.id
  })).data;
  const tokenResponse = await context.request.get('/api/v1/auth/antiforgery');
  const { requestToken } = await tokenResponse.json();
  const archiveResponse = await context.request.put(`/api/v1/tasks/${archived.id}/archive`, {
    headers: { 'X-CSRF-TOKEN': requestToken }
  });
  expect(archiveResponse.status(), await archiveResponse.text()).toBe(200);
  await page.reload();

  const card = id => page.locator(`.board-task-card[data-task-id="${id}"]`);
  await expect(card(active.id)).toBeVisible();
  await expect(card(archived.id)).toHaveCount(0);
  await page.locator('#filter-owner-trigger').click();
  await page.locator('#filter-owner-dropdown label')
    .filter({ hasText: 'Nicht zugewiesen' }).locator('input').check({ force: true });
  await expect(card(active.id)).toBeVisible();
  await expect(card(otherOwner.id)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kanban_selectedAssigneeIds')))).toEqual(['']);
  await page.reload();
  await expect(page.locator('#filter-owner-label')).toHaveText('Nicht zugewiesen');
  await expect(card(active.id)).toBeVisible();
  await expect(card(otherOwner.id)).toBeVisible();
  await page.locator('#filter-archived').check({ force: true });
  await expect(card(active.id)).toHaveCount(0);
  await expect(card(archived.id)).toBeVisible();

  await page.locator('#tab-list').click();
  const treeTask = id => page.locator(`#tree [data-item-kind="tasks"][data-item-id="${id}"]`);
  await expect(treeTask(archived.id)).toBeVisible();
  await expect(treeTask(active.id)).toHaveCount(0);
  await expect(treeTask(otherOwner.id)).toHaveCount(0);
});

test('multi-filter dropdowns retain native keyboard, events, translation and stored selections', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Dropdown customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Dropdown project', customerId: customer.id, shortKey: 'DDN'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Dropdown deliverable', projectId: project.id, budgetHours: 0
  });
  const tag = 'Literal <filter> tag';
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Dropdown task', deliverableId: deliverable.id, tags: [tag]
  })).data;
  await page.reload();

  const trigger = page.locator('#filter-tags-trigger');
  const dropdown = page.locator('#filter-tags-dropdown');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(dropdown).toBeVisible();
  await expect(trigger).toBeFocused();
  const checkbox = dropdown.locator('label').filter({ hasText: tag }).locator('input');
  await checkbox.focus();
  await expect(checkbox).toBeFocused();
  await page.keyboard.press('Space');
  await expect(dropdown).toBeVisible();
  await expect(page.locator('#filter-tags-label')).toHaveText(tag);
  await expect(page.locator(`.board-task-card[data-task-id="${task.id}"]`)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kanban_selectedFilterTags')))).toEqual([tag]);
  await page.reload();
  await expect(page.locator('#filter-tags-label')).toHaveText(tag);
  await trigger.click();
  await expect(dropdown.locator('label').filter({ hasText: tag }).locator('input')).toBeChecked();
  await dropdown.locator('button').click();
  await expect(dropdown).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kanban_selectedFilterTags')))).toEqual([]);
  await page.locator('#filter-type-trigger').click();
  await expect(dropdown).toBeHidden();
  const types = page.locator('#filter-type-dropdown');
  const typeCheckbox = types.locator('label input').first();
  const type = await types.locator('label span').first().textContent();
  await typeCheckbox.check();
  await expect(page.locator('#filter-type-label')).toHaveText(type);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kanban_selectedFilterTypes')))).toEqual([type]);
  await page.reload();
  await expect(page.locator('#filter-type-label')).toHaveText(type);
  await page.locator('#filter-type-trigger').click();
  await expect(page.locator('#filter-type-dropdown label').filter({ hasText: type }).locator('input')).toBeChecked();
  await page.locator('#filter-type-dropdown button').click();
  await page.locator('#language-selector-trigger').click();
  await page.locator('#language-selector-dropdown').getByRole('option', { name: 'EN' }).click();
  await page.locator('#filter-tags-trigger').click();
  await expect(page.locator('#filter-tags-label')).toHaveText('All tags');
  await expect(page.locator('#filter-tags-dropdown button')).toContainText('Show all tags');
  await page.locator('#tab-list').click();
  await expect(page.locator(`#tree [data-item-kind="tasks"][data-item-id="${task.id}"]`)).toBeVisible();
  await page.locator('#language-selector-trigger').click();
  await page.locator('#language-selector-dropdown').getByRole('option', { name: 'DE' }).click();
  await expect(page.locator('#language-selector-label')).toHaveText('DE');
});

test('filter selections remain intact while authoritative data is loading', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Pending filters customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Pending filters project', customerId: customer.id, shortKey: 'PEND'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Pending filters deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Pending filters task', deliverableId: deliverable.id
  })).data;
  const types = await (await context.request.get('/api/v1/task-types')).json();
  const type = types.find(item => item.name === task.taskType)?.name || types[0].name;
  const keys = { owner: 'kanban_selectedAssigneeIds', type: 'kanban_selectedFilterTypes' };
  const initial = { owner: ['browser-assignee', 'missing-assignee'], type: [type, 'Missing type'] };
  await page.evaluate(({ keys, initial }) => {
    localStorage.setItem(keys.owner, JSON.stringify(initial.owner));
    localStorage.setItem(keys.type, JSON.stringify(initial.type));
  }, { keys, initial });
  let releaseTypes, releaseTasks, typesStarted, tasksStarted;
  const typesGate = new Promise(resolve => { releaseTypes = resolve; });
  const tasksGate = new Promise(resolve => { releaseTasks = resolve; });
  const typesRequest = new Promise(resolve => { typesStarted = resolve; });
  const tasksRequest = new Promise(resolve => { tasksStarted = resolve; });
  await page.route('**/api/v1/task-types', async route => {
    typesStarted();
    await typesGate;
    await route.continue();
  });
  await page.route('**/api/v1/tasks?*', async route => {
    tasksStarted();
    await tasksGate;
    await route.continue();
  });
  const stored = key => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  try {
    await page.reload();
    await typesRequest;
    await page.evaluate(() => window.updateAllDropdowns());
    expect(await stored(keys.owner)).toEqual(initial.owner);
    expect(await stored(keys.type)).toEqual(initial.type);
    releaseTypes();
    await tasksRequest;
    await page.evaluate(() => window.updateAllDropdowns());
    expect(await stored(keys.owner)).toEqual(initial.owner);
    expect(await stored(keys.type)).toEqual([type]);
    releaseTasks();
    await expect.poll(() => stored(keys.owner)).toEqual(['browser-assignee']);
    await expect(page.locator('#filter-owner-label')).toHaveText('Browser Assignee');
  } finally {
    releaseTypes();
    releaseTasks();
  }
});

for (const failingSource of ['tasks', 'types']) {
  test(`filter selections survive ${failingSource} load failure and invalid values are removed after recovery`, async ({ page, context }) => {
    await login(page);
    const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: `Recovery ${failingSource} customer` });
    const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
      name: `Recovery ${failingSource} project`, customerId: customer.id, shortKey: `R${failingSource.toUpperCase()}`
    });
    const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
      name: `Recovery ${failingSource} deliverable`, projectId: project.id, budgetHours: 0
    });
    const owner = 'browser-assignee';
    const task = (await createFixture(context.request, '/api/v1/tasks', {
      title: `Recovery ${failingSource} task`, deliverableId: deliverable.id
    })).data;
    const types = await (await context.request.get('/api/v1/task-types')).json();
    const type = types.find(item => item.name === task.taskType)?.name || types[0].name;
    const keys = { owner: 'kanban_selectedAssigneeIds', type: 'kanban_selectedFilterTypes' };
    const initial = { owner: [owner, 'missing-assignee'], type: [type, 'Missing type'] };
    await page.evaluate(({ keys, initial }) => {
      localStorage.setItem(keys.owner, JSON.stringify(initial.owner));
      localStorage.setItem(keys.type, JSON.stringify(initial.type));
    }, { keys, initial });
    const pattern = failingSource === 'tasks' ? '**/api/v1/tasks?*' : '**/api/v1/task-types';
    await page.route(pattern, route => route.fulfill({ status: 503 }));
    await page.reload();
    await expect(page.getByText(failingSource === 'tasks'
      ? /Tasks konnten nicht geladen werden|Tasks could not be loaded/
      : /Task-Typen konnten nicht geladen werden|Could not load task types/)).toBeVisible();
    await page.evaluate(() => window.updateAllDropdowns());
    const stored = key => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
    await expect.poll(() => stored(keys.owner)).toEqual(failingSource === 'tasks' ? initial.owner : [owner]);
    await expect.poll(() => stored(keys.type)).toEqual(failingSource === 'types' ? initial.type : [type]);

    await page.unroute(pattern);
    await page.reload();
    await expect.poll(() => stored(keys.owner)).toEqual([owner]);
    await expect.poll(() => stored(keys.type)).toEqual([type]);
    await expect(page.locator('#filter-owner-label')).toHaveText('Browser Assignee');
    await expect(page.locator('#filter-type-label')).toHaveText(type);
  });
}

test('browser-local tags and task types are ignored without affecting shared configuration', async ({ page, context }) => {
  await login(page);
  await createFixture(context.request, '/api/v1/tags', { name: 'Shared tag', color: '#111111', sortOrder: 0 });
  await createFixture(context.request, '/api/v1/task-types', {
    name: 'Shared type', color: '#123456', path: ['ToDo', 'Done']
  });
  const local = {
    tags: { 'Local tag': '#222222' },
    types: { 'Local type': { color: '#333333', path: ['ToDo', 'Done'] } }
  };
  await page.evaluate(value => {
    localStorage.setItem('kanban_tagsConfig', JSON.stringify(value.tags));
    localStorage.setItem('kanban_workflowPaths', JSON.stringify(value.types));
  }, local);
  const imports = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/v1\/(?:tags|task-types)\/import$/.test(request.url()))
      imports.push(request.url());
  });
  await page.reload();
  await expect(page.locator('#tags-legacy-notice')).toHaveCount(0);
  await expect(page.locator('#filter-tags-dropdown')).toContainText('Shared tag');
  await expect(page.locator('#filter-tags-dropdown')).not.toContainText('Local tag');
  await page.goto('/admin.html');
  await page.locator('[data-view="tags"]').click();
  await expect(page.locator('#tags-legacy-import')).toHaveCount(0);
  await expect.poll(() => page.locator('#tag-manager-list input[type="text"]').evaluateAll(
    inputs => inputs.map(input => input.value))).toContain('Shared tag');
  await page.locator('[data-view="types"]').click();
  await expect(page.locator('#types-legacy-import')).toHaveCount(0);
  await expect.poll(() => page.locator('#types-manager-list input[type="text"]').evaluateAll(
    inputs => inputs.map(input => input.value))).toContain('Shared type');
  expect(imports).toEqual([]);
  expect(await page.evaluate(() => ({
    tags: JSON.parse(localStorage.getItem('kanban_tagsConfig')),
    types: JSON.parse(localStorage.getItem('kanban_workflowPaths'))
  }))).toEqual(local);
  expect((await (await context.request.get('/api/v1/tags')).json()).map(tag => tag.name)).not.toContain('Local tag');
  expect((await (await context.request.get('/api/v1/task-types')).json()).map(type => type.name)).not.toContain('Local type');
});

test('admin can inspect historical database tag sources without importing them', async ({ page, context }) => {
  await login(page);
  const sources = [
    { configId: 'config-1', userId: 'user-1', tagsConfigJson: '{invalid historical configuration',
      message: 'Ungültiges JSON; Import verweigert.' },
    { configId: 'config-2', userId: 'user-2', tagsConfigJson: '["Not", "a", "tag map"]',
      message: 'Unbekannte Struktur; erwartet wird ein JSON-Objekt {Tagname: Farbe}. Import verweigert.' },
    { configId: 'config-3', userId: 'user-3', tagsConfigJson: '{"Invalid color":"red"}',
      message: 'Ungültige Tag-Namen, Farben oder zu viele Definitionen; Import verweigert.' },
    { configId: 'config-4', userId: 'user-4', tagsConfigJson: '{"Duplicate":"#123456","Duplicate":"#654321"}',
      message: 'Doppelte Tag-Namen; Import verweigert.' }
  ];
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(sources.map(({ configId, userId, tagsConfigJson }) =>
      ({ configId, userId, tagsConfigJson })))
  }));
  const importRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/tags/import'))
      importRequests.push(request);
  });
  await page.goto('/admin.html');
  await page.locator('[data-view="tags"]').click();
  const cards = page.locator('#tags-database-sources article');
  await expect(cards).toHaveCount(sources.length);
  for (const [index, item] of sources.entries()) {
    const source = cards.nth(index);
    await expect(source.locator('h3')).toContainText(item.configId);
    await expect(source.locator('h3')).toContainText(item.userId);
    await expect(source).toContainText(item.message);
    await expect(source.locator('[data-legacy-import]')).toHaveCount(0);
    await source.locator('details summary').click();
    await expect(source.locator('pre')).toHaveText(item.tagsConfigJson);
  }
  expect(importRequests).toHaveLength(0);
  await expect(page.locator('#tags-database-empty')).toBeHidden();
  const sharedNames = (await (await context.request.get('/api/v1/tags')).json()).map(tag => tag.name);
  expect(sharedNames).not.toContain('Invalid color');
});

test('historical tag import previews conflicts and imports only individually selected definitions', async ({ page, context }) => {
  await login(page);
  const conflict = 'Legacy shared conflict';
  const candidate = 'Legacy selected definition';
  await createFixture(context.request, '/api/v1/tags', { name: conflict, color: '#111111', sortOrder: 0 });
  const raw = JSON.stringify({ [candidate]: '#123456', [conflict]: '#222222' });
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([{ configId: 'legacy-import-1', userId: 'user-1', tagsConfigJson: raw }])
  }));
  const importRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/tags/import'))
      importRequests.push(JSON.parse(request.postData()));
  });
  await page.goto('/admin.html');
  await page.locator('[data-view="tags"]').click();
  const source = page.locator('#tags-database-sources article').first();
  const importButton = source.locator('[data-legacy-import]');
  const checkbox = name => source.locator(`input[data-legacy-tag-name="${name}"]`);
  await expect(source).toContainText(conflict);
  await expect(source).toContainText('Konflikt mit gemeinsamem Tag');
  await expect(importButton).toBeDisabled();
  expect(importRequests).toHaveLength(0);

  await checkbox(candidate).check();
  await checkbox(conflict).check();
  await expect(importButton).toBeDisabled();
  await checkbox(conflict).uncheck();
  await expect(importButton).toBeEnabled();
  let confirmation;
  page.on('dialog', dialog => {
    confirmation = dialog.message();
    dialog.accept();
  });
  const firstImport = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/tags/import') && response.request().method() === 'POST');
  await importButton.click();
  expect((await firstImport).status()).toBe(200);
  expect(confirmation).toContain(candidate);
  expect(confirmation).not.toContain(conflict);
  expect(importRequests[0].configurations).toEqual([
    { name: candidate, color: '#123456', sortOrder: 0 }
  ]);
  await expect(source.locator('pre')).toHaveText(raw);

  await expect(source).toContainText('Bereits gemeinsam vorhanden');
  await expect(importButton).toBeDisabled();
  await checkbox(candidate).check();
  const repeatImport = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/tags/import') && response.request().method() === 'POST');
  await importButton.click();
  expect((await repeatImport).status()).toBe(200);
  expect(importRequests[1].configurations).toEqual([
    { name: candidate, color: '#123456', sortOrder: 0 }
  ]);
  await expect(source.locator('pre')).toHaveText(raw);
  const tags = await (await context.request.get('/api/v1/tags')).json();
  expect(tags.filter(tag => tag.name === candidate)).toHaveLength(1);
});

test('successful historical import with failed tag refresh reports partial success and blocks further imports', async ({ page }) => {
  await login(page);
  const candidate = 'Partial success tag';
  let sharedTagGetCount = 0;
  await page.route('**/api/v1/tags', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    sharedTagGetCount++;
    if (sharedTagGetCount === 1) return route.continue();
    return route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ title: 'Shared tags unavailable' })
    });
  });
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([{
      configId: 'legacy-partial-success', userId: 'user-1',
      tagsConfigJson: JSON.stringify({ [candidate]: '#123456' })
    }])
  }));
  const importRequests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/tags/import'))
      importRequests.push(request);
  });
  await page.goto('/admin.html');
  await page.locator('[data-view="tags"]').click();
  const source = page.locator('#tags-database-sources article').first();
  await source.locator(`input[data-legacy-tag-name="${candidate}"]`).check();
  page.on('dialog', dialog => dialog.accept());
  const importResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/tags/import') && response.request().method() === 'POST');
  await source.locator('[data-legacy-import]').click();
  expect((await importResponse).status()).toBe(200);
  await expect(page.locator('#status')).toContainText(/Import erfolgreich|Import succeeded/);
  await expect(page.locator('#status')).toContainText(/Seite neu laden|Reload the page/);
  await expect(page.locator('#tags-database-reload-required')).toBeVisible();
  const importButton = source.locator('[data-legacy-import]');
  await expect(importButton).toBeDisabled();
  expect(importRequests).toHaveLength(1);

  await source.locator(`input[data-legacy-tag-name="${candidate}"]`).check();
  await expect(importButton).toBeDisabled();
  await importButton.evaluate(button => {
    button.disabled = false;
    button.click();
  });
  expect(importRequests).toHaveLength(1);
});

test('historical tag source errors are visible instead of appearing empty', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/tags/legacy-sources', route => route.fulfill({
    status: 503, contentType: 'application/problem+json',
    body: JSON.stringify({ title: 'Legacy sources unavailable' })
  }));
  await page.goto('/admin.html');
  await page.locator('[data-view="tags"]').click();
  await expect(page.locator('#tags-database-error')).toContainText('Legacy sources unavailable');
  await expect(page.locator('#tags-database-empty')).toBeHidden();
  await expect(page.locator('#tag-form')).toBeVisible();
});

test('unconfigured task tags remain visible and survive editing', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Tag customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Tag project', customerId: customer.id, shortKey: 'TAG'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Tag deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Unknown tag task', deliverableId: deliverable.id, tags: ['Unconfigured']
  })).data;
  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  await expect(page.locator('#modal-tags-selection')).toContainText('Unconfigured');
  const saved = page.waitForResponse(response =>
    response.url().endsWith(`/api/v1/tasks/${task.id}`) && response.request().method() === 'PUT');
  await page.locator('#task-panel-save-btn').click();
  expect((await saved).status()).toBe(200);
  const response = await context.request.get(`/api/v1/tasks/${task.id}`);
  expect((await response.json()).data.tags).toContain('Unconfigured');
});

test('unavailable shared tags are reported without falling back to local configuration', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('kanban_tagsConfig', JSON.stringify({ LocalOnly: '#123456' })));
  await page.route('**/api/v1/tags', route => route.fulfill({ status: 503 }));
  await login(page);
  await expect(page.locator('#tags-unavailable-notice')).toBeVisible();
  await page.locator('[data-board-action="add-task"]').click();
  await expect(page.locator('#modal-tags-selection')).not.toContainText('LocalOnly');
  expect(await page.evaluate(() => localStorage.getItem('kanban_tagsConfig'))).toContain('LocalOnly');
});

test('attachment controls stage and remove a file through the task editor', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Attachment customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Attachment project', customerId: customer.id, shortKey: 'ATT'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Attachment deliverable', projectId: project.id, budgetHours: 0
  });
  const task = (await createFixture(context.request, '/api/v1/tasks', {
    title: 'Attachment task', deliverableId: deliverable.id
  })).data;
  const attachment = { id: 'attachment-1', taskId: task.id, fileName: 'example.txt', sizeBytes: 4 };
  let uploaded = false;
  let removed = false;
  await page.route(`**/api/v1/tasks/${task.id}/attachments**`, async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      uploaded = request.postDataBuffer().includes(Buffer.from('example.txt'));
      return route.fulfill({ status: 201, json: attachment });
    }
    if (request.method() === 'DELETE') {
      removed = true;
      uploaded = false;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 200, json: uploaded ? [attachment] : [] });
  });
  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  await expect(page.locator('#task-details-panel')).toBeVisible();
  await page.locator('#task-attachment-input').setInputFiles({
    name: 'example.txt', mimeType: 'text/plain', buffer: Buffer.from('test')
  });
  await expect(page.locator('#task-attachment-list')).toContainText('example.txt');
  await page.locator('#task-panel-save-btn').click();
  await expect.poll(() => uploaded).toBe(true);
  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  const list = page.locator('#task-attachment-list');
  await expect(list.getByRole('link', { name: /example\.txt/ })).toHaveAttribute(
    'href', `/api/v1/tasks/${task.id}/attachments/attachment-1/content`);
  await list.getByRole('button', { name: 'Anhang entfernen' }).click();
  await expect.poll(() => removed).toBe(true);
  await expect(list).not.toContainText('example.txt');
});

test('checklists persist through task creation, reload and editing', async ({ page, context }) => {
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Checklist customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Checklist project', customerId: customer.id, shortKey: 'CHK'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Checklist deliverable', projectId: project.id, budgetHours: 0
  });
  await page.locator('[data-board-action="add-task"]').click();
  await page.locator('#modal-title').fill('Checklist task');
  await page.locator('#task-hierarchy-section summary').click();
  await page.locator('#modal-customer').selectOption(customer.id);
  await page.locator('#modal-project').selectOption(project.id);
  await page.locator('#modal-deliverable').selectOption(deliverable.id);

  const list = page.locator('#task-checklist-list');
  const progress = page.locator('#task-checklist-progressbar');
  await expect(page.locator('#task-checklist-empty')).toBeVisible();
  await page.locator('#task-add-checklist-top').click();
  const checklist = list.locator('section');
  await checklist.locator('input[type="text"]').first().fill('Release');
  await checklist.locator('input[type="text"]').last().fill('First step');
  await checklist.locator('input[type="text"]').last().press('Enter');
  await expect(checklist.locator('[data-checklist-item-text]')).toBeFocused();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');
  const initialLanguage = await page.locator('html').getAttribute('lang');
  const alternateLanguage = initialLanguage === 'en' ? 'de' : 'en';
  const changeLanguage = language => page.locator('#language-selector').evaluate((select, value) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }, language);
  await changeLanguage(alternateLanguage);
  await expect(page.locator('html')).toHaveAttribute('lang', alternateLanguage);
  await expect(page.locator('#task-checklist-open-count')).toHaveText(alternateLanguage === 'en' ? '1 open' : '1 offen');
  await expect(checklist.locator('input[type="text"]').first()).toHaveAttribute(
    'aria-label', alternateLanguage === 'en' ? 'Checklist' : 'Checkliste');
  await expect(checklist.locator('[data-checklist-item-text]')).toHaveValue('First step');
  await changeLanguage(initialLanguage);
  await expect(page.locator('html')).toHaveAttribute('lang', initialLanguage);
  const createdResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/tasks') && response.request().method() === 'POST');
  await page.locator('#task-panel-save-btn').click();
  const created = await createdResponse;
  expect(created.status(), await created.text()).toBe(201);
  const task = (await created.json()).data;

  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  await expect(page.locator('#modal-task-id')).toHaveValue(task.id);
  await expect(checklist.locator('input[type="text"]').first()).toHaveValue('Release');
  await expect(checklist.locator('[data-checklist-item-text]')).toHaveValue('First step');
  await checklist.locator('[data-checklist-item-text]').fill('Edited step');
  await checklist.locator('input[type="checkbox"]').check();
  await expect(progress).toHaveAttribute('aria-valuenow', '100');
  await page.locator('#task-hide-completed').check();
  await expect(checklist.locator('[data-checklist-item-text]')).toHaveCount(0);
  await page.locator('#task-hide-completed').uncheck();
  await expect(checklist.locator('[data-checklist-item-text]')).toHaveValue('Edited step');
  await page.locator('#task-checklists-toggle').click();
  await expect(page.locator('#task-checklists-content')).toBeHidden();
  await page.locator('#task-checklists-toggle').click();
  await checklist.locator('input[type="text"]').last().fill('Temporary');
  await checklist.locator('input[type="text"]').last().press('Enter');
  await expect(progress).toHaveAttribute('aria-valuenow', '50');
  await checklist.locator('[data-checklist-item-text]').last().locator('..').locator('button').click();
  await expect(progress).toHaveAttribute('aria-valuenow', '100');
  await page.locator('#task-add-checklist-bottom').click();
  await expect(list.locator('section')).toHaveCount(2);
  await list.locator('section').last().locator('button').first().click();
  await expect(list.locator('section')).toHaveCount(1);
  const updatedResponse = page.waitForResponse(response =>
    response.url().endsWith(`/api/v1/tasks/${task.id}`) && response.request().method() === 'PUT');
  await page.locator('#task-panel-save-btn').click();
  expect((await updatedResponse).ok()).toBe(true);

  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  await expect(page.locator('#modal-task-id')).toHaveValue(task.id);
  await expect(checklist.locator('[data-checklist-item-text]')).toHaveValue('Edited step');
  await expect(checklist.locator('input[type="checkbox"]')).toBeChecked();
  await expect(progress).toHaveAttribute('aria-valuenow', '100');
  await page.locator('[data-board-action="add-task"]').click();
  await expect(page.locator('#task-checklist-empty')).toBeVisible();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');
});

test('create and move a task; reload and open its deep link', async ({ page, context }) => {
  test.setTimeout(60000);
  await login(page);
  const customer = await createFixture(context.request, '/api/v1/hierarchy/customers', { name: 'Browser customer' });
  const project = await createFixture(context.request, '/api/v1/hierarchy/projects', {
    name: 'Browser project', customerId: customer.id, shortKey: 'BROW'
  });
  const deliverable = await createFixture(context.request, '/api/v1/hierarchy/deliverables', {
    name: 'Browser deliverable', projectId: project.id, budgetHours: 0
  });
  await page.locator('[data-board-action="add-task"]').click();
  await expect(page.locator('#task-details-panel')).toBeVisible();
  await page.locator('#modal-title').fill('Browser test task');
  await page.locator('#task-hierarchy-section summary').click();
  await page.locator('#modal-customer').selectOption(customer.id);
  await page.locator('#modal-project').selectOption(project.id);
  await page.locator('#modal-deliverable').selectOption(deliverable.id);
  const createdResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/tasks') && response.request().method() === 'POST');
  await page.locator('#task-panel-save-btn').click();
  const response = await createdResponse;
  expect(response.status(), await response.text()).toBe(201);
  const task = (await response.json()).data;
  const card = page.locator(`.board-task-card[data-task-id="${task.id}"]`);
  await expect(card).toContainText('Browser test task');
  await card.locator('.task-actions-trigger').click();
  const moveResponse = page.waitForResponse(result =>
    result.url().endsWith(`/api/v1/tasks/${task.id}/position`) && result.request().method() === 'PUT');
  await page.getByRole('menuitem', { name: 'Backlog', exact: true }).click();
  const moved = await moveResponse;
  expect(moved.status()).toBe(204);
  await expect(page.locator(`#backlog-tasks [data-task-id="${task.id}"]`)).toHaveCount(1);
  await page.reload();
  await page.locator('#backlog-toggle').click();
  await expect(page.locator(`#backlog-tasks [data-task-id="${task.id}"]`)).toContainText('Browser test task');
  await page.goto(`/?item=task&id=${encodeURIComponent(task.id)}`);
  await expect(page.locator('#task-details-panel')).toBeVisible();
  await expect(page.locator('#modal-title')).toHaveValue('Browser test task');
  await expect(page.locator('#modal-task-id')).toHaveValue(task.id);

  await page.locator('.task-panel-tab[data-tab="time"]').click();
  await page.locator('#time-entry-start').fill('830');
  await page.locator('#time-entry-duration').fill('1h 30m');
  await expect(page.locator('#time-entry-start')).toHaveValue('08:30');
  await expect(page.locator('#time-entry-end')).toHaveValue('10:00');
  await page.locator('[data-time-adjust="15"]').click();
  await expect(page.locator('#time-entry-end')).toHaveValue('08:45');
  await page.locator('[data-time-adjust="-30"]').click();
  await expect(page.locator('#time-entry-start')).toHaveValue('08:15');
  const weekDates = page.locator('#week-dates');
  const originalWeek = await weekDates.textContent();
  await page.locator('[data-board-action="previous-week"]').click();
  await expect(weekDates).not.toHaveText(originalWeek);
  await page.locator('[data-board-action="next-week"]').click();
  await expect(weekDates).toHaveText(originalWeek);
  const monday = page.locator('.week-duration-input[data-day="0"]');
  await monday.fill('2h');
  await page.locator('[data-board-action="clear-week"]').click();
  await expect(monday).toHaveValue('');
  const addWeek = page.locator('[data-board-action="add-week-entries"]');
  await monday.fill('8h');
  let booking = page.waitForResponse(result =>
    result.url().endsWith(`/api/tasks/${task.id}/time-entries/week`) && result.request().method() === 'POST');
  await addWeek.click();
  expect((await booking).status()).toBe(200);
  await expect(monday).toHaveValue('');

  await monday.fill('1h');
  await addWeek.click();
  await expect(page.getByText('Ersetzen entfernt alle Zeiteinträge', { exact: false })).toBeVisible();
  booking = page.waitForResponse(result =>
    result.url().endsWith(`/api/tasks/${task.id}/time-entries/week`) && result.request().method() === 'POST');
  await page.getByRole('button', { name: 'Ersetzen', exact: true }).click();
  expect((await booking).status()).toBe(200);
  await expect(monday).toHaveValue('');
  const entries = await context.request.get(`/api/tasks/${task.id}/time-entries`);
  expect(entries.status()).toBe(200);
  expect((await entries.json()).entries.map(entry => entry.durationHours)).toEqual([1]);
});
