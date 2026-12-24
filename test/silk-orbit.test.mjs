import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceOrbit, orbitReadings, createOrbitController } from '../src/modules/silk-orbit.js';
import { foldSteamFrame, steamElapsedMs } from '../src/modules/steam-timer.js';

const targets = { steamSeconds: 35, steamFlow: 1.2, waterVolume: 120, waterTemp: 90, rinseSeconds: 5 };
function sample(state, seconds, flow, substate = 'pouring') {
    return {
        state: { state, substate }, timestamp: new Date(seconds * 1000).toISOString(),
        flow, steamTemperature: 154, groupTemperature: 92.4, mixTemperature: 41,
        volume: 995, targetFlow: 4, targetMixTemperature: 93
    };
}

test('Orbit follows machine states, never the espresso phases, busy, wand purge or action tails', () => {
    for (const state of ['steam', 'hotWater', 'flush']) {
        const run = advanceOrbit(null, sample(state, 0, 6));
        assert.equal(run.mode, state);
        for (const tail of ['puffing', 'pouringDone']) {
            assert.equal(advanceOrbit(run, sample(state, 1, 0, tail)), null);
        }
        for (const other of ['espresso', 'idle', 'error', 'sleeping', 'needsWater', 'steamRinse', 'busy', 'cleaning']) {
            assert.equal(advanceOrbit(run, sample(other, 1, 1)), null);
        }
        assert.equal(advanceOrbit(run, null), null);
    }
});

test('water integrates only delivered flow, never a shot volume, target flow or unreliable outlet value', () => {
    let run = advanceOrbit(null, sample('hotWater', 0, 3, 'preparingForShot'));
    assert.equal(run.running, false);
    run = advanceOrbit(run, sample('hotWater', 4, 4));
    run = advanceOrbit(run, sample('hotWater', 4.5, 6));
    run = advanceOrbit(run, sample('hotWater', 5, 8));
    const dial = orbitReadings(run, targets);
    assert.equal(dial.center.value, 5);
    assert.equal(dial.center.estimate, true);
    assert.equal(dial.left.label, 'Target temp.');
    assert.equal(dial.left.value, 90);
    assert.equal(dial.right.value, 8);
    assert.equal(dial.goal.value, 120);
    assert.equal(dial.fraction, 5 / 120);
    assert.equal(orbitReadings(run, { waterVolume: 0 }).fraction, null);
    assert.equal(orbitReadings(run, { waterVolume: 4 }).fraction, 1);
    assert.equal(advanceOrbit(run, sample('flush', 5.2, 8)).volume, 0);
});

test('missing samples, non-finite readings or stale gaps cannot silently fabricate a water total', () => {
    const start = advanceOrbit(null, sample('hotWater', 5, 5));
    for (const next of [sample('hotWater', 8, 4), sample('hotWater', 5.1, null),
        sample('hotWater', 5.2, Infinity), sample('hotWater', 5.1, -1), { ...sample('hotWater', 6, 4), timestamp: null }]) {
        const dial = orbitReadings(advanceOrbit(start, next), targets);
        assert.equal(dial.fraction, null);
        assert.equal(dial.center.value, null);
    }
    const duplicate = advanceOrbit(start, sample('hotWater', 5, 5));
    assert.equal(duplicate.volume, 0);
    const old = advanceOrbit(start, sample('hotWater', 4.8, 100));
    assert.equal(advanceOrbit(old, sample('hotWater', 5.2, 0)).volume, 1);
});

test('rinse counts down to the configured duration; untimed and overrun cycles count up instead', () => {
    let run = advanceOrbit(null, sample('flush', 0, 6, 'idle'));
    for (const t of [1, 2]) run = advanceOrbit(run, sample('flush', t, 6));
    const dial = orbitReadings(run, targets);
    assert.equal(dial.center.label, 'Time left');
    assert.equal(dial.center.value, 3);
    assert.equal(dial.fraction, .6);
    assert.equal(dial.left.value, 92.4);
    assert.equal(dial.right.value, 12);
    assert.equal(dial.right.estimate, true);
    for (const rinseSeconds of [0, null, NaN, 1]) {
        const free = orbitReadings(run, { rinseSeconds });
        assert.equal(free.center.label, 'Time');
        assert.equal(free.center.value, 2);
        assert.equal(free.fraction, null);
    }
});

test('steam uses the existing delivery clock, stays still during preparation and pause, and resumes', () => {
    let timer, run;
    for (const [t, substate, left, running] of [
        [0, 'preparingForShot', 35, false], [3, 'pouring', 35, true], [5, 'pausedSteam', 33, false],
        [12, 'pausedSteam', 33, false], [13, 'pouring', 33, true], [14, 'pouring', 32, true]
    ]) {
        timer = foldSteamFrame(timer, { state: 'steam', substate, now: t * 1000 });
        run = advanceOrbit(run, sample('steam', t, 7, substate), 24);
        const dial = orbitReadings(run, { ...targets, steamElapsed: steamElapsedMs(timer, t * 1000) / 1000 });
        assert.equal(dial.center.value, left);
        assert.equal(dial.fraction, left / 35);
        assert.equal(dial.left.value, 154);
        assert.equal(dial.right.value, 1.2);
        assert.equal(run.running, running);
    }
});

test('only armed milk targets select temperature, with no stale or invented probe fallback', () => {
    const settings = { ...targets, milkTarget: 62, steamElapsed: 11 };
    const start = advanceOrbit(null, sample('steam', 0, 2), 24);
    const run = advanceOrbit(start, sample('steam', 11, 2), 43);
    const dial = orbitReadings(run, settings);
    assert.equal(dial.center.value, 43);
    assert.equal(dial.left.value, 11);
    assert.equal(dial.goal.value, 62);
    assert.equal(dial.fraction, .5);
    const missing = advanceOrbit(run, sample('steam', 12, 2), 0);
    assert.equal(orbitReadings(missing, settings).center.value, null);
    assert.equal(orbitReadings(missing, settings).fraction, null);
    assert.equal(orbitReadings(missing, { ...settings, milkTarget: null }).center.value, 24);
    assert.equal(orbitReadings(run, { steamElapsed: 11 }).center.value, 11);
    assert.equal(orbitReadings(advanceOrbit(null, sample('steam', 0, 1), 64), settings).fraction, 1);
});

test('lazy graphics never reopen a finished cycle and hidden pages keep tracking without painting', async () => {
    let loaded, loads = 0;
    const calls = [];
    const controller = createOrbitController(() => {
        loads++;
        return new Promise(resolve => { loaded = () => resolve(run => calls.push(run?.volume ?? null)); });
    }, () => targets, assert.fail);
    controller.update(sample('espresso', 1, 4));
    assert.equal(loads, 0);
    controller.update(sample('hotWater', 0, 4));
    controller.update(sample('idle', 1, 4));
    loaded();
    await Promise.resolve();
    assert.ok(!calls.some(value => value != null));
    controller.setVisible(false);
    controller.update(sample('hotWater', 2, 4));
    controller.update(sample('hotWater', 3, 5));
    assert.ok(!calls.some(value => value != null));
    controller.setVisible(true);
    assert.equal(calls.at(-1), 4);
    controller.update(null);
    assert.equal(calls.at(-1), null);
    assert.equal(loads, 1);
});

test('a failed graphics load leaves the dashboard alone and retries only for a new operation', async () => {
    let attempts = 0;
    const errors = [];
    const calls = [];
    const controller = createOrbitController(async () => {
        if (++attempts === 1) throw new Error('Stylesheet unavailable');
        return run => calls.push(run.mode);
    }, () => targets, error => errors.push(error.message));
    controller.update(sample('steam', 1, 1));
    await new Promise(resolve => setImmediate(resolve));
    controller.update(sample('steam', 2, 1));
    assert.deepEqual(errors, ['Stylesheet unavailable']);
    assert.equal(attempts, 1);
    assert.deepEqual(calls, []);
    controller.update(null);
    controller.update(sample('steam', 3, 1));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ['steam']);
    assert.equal(attempts, 2);
});
