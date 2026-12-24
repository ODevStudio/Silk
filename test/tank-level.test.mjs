import test from 'node:test';
import assert from 'node:assert/strict';
import { tankReading } from '../src/modules/tank-level.js';

test('changing the display unit leaves the calibrated tank fill unchanged', () => {
    assert.deepEqual(tankReading(42.2, 8, 'mm'), { text: '42mm', fraction: 1172 / 2058, low: false });
    assert.deepEqual(tankReading(42.2, 8, 'ml'), { text: '1172ml', fraction: 1172 / 2058, low: false });
    assert.deepEqual(tankReading(75, 8, 'ml'), { text: '2058ml', fraction: 1, low: false });
});

test('the indicator distinguishes a missing reading from an empty or low tank', () => {
    for (const mm of [null, undefined, -1, NaN, Infinity, '']) {
        assert.deepEqual(tankReading(mm, 8, 'ml'), { text: '--', fraction: 0, low: false });
    }
    assert.deepEqual(tankReading(0, 8, 'mm'), { text: '0mm', fraction: 0, low: true });
    assert.equal(tankReading(8, 8, 'mm').low, true);
    assert.equal(tankReading(9, 8, 'mm').low, false);
    assert.equal(tankReading(1, null, 'mm').low, false);
});
