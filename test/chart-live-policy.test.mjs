import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartPaintDeadline, createChartCadence, DEFAULT_CHART_INTERVAL_MS, MAX_CHART_INTERVAL_MS, MIN_CHART_INTERVAL_MS, projectTraceDelta, sameShotPlot } from '../src/modules/chart-live-policy.js';

test('a saved plot must match every point and phase boundary to reuse the live layout', () => {
    const live = { pressure: { x: [0, 1, 2], y: [3, 5, 6] }, flow: { x: [0, 1, 2], y: [4, 2, 1] } };
    const markers = [{ x0: 0 }, { x0: 1 }];
    const matches = (recorded, steps = markers) => sameShotPlot(live, recorded, markers, steps);
    assert.ok(matches(structuredClone(live), structuredClone(markers)));
    assert.ok(!matches(live, [{ x0: 0 }]));
    assert.ok(!matches(live, [{ x0: 0 }, { x0: .9 }]));
    assert.ok(!matches({ ...live, flow: { ...live.flow, x: [0, .9, 2] } }));
    assert.ok(!matches({ ...live, flow: { ...live.flow, y: [4, 3, 1] } }));
    assert.ok(!matches({ ...live, flow: { x: [0, 2], y: [4, 1] } }));
    assert.ok(!matches({ pressure: live.pressure }));
});

test('cadence falls back for first, frozen, backwards and non-finite timestamps', () => {
    const observe = createChartCadence();
    for (const now of [1000, 1000, 999, NaN, Infinity, 2000]) {
        assert.equal(observe(now), DEFAULT_CHART_INTERVAL_MS);
    }
    assert.equal(observe(2010), MIN_CHART_INTERVAL_MS);
    assert.equal(MIN_CHART_INTERVAL_MS, 25, 'floor lowered after the on-tablet measurement; raise it only with counter-evidence');
    assert.equal(observe(2010), DEFAULT_CHART_INTERVAL_MS);
});

test('fast and burst cadence cannot unthrottle painting', () => {
    const observe = createChartCadence();
    observe(0);
    for (let now = 1; now <= 100; now++) {
        assert.equal(observe(now), MIN_CHART_INTERVAL_MS);
    }
});

test('waiting for the display does not compound the machine interval or bypass the paint floor', () => {
    let due = 1000;
    for (let i = 1; i <= 100; i++) {
        const painted = due + 16;
        const sample = 1000 + 67 * i;
        due = chartPaintDeadline(sample, 67, due, painted);
        assert.equal(due, sample);
    }
    assert.equal(chartPaintDeadline(1030, 25, 1000, 1016), 1016 + MIN_CHART_INTERVAL_MS);
    assert.equal(chartPaintDeadline(1110, 67, 1000, 1100), 1100 + MIN_CHART_INTERVAL_MS);
    assert.equal(chartPaintDeadline(2000, 100, 1000, 1016), 2000);
    assert.equal(chartPaintDeadline(1040, 67, 1000, 1016), 1067);
});

test('slow cadence and stalls cannot paint slower than the historical gate', () => {
    const observe = createChartCadence();
    observe(0);
    assert.equal(observe(200), MAX_CHART_INTERVAL_MS);
    assert.equal(observe(10000), MAX_CHART_INTERVAL_MS);
});

test('cadence smooths normal jitter and a new observer starts with the default', () => {
    const observe = createChartCadence();
    observe(0);
    // Express the EMA rather than the post-clamp value: at MIN 100 these read 100
    // only because the floor equalled MAX and swallowed the smoothed estimate.
    assert.equal(observe(50), Math.max(MIN_CHART_INTERVAL_MS, 50));
    assert.equal(observe(130), Math.max(MIN_CHART_INTERVAL_MS, 0.75 * 50 + 0.25 * 80));
    assert.equal(createChartCadence()(130), DEFAULT_CHART_INTERVAL_MS);
});

test('projection returns only the appended tail without reading earlier points', () => {
    const trace = { x: [0, 1], y: [2, 3] };
    const first = projectTraceDelta(trace);
    assert.deepEqual(first.points, [[0, 2], [1, 3]]);
    assert.equal(first.reset, true);
    trace.x.push(2);
    trace.y.push(4);
    // A cached prefix must not even be read, not merely reused after mapping it.
    for (const array of [trace.x, trace.y]) {
        Object.defineProperty(array, 0, { get() { throw new Error('re-read projected prefix'); } });
        Object.defineProperty(array, 1, { get() { throw new Error('re-read projected prefix'); } });
    }
    const second = projectTraceDelta(trace, first);
    assert.deepEqual(second.points, [[2, 4]]);
    assert.equal(second.reset, false);
    assert.deepEqual(projectTraceDelta(trace, second).points, []);
});

test('projection replacement of either source array and truncation invalidate the prefix', () => {
    const trace = { x: [0, 1], y: [2, 3] };
    const first = projectTraceDelta(trace);
    for (const replacement of [
        { x: [5, 6], y: trace.y },
        { x: trace.x, y: [7, 8] }
    ]) {
        const delta = projectTraceDelta(replacement, first);
        assert.equal(delta.reset, true);
        assert.deepEqual(delta.points, replacement.x.map((x, index) => [x, replacement.y[index]]));
    }
    trace.x.length = 1;
    trace.y.length = 1;
    const truncated = projectTraceDelta(trace, first);
    assert.equal(truncated.reset, true);
    assert.deepEqual(truncated.points, [[0, 2]]);
});
