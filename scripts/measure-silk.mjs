import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const server = spawn(process.execPath, [fileURLToPath(new URL('./preview.mjs', import.meta.url)), '0'], {
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true
});
const cpu = process.argv.includes('--native') ? 1 : 4;
const errors = [];
let browser;
try {
    const [line] = await once(server.stdout, 'data');
    const origin = line.toString().trim().split(' ').pop();
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(origin);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.match(await response.text(), /<head><script src="scripts\/simulator\.js"><\/script>/);
    browser = await chromium.launch({ channel: process.argv.includes('--edge') ? 'msedge' : undefined });
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, hasTouch: true, locale: 'de-DE'
    });
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => {
        if (new URL(req.url()).origin !== origin) errors.push('Unexpected request outside simulator');
    });
    const client = await page.context().newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await client.send('Performance.enable');
    const metrics = async () => {
        const { metrics } = await client.send('Performance.getMetrics');
        return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
    };
    const results = [];
    async function measure(area, action, frames = true) {
        const start = await metrics();
        if (frames) await page.evaluate(() => {
            const gaps = window.gaps = [];
            let last;
            function tick(now) {
                if (last) gaps.push(now - last);
                last = now;
                window.frame = requestAnimationFrame(tick);
            }
            window.frame = requestAnimationFrame(tick);
        });
        await action();
        const end = await metrics();
        const delta = key => Math.round((end[key] - start[key]) * 1000);
        const gaps = frames ? await page.evaluate(() => {
            cancelAnimationFrame(window.frame);
            return window.gaps;
        }) : [];
        gaps.sort((a, b) => a - b);
        const p99 = gaps[Math.ceil(gaps.length * .99) - 1];
        results.push({
            area, elapsedMs: delta('Timestamp'), taskMs: delta('TaskDuration'),
            styleMs: delta('RecalcStyleDuration'), layoutMs: delta('LayoutDuration'),
            scriptMs: delta('ScriptDuration'), p99FrameMs: frames ? p99?.toFixed(1) : null,
            over33ms: frames ? gaps.filter(gap => gap > 33).length : null
        });
    }

    await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
            if (this.id === 'plotly-chart') window.graphStart ??= performance.now();
            return animate.apply(this, args);
        };
    });
    const url = origin + '/?theme=dark&style=satin&milk&saveShot&benchmark';
    const boot = [];
    for (const load of ['fresh', 'repeat']) {
        await page.goto(url);
        await page.waitForSelector('html[data-simulator] #plotly-chart canvas');
        await page.waitForSelector('#ghc-coffee-btn:visible');
        await page.waitForSelector('#profile-fav-nav button[aria-pressed=true] .silk-targets');
        await page.waitForFunction(() => window.graphStart && !document.getElementById('plotly-chart').getAnimations().length);
        assert.equal(await page.innerText('#history-profile-name'), 'Adaptive');
        boot.push({
            load, ...await page.evaluate(() => ({
                firstContentMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0].startTime),
                chartRevealStartMs: Math.round(window.graphStart)
            }))
        });
    }
    console.log('Chromium', browser.version(), 'CPU slowdown', cpu, 'x');
    console.table(boot);
    await page.waitForTimeout(1200);
    await measure('idle', () => page.waitForTimeout(4800), false);
    await measure('favorites', () => page.evaluate(async () => {
        for (const n of [1, 2, 1, 0]) {
            const card = document.getElementById('fav-profile-btn-' + n);
            card.click();
            await new Promise(resolve => setTimeout(resolve, 650));
            if (card.getAttribute('aria-pressed') !== 'true') throw Error('Profile switch failed');
        }
    }));
    await measure('profiles', async () => {
        await page.click('#silk-browse');
        await page.waitForSelector('#profile-chart-wrap canvas');
        await page.waitForSelector('#silk-favorites:enabled');
        assert.equal(await page.locator('#profile-list .silk-targets').count(), 100);
    });
    await page.waitForTimeout(650);
    await measure('scroll', () => page.locator('#profile-list').evaluate(async list => {
        const bottom = list.scrollHeight - list.clientHeight;
        for (let i = 0; i <= 120; i++) {
            list.scrollTop = bottom * Math.min(i, 120 - i) / 60;
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
    }));
    await page.click('#cancel-profile-btn');
    await page.waitForSelector('#main-page #plotly-chart canvas');
    await page.waitForTimeout(900);
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#silk-stages [aria-current=step]');
    await page.waitForTimeout(900);
    await measure('live', () => page.waitForTimeout(12000));
    await page.click('#plotly-chart');
    await page.waitForSelector('#expanded-chart canvas');
    await page.waitForTimeout(650);
    await measure('zoom', () => page.waitForTimeout(8000));
    await page.click('#expanded-chart');
    await page.waitForTimeout(500);
    await measure('finish', async () => {
        await page.click('#ghc-stop-btn');
        await page.waitForSelector('#shot-settings');
        await page.waitForTimeout(2200);
    });
    console.table(results);
    assert.deepEqual(errors, []);
} finally {
    await browser?.close();
    server.kill();
}
