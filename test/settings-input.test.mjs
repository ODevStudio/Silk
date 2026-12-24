import test from 'node:test';
import assert from 'node:assert/strict';
import { clampSettingValue } from '../src/settings/settings-input.js';
import { languageTag, languageLabel, timeAgo, scheduleWeekdays } from '../src/modules/i18n-parser.js';

test('wake schedules use the skin language without shifting ISO weekdays', () => {
    assert.deepEqual(scheduleWeekdays('en'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    assert.match(scheduleWeekdays('de')[0], /^Mo\.?$/);
    assert.equal(scheduleWeekdays('jp-unfinished')[6], '日');
    assert.equal(new Set(scheduleWeekdays('kr')).size, 7);
});

test('elapsed time uses the chosen language and plural rules rather than an English suffix', () => {
    assert.equal(timeAgo(121, 'fr'), 'il y a 2 heures');
    assert.equal(timeAgo(1440, 'es'), 'hace 1 día');
    assert.equal(timeAgo(20, 'jp-unfinished'), '20 分前');
    assert.equal(timeAgo(60, 'de-ch'), 'vor 1 Stunde');
});

test('clampSettingValue rejects what a text box can hold but a setting cannot', () => {
    assert.equal(clampSettingValue('abc', { min: '0.4', max: '2.5' }), null);
    assert.equal(clampSettingValue('', { min: '0.4', max: '2.5' }), null);
    assert.equal(clampSettingValue('NaN', { min: '0.4', max: '2.5' }), null);
});

test('clampSettingValue holds the control bounds', () => {
    assert.equal(clampSettingValue('99', { min: '0.4', max: '2.5' }), 2.5);
    assert.equal(clampSettingValue('-1', { min: '0.4', max: '2.5' }), 0.4);
    assert.equal(clampSettingValue('1.2', { min: '0.4', max: '2.5' }), 1.2);
    assert.equal(clampSettingValue('7', {}), 7);
});

test('clampSettingValue rounds where the control is integral', () => {
    assert.equal(clampSettingValue('12.6', { min: '5', max: '120', integer: true }), 13);
    assert.equal(clampSettingValue('500', { min: '5', max: '120', integer: true }), 120);
});

test('languageTag maps sheet column names onto real language tags', () => {
    assert.equal(languageTag('kr'), 'ko');
    assert.equal(languageTag('jp-unfinished'), 'ja');
    assert.equal(languageTag('de-oe unfinished'), 'de-AT');
    assert.equal(languageTag('fi-unfinished'), 'fi');
    assert.equal(languageTag('zh-hant'), 'zh-hant');
    assert.equal(languageTag(''), 'en');
});

test('languageLabel names a language in its own words, never a column name', () => {
    assert.equal(languageLabel('kr'), '한국어');
    assert.equal(languageLabel('jp-unfinished'), '日本語');
    assert.equal(languageLabel('en'), 'English');
    assert.ok(!languageLabel('th-unfinished').includes('unfinished'));
});
