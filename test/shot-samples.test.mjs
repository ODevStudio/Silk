import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendShotSample, createShotSamples } from '../src/modules/shot-samples.js';

function frame(i, substate) {
    return {
        state: { substate },
        timestamp: new Date(1700000000000 + i * 67 + i % 13).toISOString(),
        pressure: 8 * Math.sin(i / 17),
        flow: 4 * Math.cos(i / 11),
        groupTemperature: 93 + Math.sin(i / 3),
        mixTemperature: 90
    };
}

function reference(frames) {
    return {
        maxPressure: Math.max(...frames.map(x => x.pressure)),
        maxFlow: Math.max(...frames.map(x => x.flow)),
        minTemp: Math.min(...frames.map(x => x.groupTemperature)),
        maxTemp: Math.max(...frames.map(x => x.groupTemperature))
    };
}

test('phase ranges match full rescans while retaining all input samples and the integrated volume', () => {
    const shot = createShotSamples();
    const frames = [];
    let volume = 0;
    for (let i = 0; i < 465; i++) {
        const sample = frame(i, i < 120 ? 'preinfusion' : 'pouring');
        const weight = i % 7 ? i / 10 : undefined;
        if (i) volume += frames[i - 1].flow * ((Date.parse(sample.timestamp) - Date.parse(frames[i - 1].timestamp)) / 1000);
        frames.push(sample);
        assert.ok(appendShotSample(shot, sample, weight));
        assert.equal(shot.preinfusionEndIndex, i < 120 ? -1 : 119);
        assert.deepEqual(shot.pi, reference(frames.slice(0, 120)));
        assert.deepEqual(shot.ex, reference(frames.slice(120)));
        assert.equal(shot.weights[i], weight ?? null);
        assert.equal(shot.volumes[i], volume);
    }
    assert.deepEqual(shot.pressures, frames.map(x => x.pressure));
    assert.deepEqual(shot.flows, frames.map(x => x.flow));
    assert.deepEqual(shot.temperatures, frames.map(x => x.groupTemperature));
    assert.deepEqual(shot.timestamps, frames.map(x => Date.parse(x.timestamp)));
    assert.deepEqual(shot.substates, frames.map(x => x.state.substate));
});

test('first sample already pouring, non-shot frames, and independent shots', () => {
    const shot = createShotSamples();
    const first = frame(0, 'pouring');
    const next = frame(1, 'pouring');
    assert.equal(appendShotSample(shot, null), false);
    assert.equal(appendShotSample(shot, frame(0, 'preparingForShot')), false);
    appendShotSample(shot, first, 0);
    assert.equal(shot.preinfusionEndIndex, -1);
    shot.finalWeight = 8;
    appendShotSample(shot, next, null);
    assert.equal(appendShotSample(shot, frame(2, 'pouringDone')), false);
    assert.equal(shot.preinfusionEndIndex, 0);
    assert.deepEqual(shot.pi, reference([first]));
    assert.deepEqual(shot.ex, reference([next]));
    assert.deepEqual(shot.weights, [0, null]);
    assert.equal(shot.finalWeight, 8);
    assert.deepEqual(createShotSamples().pi, reference([]));
    assert.equal(createShotSamples().finalWeight, null);
});
