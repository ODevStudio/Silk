import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPresenceControls } from '../src/settings/sleep-wake.js';

test('one invalid schedule cannot hide the timeout or expose unsafe action targets', () => {
    const schedules = [
        { time: '06:00', daysOfWeek: [], enabled: true },
        { id: 'bad"path', time: '<img>', daysOfWeek: [], enabled: true },
        { id: 'usable', time: '08:00', daysOfWeek: [1, 2], enabled: true }
    ];
    const { sleep, schedules: html } = renderPresenceControls({ userPresenceEnabled: true, schedules }, 'en', key => key);
    assert.match(sleep, /id="sleep-timeout-input"/);
    assert.match(html, /data-schedule-id="usable"/);
    assert.equal(html.match(/data-schedule-id=/g).length, 1);
    assert.doesNotMatch(html, /bad"path|<img>/);
});

test('only well-formed schedule fields reach editable rows', () => {
    const row = { id: 'sun', daysOfWeek: [], enabled: false, time: '23:59' };
    const schedules = [row, { ...row, daysOfWeek: [8] }, { ...row, time: '24:00' },
        { ...row, keepAwakeFor: '5" autofocus' }, { ...row, time: '06:00" hidden' }];
    const html = renderPresenceControls({ userPresenceEnabled: true, schedules }, 'en', key => key).schedules;
    assert.equal(html.match(/data-edit-schedule/g).length, 1);
    assert.doesNotMatch(html, /autofocus|24:00|06:00/);
});
