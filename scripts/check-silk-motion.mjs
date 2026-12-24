import assert from 'node:assert/strict';

const surface = '#main-row > div:first-child';

async function checkMove(page, action, { reverse = false, reduced = false } = {}) {
    const result = await page.evaluate(async ({ action, reverse, surface }) => {
        const get = selector => document.querySelector(selector);
        const chart = get(surface);
        const panel = () => get('#main-page[data-orbit]') ? get('#silk-orbit') : chart;
        const bounds = () => {
            const { x, y, width, height } = panel().getBoundingClientRect();
            return [x, y, width, height];
        };
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const move = () => panel().getAnimations().find(a => a.id === 'silk-layout');
        const stopAvailable = () => {
            const stop = get('#ghc-stop-btn');
            if (stop.hidden) return true;
            const r = stop.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return (r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 &&
                stop.contains(hit)) || { top: r.top, bottom: r.bottom, hit: hit?.id || hit?.className };
        };
        const from = bounds();
        if (action === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: action }));
        else get(action).click();
        const start = bounds();
        const motion = move();
        const stop = stopAvailable();
        if (motion) {
            motion.pause();
            motion.currentTime = motion.effect.getTiming().duration * .25;
        }
        await frame();
        await frame();
        const middle = bounds();
        const plot = get('#main-page.chart-zoomed') ? get('#expanded-chart') : get('#plotly-chart');
        const canvas = plot.querySelector('canvas');
        const fits = panel() !== chart || (canvas && Math.abs(canvas.clientWidth - plot.clientWidth) <= 1 &&
            Math.abs(canvas.clientHeight - plot.clientHeight) <= 1);
        const reveal = plot.getAnimations().some(a => a.effect.getKeyframes().some(k => k.clipPath));
        if (reverse) get('#expanded-chart').click();
        const reversed = bounds();
        move()?.finish();
        await frame();
        return { from, start, middle, reversed, to: bounds(), motion: !!motion, stop, fits, reveal };
    }, { action, reverse, surface });
    const difference = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    const context = action + ': ' + JSON.stringify(result);
    assert.equal(result.motion, !reduced, context);
    assert.ok(result.fits && result.stop === true && !result.reveal, context);
    if (reduced) return;
    assert.ok(difference(result.start, result.from) < 1, context);
    assert.ok(difference(result.middle, result.from) > 1 && difference(result.middle, result.to) > 1, context);
    if (reverse) {
        assert.ok(difference(result.reversed, result.middle) < 1, context);
        assert.ok(difference(result.to, result.from) < 1, context);
    }
}

async function checkAutomatic(page, action, state) {
    const result = await page.evaluate(async ({ action, state, surface }) => {
        const main = document.getElementById('main-page');
        const changed = new Promise(resolve => {
            const timeout = setTimeout(() => {
                observer.disconnect();
                resolve(false);
            }, 3500);
            const observer = new MutationObserver(() => {
                if (!main.matches(state)) return;
                observer.disconnect();
                clearTimeout(timeout);
                const panel = main.querySelector(main.hasAttribute('data-orbit') ? '#silk-orbit' : surface);
                const animation = panel.getAnimations().find(a => a.id === 'silk-layout');
                if (!animation) return resolve(false);
                animation.finished.then(() => resolve(true), () => resolve(false));
            });
            observer.observe(main, { attributes: true });
        });
        document.querySelector(action).click();
        return changed;
    }, { action, state, surface });
    assert.ok(result, action + ' should animate to ' + state);
}

async function checkReturns(page) {
    for (const [trigger, selector] of [['#silk-theme-btn', '#silk-appearance'], ['#dose-in-value', '.silk-picker']]) {
        await page.click(trigger);
        const dialog = page.locator(selector + '[open]');
        await dialog.waitFor();
        await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.then(() => true))));
        const closed = await dialog.evaluate(el => {
            el.close();
            return {
                blocked: getComputedStyle(el).pointerEvents !== 'none',
                closing: el.getAnimations().some(a => a.transitionProperty === 'opacity')
            };
        });
        assert.deepEqual(closed, { blocked: false, closing: true });
        await page.locator(selector).waitFor({ state: 'hidden' });
    }
    await page.click('#steam-flow-value');
    await page.click('.silk-cancel');
    await page.click('#steam-flow-value');
    await page.waitForSelector('.silk-picker[open] #steam-flow-presets');
    assert.equal(await page.locator('.silk-picker #steam-flow-presets').count(), 1);
    await page.keyboard.press('Escape');
    await page.locator('.silk-picker').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#silk-saved #steam-flow-presets').count(), 1);

    for (const [open, close] of [['#settings-btn', '#cancel-settings-btn'], ['#silk-browse', '#cancel-profile-btn']]) {
        await page.click(open);
        await page.click(close);
        await page.waitForFunction(() => document.getElementById('main-page').getAnimations().some(a => a.id === 'silk-return'));
    }
    await page.close();
    console.log('PASS menu and ruler dismissal, rapid reopen, settings and library return');
}

async function checkMotionPreference(page) {
    const trigger = page.locator('#silk-theme-btn');
    const toggle = page.getByRole('switch', { name: 'Reduced animations' });
    await trigger.click();
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), false);
    await toggle.focus();
    await page.keyboard.press('Space');
    assert.ok(await toggle.isChecked());
    await page.keyboard.press('Escape');
    await page.click('#help-overlay-btn');
    await page.waitForSelector('#help-overlay .help-ring');
    assert.equal(await page.locator('#help-overlay').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await page.keyboard.press('Escape');
    await checkMove(page, '#plotly-chart', { reduced: true });
    assert.equal(await page.locator('.silk-plot-frame').count(), 0);
    await checkMove(page, '#expanded-chart', { reduced: true });
    await page.reload();
    await page.waitForSelector('#plotly-chart canvas');
    await trigger.click();
    assert.ok(await toggle.isChecked());
    await page.click('#silk-appearance [data-style=satin][data-mode=light]');
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#main-page.silk-focus');
    await checkMove(page, '#silk-focus-btn', { reduced: true });
    await page.click('#ghc-stop-btn');
    await page.click('#ghc-steam-btn');
    await page.waitForSelector('#silk-orbit[data-running]');
    assert.equal(await page.locator('#silk-orbit').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await checkMove(page, '#silk-orbit-back', { reduced: true });
    await page.click('#ghc-stop-btn');
    await page.waitForSelector('#shot-settings');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await trigger.click();
    await toggle.uncheck();
    await page.keyboard.press('Escape');
    await checkMove(page, '#plotly-chart', { reduced: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await checkMove(page, '#expanded-chart');
    await page.evaluate(() => {
        document.querySelector('#plotly-chart').click();
        document.querySelector('#main-row > div').getAnimations().find(a => a.id === 'silk-layout').pause();
        document.querySelector('#silk-theme-btn').click();
        document.querySelector('#silk-reduced-motion').click();
    });
    assert.equal(await page.locator('.silk-plot-frame').count(), 0);
    assert.ok(await page.isVisible('#expanded-chart'));
    await page.close();
    console.log('PASS reduced animations switch, persistence, system preference, zoom, focus, Orbit and Stop');
}

export async function checkMotion(open) {
    await checkMotionPreference(await open(1280, 800));
    for (const [w, h, query] of [[1280, 800, '?theme=dark&style=satin'], [768, 1024, '?theme=light'],
        [390, 844, '?theme=dark'], [800, 850, '?theme=light&style=satin&milk']]) {
        const page = await open(w, h, { hasTouch: true }, query);
        await page.waitForFunction(() => !document.getElementById('plotly-chart').getAnimations().length);
        const original = await page.waitForSelector('#plotly-chart canvas');
        await checkMove(page, '#plotly-chart');
        await checkMove(page, 'Escape');
        await checkMove(page, '#plotly-chart', { reverse: true });
        await checkAutomatic(page, '#ghc-coffee-btn', '.silk-focus');
        await checkMove(page, '#silk-focus-btn');
        await checkMove(page, '#silk-focus-btn');
        await checkMove(page, '#plotly-chart');
        await checkMove(page, '#expanded-chart');
        await page.waitForFunction(() => !document.querySelector('.silk-plot-frame'));
        await checkAutomatic(page, '#ghc-stop-btn', ':not(.silk-focus)');
        await checkAutomatic(page, '#ghc-steam-btn', '[data-orbit]');
        await checkMove(page, '#silk-orbit-back');
        await checkMove(page, '#silk-orbit-open');
        await checkAutomatic(page, '#ghc-stop-btn', ':not([data-orbit])');
        assert.ok(await original.evaluate(el => el === document.querySelector('#plotly-chart canvas')));
        await page.evaluate(() => {
            document.getElementById('plotly-chart').click();
            document.querySelector('#main-row > div').getAnimations().find(a => a.id === 'silk-layout').pause();
        });
        await page.waitForSelector('#expanded-chart canvas');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.waitForFunction(() => !document.querySelector('.silk-plot-frame') &&
            !document.querySelector('#main-row > div').getAnimations().length);
        await checkMove(page, '#expanded-chart', { reduced: true });
        await checkMove(page, '#plotly-chart', { reduced: true });
        await page.close();
    }
    console.log('PASS continuous chart, live focus and Orbit transitions, reversal, Stop and reduced motion');
    await checkReturns(await open(1194, 834));
}
