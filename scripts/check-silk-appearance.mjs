import assert from 'node:assert/strict';

const trigger = '#silk-theme-btn';
const picker = '#silk-appearance';

async function select(page, name) {
    await page.click(trigger);
    const dialog = page.locator(picker);
    const bounds = await dialog.boundingBox();
    const { width, height } = page.viewportSize();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 &&
        bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
    await dialog.getByRole('button', { name, exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await dialog.locator('[aria-pressed=true]').textContent(), name);
}

async function appearance(page) {
    return page.evaluate(() => {
        const root = document.documentElement;
        const panel = getComputedStyle(document.querySelector('#main-row > div'));
        return [root.dataset.theme, root.hasAttribute('data-satin'), parseFloat(panel.borderRadius) > 0];
    });
}

async function checkFigures(page, selector, weight) {
    const figures = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node);
        return [node.id || node.className || node.tagName, style.fontFamily, style.fontWeight];
    }));
    assert.ok(figures.length, selector);
    for (const [id, family, actual] of figures) {
        assert.match(family, /^Inter\b/, id);
        assert.equal(actual, String(weight), id);
    }
}

async function checkDashboardFigures(page, primaryWeight) {
    await checkFigures(page, '#shot-settings [id$="-value"]:not(#drink-ratio-value)', primaryWeight);
    await checkFigures(page, '#telemetry-row [id^="data-"], .silk-targets b, #shot-data-panel dd, #data-clock', 300);
    assert.equal(await page.locator('#profile-name').evaluate(el => getComputedStyle(el).fontWeight), '600');
}

export async function checkAppearance(open) {
    const page = await open(1280, 800);
    await page.waitForSelector(trigger);
    await page.evaluate(() => window.app.historyReady());
    assert.deepEqual(await appearance(page), ['dark', false, false]);
    await page.click(trigger);
    assert.equal(await page.textContent(picker + ' [aria-pressed=true]'), 'Classic Dark');
    await page.keyboard.press('Escape');
    await page.locator(picker).waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => ['theme', 'silk.style'].map(k => localStorage.getItem(k))), [null, null]);
    const baseline = await page.evaluate(async () => {
        const { echarts } = await import('/src/modules/echarts-streamline.min.js');
        const chart = echarts.getInstanceByDom(document.querySelector('#plotly-chart'));
        const snapshot = () => {
            const { series, xAxis } = chart.getOption();
            return [series[0].data.length, xAxis[0].max, series.flatMap(s => s.markLine?.data || []).length];
        };
        window.appearanceSnapshot = snapshot;
        return snapshot();
    });
    assert.ok(baseline[0] && baseline[2]);
    for (const [name, theme, satin] of [
        ['Satin Graphite', 'dark', true], ['Satin Pearl', 'light', true],
        ['Classic Light', 'light', false], ['Classic Dark', 'dark', false],
        ['Satin Pearl', 'light', true]
    ]) {
        await select(page, name);
        assert.deepEqual(await appearance(page), [theme, satin, satin]);
        await checkDashboardFigures(page, 200);
        assert.deepEqual(await page.evaluate(() => window.appearanceSnapshot()), baseline, name);
    }
    await page.reload();
    await page.waitForSelector('#plotly-chart canvas');
    assert.deepEqual(await appearance(page), ['light', true, true]);
    await page.click('#plotly-chart');
    await page.waitForSelector('#expanded-chart canvas');
    await checkFigures(page, '#zoom-dialin .zoom-dialin-value', 300);
    await page.click(trigger);
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#expanded-chart'));
    await page.click('#expanded-chart');
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#silk-stages [aria-current=step]');
    await select(page, 'Satin Graphite');
    await checkFigures(page, '#silk-readings strong', 200);
    await page.click('#ghc-stop-btn');
    await page.waitForSelector('#shot-settings');
    await page.click('#settings-btn');
    await page.click('#skin-btn');
    await page.waitForSelector('#theme-toggle:checked', { state: 'attached' });
    await page.click('label:has(#theme-toggle)');
    await page.waitForSelector('html[data-theme=light][data-satin]');
    await page.click('#cancel-settings-btn');
    await page.waitForSelector('#main-page');
    await page.click(trigger);
    assert.equal(await page.textContent(picker + ' [aria-pressed=true]'), 'Satin Pearl');
    await page.click(trigger);
    await page.locator(picker).waitFor({ state: 'hidden' });
    await page.close();

    const phone = await open(390, 844, { isMobile: true, hasTouch: true, locale: 'de-DE' }, '?theme=dark&style=satin');
    assert.deepEqual(await appearance(phone), ['dark', true, true]);
    await select(phone, 'Satin Pearl');
    await phone.tap(trigger);
    await phone.getByRole('switch', { name: 'Reduzierte Animationen' }).tap();
    assert.ok(await phone.locator('#silk-reduced-motion').isChecked());
    await phone.keyboard.press('Escape');
    await checkDashboardFigures(phone, 300);
    assert.ok(await phone.locator('#main-page').evaluate(el => el.scrollWidth <= el.clientWidth + 2));
    await phone.close();
    console.log('PASS four appearances, Decaid fallback, chart range and stages, persistence, settings, zoom, brew and portrait');
}
