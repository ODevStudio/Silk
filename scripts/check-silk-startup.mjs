import assert from 'node:assert/strict';

async function checkTranslationLoads(page) {
    const loads = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.includes('/locales/') || path.endsWith('.csv')) loads.push(path.split('/').pop());
    });
    const switchTo = language => page.evaluate(async code => {
        const { getTranslation, setLanguage } = await import('/src/modules/i18n.js');
        return [await setLanguage(code), getTranslation('Pressure')];
    }, language);
    assert.deepEqual(await switchTo('de'), ['de', 'Druck']);
    assert.deepEqual(loads.splice(0).sort(), ['de.json', 'keys.json']);
    await switchTo('en');
    await switchTo('de');
    assert.deepEqual(loads, [], 'an already cached language makes no translation requests');
    await page.route('**/src/ui/locales/fr.json', route => route.fulfill({ json: { revision: 'old' } }));
    assert.deepEqual(await switchTo('fr'), ['fr', 'Pression']);
    assert.equal(loads[0], 'fr.json');
    assert.ok(loads.length === 2 && loads[1].endsWith('.csv'));
}

export async function checkStartup(page) {
    await page.addInitScript(() => {
        window.deckHeightReads = 0;
        const height = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight').get;
        Object.defineProperty(HTMLButtonElement.prototype, 'clientHeight', {
            get() {
                if (this.parentElement?.id === 'profile-fav-nav') window.deckHeightReads++;
                return height.call(this);
            }
        });
        window.labelPasses = 0;
        document.addEventListener('DOMContentLoaded', () => {
            const label = document.querySelector('#grind-label [data-i18n-key]');
            new MutationObserver(list => { window.labelPasses += list.length; }).observe(label, { childList: true });
        }, { once: true });
    });
    await page.route('**/src/modules/chart.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: `
            export * from './chart.js?original';
            import { plotHistoricalShot as draw } from './chart.js?original';
            window.historicalPlots = [];
            export function plotHistoricalShot(measurements, workflow) {
                window.historicalPlots.push(workflow?.profile?.title);
                return draw(measurements, workflow);
            }
        `
    }));
    await page.click('#history-prev-btn');
    await page.waitForFunction(() => document.getElementById('shot-data-total-time').textContent === '36');
    await page.evaluate(async () => {
        const { getShot, addShot } = await import('/src/modules/idb.js');
        const adaptive = await getShot('example-0');
        await addShot({ ...adaptive, timestamp: new Date(Date.now() - 7200000).toISOString() });
    });

    await page.route('**/src/modules/echarts-renderer.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: `
            export * from './echarts-renderer.js?original';
            import { renderChart as draw } from './echarts-renderer.js?original';
            window.dashboardSamples = [];
            export function renderChart(echarts, element, traces, ...args) {
                if (element.closest('#main-page')) {
                    window.dashboardSamples.push({ width: element.clientWidth, samples: traces[0].x.length });
                }
                return draw(echarts, element, traces, ...args);
            }
        `
    }));
    async function checkDraws(expected = 1) {
        await page.waitForSelector('#ghc-controls');
        await page.waitForTimeout(300);
        const draws = await page.evaluate(() => window.dashboardSamples);
        assert.equal(draws.length, expected, JSON.stringify(draws));
        assert.ok(draws.every(draw => draw.samples === 156));
        assert.equal(new Set(draws.map(draw => draw.width)).size, draws.length, JSON.stringify(draws));
        assert.equal(draws.at(-1).width, await page.locator('#plotly-chart').evaluate(el => el.clientWidth));
    }
    for (const theme of ['dark', 'light']) {
        await page.goto(new URL('/?theme=' + theme, page.url()).href);
        await page.waitForSelector('#plotly-chart canvas');
        await page.evaluate(() => window.app.historyReady());
        await checkDraws();
        assert.deepEqual(await page.evaluate(() => [window.deckHeightReads, window.labelPasses <= 1]), [0, true]);
        assert.deepEqual(await page.evaluate(() => window.historicalPlots), ['Adaptive'], theme);
        assert.equal(await page.innerText('#history-profile-name'), 'Adaptive');
        assert.equal(await page.innerText('#shot-data-total-time'), '31');
        await page.click('#history-prev-btn');
        await page.waitForFunction(() => document.getElementById('shot-data-total-time').textContent === '36');
        assert.equal(await page.innerText('#history-profile-name'), 'Blooming');
        assert.equal(await page.innerText('#profile-name'), 'Adaptive');
        assert.deepEqual(await page.evaluate(() => window.historicalPlots), ['Adaptive', 'Blooming']);
    }
    await page.route('**/scripts/simulator.js', async route => {
        const response = await route.fetch();
        const source = await response.text();
        await route.fulfill({ response, body: source + `
            {
                const simulated = window.fetch;
                const waitingFor = new URLSearchParams(location.search).get('delay');
                const delay = new Promise(resolve => { window.releaseBoot = resolve; });
                let infoRequests = 0;
                window.WebSocket = class extends window.WebSocket {
                    constructor(...args) {
                        super(...args);
                        if (this.path === 'machine/snapshot') window.bootInfoRequests ??= infoRequests;
                    }
                };
                window.fetch = async (input, options) => {
                    const path = new URL(input.url ?? input, location.href).pathname;
                    if (path.endsWith('/machine/info')) {
                        infoRequests++;
                        if (waitingFor === 'retry' && infoRequests === 1) return new Response(null, { status: 503 });
                        if (waitingFor === 'retry') await delay;
                    }
                    if (waitingFor && path.endsWith('/' + waitingFor)) await delay;
                    return simulated(input, options);
                };
            }
        ` });
    });
    for (const delay of ['workflow', 'machine/info', 'retry']) {
        await page.goto(new URL('/?theme=dark&delay=' + delay, page.url()).href);
        await page.waitForSelector('#plotly-chart canvas');
        await page.evaluate(() => window.app.historyReady());
        assert.equal(await page.isVisible('#ghc-controls'), false, 'no actions before initial data');
        await page.evaluate(() => {
            const controls = document.getElementById('ghc-controls');
            const observer = new MutationObserver(() => {
                if (controls.style.display !== 'flex') return;
                observer.disconnect();
                window.controlsAtEnable = getComputedStyle(controls).visibility;
            });
            observer.observe(controls, { attributeFilter: ['style'] });
            window.releaseBoot();
        });
        await checkDraws(delay === 'workflow' ? 1 : 2);
        assert.equal(await page.evaluate(() => window.controlsAtEnable), 'visible',
            'controls should not wait on steam preset storage after the original enable point');
        assert.equal(await page.evaluate(() => window.bootInfoRequests), delay === 'retry' ? 2 : 1);
    }
    await page.goto(new URL('/?theme=dark&page=profile_selector', page.url()).href);
    await page.waitForSelector('#profile-chart-wrap canvas');
    await page.evaluate(() => {
        const simulated = window.fetch;
        const pending = new Promise(resolve => { window.releaseHistory = resolve; });
        window.fetch = async (url, options) => {
            if (String(url).includes('/shots')) await pending;
            return simulated(url, options);
        };
    });
    await page.click('#cancel-profile-btn');
    await page.waitForSelector('#main-page');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.dashboardSamples), []);
    await page.evaluate(() => window.releaseHistory());
    await page.waitForSelector('#main-page #plotly-chart canvas');
    await checkDraws();
    assert.deepEqual(await page.evaluate(() => window.historicalPlots), ['Adaptive']);
    await checkTranslationLoads(page);
    await page.close();
    console.log('PASS delayed history on direct profile URL: one populated draw per layout width');
    console.log('PASS stale demo history never flashes before the newest shot; browsing still works');
}
