import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIN_CHART_INTERVAL_MS } from '../src/modules/chart-live-policy.js';

test('live chart frames are paint-aligned, deferred while hidden, and expanded in one instance', async t => {
    const options = [];
    const handlers = {};
    let legendBindings = 0;
    const instances = [];
    const appends = [];
    let mainLayouts = 0;
    const createInstance = () => {
        let current = { legend: [], series: [] };
        const instance = {
            setOption(option) {
                options.push(option);
                if (instance === instances[0] && option.grid) mainLayouts++;
                // `series` is held back from the blanket merge: a live frame on the append
                // path sends label-only entries ({ id, markPoint }, no data) to re-aim the
                // end labels, and real ECharts merges those onto the series it already holds
                // by id. Spreading them in would drop the held data, and appendData would
                // then write past the end of a 5-entry array.
                const { series, ...rest } = option;
                current = { ...current, ...rest };
                if (series?.some(entry => entry.data)) {
                    current.series = series.map(entry => ({ ...entry, ...(entry.data ? { data: entry.data.map(point => [...point]) } : {}) }));
                }
            },
            appendData({ seriesIndex, data }) {
                appends.push({ instance, seriesIndex, data });
                for (const point of data) current.series[seriesIndex].data.push([...point]);
            },
            getOption() { return current; },
            resize() {},
            dispose() {},
            on(name, handler) { handlers[name] = handler; if (name === 'legendselectchanged') legendBindings++; },
            off() {},
            dispatchAction() {}
        };
        instances.push(instance);
        return instance;
    };
    const painted = () => instances[0].getOption().series[0].data;
    const element = (id, width, height) => ({
        id,
        offsetParent: {},
        clientWidth: width,
        clientHeight: height,
        isConnected: true,
        style: {},
        replaceChildren() {}
    });
    const chartElement = element('plotly-chart', 960, 390);
    const preview = element('plotly-chart', 760, 300);
    const subpage = {
        querySelector: () => preview,
        querySelectorAll: () => [preview],
        contains: el => el === preview
    };
    const expandedElement = element('expanded-chart', 1920, 1104);
    const zoomClasses = new Set();
    const mainPage = {
        style: { display: 'block' },
        classList: { add: name => zoomClasses.add(name), remove: name => zoomClasses.delete(name) },
        querySelector: selector => selector === '#plotly-chart' ? chartElement : null
    };
    const documentTarget = new EventTarget();
    Object.assign(documentTarget, {
        visibilityState: 'visible',
        getElementById: id => ({
            'main-page': mainPage,
            'subpage-host': subpage,
            'expanded-chart': expandedElement
        })[id] || null,
        createElement: () => ({ style: {}, getContext: () => ({ measureText: text => ({ width: text.length * 8 }) }) })
    });
    const windowTarget = new EventTarget();
    Object.assign(windowTarget, { devicePixelRatio: 2, echarts: { init: createInstance } });

    globalThis.document = documentTarget;
    globalThis.window = windowTarget;
    globalThis.localStorage = { getItem: () => 'light' };
    let now = 1000;
    globalThis.performance = { now: () => now };
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const tick = (ms = 0) => {
        t.mock.timers.tick(ms);
        return new Promise(resolve => setImmediate(resolve));
    };
    globalThis.requestAnimationFrame = callback => setTimeout(() => callback(1000), 0);
    globalThis.cancelAnimationFrame = id => clearTimeout(id);

    const chart = await import(`../src/modules/chart.js?live-render=${Date.now()}`);
    chart.initChart();
    chart.clearChart();
    await tick();

    const start = new Date('2026-01-01T00:00:00.000Z');
    const frame = seconds => ({
        timestamp: new Date(start.getTime() + seconds * 1000).toISOString(),
        state: { substate: 'pouring' },
        pressure: seconds,
        flow: seconds / 2,
        targetPressure: 9,
        targetFlow: 0,
        groupTemperature: 92,
        targetGroupTemperature: 93,
        mixTemperature: 90,
        targetMixTemperature: 85
    });

    chart.updateChart(start, frame(1), 1);
    chart.updateChart(start, frame(2), 2);
    chart.updateChart(start, frame(3), 3);
    await tick();
    assert.deepEqual(painted(), [[1, 1], [2, 2], [3, 3]]);
    assert.deepEqual([options.at(-1).xAxis[0].min, options.at(-1).xAxis[0].max], [0, 3 / 0.93]);

    const visibleRenderCount = options.length;
    const visibleAppendCount = appends.length;
    documentTarget.visibilityState = 'hidden';
    chart.updateChart(start, frame(4), 4);
    await tick(120);
    assert.equal(options.length, visibleRenderCount);
    assert.equal(appends.length, visibleAppendCount);
    assert.equal(painted().length, 3);

    documentTarget.visibilityState = 'visible';
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    await tick(99);
    assert.equal(painted().length, 3, 'a frozen sample clock retains the 100 ms default');
    await tick(1);
    assert.deepEqual(painted(), [[1, 1], [2, 2], [3, 3], [4, 4]]);
    assert.equal(Object.hasOwn(options.at(-1), 'series'), false);
    assert.deepEqual(appends.findLast(call => call.seriesIndex === 0).data, [[4, 4]]);

    const projected = painted();
    now = 1001;
    chart.updateChart(start, frame(5), 5);
    await tick(MIN_CHART_INTERVAL_MS - 2);
    assert.equal(painted().length, 4, 'do not paint before the minimum interval');
    await tick(1);
    assert.strictEqual(painted(), projected);
    assert.equal(Object.hasOwn(options.at(-1), 'series'), false);
    assert.deepEqual(appends.findLast(call => call.seriesIndex === 0).data, [[5, 5]]);
    assert.equal(projected.length, 5);

    chart.finalizeLiveChart();
    await tick();
    assert.equal(options.at(-1).animation, false);
    assert.ok(options.at(-1).xAxis[0].max > 5);
    assert.notStrictEqual(painted(), projected);
    assert.equal(painted().length, 5);

    const finalized = painted();
    const beforeTheme = options.at(-1);
    chart.setTheme('light');
    await tick();
    assert.strictEqual(options.at(-1), beforeTheme);
    chart.setTheme('dark');
    await tick();
    assert.notStrictEqual(painted(), finalized);
    assert.equal(painted().length, 5);
    assert.equal(options.at(-1).xAxis[0].max, beforeTheme.xAxis[0].max);
    assert.equal(options.at(-1).xAxis[0].interval, beforeTheme.xAxis[0].interval);

    chart.openExpandedChart();
    await tick();
    assert.equal(zoomClasses.has('chart-zoomed'), true);
    assert.equal(chart.isExpandedChartOpen(), true);
    const expanded = options.at(-1);
    // One plot on one [0, 14] axis, no legend; the optional mix-target is the last trace.
    assert.equal(expanded.grid.length, 1);
    assert.equal(expanded.xAxis.length, 1);
    assert.deepEqual([expanded.yAxis[0].min, expanded.yAxis[0].max, expanded.yAxis[0].interval], [0, 14, 1]);
    assert.deepEqual(expanded.legend, [{ show: false }]);
    assert.equal(expanded.series.filter(series => series.id.startsWith('trace-')).length, 9);
    assert.equal(expanded.series.every(series => series.xAxisIndex === 0 && series.yAxisIndex === 0), true);
    // Every labelled line (pressure, flow, weight, group temp, mix temp) has an end label.
    assert.deepEqual(expanded.series.filter(series => series.markPoint).map(series => series.name), ['Pressure', 'Flow', 'Weight', '°C', 'Water °C']);
    assert.equal(expanded.series[0].lineStyle.width, 4.5);
    assert.deepEqual(expanded.series[3].lineStyle.type, [6, 6]);

    // A live frame in the zoomed layout moves the labels without a full render.
    const beforeFrame = options.length;
    chart.updateChart(start, frame(6), 6);
    await tick(120);
    const liveOption = options.slice(beforeFrame).findLast(option => option.series?.some(series => series.markPoint) && !option.grid);
    assert.ok(liveOption, 'live frame re-aims the end labels');
    assert.deepEqual(liveOption.series.find(series => series.id === 'trace-0').markPoint.data[0].coord, [6, 6]);

    // Leaving the layout (tap again / Escape) and re-entering reuses a fresh instance.
    chart.closeExpandedChart();
    await tick();
    assert.equal(zoomClasses.has('chart-zoomed'), false);
    assert.equal(chart.isExpandedChartOpen(), false);
    chart.openExpandedChart();
    await tick();
    assert.equal(zoomClasses.has('chart-zoomed'), true);
    // Navigating away (router hides the main page) drops the layout without a repaint.
    document.dispatchEvent(new Event('streamline:mainpagehidden'));
    assert.equal(zoomClasses.has('chart-zoomed'), false);
    assert.equal(chart.isExpandedChartOpen(), false);
    await tick();

    chart.clearChart();
    await tick();
    chart.updateChart(start, frame(1), 1);
    await tick();
    assert.deepEqual(painted(), [[1, 1]]);
    const browse = async duringPreview => {
        mainPage.style.display = 'none';
        document.dispatchEvent(new Event('streamline:mainpagehidden'));
        chart.initChart();
        chart.plotProfile({ steps: [{ pump: 'pressure', pressure: 9, seconds: 15 }] });
        await tick();
        const profile = instances.at(-1);
        assert.ok(profile.getOption().series.some(series => series.data.length));
        duringPreview();
        await tick();
        assert.equal(profile.getOption().series[0].data.length, 0);
        chart.plotProfile(null);
        await chart.cleanupSubpageChart(subpage);
        mainPage.style.display = 'block';
        document.dispatchEvent(new Event('streamline:mainpagevisible'));
        await tick(120);
    };
    await browse(() => chart.updateChart(start, frame(2), 2));
    assert.deepEqual(painted(), [[1, 1], [2, 2]]);
    chart.finalizeLiveChart();
    await tick();
    await browse(() => chart.plotHistoricalShot([1, 2, 3].map(s => ({ machine: frame(s) }))));
    assert.deepEqual(painted(), [[0, 1], [1, 2], [2, 3]]);
    const originalLayouts = mainLayouts;
    await browse(() => {});
    assert.deepEqual(painted(), [[0, 1], [1, 2], [2, 3]]);
    assert.equal(mainLayouts, originalLayouts, 'keep the unchanged dashboard canvas after browsing');
    await browse(() => document.dispatchEvent(new Event('streamline:languagechange')));
    assert.equal(mainLayouts, originalLayouts + 1, 'repaint translated labels on return');
    await browse(() => { chartElement.clientWidth = 845; });
    assert.equal(mainLayouts, originalLayouts + 2, 'reflow changed dimensions on return');
    await browse(() => document.dispatchEvent(new Event('streamline:chartlinewidthchange')));
    assert.equal(mainLayouts, originalLayouts + 3, 'redraw changed line widths on return');
    await browse(() => {});
    assert.equal(mainLayouts, originalLayouts + 3, 'clear the dirty flag after one repaint');

    const reveals = [];
    chartElement.animate = () => { reveals.push('main'); };
    expandedElement.animate = () => { reveals.push('expanded'); };
    const shots = [0, 1, 2].map(s => ({ machine: { ...frame(s), weightFlow: .5 } }));
    const corrected = shots.map(({ machine }, i) => ({ machine: i === 1 ? { ...machine, pressure: 7 } : machine }));
    const finish = async ({ zoom = false, samples = shots } = {}) => {
        chart.clearChart();
        await tick();
        if (zoom) chart.openExpandedChart();
        for (const { machine } of samples) chart.updateChart(start, machine, 0, machine.weightFlow);
        await tick();
        chart.finalizeLiveChart();
        await tick();
        reveals.length = 0;
    };
    await finish();
    const finalDraw = options.length;
    chart.plotHistoricalShot(shots);
    await tick();
    assert.equal(options.length, finalDraw, 'no second layout for the same recording');
    assert.deepEqual(reveals, []);

    const shortShot = [0, 6, 12].map(s => ({ machine: { ...frame(s), targetGroupTemperature: 93.5, weightFlow: .5 } }));
    await finish({ samples: shortShot });
    const shortDraw = options.length;
    chart.plotHistoricalShot(shortShot);
    await tick();
    assert.equal(options.length, shortDraw, 'settle directly on the recorded axis ticks and temperature scale');
    assert.equal(options.at(-1).xAxis[0].interval, 5);

    await finish();
    chart.plotHistoricalShot(corrected);
    await tick();
    assert.deepEqual(painted(), [[0, 0], [1, 7], [2, 2]], 'a corrected middle sample must be applied');
    chart.refreshLabelMargin();
    await tick();
    assert.deepEqual(reveals, [], 'corrections and label refreshes never replay the shot');

    await finish({ zoom: true });
    chart.plotHistoricalShot(corrected);
    await tick();
    assert.equal(options.at(-1).series[0].data[1][1], 7);
    chart.closeExpandedChart();
    await tick();
    assert.equal(painted()[1][1], 7);
    assert.deepEqual(reveals, [], 'neither chart should replay after a zoomed shot');

    await finish();
    chart.plotHistoricalShot([60, 61, 62].map(s => ({ machine: frame(s) })));
    await tick();
    assert.deepEqual(reveals, ['main'], 'a different shot still gets its own reveal');

    chart.clearChart();
    await tick();
    chart.updateChart(start, frame(1), 18, 1.7);
    chart.updateChart(start, frame(2), null);
    chart.updateChart(start, frame(3), 27);
    chart.updateChart(start, frame(4), null, 2.4);
    await tick();
    const scaleFlow = instances[0].getOption().series.find(series => series.id === 'trace-6').data;
    assert.deepEqual(scaleFlow, [[1, 1.7], [2, 0], [3, 0], [4, 2.4]],
        'no estimated flow across lost samples; real machine flow is independent');

    chart.clearChart();
    await tick();
    const queued = [];
    let visibilityReads = 0;
    Object.defineProperty(chartElement, 'offsetParent', { get() { visibilityReads++; return {}; } });
    chart.invalidateVisibleChart();
    t.mock.method(globalThis, 'requestAnimationFrame', callback => queued.push(callback));
    for (let i = 0; i < 6; i++) {
        now = 2000 + i * 67;
        chart.updateChart(start, frame(i + 1), i);
        assert.equal(queued.length, 1, 'a steady 15 Hz sample is ready for the next display frame');
        now += 16;
        queued.shift()(now);
        await tick();
        assert.equal(painted().length, i + 1);
    }
    assert.equal(visibilityReads, 1, 'stable live frames share one visibility measurement');
    now = 2378;
    chart.updateChart(start, frame(7), 7);
    await tick(17);
    assert.equal(queued.length, 0);
    now = 2396;
    await tick(1);
    assert.equal(queued.length, 1);
    now = 2412;
    queued.shift()(now);
    now = 2446;
    chart.updateChart(start, frame(8), 8);
    assert.equal(queued.length, 1, 'an early reading must not delay the next normally spaced sample');
    now += 16;
    queued.shift()(now);
    await tick();
    assert.equal(painted().length, 8);
});

test('real ECharts (SVG ssr) keeps every live series equal to its source across a 600-frame replay', async () => {
    const echarts = await import('echarts');
    const { renderChart, destroyChart } = await import('../src/modules/echarts-renderer.js?real-echarts');
    let instance;
    const wrapper = {
        init: (_element, theme, options) => {
            instance = echarts.init(null, theme, { ...options, renderer: 'svg', ssr: true });
            return instance;
        }
    };
    const previousWindow = globalThis.window;
    globalThis.window = { devicePixelRatio: 1, localStorage: { getItem: () => 'light' } };
    const element = { clientWidth: 960, clientHeight: 390, style: {}, replaceChildren() {}, append() {}, ownerDocument: { createElement: () => ({ style: {}, remove() {} }) } };
    const traces = ['Pressure', 'Flow', 'Target Pressure', 'Target Flow'].map(name => ({ name, x: [], y: [], line: { color: '#17c29a', width: 2 }, hoverinfo: 'name' }));
    const layout = {
        paper_bgcolor: '#0d0e14',
        font: { color: '#606579', size: 16 },
        margin: { l: 50, r: 60, t: 20, b: 40 },
        xaxis: { range: [0, 10] },
        yaxis: { range: [0, 12] },
        showlegend: false
    };
    try {
        renderChart(wrapper, element, traces, layout, 'full');
        for (let frame = 0; frame < 600; frame++) {
            traces.forEach((trace, index) => { trace.x.push(frame / 10); trace.y.push(frame * (index + 1) / 100); });
            layout.xaxis.range = [0, Math.max(10, frame / 10 + 1)];
            // End labels re-aimed every frame must not disturb the appended data.
            // A NON-CONTIGUOUS subset, as the zoomed chart really sends (its labelled
            // traces are 0, 1, 2, 5, 6 of nine): the per-frame series array is then
            // shorter than the chart's, so ECharts has to match it by `id` rather than
            // by position or the labels land on the wrong lines and the gaps lose data.
            layout.annotations = [traces[0], traces[3]].map(trace => ({ series: trace.name, x: trace.x.at(-1), y: trace.y.at(-1), text: trace.name, font: { color: '#17c29a' } }));
            renderChart(wrapper, element, traces, layout, 'live');
        }
        instance.resize({ width: 960, height: 390 }); // flushes the lazyUpdate pending state
        instance.renderToSVGString();
        assert.equal(instance.getModel().getSeriesCount() >= traces.length, true);
        traces.forEach((trace, index) => {
            const data = instance.getModel().getSeriesByIndex(index).getData();
            assert.equal(data.count(), trace.x.length, `series ${index} point count`);
            assert.equal(data.count(), 600);
            const last = data.count() - 1;
            assert.equal(data.get('x', last), trace.x[last]);
            assert.equal(data.get('y', last), trace.y[last]);
        });
        // The two labels stayed on the two annotated lines, and the skipped ones
        // in between never acquired one.
        const merged = instance.getOption().series;
        assert.deepEqual(
            [0, 1, 2, 3].map(index => merged[index].markPoint?.label?.formatter),
            ['Pressure', undefined, undefined, 'Target Flow'],
            'series-addressed labels survive a sparse live series array'
        );
    } finally {
        destroyChart(element);
        globalThis.window = previousWindow;
    }
});
