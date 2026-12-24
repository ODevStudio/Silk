import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createNewestShotRefresh } from '../src/modules/history-refresh.js';

function harness(probes, pages, onShow) {
    const calls = [];
    let live = false;
    const refresh = createNewestShotRefresh({
        async getLatestShotSummary() {
            calls.push('latest');
            const id = probes.shift();
            if (id instanceof Error) throw id;
            return id == null ? null : { id: await id };
        },
        async reload() {
            calls.push('page');
            return pages.shift();
        },
        isLive: () => live,
        showNewest() {
            calls.push('show');
            return onShow?.();
        },
        wait: async ms => calls.push(ms)
    });
    return { refresh, calls, setLive(value) { live = value; } };
}

test('an immediate save coalesces duplicate completion events and releases the refresh', async () => {
    const { refresh, calls } = harness(['a', 'b'], ['a', 'b']);
    const first = refresh('old', { expectedId: 'a' });
    assert.equal(refresh('old', { expectedId: 'a' }), first);
    await first;
    assert.deepEqual(calls, ['latest', 'page', 'show']);
    await refresh('a', { expectedId: 'b' });
    assert.deepEqual(calls.slice(3), ['latest', 'page', 'show']);
});

test('stop without finalize waits for the exact saved id without loading pages', async () => {
    const { refresh, calls } = harness(['old', 'other', 'old', 'saved'], ['saved']);
    await refresh('old', { expectedId: 'saved' });
    assert.deepEqual(calls, ['latest', 2000, 'latest', 2000, 'latest', 2000, 'latest', 'page', 'show']);
});

test('gateway completion accepts the first changed nonempty id, including the first ever shot', async () => {
    for (const known of [null, 'old']) {
        const { refresh, calls } = harness([known, '', 3, 'new'], ['new']);
        await refresh(known);
        assert.deepEqual(calls, ['latest', 2000, 'latest', 2000, 'latest', 2000, 'latest', 'page', 'show']);
    }
});

test('failed or mismatched probes use the final attempt for a single list fallback', async () => {
    const { refresh, calls } = harness([null, new Error('offline'), 'old', 'newer', 'newer'], ['newer']);
    await refresh('old', { expectedId: 'missing' });
    assert.deepEqual(calls, ['latest', 2000, 'latest', 2000, 'latest', 2000, 'latest', 2000, 'latest', 2000, 'page', 'show']);
});

test('reconnect reuses its probe and a stale page is not painted as a success', async () => {
    const { refresh, calls } = harness(['saved'], ['old', 'saved']);
    await refresh('old', { latest: { id: 'saved' }, tries: 3, intervalMs: 1500 });
    assert.deepEqual(calls, ['page', 1500, 'latest', 'page', 'show']);
});

test('a later completion supersedes an in-flight probe without racing the pager', async () => {
    const { refresh, calls } = harness(['a', 'a', 'b'], ['b']);
    const first = refresh('old', { expectedId: 'a' });
    const second = refresh('old', { expectedId: 'b' });
    assert.equal(first, second);
    await second;
    assert.deepEqual(calls, ['latest', 'latest', 2000, 'latest', 'page', 'show']);
});

test('a reconnect seeing an earlier shot cannot replace a pending stop target', async () => {
    const { refresh, calls } = harness(['a', 'b'], ['b']);
    const first = refresh('old', { expectedId: 'b' });
    assert.equal(refresh('old', { latest: { id: 'a' } }), first);
    await first;
    assert.deepEqual(calls, ['latest', 2000, 'latest', 'page', 'show']);
});

test('a new live shot during the page read prevents a history repaint', async () => {
    const { refresh, calls, setLive } = harness([], ['a']);
    const done = refresh('old', { latest: { id: 'a' } });
    setLive(true);
    await done;
    assert.deepEqual(calls, ['page']);
});

test('gateway completion can probe before the same snapshot releases the navigation lock', async () => {
    const { refresh, calls, setLive } = harness(['saved'], ['saved']);
    setLive(true);
    const done = refresh('old');
    setLive(false);
    await done;
    assert.deepEqual(calls, ['latest', 'page', 'show']);
});

test('a live shot starting during the probe prevents even a fallback page read', async () => {
    const { refresh, calls, setLive } = harness(['saved'], ['saved']);
    const done = refresh('old', { expectedId: 'saved' });
    setLive(true);
    await done;
    assert.ok(!calls.includes('page'));
});

test('a reconnect seeing a later shot while the first detail loads gets its own refresh', async () => {
    let started;
    let finish;
    const showing = new Promise(resolve => { started = resolve; });
    const detail = new Promise(resolve => { finish = resolve; });
    const { refresh, calls } = harness(['a'], ['a', 'b'], () => {
        started();
        return detail;
    });
    const first = refresh('old', { expectedId: 'a' });
    await showing;
    const second = refresh('a', { latest: { id: 'b' } });
    finish();
    await Promise.all([first, second]);
    assert.deepEqual(calls, ['latest', 'page', 'show', 'page', 'show']);
});

const history = readFileSync(new URL('../src/modules/history.js', import.meta.url), 'utf8');

test('a stalled latest response is aborted even during body parsing, and the timer is cleared', async () => {
    const api = readFileSync(new URL('../src/modules/api.js', import.meta.url), 'utf8');
    const body = api.match(/async function getLatestShotSummary\([\s\S]*?\n\}/)[0];
    let timer;
    const query = new Function('fetch', 'setTimeout', 'clearTimeout', 'API_BASE_URL',
        body + '\nreturn getLatestShotSummary;')(
        async (url, { signal }) => ({
            ok: true,
            json: () => new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => reject(signal.reason));
            })
        }),
        (abort, ms) => { timer = { abort, ms }; return timer; },
        handle => { if (handle === timer) timer = null; },
        ''
    );
    const pending = query(1500);
    await Promise.resolve();
    assert.equal(timer.ms, 1500);
    timer.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(timer, null);
});

test('only the newest position is repainted, with placeholders for empty history', async () => {
    const body = history.match(/async function showNewestShot\(\)[\s\S]*?\n\}/)[0];
    const show = new Function('shots', 'isReviewingHistory', 'displayShot', 'showEmptyHistoryPlaceholders',
        body + '\nreturn showNewestShot();');
    const painted = [];
    for (const [ids, reviewing] of [[['a', 'old'], true], [['a'], false], [[], false]]) {
        await show(ids, () => reviewing, i => painted.push(ids[i]), () => painted.push('empty'));
    }
    assert.deepEqual(painted, ['a', 'empty']);
});
