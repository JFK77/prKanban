import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMinutes, fromMinutes, parseSmartTime, parseDurationToMinutes, parseWeekDuration,
    getMonday, getWeekInfo, formatDate } from '../wwwroot/hours.mjs';

test('smart time parsing and minute conversion preserve accepted formats and boundaries', () => {
    for (const [input, expected] of [['8', '08:00'], ['830', '08:30'], ['8:3', '08:03'], ['2345', '23:45']])
        assert.equal(parseSmartTime(input), expected);
    for (const input of ['', '24:00', '1260', 'invalid'])
        assert.equal(parseSmartTime(input), null);
    assert.equal(toMinutes('08:30'), 510);
    assert.equal(toMinutes('24:00'), null);
    assert.equal(fromMinutes(-15), '23:45');
    assert.equal(fromMinutes(1440), '00:00');
});

test('duration parsing retains units, decimal handling and the existing daily cap', () => {
    assert.equal(parseDurationToMinutes('1,5h 15min'), 105);
    assert.equal(parseDurationToMinutes('90'), 90);
    assert.equal(parseDurationToMinutes('30h'), 1440);
    assert.equal(parseWeekDuration('30h'), 600);
    assert.equal(parseWeekDuration('1,5h 15min'), 105);
    assert.equal(parseDurationToMinutes('invalid'), 0);
});

test('calendar week follows ISO 8601 across year and daylight-saving boundaries', () => {
    const oldTimezone = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    try {
        for (const [year, month, day, expected] of [
            [2021, 0, 1, { year: 2020, week: 53 }],
            [2021, 0, 4, { year: 2021, week: 1 }],
            [2026, 0, 4, { year: 2026, week: 1 }],
            [2027, 0, 1, { year: 2026, week: 53 }],
            [2027, 0, 4, { year: 2027, week: 1 }],
            [2026, 2, 30, { year: 2026, week: 14 }]
        ]) assert.deepEqual(getWeekInfo(new Date(year, month, day)), expected);
        assert.equal(formatDate(getMonday(new Date(2027, 0, 3))), '28.12.2026');
    } finally {
        if (oldTimezone === undefined) delete process.env.TZ;
        else process.env.TZ = oldTimezone;
    }
});
