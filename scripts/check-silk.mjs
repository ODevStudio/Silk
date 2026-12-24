import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkStartup } from './check-silk-startup.mjs';
import { checkLibraryRefresh, checkPerformance, checkShotFinish } from './check-silk-performance.mjs';
import { checkAppearance } from './check-silk-appearance.mjs';
import { checkDashboard } from './check-silk-dashboard.mjs';
import { checkInstruments } from './check-silk-instruments.mjs';
import { checkShotScale } from './check-silk-shot-scale.mjs';
import { checkOrbit } from './check-silk-orbit.mjs';
import { checkMotion } from './check-silk-motion.mjs';
import { checkTemperatures } from './check-silk-temperatures.mjs';
import { checkSleepWake } from './check-silk-sleep.mjs';

const server = spawn(process.execPath, [fileURLToPath(new URL('./preview.mjs', import.meta.url)), '0'],
    { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
const faults = [];
const writes = [];
let browser;
try {
    const [line] = await once(server.stdout, 'data');
    const origin = line.toString().trim().split(' ').pop();
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    browser = await chromium.launch({ channel: process.argv.includes('--edge') ? 'msedge' : undefined });
    async function open(width, height, options = {}, query = '') {
        const page = await browser.newPage({ viewport: { width, height }, locale: 'en-US', ...options });
        page.on('pageerror', e => faults.push(e.message));
        page.on('request', req => {
            if (new URL(req.url()).origin !== origin) faults.push(req.url());
        });
        page.setDefaultTimeout(5000);
        await page.addInitScript(() => localStorage.setItem('silk.adjustments', 'detailed'));
        await page.goto(origin + '/' + query);
        await page.waitForSelector('html[data-simulator] #plotly-chart canvas');
        await page.waitForSelector('#profile-fav-nav button[data-side=front][aria-pressed=true] .silk-targets');
        assert.equal(await page.locator('#profile-fav-nav svg').count(), 0);
        await page.waitForSelector('#shot-settings #grind-value[role=button]');
        await page.exposeFunction('recordWrite', fields => writes.push(fields));
        await page.evaluate(() => {
            const simulated = window.fetch;
            window.fetch = (input, options) => {
                if (options?.method === 'PUT' && String(input).endsWith('/workflow')) {
                    window.recordWrite(Object.keys(JSON.parse(options.body)));
                }
                return simulated(input, options);
            };
        });
        return page;
    }
    await checkSleepWake(open);
    async function checkAdjustmentGrid(page) {
        assert.equal(await page.innerText('#profile-name'), 'Adaptive');
        const fields = [
            ['steam', 'steam-duration', 'Steam Duration', '35s'],
            ['steam-flow', 'steam-flow', 'Steam Flow', '1.2'],
            ['hotwater', 'hot-water-vol', 'Hot Water Volume', '120ml'],
            ['hot-water-temp', 'hot-water-temp', 'Hot Water Temp', '90°c'],
        ];
        for (const [index, [section, field, title, initial]] of fields.entries()) {
            const tile = page.locator('#' + section + '-section');
            const value = tile.locator('#' + field + '-value');
            assert.ok(await value.isVisible(), field);
            assert.equal(await value.innerText(), initial);
            const aligned = await tile.evaluate((el, column) => {
                const reference = document.getElementById(column + '-section');
                const box = el.getBoundingClientRect();
                const top = reference.getBoundingClientRect();
                const label = el.querySelector('[id$="-label"]');
                const value = el.querySelector('[id$="-value"]');
                return Math.abs(top.x - box.x) < 1 && Math.abs(top.width - box.width) < 1 &&
                    getComputedStyle(label.querySelector('span:not([hidden])')).fontSize ===
                        getComputedStyle(reference.querySelector('[id$="-label"]')).fontSize &&
                    label.getBoundingClientRect().bottom <= value.getBoundingClientRect().top &&
                    label.scrollWidth <= label.clientWidth + 1 && value.scrollWidth <= value.clientWidth + 1 &&
                    getComputedStyle(value).fontSize === getComputedStyle(reference.querySelector('[id$="-value"]')).fontSize;
            }, index % 2 ? 'dose' : 'grind');
            assert.ok(aligned, section);
            await page.click('#' + section + '-label');
            const expected = await page.evaluate(async key =>
                (await import('/src/modules/i18n.js')).getTranslation(key), title);
            assert.equal(await page.innerText('.silk-picker[open] h2'), expected);
            assert.equal(Number(await page.locator('.silk-picker input').inputValue()), parseFloat(initial));
            await page.click('.silk-cancel');
        }
        await page.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('F'));
        assert.equal(await page.textContent('#fav-profile-btn-0 [data-target=temp]'), '199°F');
        assert.equal(await page.innerText('#hot-water-temp-value'), '194°F');
        assert.equal(await page.innerText('#hot-water-vol-value'), '120ml');
        await page.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('C'));
        assert.deepEqual(await page.locator('#fav-profile-btn-0 [data-target]').allTextContents(), ['8.6 bar', '4 ml/s', '93°C']);
        console.log('PASS independent steam time, steam flow, hot water volume and temperature cells');
    }
    await checkTemperatures(await open(1280, 800));
    await checkMotion(open);
    await checkShotScale(await open(1280, 800));
    await checkOrbit(open);
    await checkShotFinish(await open(1280, 800, {}, '?theme=dark&style=satin&milk&ghc&saveShot'));
    await checkInstruments(open);
    await checkDashboard(open);
    await checkAppearance(open);
    await checkLibraryRefresh(await open(1280, 800, {}, '?theme=dark'));
    await checkPerformance(await open(1280, 800, {}, '?theme=dark'));
    await checkStartup(await open(1280, 800, {}, '?theme=dark'));
    if (process.argv.includes('--languages')) {
        const { checkLanguages } = await import('./check-silk-languages.mjs');
        await checkLanguages(open);
    }
    async function checkHeader(page, expectedSlots = 4) {
        await page.waitForSelector('.silk-brand time[datetime]');
        assert.match(await page.innerText('#data-clock'), /^\d{2}:\d{2}$/);
        assert.equal(await page.textContent('#data-clock'), await page.getAttribute('#data-clock', 'datetime'));
        assert.equal(await page.locator('#telemetry-row #data-clock').count(), 0);
        const aligned = await page.evaluate(slots => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const header = rect('#main-page > header');
            const brand = rect('.silk-brand');
            const title = rect('.silk-brand > span');
            const clock = rect('#data-clock');
            const actions = rect('#header-right-controls');
            const mid = box => box.y + box.height / 2;
            const landscape = matchMedia('(orientation: landscape)').matches;
            const deck = rect('#profile-fav-nav');
            const band = deck.width ? deck : rect('#silk-readings');
            const browse = rect('#silk-browse');
            const center = box => box.x + box.width / 2;
            const buttons = [...document.querySelectorAll('#header-right-controls button, .help-btn--webview')]
                .filter(button => button.offsetWidth && getComputedStyle(button).visibility === 'visible');
            const shift = center(header) - center(band);
            const fits = landscape
                ? band.left > brand.right + 10 && band.right < actions.left - 10 &&
                  (slots === 3 ? Math.abs(shift) < 1 : shift > 0) &&
                  (!browse.width || Math.abs(center(browse) - center(band)) < 1) &&
                  buttons.length === slots && buttons.every(button => {
                      const box = button.getBoundingClientRect();
                      return box.width >= 52 && box.height >= 52 && Math.abs(mid(box) - mid(actions)) < 1;
                  })
                : Math.abs(brand.width - actions.width) < 1;
            return clock.width > 40 && clock.left > title.right && clock.right <= brand.right + 1 &&
                Math.abs(mid(clock) - mid(title)) < 1 && Math.abs(mid(clock) - mid(actions)) < 1 &&
                Math.abs(brand.left - header.left - (header.right - actions.right)) < 1 && fits;
        }, expectedSlots);
        assert.ok(aligned, 'header aligns the profile or live band with ' + expectedSlots + ' touch targets');
    }
    const tabletHeader = await open(1280, 800, { userAgent: 'Decent', hasTouch: true }, '?ghc');
    await tabletHeader.waitForSelector('#help-overlay-btn.help-btn--webview');
    await checkHeader(tabletHeader);
    await tabletHeader.evaluate(() => window.hideHelpButton());
    await checkHeader(tabletHeader, 3);
    await tabletHeader.reload();
    await tabletHeader.waitForSelector('#help-overlay-btn', { state: 'attached' });
    await checkHeader(tabletHeader, 3);
    await tabletHeader.tap('#settings-btn');
    await tabletHeader.tap('#usermanual-btn');
    await tabletHeader.tap('label:has(#help-icon-toggle)');
    await tabletHeader.tap('#cancel-settings-btn');
    await tabletHeader.waitForSelector('#help-overlay-btn.help-btn--webview');
    await checkHeader(tabletHeader);
    await tabletHeader.close();
    console.log('PASS centered tablet carousel with Help hidden and four controls after restoring Help');
    const p = await open(1280, 800);
    await checkHeader(p);
    await p.waitForFunction(() => document.getElementById('data-weight').textContent === '0.0g');
    const palette = await p.evaluate(() => {
        const ink = getComputedStyle(document.getElementById('data-mix-temp')).color;
        const values = document.querySelectorAll('#data-weight, #silk-total dd');
        const icons = document.querySelectorAll('#ghc-controls button:not([hidden]) i');
        return { ink, readings: Array.from(values, value => getComputedStyle(value).color),
            symbols: Array.from(icons, icon => getComputedStyle(icon, '::before').backgroundColor) };
    });
    assert.deepEqual(palette.readings, Array(5).fill(palette.ink));
    assert.deepEqual(palette.symbols, Array(4).fill(palette.ink));
    assert.equal(await p.locator('#ghc-controls button:visible').count(), 4);
    assert.ok(!await p.isVisible('#ghc-stop-btn'));
    await p.click('#ghc-water-btn');
    await p.waitForSelector('#ghc-stop-btn');
    assert.ok(!await p.isVisible('#silk-readings'));
    await p.click('#ghc-stop-btn');
    await p.waitForSelector('#ghc-stop-btn', { state: 'hidden' });
    assert.equal(await p.locator('#profile-select-btn, #shot-settings button[data-i18n-key="Quick Adjustments"]').count(), 0);
    await p.click('#profile-name');
    await p.click('#shot-settings h2');
    await p.click('#profile-name', { button: 'right' });
    await p.getByRole('menuitem', { name: /profile defaults/i }).waitFor();
    await p.keyboard.press('Escape');
    await p.waitForSelector('.context-menu', { state: 'hidden' });
    await checkAdjustmentGrid(p);
    const value = p.locator('.silk-picker[open] input');
    const save = p.locator('.silk-save');
    await p.click('#dose-in-value');
    await value.waitFor();
    assert.equal(await value.inputValue(), '18.0');
    await p.keyboard.press('ArrowRight');
    assert.equal(await value.inputValue(), '18.1');
    await value.fill('30.1');
    assert.ok(await save.isDisabled());
    await p.click('.silk-cancel');
    await value.waitFor({ state: 'detached' });
    assert.equal(await p.innerText('#dose-in-value'), '18g');
    assert.equal(writes.length, 0, 'cancel must not change workflow');
    await p.click('#dose-in-value');
    const track = p.locator('.silk-track');
    await track.waitFor();
    await track.hover();
    const rect = await track.boundingBox();
    await p.mouse.down();
    await p.mouse.move(rect.x + rect.width * .25, rect.y + 38, { steps: 8 });
    await p.mouse.up();
    assert.equal(await value.inputValue(), '19.0');
    assert.equal(writes.length, 0, 'drag must not change workflow');
    await save.click();
    await p.waitForFunction(() => document.getElementById('dose-in-value').textContent === '19g');
    await p.waitForTimeout(600);
    assert.equal(writes.filter(keys => keys.includes('context')).length, 1, 'one dose commit');
    for (const id of ['drink-out', 'temp', 'grind', 'flush', 'steam-duration', 'steam-flow', 'hot-water-vol', 'hot-water-temp']) {
        await p.click('#' + id + '-value');
        await value.waitFor();
        assert.equal(await value.getAttribute('aria-invalid'), 'false', id);
        await p.keyboard.press('Escape');
        await value.waitFor({ state: 'detached' });
    }
    assert.equal(await p.locator('#shot-settings [id$="-plus"], #shot-settings [id$="-minus"]').count(), 0);
    for (const [label, title] of [['grind', 'Grind size'], ['dose', 'Dose'], ['drink', 'Target yield'],
        ['brew', 'Brew temp'], ['flush', 'Flush'], ['steam', 'Steam duration'], ['hotwater', 'Hot water volume']]) {
        await p.click('#' + label + '-label');
        assert.equal(await p.innerText('.silk-picker[open] h2'), title);
        assert.equal(await p.isVisible('#settings-body'), false);
        await p.click('.silk-cancel');
    }
    await p.click('#flush-value');
    await p.click('.silk-picker #flush-preset-1');
    assert.equal(await value.inputValue(), '10');
    await p.click('.silk-cancel');
    assert.equal(await p.innerText('#flush-value'), '5s');
    await p.click('#drink-label');
    await p.click('.silk-picker #drink-out-preset-2');
    assert.equal(await value.inputValue(), '40.0');
    assert.equal(await p.innerText('#dose-in-value'), '19g');
    await save.click();
    await p.waitForFunction(() => document.getElementById('dose-in-value').textContent === '20g');
    assert.equal(await p.innerText('#drink-out-value'), '40g');
    await p.click('#flush-label');
    await p.hover('.silk-picker #flush-preset-1');
    await p.mouse.down();
    await p.waitForSelector('.context-menu [role=menuitem]');
    await p.mouse.up();
    await p.keyboard.press('Escape');
    assert.equal(await p.innerText('#flush-value'), '5s');
    await p.click('#grind-label');
    await value.fill('15.5');
    await save.click();
    assert.equal(await p.innerText('#grind-value'), '15.5');
    console.log('PASS unified labels, grinder, preset draft and cancellation');
    await p.evaluate(async () => {
        (await import('/src/modules/plugin-tile-modes.js')).initTileModes();
        const surface = { id: 'alternate', label: 'Test', min: 0, max: 100, step: 1, decimals: 0, value: 20, presets: [5, 10, 20, 40], unit: '%' };
        document.dispatchEvent(new CustomEvent('streamline:tilemodechange', {
            detail: { tile: 'steam', plugin: { id: 'preview' }, surface }
        }));
    });
    const pluginRow = p.locator('[data-plugin-surface="mode-presets:steam"] button');
    await pluginRow.first().waitFor();
    assert.equal(await p.isVisible('#steam-flow-section'), false);
    assert.equal(await pluginRow.evaluateAll(buttons => new Set(buttons.map(b => b.offsetTop)).size), 1);
    await p.click('#steam-label');
    await p.waitForSelector('#numpad-modal-overlay[open]');
    assert.equal(await p.locator('.silk-picker[open]').count(), 0);
    await p.locator('.silk-picker').waitFor({ state: 'detached' });
    await p.click('#numpad-cancel');
    await p.evaluate(() => document.dispatchEvent(new CustomEvent('streamline:tilemodechange', { detail: { tile: 'steam' } })));
    assert.ok(await p.isVisible('#steam-flow-value'));
    assert.ok(await p.isVisible('#steam-duration-value'));
    console.log('PASS alternate plugin tile controls, presets, cancellation and return');
    const bengle = await open(1194, 834, {}, '?milk');
    await bengle.waitForSelector('#steam-mode-milk:visible');
    await bengle.waitForSelector('#data-milk-temp');
    const probe = await bengle.locator('#data-milk-temp').boundingBox();
    const profiles = await bengle.locator('#silk-browse').boundingBox();
    assert.ok(probe.x + probe.width < profiles.x, 'milk temperature joins water and steam on the left');
    assert.equal(await bengle.innerText('#steam-duration-value'), '62°c');
    assert.equal(await bengle.isVisible('#steam-mode-time'), false);
    const beforeProbe = writes.length;
    await bengle.click('#steam-flow-label');
    await bengle.waitForSelector('.silk-picker #steam-flow-preset-1');
    await bengle.click('.silk-cancel');
    await bengle.click('#steam-label');
    await bengle.waitForSelector('.silk-picker #steam-milk-preset-1');
    assert.equal(await bengle.locator('.silk-picker input').inputValue(), '62');
    await bengle.click('.silk-cancel');
    assert.equal(writes.length, beforeProbe);
    await bengle.click('#plotly-chart');
    await bengle.waitForSelector('#expanded-chart canvas');
    assert.equal(await bengle.locator('.zoom-dialin-label').nth(4).textContent(), 'Milk temp');
    assert.equal(await bengle.locator('.zoom-dialin-value').nth(4).textContent(), '62°c');
    await bengle.close();
    console.log('PASS independent simulated milk target and steam flow, no changes on cancel');
    await p.click('#fav-profile-btn-1');
    await p.waitForSelector('#fav-profile-btn-1[aria-pressed=true]');
    const deck = p.locator('#profile-fav-nav');
    const box = await deck.boundingBox();
    const midX = box.x + box.width / 2;
    const midY = box.y + box.height / 2;
    const profileWrites = () => writes.filter(keys => keys.includes('profile')).length;
    await p.waitForTimeout(500);
    const beforeSwipe = profileWrites();
    await p.mouse.move(midX, midY);
    await p.mouse.down();
    await p.mouse.move(midX - box.width * .15, midY, { steps: 12 });
    await p.waitForTimeout(120);
    assert.equal(profileWrites(), beforeSwipe);
    await p.mouse.up();
    await p.waitForSelector('#fav-profile-btn-2[aria-pressed=true]');
    await p.waitForTimeout(500);
    assert.equal(profileWrites(), beforeSwipe + 1);
    const front = await p.locator('#fav-profile-btn-2').boundingBox();
    assert.ok(Math.abs(midX - front.x - front.width / 2) < 2);
    await p.locator('#fav-profile-btn-2').press('ArrowLeft');
    await p.waitForSelector('#fav-profile-btn-1[aria-pressed=true]');
    console.log('PASS profile deck tap, drag without writes, single switch, centering and keyboard');
    await p.waitForSelector('#shot-data-total-weight');
    assert.ok(!await p.isVisible('#shot-data-pi-pressure'));
    await p.click('[data-phase="pi"]');
    assert.equal(await p.innerText('#shot-data-pi-time'), '8');
    await p.click('[data-phase="ex"]');
    assert.equal(await p.innerText('#shot-data-ex-time'), '23');
    assert.ok(await p.isVisible('#shot-data-ex-pressure'));
    assert.ok(!await p.isVisible('#shot-data-total-weight'));
    await p.click('[data-phase="total"]');
    assert.equal(await p.innerText('#shot-data-total-time'), '31');
    console.log('PASS summary, preinfusion and extraction readings');
    await p.click('#history-prev-btn');
    await p.waitForFunction(() => document.querySelector('#history-profile-name').textContent === 'Blooming');
    await p.click('#plotly-chart');
    await p.waitForSelector('#expanded-chart canvas');
    assert.ok(!await p.isVisible('#shot-settings'));
    await p.click('#expanded-chart');
    await p.waitForFunction(() => !document.querySelector('#main-row > div').getAnimations().length);
    const idleGraph = await p.locator('#main-page #plotly-chart').boundingBox();
    await p.click('#ghc-coffee-btn');
    await p.waitForSelector('#silk-readings:not([hidden])');
    await p.waitForFunction(() => parseFloat(document.querySelector('[data-reading=time] strong').textContent) > .4);
    const liveGraph = await p.locator('#main-page #plotly-chart').boundingBox();
    assert.ok(liveGraph.width > idleGraph.width && liveGraph.height > idleGraph.height);
    assert.ok(await p.isVisible('#ghc-stop-btn'));
    assert.ok(await p.isVisible('#silk-stages [aria-current=step]'));
    await checkHeader(p);
    assert.ok(await p.evaluate(() => {
        const readings = document.querySelectorAll('#silk-readings strong, .silk-stage-details dd');
        return new Set([...readings].map(el => getComputedStyle(el).color)).size === 1;
    }), 'live stage and shot readings share one text colour');
    const phaseDetails = await p.waitForSelector('#silk-stages dl');
    assert.equal(await phaseDetails.$$eval('dd', values => values.length), 4);
    await p.waitForFunction(() => parseFloat(document.querySelector('#silk-stages [aria-current=step] span').textContent) >= 1);
    assert.ok(await phaseDetails.evaluate(el => el.isConnected), 'new samples must not restart the phase transition');
    assert.match(await p.textContent('#silk-stages [data-phase-value=puck]'), /°c$/);
    await p.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('F'));
    await p.waitForFunction(() => document.querySelector('#silk-stages [data-phase-value=puck]').textContent.endsWith('°F'));
    await p.evaluate(async () => (await import('/src/modules/units.js')).setTempUnit('C'));
    assert.ok((await p.textContent('#machine-status')).includes(await p.textContent('#silk-stages [aria-current=step] strong')));
    assert.ok(await p.isVisible('#skip-step-indicator'));
    assert.ok(!await p.isVisible('#machine-status .shot-status-time'));
    const liveScale = await p.waitForFunction(() => {
        window.handleScaleData({ weight: 1.7, weightFlow: .2 });
        window.handleScaleData({ weight: 1.7, weightFlow: .9 });
        if (document.getElementById('data-weight').textContent !== '1.7g') return false;
        return ['weight', 'weightFlow'].map(key => document.querySelector('[data-reading=' + key + '] strong').textContent);
    });
    assert.deepEqual(await liveScale.jsonValue(), ['1.7', '0.9']);
    await p.click('#plotly-chart');
    await p.waitForSelector('#expanded-chart canvas');
    assert.ok(await p.isVisible('#ghc-stop-btn'));
    await p.click('#expanded-chart');
    for (const phase of ['pi', 'total']) {
        await p.click('[data-phase="' + phase + '"]');
        const size = await p.locator('#shot-data-' + phase + '-time').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        assert.ok(size >= 24, 'live readings stay legible after resetting a shot');
    }
    const beforeHold = profileWrites();
    await p.click('#silk-focus-btn');
    await p.waitForSelector('#profile-fav-nav');
    assert.ok(await p.isVisible('#machine-status .shot-status-time'));
    await p.click('#fav-profile-btn-2');
    await p.waitForSelector('#profile-fav-nav:not([aria-busy]) #fav-profile-btn-1[data-side=front]');
    assert.equal(profileWrites(), beforeHold, 'do not change the loaded profile during a shot');
    await p.click('#silk-focus-btn');
    await p.waitForSelector('#silk-stages');
    await p.click('#ghc-stop-btn');
    await p.waitForSelector('#shot-settings');
    assert.ok(!await p.isVisible('#ghc-stop-btn'));
    assert.ok(!await p.isVisible('#silk-stages'));
    await p.waitForFunction(() => !document.querySelector('#main-row > div').getAnimations().length);
    assert.equal((await p.locator('#main-page #plotly-chart').boundingBox()).width, idleGraph.width);
    console.log('PASS digital clock alignment, neutral readings, conditional Stop, brew focus, manual zoom and restoration');
    await p.waitForSelector('#fav-profile-btn-2[data-side=front][aria-pressed=true]');
    assert.equal(await deck.locator('[aria-pressed=true]').count(), 1, 'only the newly loaded profile is highlighted after a deferred switch');
    await p.click('#silk-browse');
    await p.waitForSelector('#profile-list [data-profile-key]');
    await p.waitForSelector('#profile-chart-wrap canvas');
    const libraryReady = () => p.waitForFunction(() =>
        document.querySelector('#silk-favorites:enabled') &&
        !document.querySelector('#subpage-host > div').getAnimations().length);
    await libraryReady();
    const activeRow = p.locator('#profile-list [aria-current=true]');
    const targets = locator => locator.locator('.silk-targets [data-target]').allTextContents();
    assert.equal(await activeRow.getAttribute('data-profile-key'), 'demo-2');
    const currentTargets = await targets(p.locator('#profile-fav-nav [aria-pressed=true]'));
    assert.deepEqual(await targets(activeRow), currentTargets);
    assert.match(await activeRow.getAttribute('aria-description'), /6 bar/);
    assert.equal(await p.locator('#profile-list .silk-recipe').count(), 0);
    assert.equal(await p.locator('#edit-profile-name-btn, #profile-list .profile-hide-btn').count(), 0);
    assert.ok(await p.isVisible('#edit_profile'));
    assert.ok(await p.isVisible('#delete_profile'));
    const records = p.locator('#profile-list [data-profile-key]');
    await p.click('#silk-favorites');
    assert.equal(await records.count(), 5);
    await p.click('#silk-favorites');
    assert.equal(await records.count(), 6);
    const london = p.locator('#profile-list [data-profile-title="London"]');
    const beforePreview = profileWrites();
    await london.click();
    assert.equal(await london.getAttribute('aria-selected'), 'true');
    assert.equal(await activeRow.getAttribute('data-profile-key'), 'demo-2', 'preview does not move the loaded marker');
    await london.locator('.silk-star').click();
    assert.equal(await p.locator('.silk-slots [data-slot]').count(), 5);
    assert.deepEqual(await targets(p.locator('.silk-slots [data-slot="2"]')), currentTargets);
    assert.equal(await p.locator('.silk-slots .silk-recipe').count(), 0);
    await p.keyboard.press('Escape');
    await p.click('#search_profile');
    await p.fill('#profile-search-input', 'lond');
    await p.waitForFunction(() => document.querySelectorAll('#profile-list [data-profile-key]').length === 1);
    assert.deepEqual(await targets(london), ['8 bar', '4 ml/s', '93°C']);
    assert.equal(await activeRow.count(), 0);
    await london.press('Enter');
    assert.match(await p.innerText('#silk-recipe-detail'), /36g/);
    assert.equal(profileWrites(), beforePreview, 'browse, preview and cancel must not send a profile');
    await p.click('#search_profile');
    await p.click('#profile-list [data-profile-key][data-profile-title="London"]');
    await p.click('#confirm-profile-btn');
    await p.waitForSelector('#silk-current[aria-current=true]');
    assert.equal(await p.locator('#silk-current > .silk-card-title:visible').innerText(), 'London');
    assert.equal(await p.locator('#silk-current:is(button,[role=button])').count(), 0);
    assert.equal(await p.textContent('#silk-current [data-target=pressure]'), '8 bar');
    await p.click('#silk-current');
    await p.focus('#silk-browse');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#profile-list .silk-targets');
    await libraryReady();
    assert.equal(await activeRow.getAttribute('data-profile-title'), 'London');
    const beforePin = profileWrites();
    await london.locator('.silk-star').click();
    await p.click('.silk-slots [data-slot="3"]');
    await london.locator('.silk-star[aria-pressed=true]').waitFor();
    assert.equal(profileWrites(), beforePin, 'favorite changes should not load a profile');
    await p.click('#cancel-profile-btn');
    await p.waitForSelector('#fav-profile-btn-3[aria-pressed=true]');
    assert.equal(await p.locator('#fav-profile-btn-3 > .silk-card-title:visible').innerText(), 'London');
    console.log('PASS profile search, preview, favorites filter, replacement, non-favorite selection and return');
    await p.click('#profile-edit-btn');
    const cards = p.locator('#editor-steps-container[data-num-steps]');
    await cards.waitFor();
    assert.equal(await cards.getAttribute('data-num-steps'), '4');
    assert.ok(await cards.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'four complete steps fit in landscape');
    await p.click('#editor-steps-container [data-card-index="1"][role=button]');
    await p.waitForSelector('[data-card-index="1"][aria-expanded=true]');
    await p.click('[data-card-index="1"] [aria-label="TEMPERATURE"]');
    await p.waitForSelector('#numpad-modal-overlay[open]');
    assert.ok((await p.locator('#numpad-modal-overlay').boundingBox()).width < 800);
    await p.click('#numpad-modal-overlay [data-number="9"]');
    await p.click('#numpad-modal-overlay [data-number="5"]');
    assert.match(await p.innerText('#numpad-display-value'), /^95/);
    await p.click('#numpad-cancel');
    assert.match(await p.innerText('[data-card-index="1"] [aria-label="TEMPERATURE"]'), /93/);
    await p.click('.editor-tab-btn[data-tab="2"]');
    await p.waitForSelector('#script-graph canvas');
    assert.match(await p.innerText('#script-steps-col'), /puck temperature/i);
    assert.match(await p.innerText('#script-steps-col'), /Pressure rise/);
    await p.click('.editor-tab-btn[data-tab="1"]');
    await p.waitForSelector('#editor-settings-form-card button');
    assert.ok(await p.locator('#editor-settings-form-card').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await p.click('#editor-close-btn');
    await p.waitForSelector('#main-page');
    console.log('PASS four full editor cards, expand, script graph, preferences and close');
    console.log('PASS adjustment, cancel, single commit, all 9 editors, favorites, history, zoom, espresso, stop, library');
    const mobile = await open(390, 844, { locale: 'de-DE', isMobile: true, hasTouch: true, reducedMotion: 'reduce' }, '?theme=light');
    await checkHeader(mobile);
    await checkAdjustmentGrid(mobile);
    assert.equal(await mobile.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await mobile.locator('#plotly-chart').evaluate(el => el.getAnimations().length), 0);
    await mobile.tap('#grind-label');
    assert.equal(await mobile.innerText('.silk-picker h2'), 'Mahlgrad');
    await mobile.tap('.silk-cancel');
    await mobile.tap('#grind-value');
    assert.equal(await mobile.innerText('.silk-picker h2'), 'Mahlgrad');
    await mobile.tap('.silk-cancel');
    await mobile.tap('#temp-value');
    assert.equal(await mobile.innerText('.silk-picker h2'), 'Brühtemperatur');
    await mobile.tap('.silk-plus');
    assert.equal(await mobile.locator('.silk-picker input').inputValue(), '94');
    await mobile.tap('.silk-cancel');
    assert.equal(await mobile.textContent('#fav-profile-btn-0 [data-target=temp]'), '93°C');
    await mobile.tap('#temp-value');
    await mobile.tap('.silk-plus');
    await mobile.tap('.silk-save');
    await mobile.waitForFunction(() => document.querySelector('#fav-profile-btn-0 [data-target=temp]').textContent === '94°C');
    assert.equal(await mobile.textContent('#fav-profile-btn-2 [data-target=temp]'), '92°C');
    await mobile.tap('#silk-browse');
    await mobile.waitForSelector('#silk-favorites:enabled');
    assert.deepEqual(await targets(mobile.locator('#profile-list [aria-current=true]')), ['8.6 bar', '4 ml/s', '94°C']);
    assert.ok(await mobile.locator('#profile-list [data-profile-key]').evaluateAll(rows =>
        rows.every(row => row.scrollWidth <= row.clientWidth + 1)), 'profile targets fit in portrait');
    await mobile.tap('#cancel-profile-btn');
    await mobile.waitForSelector('#main-page #plotly-chart canvas');
    await mobile.tap('#drink-label');
    assert.equal(await mobile.innerText('.silk-picker h2'), 'Zielgewicht');
    await mobile.tap('.silk-cancel');
    await mobile.tap('#hot-water-temp-value');
    assert.equal(await mobile.innerText('.silk-picker h2'), 'Heißwassertemperatur');
    assert.ok(await mobile.locator('.silk-picker h2').evaluate(el =>
        el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1 && el.scrollWidth <= el.clientWidth));
    await mobile.tap('.silk-cancel');
    assert.equal(await mobile.innerText('#shot-history-label'), 'Letzter Bezug');
    assert.equal(await mobile.getAttribute('#profile-edit-btn', 'title'), 'Profil bearbeiten');
    await mobile.tap('#help-overlay-btn');
    assert.equal(await mobile.innerText('.help-hint'), 'Zum Schließen tippen');
    await mobile.keyboard.press('Escape');
    assert.ok(await mobile.locator('#main-page').evaluate(el => el.scrollWidth <= el.clientWidth + 2));
    const touch = await mobile.context().newCDPSession(mobile);
    await mobile.locator('#profile-fav-nav').scrollIntoViewIfNeeded();
    const rail = await mobile.locator('#profile-fav-nav').boundingBox();
    const swipe = (type, fraction) => touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: fraction ? [{ x: rail.x + rail.width * fraction, y: rail.y + rail.height / 2 }] : []
    });
    const beforeTouch = profileWrites();
    await swipe('touchStart', .5);
    await swipe('touchMove', .6);
    await swipe('touchMove', .68);
    await mobile.waitForTimeout(100);
    await swipe('touchEnd');
    await mobile.waitForSelector('#fav-profile-btn-4[data-side=front][aria-pressed=true]');
    await swipe('touchStart', .5);
    await mobile.waitForSelector('.context-menu [role=menuitem]');
    await swipe('touchEnd');
    await mobile.keyboard.press('Escape');
    await mobile.waitForSelector('.context-menu [role=menuitem]', { state: 'hidden' });
    assert.equal(profileWrites(), beforeTouch + 1, 'swipe wraps and long press only opens the menu');
    console.log('PASS touch swipe, wrap-around, long press without switching');
    console.log('PASS portrait, touch, German, light theme, reduced motion');
    await mobile.tap('#settings-btn');
    await mobile.waitForSelector('#weightFlowMultiplier-label');
    assert.ok(await mobile.locator('#sub-categories-panel').evaluate(el => el.clientHeight >= el.firstChild.offsetHeight));
    assert.equal(await mobile.innerText('#sub-categories-panel [aria-current=page]'), 'Bezugssteuerung');
    assert.equal(await mobile.getAttribute('#settings-search', 'placeholder'), 'Suche');
    await mobile.fill('#settings-search', 'Dampf');
    await mobile.tap('.settings-search-result');
    await mobile.waitForSelector('#sub-categories-panel [data-category=steam][aria-current=page]');
    await mobile.waitForSelector('#steamTempInput', { state: 'attached' });
    assert.equal(await mobile.innerText('#settings-current-page'), 'Dampf');
    assert.ok(!await mobile.getByText('Dampfeinstellungen', { exact: true }).isVisible());
    await mobile.waitForFunction(() => typeof window.calGoToStep === 'function');
    await mobile.evaluate(() => window.calGoToStep(2));
    await mobile.getByText('Schritt 2 von 4 · Rechte Wägezelle', { exact: true }).waitFor();
    await mobile.getByText('Rechte Wägezelle kalibrieren', { exact: true }).waitFor();
    await mobile.evaluate(() => window.calGoToStep(3));
    await mobile.getByText('Schritt 3 von 4 · Linke Wägezelle', { exact: true }).waitFor();
    await mobile.getByText('Linke Wägezelle kalibrieren', { exact: true }).waitFor();
    await mobile.tap('#machine-btn');
    await mobile.getByText('Bis 80 % laden', { exact: true }).waitFor();
    await mobile.tap('[data-category="machineinfo"]');
    await mobile.getByText('Firmware-Version', { exact: true }).waitFor();
    await mobile.getByText('Seriennummer:', { exact: true }).waitFor();
    assert.ok(!await mobile.getByText('undefined', { exact: true }).count());
    await mobile.tap('#cancel-settings-btn');
    await mobile.waitForSelector('#main-page');
    await mobile.tap('#profile-edit-btn');
    await mobile.waitForSelector('#editor-steps-container[data-num-steps="4"]');
    assert.match(await mobile.innerText('#editor-steps-container'), /Druckanstieg/);
    for (let i = 0; i < 3; i++) {
        await mobile.tap('#editor-page-next-btn');
        await mobile.waitForFunction(n => document.getElementById('editor-steps-container').scrollLeft > n * 465 - 5, i + 1);
    }
    await mobile.waitForSelector('#editor-page-next-btn:disabled');
    const last = await mobile.locator('[data-card-index="3"][role=button]').boundingBox();
    assert.ok(last.x >= 0 && last.x + last.width <= 390, 'last editor card fully in view');
    await mobile.tap('[data-card-index="3"][role=button]');
    const stepName = mobile.locator('[data-card-index="3"] input[type="text"]').first();
    assert.equal(await stepName.inputValue(), 'Druckabfall');
    await stepName.fill('Mein letzter Schritt');
    await stepName.blur();
    await mobile.tap('[data-card-index="3"] [aria-label="Temperatur"]');
    await mobile.waitForSelector('#numpad-modal-overlay[open]');
    assert.equal(await mobile.innerText('#numpad-confirm'), 'Bestätigen');
    assert.ok(await mobile.locator('#numpad-modal-overlay').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await mobile.tap('#numpad-modal-overlay [data-number="9"]');
    await mobile.tap('#numpad-modal-overlay [data-number="4"]');
    await mobile.tap('#numpad-confirm');
    assert.match(await mobile.innerText('[data-card-index="3"] [aria-label="Temperatur"]'), /94/);
    await mobile.tap('[data-tab="2"]');
    assert.match(await mobile.innerText('#script-steps-col'), /Setze die\s+Pucktemperatur\s+auf\s+94\.0 °C/);
    assert.match(await mobile.innerText('#script-steps-col'), /4: Mein letzter Schritt/);
    console.log('PASS German quick settings, search and navigation');
    const tablet = await open(1194, 834, { hasTouch: true }, '?ghc');
    assert.ok(!await tablet.isVisible('#ghc-controls'));
    await tablet.evaluate(() => {
        document.getElementById('profile-fav-nav').style.display = 'none';
        const strip = document.getElementById('dye-strip');
        strip.style.display = '';
        strip.style.height = '90px';
    });
    await tablet.tap('#silk-browse');
    await tablet.waitForSelector('#profile-list .silk-targets');
    await tablet.tap('#edit_profile');
    await tablet.waitForSelector('#editor-steps-container[data-num-steps]');
    await tablet.tap('#editor-close-btn');
    await tablet.waitForSelector('#cancel-profile-btn');
    await tablet.tap('#cancel-profile-btn');
    console.log('PASS single profile library entry with deck hidden, library edit and return');
    await tablet.tap('#settings-btn');
    await tablet.waitForSelector('#settings-body .settings-nav-btn');
    await tablet.waitForSelector('#settings-body [data-category="flowmultiplier"][aria-current=page]');
    await tablet.waitForSelector('#weightFlowMultiplier-label');
    await tablet.evaluate(() => {
        const simulated = window.fetch;
        const skins = Promise.withResolvers();
        window.finishSkinList = () => skins.resolve(Response.json([]));
        window.fetch = (input, options) => {
            if (String(input).endsWith('/webui/skins')) {
                window.skinListRequested = true;
                return skins.promise;
            }
            return simulated(input, options);
        };
    });
    for (const [category, control] of [['steam', 'steamTempInput'], ['hotwater', 'hotWaterFlowInput'], ['flush', 'flushTempInput']]) {
        await tablet.tap(`#sub-categories-panel [data-category="${category}"]`);
        await tablet.waitForSelector('#' + control, { state: 'attached' });
        assert.ok(await tablet.isVisible('#settings-content-area button:not(:disabled)'));
        assert.equal(await tablet.innerText('#settings-current-page'), await tablet.innerText('#sub-categories-panel [aria-current=page]'));
        assert.ok(!await tablet.isVisible('#settings-content-area > div > .font-semibold:first-child'), category);
    }
    assert.ok(await tablet.evaluate(() => window.skinListRequested));
    const field = await tablet.waitForSelector('#flushTempInput', { state: 'attached' });
    await tablet.evaluate(() => window.finishSkinList());
    await tablet.waitForFunction(() => !document.querySelector('#settings-content-area [aria-busy=true]'));
    await tablet.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(await field.evaluate(node => node.isConnected));
    console.log('PASS three settings pages stay usable while the skin list is pending');
    await tablet.tap('#sub-categories-panel [data-category="de1advanced"]');
    await tablet.waitForSelector('#settings-content-area [data-i18n-key="Before espresso starts"]');
    await tablet.tap('#bluetooth-btn');
    await tablet.tap('#sub-categories-panel [data-category="ble_scale"]');
    await tablet.waitForSelector('#scan-scale-btn');
    const body = tablet.locator('#settings-content-area');
    assert.ok(await body.locator('[data-i18n-key="Connected Device"]').isVisible());
    assert.ok(!await body.getByText('Scale', { exact: true }).isVisible());
    await tablet.tap('#calibration-btn');
    for (const category of ['calib_refillkit', 'calib_voltage']) {
        await tablet.tap(`#sub-categories-panel [data-category="${category}"]`);
        const title = await tablet.innerText('#settings-current-page');
        await body.getByRole('group', { name: title, exact: true }).waitFor();
        assert.equal(await body.getByText(title, { exact: true }).filter({ visible: true }).count(), 0);
    }
    await tablet.tap('#maintenance-btn');
    await tablet.waitForSelector('[data-procedure-start]');
    assert.equal(await tablet.innerText('#settings-current-page'), 'Backflush');
    assert.equal(await body.locator('[data-i18n-key="Clean"]').count(), 1);
    assert.equal(await body.locator('dialog:not([open]) h3[data-i18n-key="Clean"]').count(), 1);
    await tablet.tap('[data-procedure-start]');
    await tablet.waitForSelector('[data-procedure-confirm][open] h3[data-i18n-key="Clean"]');
    await tablet.tap('[data-procedure-confirm] [data-action="cancel"]');
    assert.equal(await body.locator('dialog[open]').count(), 0);
    console.log('PASS single settings titles, distinct subheadings, device search and maintenance confirmation');
    assert.deepEqual(faults, []);
    console.log('PASS GHC gating, settings, no external requests or page errors');
} finally {
    await browser?.close();
    server.kill();
}
