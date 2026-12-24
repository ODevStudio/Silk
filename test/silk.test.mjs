import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldReveal, liveReadings } from '../src/modules/silk.js';
import { draftAt, inRange, rulerTicks, presetsFor } from '../src/modules/silk-scale.js';
import { deckDistance, swipeSteps, deckSlots, profileTargets, targetDetails } from '../src/modules/silk-deck.js';
import { clockTime, stageWindow, stockStepName, nextStage, stopSlot } from '../src/modules/silk-instruments.js';

test('Stop follows the reported operation, including step changes and steam rinse', () => {
    for (const [state, expected] of [['espresso', 'coffee'], ['skipStep', 'coffee'],
        ['hotWater', 'water'], ['steam', 'steam'], ['steamRinse', 'steam'], ['flush', 'flush'],
        ['cleaning', 'flush'], ['descaling', 'flush'], ['airPurge', 'flush']]) {
        assert.equal(stopSlot(state), expected, state);
    }
    assert.equal(stopSlot('busy', 'water'), 'water');
    for (const state of ['idle', 'schedIdle', 'ready', 'sleeping', 'error', 'booting', 'heating',
        'preheating', 'needsWater', 'fwUpgrade', null, undefined]) {
        assert.equal(stopSlot(state, 'coffee'), null, String(state));
    }
});

test('phase measurements follow actual snapshots and close at the next step boundary', () => {
    const state = { state: 'espresso', substate: 'pouring' };
    const first = nextStage(null, { state, profileFrame: 0, timestamp: 1000, groupTemperature: 90, pressure: 0 }, 0);
    const rise = nextStage(first, { state, profileFrame: 0, timestamp: 2800, groupTemperature: 93, pressure: 2 }, 3.2);
    assert.equal(rise.seconds, 1.8);
    assert.equal(rise.startPressure, 0);
    assert.equal(rise.minTemp, 90);
    assert.equal(rise.maxTemp, 93);
    assert.equal(rise.weightChange, 3.2);
    const hold = nextStage(rise, { state, profileFrame: 1, timestamp: 3000, groupTemperature: 92, pressure: 2.4 }, 3.4);
    assert.equal(hold.durations[0], 2);
    assert.equal(hold.startPressure, 2.4);
    assert.equal(hold.seconds, 0);
    assert.equal(hold.minTemp, 92);
    assert.equal(hold.maxTemp, 92);
    assert.equal(hold.weightChange, 0);
    assert.equal(nextStage(hold, { state: { state: 'idle' } }, 4), null);
});

test('stage changes never invent skipped phases, temperatures or absent scale readings', () => {
    const state = { state: 'espresso', substate: 'preinfusion' };
    const first = nextStage(null, { state, profileFrame: 0, timestamp: 1000 }, null);
    const skip = nextStage(first, { state, profileFrame: 3, timestamp: 3300, pressure: NaN }, null);
    assert.equal(skip.durations[1], undefined);
    assert.equal(skip.startPressure, null);
    assert.equal(skip.minTemp, null);
    assert.equal(skip.weightChange, null);
    const later = nextStage(skip, { state, profileFrame: 3, timestamp: 3600, pressure: 7 }, 10);
    assert.equal(later.weightChange, null);
    assert.equal(later.startPressure, 7);
    assert.equal(later.durations, skip.durations);
    assert.equal(nextStage(later, { state, profileFrame: 4, timestamp: 'bad' }, 12), null);
});

test('digital clock uses a fixed local 24-hour time for the header and plugins', () => {
    assert.equal(clockTime(new Date(2026, 11, 14, 20, 50)), '20:50');
    assert.equal(clockTime(new Date(2026, 11, 14, 12, 0)), '12:00');
    assert.equal(clockTime(new Date(2026, 11, 14, 0, 5)), '00:05');
});

test('live step track follows the reported frame, not the programmed time', () => {
    assert.deepEqual(stageWindow(4, 0), [0, 1, 2, 3]);
    assert.deepEqual(stageWindow(9, 4), [3, 4, 5, 6]);
    assert.deepEqual(stageWindow(9, 8), [5, 6, 7, 8]);
    assert.deepEqual(stageWindow(2, 1), [0, 1]);
    for (const index of [undefined, -1, 1.5, 4]) assert.deepEqual(stageWindow(4, index), []);
});

test('stock stage labels translate only recognized names and pump modes', () => {
    const translate = key => 'translated: ' + key;
    assert.equal(stockStepName({ name: 'PREINFUSION', pump: 'flow' }, translate), 'translated: Preinfusion');
    assert.equal(stockStepName({ name: 'Hold', pump: 'pressure' }, translate), 'translated: Pressure Hold');
    assert.equal(stockStepName({ name: 'Hold', pump: 'flow' }, translate), 'Hold');
    assert.equal(stockStepName({ name: 'My ramp' }, translate), 'My ramp');
    assert.equal(stockStepName({ name: 7 }, translate), '');
    assert.equal(stockStepName(null, translate), '');
});

test('favorite details use peaks for the programmed pump mode and the saved starting temperature', () => {
    const profile = { steps: [
        { pump: 'flow', seconds: 5, flow: '4.5', pressure: 12, temperature: 93 },
        { pump: 'pressure', seconds: 6, pressure: 8.6, flow: 9, temperature: 91 },
        { pump: 'pressure', seconds: 8, pressure: 5 },
        { pump: 'pressure', seconds: 0, pressure: 11 },
    ] };
    assert.deepEqual(profileTargets({ profile }), { pressure: 8.6, flow: 4.5, temp: 93 });
    assert.equal(profileTargets({ profile, metadata: { brewTemperature: 92.5 } }).temp, 92.5);
    assert.deepEqual(profileTargets({ profile: { steps: [
        null, { pump: 'pressure', seconds: 5, pressure: 9, flow: 4 },
        { pump: 'flow', seconds: 10, flow: Infinity }
    ] } }), { pressure: 9, flow: null, temp: null });
    assert.deepEqual(profileTargets({ profile: {} }), { pressure: null, flow: null, temp: null });
});

test('carousel wraps by the shortest path and moves smoothly across the end', () => {
    assert.equal(deckDistance(4, 0, 5), -1);
    assert.equal(deckDistance(0, 4.5, 5), .5);
    assert.equal(deckDistance(1, -.25, 5), 1.25);
    assert.equal(deckDistance(0, 0, 1), 0);
});

test('a swipe settles on one final recipe, never an empty slot', () => {
    assert.equal(swipeSteps(2, 1, 200, 5), 0);
    assert.equal(swipeSteps(-52, 0, 200, 5), 1);
    assert.equal(swipeSteps(32, .9, 200, 5), -1);
    assert.equal(swipeSteps(-390, 0, 200, 5), 2);
    assert.equal(swipeSteps(1200, 1, 200, 3), -2);
    assert.equal(swipeSteps(-90, -1, 200, 1), 0);
    const slots = ['a', null, 'b', null, 'c'];
    assert.deepEqual(deckSlots(slots, 'a'), { order: [0, 2, 4], center: 0 });
    assert.deepEqual(deckSlots(slots, 'b'), { order: [0, 2, 4], center: 1 });
    assert.deepEqual(deckSlots(slots, 'other'), { order: [0, 2, 4, 5], center: 3 });
    assert.deepEqual(deckSlots([null, null], null), { order: [], center: 0 });
});

test('live rail follows the shot clock and never fabricates absent scale values or pump goals', () => {
    const start = new Date('2026-01-03T08:00:00Z');
    const sample = { state: { state: 'espresso', substate: 'preinfusion' },
        timestamp: '2026-01-03T08:00:02.321Z', pressure: 2, flow: 4, targetFlow: 5, targetPressure: 9 };
    const frame = { sample, step: { pump: 'flow' }, weight: null, weightFlow: NaN };
    const values = liveReadings(frame, start);
    assert.equal(values.time.value, 2.321);
    assert.equal(values.pressure.goal, null);
    assert.equal(values.flow.fraction, .8);
    assert.equal(values.weight.value, null);
    assert.equal(values.weightFlow.value, null);
    assert.equal(liveReadings({ ...frame, weight: 0 }, start).weight.value, 0);
    assert.equal(liveReadings({ sample: { state: { state: 'idle' } } }, start), null);
    assert.equal(liveReadings(null, start), null);
});

test('ruler snaps to the field precision and respects both boundaries', () => {
    const field = { min: .4, max: 2.5, step: .1 };
    assert.equal(draftAt(field, .4, 3), .7);
    assert.equal(draftAt(field, .8, -8), .4);
    assert.equal(draftAt(field, .4, 55), 2.5);
    assert.deepEqual(presetsFor(field, ['0.4', 0.4, 'bogus', null, 2.6, 1]), [.4, 1]);
    assert.ok(!inRange(field, NaN));
    assert.ok(!inRange(field, .49));
    assert.ok(rulerTicks(field, .4).every(tick => tick.value >= .4 && tick.value <= 2.5));
    assert.ok(rulerTicks(field, 1.8).some(tick => tick.value === 2 && tick.major));
});

test('grinder ticks start at the configured zero point', () => {
    const field = { min: 1.25, max: 3.25, step: .5 };
    assert.equal(draftAt(field, 1.25, 1), 1.75);
    assert.deepEqual(rulerTicks(field, 2.25).map(t => t.value), [1.25, 1.75, 2.25, 2.75, 3.25]);
    assert.ok(!inRange(field, 1.5));
});

test('deck and library show the same pump peaks, saved temperature, units and translated labels', () => {
    const steps = [
        { seconds: '2', pump: 'flow', flow: 4.12, temperature: 91 },
        { seconds: 4, pump: 'pressure', pressure: 9, flow: 6 },
        { seconds: 2, pump: 'pressure', pressure: 6, transition: 'smooth' }
    ];
    const record = { profile: { steps }, metadata: { brewTemperature: 92.5 } };
    const fahrenheit = (c, decimals) => (c * 1.8 + 32).toFixed(decimals) + '°F';
    assert.deepEqual(targetDetails(record, key => '_' + key, fahrenheit), [
        { key: 'pressure', label: '_Target Pressure (_Max)', value: 9, unit: ' bar' },
        { key: 'flow', label: '_Target Flow (_Max)', value: 4.1, unit: ' ml/s' },
        { key: 'temp', label: '_Brew', value: '198.5', unit: '°F' }
    ]);
});

test('partial recipes omit unavailable targets rather than filling in measurements', () => {
    const flow = { pump: 'flow', seconds: 3, flow: 2, pressure: 10 };
    assert.deepEqual(targetDetails({ profile: { steps: [flow] } }, key => key),
        [{ key: 'flow', label: 'Target Flow (Max)', value: 2, unit: ' ml/s' }]);
    for (const steps of [null, [], [{ seconds: 0 }], [{ seconds: 'x' }],
        [{ seconds: 1, pump: 'flow', flow: 'NaN' }], Array(5000).fill({ seconds: 1 })]) {
        assert.deepEqual(targetDetails({ profile: { steps } }, key => key), []);
    }
});

test('a graph reveal is for new, populated, non-live data only', () => {
    const x = [0, 1, 2];
    assert.ok(shouldReveal('full', x, null, false));
    assert.ok(!shouldReveal('full', x, x, false));
    assert.ok(!shouldReveal('full', x, null, true));
    assert.ok(!shouldReveal('full', [], null, false));
    assert.ok(!shouldReveal('live', x, null, false));
});
