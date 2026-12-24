import assert from 'node:assert/strict';

async function checkTelemetry(page) {
    const result = await page.evaluate(async () => {
        const { updateMachineStatus, updateTemperatures, updateMilkTelemetry, updateWeight } = await import('/src/modules/ui.js');
        const status = document.getElementById('machine-status');
        const milk = document.getElementById('data-milk-temp');
        const mix = document.getElementById('data-mix-temp');
        const weight = document.getElementById('data-weight');
        const ready = () => updateMachineStatus({ status: 'Idle', state: 'idle', substate: 'ready' });
        const sample = n => {
            ready();
            updateTemperatures({ mix: 93 + n, group: 90, steam: 154 });
            updateMilkTelemetry(true, 23 + n);
            updateWeight(n, { weightText: { remove: ['text-red-600'] }, dataWeight: { remove: ['text-[var(--mimoja-blue-v2)]'] } });
        };
        sample(0);
        const observer = new MutationObserver(() => {});
        observer.observe(document.getElementById('main-page'), { subtree: true, attributes: true, childList: true, characterData: true });
        sample(0);
        const repeated = observer.takeRecords().map(m => m.target.id + ':' + m.type);
        sample(1);
        const changes = observer.takeRecords().map(m => m.type);
        observer.disconnect();
        const text = [milk, mix, weight].map(el => el.textContent);
        updateMachineStatus({ status: 'Busy', state: 'busy' });
        const busy = status.classList.contains('status-msg-busy') && !status.classList.contains('status-msg-green');
        updateMachineStatus({ status: 'Heating', state: 'idle', isHeating: true });
        const heating = !status.classList.contains('status-msg-busy') && !!status.querySelector('span');
        sample(0);
        window.handleScaleData({ weight: 1.1 });
        window.handleScaleData({ weight: 2.2 });
        const latestWeight = weight.textContent;
        window.handleScaleData({ weight: 0 });
        return { repeated, changes, text, busy, heating, latestWeight, ready: status.classList.contains('status-msg-green') };
    });
    assert.deepEqual(result.repeated, [], 'an unchanged sensor frame must not invalidate dashboard styles');
    assert.deepEqual(result.changes, ['characterData', 'characterData', 'characterData']);
    assert.deepEqual(result.text, ['24.0°c', '94.0°c', '1.0g']);
    assert.equal(result.latestWeight, '2.2g', 'the last scale reading in a burst must not be lost');
    assert.ok(result.busy && result.heating && result.ready, 'status colours follow state changes');
}

async function checkShotTable(page) {
    const result = await page.evaluate(async () => {
        const { clearShotData, updateShotData, setFinalWeight, setPaintSuspended, getCurrentShot } = await import('/src/modules/shotData.js');
        const pressure = document.getElementById('shot-data-ex-pressure');
        const read = key => document.getElementById('shot-data-' + key).textContent;
        const sample = (timestamp, substate, pressure, weight) =>
            updateShotData({ timestamp, state: { substate }, pressure, flow: 4.5, groupTemperature: 93 }, weight);
        clearShotData();
        sample(0, 'preinfusion', 3, 0);
        sample(1000, 'preinfusion', 4, 1);
        sample(2000, 'pouring', 6, 2);
        sample(3000, 'pouring', 9, 4);
        sample(4000, 'pouring', 8, 6);
        const arrows = [...pressure.querySelectorAll('.range-arrow')];
        const first = pressure.textContent;
        sample(5000, 'pouring', 7, 8);
        const second = pressure.textContent;
        const reused = arrows.length === 2 && arrows.every(node => node.parentElement === pressure);
        setPaintSuspended(true);
        sample(6000, 'pouring', 10.1, 10);
        setFinalWeight(11.5);
        const paused = read('total-weight');
        setPaintSuspended(false);
        setFinalWeight(11.6);
        const resumed = [read('total-time'), read('ex-pressure'), read('ex-weight')];
        sample(7000, 'pouring', 9.3, 11);
        setFinalWeight(12.5);
        const final = ['pi-pressure', 'ex-pressure', 'pi-weight', 'ex-weight', 'total-weight', 'total-time', 'total-volume'].map(read);
        const shot = getCurrentShot();
        const flows = shot.flows;
        let flowReads = 0;
        shot.flows = new Proxy(flows, { get(target, key) { flowReads++; return target[key]; } });
        setFinalWeight(13);
        shot.flows = flows;
        const drip = [read('total-weight'), read('ex-weight'), flowReads];
        clearShotData();
        return { first, second, reused, paused, resumed, final, drip };
    });
    assert.deepEqual(result, {
        first: '6.0\u21929.0\u21928.0', second: '6.0\u21929.0\u21927.0', reused: true, paused: '8.0',
        resumed: ['6', '6.0\u219210.1', '10.6'],
        final: ['3.0\u21924.0', '6.0\u219210.1\u21929.3', '1.0', '11.5', '12.5', '7', '32'],
        drip: ['13.0', '12.0', 0]
    });
}

export async function checkShotFinish(page) {
    await page.waitForFunction(() => document.getElementById('shot-data-total-time').textContent === '31' &&
        !document.querySelector('#plotly-chart').getAnimations().length);
    await checkShotTable(page);
    await checkTelemetry(page);
    await page.evaluate(async () => {
        const { getNewestShotId } = await import('/src/modules/history.js');
        window.recordedShotId = getNewestShotId;
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const el = document.getElementById('plotly-chart');
        const chart = echarts.getInstanceByDom(el);
        const setOption = chart.setOption;
        const animate = el.animate;
        window.finish = { layouts: [], reveals: [] };
        chart.setOption = function (option, flags) {
            if (option.grid) window.finish.layouts.push(option.series[0].data.length);
            return setOption.call(this, option, flags);
        };
        el.animate = function (frames, options) {
            window.finish.reveals.push(options.duration);
            return animate.call(this, frames, options);
        };
        await fetch('https://simulator.invalid/api/v1/machine/state/espresso');
    });
    await page.waitForFunction(() => Number(document.querySelector('[data-reading=time] strong').textContent) > 8,
        null, { timeout: 15000 });
    await page.evaluate(() => fetch('https://simulator.invalid/api/v1/machine/state/idle'));
    await page.waitForFunction(() => window.recordedShotId()?.startsWith('recording-'));
    await page.waitForTimeout(300);
    const result = await page.evaluate(async () => {
        const { getShot } = await import('/src/modules/idb.js');
        const saved = await getShot(window.recordedShotId());
        return { ...window.finish, saved: saved?.measurements?.length };
    });
    console.log('Recorded shot: full layout sample counts and reveals (ms)', result);
    assert.deepEqual(result.reveals, [], 'saving the finished shot must not restart its reveal');
    assert.equal(result.layouts.length, 2, 'identical recorded curves need no layout after leaving brew focus');
    assert.equal(result.saved, result.layouts.at(-1), 'the complete record was cached');
    await page.click('#history-prev-btn');
    await page.waitForFunction(() => window.finish.reveals.length === 1);
    await page.click('#history-next-btn');
    await page.waitForFunction(() => window.finish.reveals.length === 2);
    await page.close();
    console.log('PASS saved shot continuity and intentional history reveals');
}

async function checkProfileSelection(page) {
    const scroll = async fraction => page.locator('#profile-list').evaluate(async (list, fraction) => {
        list.style.maxHeight = '340px';
        list.scrollTop = fraction * (list.scrollHeight - list.clientHeight);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const thumb = document.getElementById('profile-list-thumb');
        const track = list.getBoundingClientRect();
        const box = thumb.getBoundingClientRect();
        return {
            laidOutTop: thumb.offsetTop, visible: box.height > 0,
            error: Math.abs(box.top - track.top - fraction * (track.height - box.height))
        };
    }, fraction);
    const middle = await scroll(.5);
    const bottom = await scroll(1);
    assert.ok(middle.visible && bottom.visible && middle.error < 1 && bottom.error < 1);
    assert.equal(bottom.laidOutTop, middle.laidOutTop, 'scrolling must keep the thumb layout position fixed');
    const thumb = await page.locator('#profile-list-thumb').boundingBox();
    const list = await page.locator('#profile-list').boundingBox();
    const x = thumb.x + thumb.width / 2;
    await page.mouse.move(x, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, list.y);
    await page.waitForFunction(() => document.getElementById('profile-list').scrollTop === 0);
    await page.mouse.up();
    await page.locator('#profile-list').evaluate(list => list.style.removeProperty('max-height'));
    const select = () => page.locator('#profile-list').evaluate(list => {
        const selected = '[data-profile-key][aria-selected=true]';
        const rows = [...list.querySelectorAll('[data-profile-key]')];
        const next = rows.find(row => !row.matches(selected));
        const before = list.querySelector(selected);
        const observer = new MutationObserver(() => {});
        observer.observe(list, { subtree: true, attributeFilter: ['class', 'aria-selected'] });
        next.click();
        const changed = new Set(observer.takeRecords().map(m => m.target).filter(el => el.hasAttribute('data-profile-key')));
        observer.disconnect();
        return {
            available: rows.length, changed: changed.size, expected: before ? 2 : 1,
            selected: list.querySelectorAll(selected).length === 1 && next.matches(selected),
            key: next.dataset.profileKey
        };
    });
    const all = await select();
    await page.click('#search_profile');
    await page.fill('#profile-search-input', 'o');
    await page.press('#profile-search-input', 'Enter');
    const filtered = await select();
    await page.waitForTimeout(380);
    const key = await page.locator('#profile-list [aria-selected=true]').evaluateAll(rows => rows[0]?.dataset.profileKey);
    assert.equal(key, filtered.key, 'the pending input debounce must not clear a selection after Enter');
    for (const result of [all, filtered]) {
        assert.ok(result.available >= 3 && result.selected);
        assert.equal(result.changed, result.expected, 'only the old and new profile should be restyled');
    }
    await page.evaluate(() => {
        const input = document.getElementById('profile-search-input');
        input.value = 'no-such-profile';
        input.dispatchEvent(new Event('input'));
        const button = document.getElementById('search_profile');
        button.click();
        button.click();
    });
    await page.waitForTimeout(380);
    assert.equal(await page.locator('#profile-list [data-profile-key]').count(), all.available,
        'closing and reopening search must not apply a stale filter');
    await page.click('#search_profile');
    const rowState = await page.locator('#profile-list').evaluate(async list => {
        const { availableProfiles } = await import('/src/modules/profileManager.js');
        const key = list.querySelector('[data-profile-key][aria-selected=false]').dataset.profileKey;
        const record = availableProfiles[key];
        const visibility = record.visibility;
        const toggle = document.getElementById('view_profile');
        record.visibility = 'hidden';
        toggle.click();
        try {
            const hidden = list.querySelector('[data-profile-key="' + CSS.escape(key) + '"]');
            hidden.style.transition = 'none';
            const text = () => getComputedStyle(hidden).color;
            const initial = text();
            hidden.click();
            const active = text();
            list.querySelector('[data-profile-key][aria-selected=false]').click();
            return { highlighted: active !== initial, restored: text() === initial, layout: getComputedStyle(hidden).contain };
        } finally {
            record.visibility = visibility;
            toggle.click();
        }
    });
    assert.deepEqual(rowState, { highlighted: true, restored: true, layout: 'layout' });
}

export async function checkLibraryRefresh(page) {
    await page.evaluate(() => {
        const simulated = window.fetch;
        window.fetch = async (input, options) => {
            const response = await simulated(input, options);
            const path = new URL(input.url ?? input, location.href).pathname;
            if (path.endsWith('/favorite-profiles') && window.libraryChange === 'favorites') {
                return Response.json({ 0: 'demo-1', 1: null, 2: null, 3: null, 4: null });
            }
            if (!path.endsWith('/profiles')) return response;
            await new Promise(resolve => { window.finishLibraryLoad = resolve; });
            const records = await response.json();
            if (window.libraryChange === 'recipe') {
                records[0].profile.notes = 'Updated notes';
                records[0].metadata.targetDoseWeight = 21;
                records[1].profile.notes = '<b>Blooming</b> & '.repeat(20) + 'End of notes';
            }
            return Response.json(records);
        };
    });
    for (const change of ['none', 'favorites', 'recipe']) {
        await page.evaluate(value => {
            window.finishLibraryLoad = null;
            window.libraryChange = value;
        }, change);
        await page.click('#silk-browse');
        await page.waitForFunction(() => window.finishLibraryLoad && document.querySelector('#profile-list [aria-selected=true]'));
        const selected = page.locator('#profile-list [aria-selected=true]');
        const original = await selected.elementHandle();
        await page.evaluate(() => window.finishLibraryLoad());
        await page.waitForSelector('#silk-favorites:enabled');
        assert.equal(await original.evaluate(row => row.isConnected), change === 'none', change + ' refresh');
        assert.equal(await selected.getAttribute('data-profile-key'), 'demo-0');
        if (change === 'favorites') {
            assert.equal(await selected.locator('.silk-star').getAttribute('aria-pressed'), 'false');
            assert.equal(await page.locator('#profile-list .silk-star[aria-pressed=true]').count(), 1);
        }
        if (change === 'recipe') {
            assert.match(await selected.innerText(), /21g/);
            assert.match(await page.innerText('#silk-recipe-detail'), /21g/);
            assert.match(await page.innerText('#profile_notes'), /Updated notes/);
            const preview = await page.locator('#silk-recipe-detail dd').first().elementHandle();
            const notes = await page.locator('#profile_notes p').elementHandle();
            await page.click('#profile-list [data-profile-key="demo-1"]');
            assert.ok(await preview.evaluate(node => node.isConnected), 'preserve recipe cells across selections');
            assert.ok(await notes.evaluate(node => node.isConnected), 'preserve the notes paragraph');
            assert.match(await page.innerText('#silk-recipe-detail'), /44g/);
            assert.equal(await page.locator('#profile_notes b').count(), 0);
            assert.match(await page.innerText('#profile_notes'), /^<b>Blooming<\/b> &/);
            assert.doesNotMatch(await page.innerText('#profile_notes'), /End of notes/);
            await page.click('#profile_notes [data-notes-toggle]');
            assert.match(await page.innerText('#profile_notes'), /End of notes/);
            await page.click('#profile-list [data-profile-key="demo-0"]');
            assert.equal(await page.locator('#profile_notes [data-notes-toggle]').count(), 0);
            assert.equal(await page.innerText('#profile_notes'), 'Updated notes');
        }
        await page.click('#cancel-profile-btn');
        await page.waitForSelector('#main-page #plotly-chart canvas');
    }
    await page.close();
    console.log('PASS profile refresh keeps unchanged rows and updates favorites, matching-ID edits and the selected preview');
}

async function checkDeckMotion(page) {
    const deck = page.locator('#profile-fav-nav');
    const box = await deck.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const next = deck.locator('#fav-profile-btn-1');
    await next.locator('.silk-card-title > span').evaluate(el => { el.textContent = 'Mild und süßlich'; });
    await page.mouse.move(x, y);
    await page.mouse.down();
    const samples = [];
    for (const progress of [.08, .48, .52, .92, .48, .08]) {
        await page.mouse.move(x - box.width * .235 * progress, y);
        await page.waitForFunction(p => Math.abs(Number(document.querySelector('#fav-profile-btn-1 .silk-face')
            ?.style.opacity) - p) < .01, progress);
        samples.push(await next.evaluate(button => {
            const box = button.getBoundingClientRect();
            const measure = document.createRange();
            measure.selectNodeContents(button.querySelector('.silk-card-title > span'));
            const pressure = button.querySelector('[data-target=pressure]').getBoundingClientRect();
            return {
                lines: measure.getClientRects().length,
                x: (pressure.left - box.left) / box.width,
                temperature: Number(getComputedStyle(button.querySelector('[data-target=temp]')).opacity)
            };
        }));
    }
    await page.mouse.move(x, y);
    await page.mouse.up();
    assert.equal(new Set(samples.map(frame => frame.lines)).size, 1, 'profile name must not rewrap during a swipe');
    assert.ok(Math.abs(samples[1].x - samples[2].x) < .08, 'pressure must not jump at the midpoint');
    assert.ok(samples[1].temperature > 0 && samples[1].temperature < 1);
    assert.deepEqual(samples[1], samples[4], 'reversing the gesture restores the same layout');
    const untouched = await deck.locator('#fav-profile-btn-2 .silk-targets').elementHandle();
    await deck.locator('#fav-profile-btn-0').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('#profile-fav-nav:not([aria-busy]) #fav-profile-btn-1[aria-pressed=true]');
    assert.ok(await untouched.evaluate(el => el.isConnected), 'selection should preserve unchanged card contents');
    const sideMetric = deck.locator('#fav-profile-btn-0 .silk-targets b:nth-child(2)');
    const size = page.viewportSize();
    assert.equal(await sideMetric.evaluate(el => getComputedStyle(el).opacity), '1');
    await page.setViewportSize({ width: size.height, height: size.width });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#fav-profile-btn-0 .silk-targets b:nth-child(2)')).opacity === '0');
    await page.setViewportSize(size);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#fav-profile-btn-0 .silk-targets b:nth-child(2)')).opacity === '1');
}

export async function checkPerformance(page) {
    await page.waitForFunction(() => document.getElementById('shot-data-total-time').textContent === '31' &&
        !document.querySelector('#plotly-chart').getAnimations().length);
    await page.evaluate(async () => {
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const chart = echarts.getInstanceByDom(document.querySelector('#main-page #plotly-chart'));
        const original = chart.setOption;
        window.fullLayouts = [];
        chart.setOption = function (option, flags) {
            if (option.grid) window.fullLayouts.push(option.series[0].data.length);
            return original.call(this, option, flags);
        };
    });
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#silk-stages [aria-current=step]');
    await page.waitForTimeout(700);
    await page.evaluate(async () => {
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const el = document.getElementById('plotly-chart');
        const chart = echarts.getInstanceByDom(el);
        window.liveHeight = el.clientHeight;
        window.chartFits = () => chart.getHeight() === el.clientHeight &&
            Math.abs(chart.convertToPixel({ yAxisIndex: 0 }, 0) - (el.clientHeight - 72)) < 1;
        el.style.maxHeight = (el.clientHeight - 100) + 'px';
    });
    await page.waitForFunction(() => document.getElementById('plotly-chart').clientHeight === window.liveHeight - 100 && window.chartFits());
    await page.locator('#plotly-chart').evaluate(el => el.style.removeProperty('max-height'));
    await page.waitForFunction(() => document.getElementById('plotly-chart').clientHeight === window.liveHeight && window.chartFits());
    assert.equal(await page.evaluate(() => window.fullLayouts.length), 1, 'live resizing must not rebuild the series');
    await page.click('#ghc-stop-btn');
    await page.waitForSelector('#ghc-coffee-btn');
    await page.waitForTimeout(350);
    const layouts = await page.evaluate(async () => {
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const el = document.getElementById('plotly-chart');
        const chart = echarts.getInstanceByDom(el);
        const pressure = chart.getOption().series[0];
        return { draws: window.fullLayouts, fits: chart.getWidth() === el.clientWidth &&
            chart.getHeight() === el.clientHeight, labels: !!pressure.markPoint?.data?.length };
    });
    assert.equal(layouts.draws.length, 2, 'one layout on entry and one on return: ' + layouts.draws);
    assert.ok(layouts.draws[1] > layouts.draws[0] && layouts.fits && layouts.labels);
    await page.reload();
    await page.waitForSelector('#plotly-chart canvas');
    const idle = await page.evaluate(async () => {
        const { updateWeight, updateSleepButton } = await import('/src/modules/ui.js');
        const weight = document.getElementById('data-weight');
        const sleep = document.getElementById('sleep-button');
        updateWeight(0);
        updateSleepButton('idle');
        const observer = new MutationObserver(() => {});
        observer.observe(weight, { childList: true, characterData: true, subtree: true });
        observer.observe(sleep, { attributeFilter: ['data-i18n-key'] });
        updateWeight(.01);
        updateSleepButton('idle');
        const repeats = observer.takeRecords().length;
        observer.disconnect();
        updateWeight('Retry', { dataWeight: { add: ['text-red-600'] } });
        const retry = weight.textContent;
        updateWeight(2.3);
        updateWeight(2.3, { dataWeight: { remove: ['text-red-600'] } });
        return { repeats, retry, value: weight.textContent, warning: weight.classList.contains('text-red-600') };
    });

    assert.deepEqual(idle, { repeats: 0, retry: 'Retry', value: '2.3g', warning: false });
    await page.waitForFunction(() => document.getElementById('shot-data-total-time').textContent === '31' &&
        !document.querySelector('#plotly-chart').getAnimations().length);
    await page.evaluate(async () => {
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const chart = echarts.getInstanceByDom(document.querySelector('#main-page #plotly-chart'));
        const original = chart.setOption;
        window.historyPaints = [];
        window.beforeBrowsing = chart.getDom().querySelector('canvas').toDataURL();
        chart.setOption = function (option, flags) {
            if (option.grid) {
                window.historyPaints.push({ width: this.getDom().clientWidth, samples: option.series?.[0]?.data?.length });
            }
            return original.call(this, option, flags);
        };
    });
    await page.click('#silk-browse');
    await page.waitForSelector('#profile-chart-wrap canvas');
    await page.waitForFunction(() => document.querySelector('#silk-favorites:enabled') &&
        !document.querySelector('#subpage-host > div').getAnimations().length);
    await checkProfileSelection(page);
    await page.click('#cancel-profile-btn');
    await page.waitForSelector('#main-page #plotly-chart canvas');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.historyPaints), [], 'an unchanged chart survives a route switch');
    assert.ok(await page.evaluate(() => window.beforeBrowsing === document.querySelector('#plotly-chart canvas').toDataURL()));
    const newWidth = await page.locator('#main-page #plotly-chart').evaluate(el => {
        el.style.setProperty('width', '80%', 'important');
        return el.clientWidth;
    });
    await page.waitForFunction(width => window.historyPaints.at(-1)?.width === width, newWidth);
    assert.deepEqual(await page.evaluate(() => window.historyPaints.map(p => p.samples)), [156]);

    await checkDeckMotion(page);
    const now = new Date();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    await page.evaluate(async () => {
        const { createDeck, paintFavorite } = await import('/src/modules/silk-deck.js');
        const nav = document.createElement('nav');
        const buttons = ['a', 'b', 'c'].map(() => document.createElement('button'));
        const target = { key: 'flow', label: 'Flow', value: 4, unit: ' ml/s' };
        buttons.forEach((button, i) => paintFavorite(button, String(i), Array(i).fill(target), i === 0));
        nav.append(...buttons);
        const deck = createDeck(nav, buttons, () => refresh('b'));
        const refresh = key => deck.refresh(['a', 'b', 'c'], key);
        refresh('a');
        const observer = new MutationObserver(list => { window.deckTest.changes += list.length; });
        observer.observe(nav, { subtree: true, attributeFilter: ['data-side'] });
        const face = i => buttons[i].querySelector('.silk-face').style.opacity;
        const repaint = () => {
            paintFavorite(buttons[1], 'New title', [target], true);
            refresh('b');
            return Number(face(1));
        };
        window.deckTest = { deck, refresh, buttons, observer, face, repaint, changes: 0 };
        await deck.select(1);
    });
    await page.clock.runFor(100);
    const early = await page.evaluate(() => Number(window.deckTest.face(1)));
    assert.ok(early > 0 && early < .35, 'tap should not cross the midpoint during the first quarter');
    assert.equal(await page.evaluate(() => window.deckTest.repaint()), early, 'repainted titles keep their current swipe position');
    await page.clock.runFor(150);
    await page.evaluate(() => window.deckTest.refresh('b'));
    await page.clock.runFor(200);
    const deck = await page.evaluate(() => {
        const { buttons, changes, observer, face } = window.deckTest;
        observer.disconnect();
        return { changes, centered: face(1), single: buttons[1].querySelector('b').style.transform };
    });
    assert.deepEqual(deck, { changes: 3, centered: '1', single: 'translateX(0%)' });
    await page.evaluate(() => window.deckTest.refresh('c'));
    await page.clock.runFor(100);
    await page.evaluate(() => window.deckTest.refresh('a'));
    await page.clock.runFor(450);
    const redirected = await page.evaluate(() => {
        const { deck, face } = window.deckTest;
        deck.dispose();
        return face(0);
    });
    assert.equal(redirected, '1');
    await page.close();
    console.log('PASS idle DOM, unchanged history canvas, real resize, continuous profile swipe, reversal and tap');
}
