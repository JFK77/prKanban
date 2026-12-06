import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../wwwroot/board.js', import.meta.url), 'utf8');
const start = source.indexOf('        async function addWeekTimeEntries(');
const end = source.indexOf('        // Initialize week overview on page load', start);
assert.ok(start >= 0 && end > start);
const functions = source.slice(start, end);

function harness({ fetch, apiFetch, action = 'append', durations = [60, 0, 0, 0, 0],
    currentDate = '2026-12-07T12:00:00Z' }) {
    const alerts = [];
    let cleared = 0;
    let reloaded = 0;
    const context = {
        document: { getElementById: () => ({ value: 'task-1' }) },
        weekState: { durations, currentWeekStartDate: new Date(currentDate) },
        getMonday: date => new Date(date),
        weekDayShorts: () => ['Mo', 'Di', 'Mi', 'Do', 'Fr'],
        getWeekInfo: () => ({ week: 50 }),
        showDayConflictDialog: async () => action,
        clearWeek: () => { cleared++; },
        loadTimeEntries: async () => { reloaded++; },
        t: (_, fallback) => fallback,
        alert: message => alerts.push(message),
        console: { error() {} },
        fetch,
        window: { apiFetch, i18n: { text: (_, fallback) => fallback } }
    };
    runInNewContext(functions, context);
    return { context, alerts, get cleared() { return cleared; }, get reloaded() { return reloaded; } };
}

for (const [label, fetch] of [
    ['HTTP error', async () => ({ ok: false, status: 503 })],
    ['network error', async () => { throw new Error('network failure'); }],
    ['invalid response', async () => ({ ok: true, json: async () => ({}) })]
]) {
    test(`weekly booking stops before writes on ${label}`, async () => {
        let writes = 0;
        const app = harness({ fetch, apiFetch: async () => { writes++; } });
        await app.context.addWeekTimeEntries();
        assert.equal(writes, 0);
        assert.equal(app.cleared, 0);
        assert.match(app.alerts[0], /nicht geprüft/);
    });
}

test('replacement submits one atomic request with the observed entries', async () => {
    const writes = [];
    const app = harness({
        action: 'replace',
        fetch: async () => ({
            ok: true,
            json: async () => ({ entries: [{
                id: 'existing', startTime: '2026-12-07T08:00:00Z', durationHours: 8,
                updatedAt: '2026-12-07T09:00:00Z'
            }] })
        }),
        apiFetch: async (url, options) => {
            writes.push({ url, method: options.method, body: JSON.parse(options.body) });
            return { ok: true, json: async () => ({ createdCount: 1 }) };
        }
    });
    await app.context.addWeekTimeEntries();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].url, '/api/tasks/task-1/time-entries/week');
    assert.equal(writes[0].method, 'POST');
    assert.deepEqual(writes[0].body.replaceDays, ['2026-12-07']);
    assert.deepEqual(writes[0].body.expectedEntries, [{ id: 'existing', updatedAt: '2026-12-07T09:00:00Z' }]);
    assert.equal(writes[0].body.entries.length, 1);
    assert.equal(app.cleared, 1);
    assert.equal(app.reloaded, 1);
});

test('replacement uses the actual entry UTC date across local midnight', async () => {
    const oldTimezone = process.env.TZ;
    process.env.TZ = 'Pacific/Kiritimati';
    try {
        let body;
        const app = harness({
            currentDate: '2026-12-07T14:30:00Z',
            action: 'replace',
            fetch: async () => ({
                ok: true,
                json: async () => ({ entries: [{
                    id: 'existing', startTime: '2026-12-07T18:00:00Z', durationHours: 8,
                    updatedAt: '2026-12-07T19:00:00Z'
                }] })
            }),
            apiFetch: async (_, options) => {
                body = JSON.parse(options.body);
                return { ok: true, json: async () => ({ createdCount: 1 }) };
            }
        });
        await app.context.addWeekTimeEntries();
        assert.equal(body.entries[0].startTime, '2026-12-07T18:00:00.000Z');
        assert.equal(body.replaceDays[0], body.entries[0].startTime.slice(0, 10));
        assert.equal(body.expectedEntries[0].id, 'existing');
    } finally {
        if (oldTimezone === undefined) delete process.env.TZ;
        else process.env.TZ = oldTimezone;
    }
});

test('failed atomic request preserves input and warns before retry', async () => {
    let writes = 0;
    const app = harness({
        durations: [60, 60, 0, 0, 0],
        fetch: async () => ({ ok: true, json: async () => ({ entries: [] }) }),
        apiFetch: async () => { writes++; return { ok: false, status: 503 }; }
    });
    await app.context.addWeekTimeEntries();
    assert.equal(writes, 1);
    assert.equal(app.cleared, 0);
    assert.equal(app.reloaded, 1);
    assert.match(app.alerts[0], /erneuten Versuch.*prüfen/);
});

test('conflicting or locked entries retain input and request a review', async () => {
    const app = harness({
        fetch: async () => ({ ok: true, json: async () => ({ entries: [] }) }),
        apiFetch: async () => ({ ok: false, status: 409 })
    });
    await app.context.addWeekTimeEntries();
    assert.equal(app.cleared, 0);
    assert.equal(app.reloaded, 1);
    assert.match(app.alerts[0], /geändert oder sind gesperrt/);
});

test('successful weekly booking clears the input and reloads entries', async () => {
    const app = harness({
        fetch: async () => ({ ok: true, json: async () => ({ entries: [] }) }),
        apiFetch: async () => ({ ok: true, json: async () => ({ createdCount: 1 }) })
    });
    await app.context.addWeekTimeEntries();
    assert.equal(app.cleared, 1);
    assert.equal(app.reloaded, 1);
    assert.match(app.alerts[0], /1 Zeiteinträge hinzugefügt/);
});
