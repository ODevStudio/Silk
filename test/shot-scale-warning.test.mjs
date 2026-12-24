import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextShotScaleWarning } from '../src/modules/stop-reason.js';

const key = 'Scale lost — stop at weight disabled';

test('Streamline uses one scale-loss warning regardless of machine or link state', () => {
    for (const machineHasAutonomousSAW of [true, false, undefined]) {
        for (const scaleConnected of [true, false, undefined]) {
            assert.equal(nextShotScaleWarning(null, { scaleLost: true, machineHasAutonomousSAW, scaleConnected }), key);
        }
    }
});

test('a later disconnect, reconnect or replay does not trigger a second warning', () => {
    const warning = nextShotScaleWarning(null, { scaleLost: true, scaleConnected: true });
    assert.equal(warning, key);
    for (const scaleConnected of [false, true, true]) {
        assert.equal(nextShotScaleWarning(warning, { scaleLost: true, scaleConnected }), warning);
    }
    assert.equal(nextShotScaleWarning(warning, { scaleLost: false }), warning);
});

test('a link status alone or a malformed loss flag does not warn', () => {
    for (const scaleLost of [false, undefined, 'false', 0]) {
        assert.equal(nextShotScaleWarning(null, { scaleLost, scaleConnected: false }), null);
    }
});
