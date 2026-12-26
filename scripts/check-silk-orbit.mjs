import assert from 'node:assert/strict';
import { enableSnapshotReplay } from './simulator-replay.mjs';

async function checkFit(page) {
    await page.waitForFunction(() => document.getElementById('scaling-container').clientWidth === innerWidth);
    const errors = await page.evaluate(() => {
        const get = selector => document.querySelector(selector);
        const rect = element => element.getBoundingClientRect();
        const parts = ['#silk-orbit-back', '.silk-brand', '#header-right-controls', '.orbit-dial',
            '.orbit-left', '.orbit-right', '#ghc-controls', '#tank-info-container', '#help-overlay-btn']
            .map(get).filter(el => el?.offsetWidth);
        const bad = [];
        for (const [i, el] of parts.entries()) {
            const r = rect(el);
            if (r.x < -1 || r.y < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(el.outerHTML.slice(0, 100));
            for (const other of parts.slice(i + 1)) {
                const s = rect(other);
                if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 2 &&
                    Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 2) bad.push([el.className || el.id, other.className || other.id]);
            }
        }
        for (const el of document.querySelectorAll('#silk-orbit dt,#silk-orbit dd,.orbit-goal,#silk-orbit-back span')) {
            if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) bad.push(el.textContent);
        }
        return bad;
    });
    assert.deepEqual(errors, []);
}

async function checkGroupHead(page) {
    await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (...args) => !/cq[wh]/.test(args.join(' ')) && supports(...args);
    });
    await page.route('**/silk-orbit.css', async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace(/cq[wh]\b/g, 'unknownunit')
            .replace(/\btranslate:/g, 'unsupported-translate:');
        await route.fulfill({ response, body });
    });
    await enableSnapshotReplay(page, '?ghc&theme=dark&style=satin');
    await page.waitForSelector('#plotly-chart canvas');
    await page.waitForFunction(() => window.getIsScaleConnected?.() &&
        document.getElementById('steam-duration-value').textContent.includes('35'));
    const send = (state, substate) => page.evaluate(([state, substate]) => {
        window.emitSample('machine/snapshot', {
            timestamp: new Date().toISOString(), state: { state, substate }, flow: 1.2,
            steamTemperature: 150, groupTemperature: 91, mixTemperature: 93, pressure: 0
        });
    }, [state, substate]);
    const dial = page.locator('#silk-orbit');
    const back = page.locator('#silk-orbit-back');
    await send('steam', 'preparingForShot');
    await dial.waitFor();
    assert.match(await back.innerText(), /Heating/);
    assert.ok(!await page.isVisible('#ghc-controls'));
    assert.ok(!await page.isVisible('#silk-orbit[data-running]'));
    await checkFit(page);
    await send('steam', 'pouring');
    await page.waitForSelector('#silk-orbit[data-running]');
    await page.waitForFunction(() => {
        const panel = document.querySelector('#silk-orbit');
        const dial = panel.querySelector('.orbit-dial');
        const width = Math.min(panel.clientWidth * .55, panel.clientHeight * .91);
        const center = el => {
            const r = el.getBoundingClientRect();
            return r.x + r.width / 2;
        };
        return Math.abs(dial.offsetWidth - width) < 2 && Math.abs(center(panel) - center(dial)) < 1 &&
            Math.abs(center(panel) - center(panel.querySelector('.orbit-main'))) < 1;
    });
    await send('steam', 'pausedSteam');
    assert.match(await back.innerText(), /Pause/);
    assert.ok(!await page.isVisible('#silk-orbit[data-running]'));
    await send('steam', 'pouring');
    await page.waitForSelector('#silk-orbit[data-running]');
    await page.click('#settings-btn');
    await page.waitForSelector('#settings-body');
    assert.ok(!await dial.isVisible());
    assert.equal(await dial.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await send('hotWater', 'pouring');
    await page.click('#cancel-settings-btn');
    await page.waitForSelector('#main-page[data-orbit=hotWater] #silk-orbit');
    await checkFit(page);
    assert.ok(!await page.isVisible('#ghc-controls'));
    await send('hotWater', 'pouringDone');
    assert.ok(!await dial.isVisible());
    await send('steamRinse', 'pouring');
    assert.ok(!await dial.isVisible());
    await send('idle', 'idle');
    await page.waitForSelector('#plotly-chart canvas');
    await page.close();
}

export async function checkOrbit(open) {
    const page = await open(1280, 800, { hasTouch: true }, '?theme=dark&style=satin&milk');
    const panel = page.locator('#silk-orbit');
    const stop = page.locator('#ghc-stop-btn');
    const reading = page.locator('.orbit-main dd');
    const goal = page.locator('.orbit-goal');
    const chart = await page.waitForSelector('#plotly-chart canvas');
    assert.ok(!await panel.isVisible());
    await page.waitForFunction(() => document.getElementById('steam-duration-value').textContent.includes('62'));
    for (const [slot, mode] of [['steam', 'steam'], ['water', 'hotWater'], ['flush', 'flush']]) {
        await page.tap('#ghc-' + slot + '-btn');
        await page.waitForSelector('#main-page[data-orbit="' + mode + '"] #silk-orbit');
        assert.equal(await stop.getAttribute('data-slot'), slot);
        assert.ok(!await page.isVisible('#plotly-chart'));
        await page.waitForFunction(() => document.querySelector('#silk-orbit[data-running]'));
        const value = await reading.textContent();
        await page.waitForFunction(old => document.querySelector('.orbit-main dd').textContent !== old, value);
        await checkFit(page);
        const animation = { steam: 'orbit-wave', water: 'orbit-swell', flush: 'orbit-ripple' }[slot];
        await page.waitForFunction(name => document.getElementById('silk-orbit').getAnimations({ subtree: true })
            .some(a => a.animationName === name && a.playState === 'running' && a.currentTime > 50), animation);
        if (slot === 'steam') {
            assert.match(await goal.innerText(), /62.*°C/);
            await page.tap('#silk-orbit-back');
            await page.waitForSelector('#shot-settings');
            await page.tap('#silk-orbit-open');
            await panel.waitFor();
            await page.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('F'));
            await page.waitForFunction(() => document.querySelector('.orbit-goal').textContent.includes('144'));
            await page.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('C'));
        } else if (slot === 'water') {
            assert.match(await goal.innerText(), /120.*ml/);
            assert.match(await reading.innerText(), /≈/);
            assert.match(await page.innerText('.orbit-left'), /90.*°C/);
            await page.tap('#silk-theme-btn');
            await page.locator('#silk-appearance [data-style="satin"][data-mode="light"]').tap();
            await checkFit(page);
            await page.setViewportSize({ width: 390, height: 844 });
            await checkFit(page);
            await page.setViewportSize({ width: 768, height: 1024 });
            await checkFit(page);
            await page.setViewportSize({ width: 390, height: 844 });
        } else {
            assert.match(await goal.innerText(), /5.*s/);
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.waitForFunction(() => document.getElementById('silk-orbit').getAnimations({ subtree: true }).length === 0,
                null, { timeout: 800 });
            assert.equal(await panel.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
        }
        await stop.tap();
        await panel.waitFor({ state: 'hidden' });
        await stop.waitFor({ state: 'hidden' });
        assert.ok(await chart.evaluate(el => el.isConnected));
        assert.equal(await panel.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    }
    await page.close();
    const standard = await open(1024, 768, { locale: 'de-DE' }, '?theme=light');
    await standard.click('#ghc-steam-btn');
    await standard.waitForSelector('#silk-orbit[data-running]');
    assert.equal(await standard.innerText('.orbit-main dt'), 'Restzeit');
    assert.match(await standard.innerText('.orbit-goal'), /35.*s/);
    await checkFit(standard);
    await standard.click('#ghc-stop-btn');
    await standard.waitForSelector('#silk-orbit', { state: 'hidden' });
    await standard.close();
    await checkGroupHead(await open(1194, 834));
    console.log('PASS Orbit delivery, milk and timed steam, water, rinse, dashboard return, stop, units, reduced motion and GHC on legacy CSS');
}
