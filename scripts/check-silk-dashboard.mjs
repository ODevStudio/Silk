import assert from 'node:assert/strict';

const controls = ['coffee', 'water', 'steam', 'flush'];

async function checkSlots(page, active = '') {
    const buttons = await page.locator('#ghc-controls button:visible').evaluateAll(nodes =>
        nodes.map(button => button.id));
    assert.deepEqual(buttons, controls.map(name => 'ghc-' + (name === active ? 'stop' : name) + '-btn'));
}

async function checkLayout(page) {
    await page.waitForFunction(() => document.getElementById('data-weight').textContent === '0.0g');
    const result = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const link = box('#silk-browse');
        const card = document.querySelector('#profile-fav-nav [data-side=front]');
        const title = card.querySelector('.silk-card-title > span');
        const text = document.createRange();
        text.selectNodeContents(title);
        const lines = Array.from(text.getClientRects());
        const bounds = card.getBoundingClientRect();
        const center = bounds.left + bounds.width / 2;
        const deck = box('#profile-fav-nav');
        const metrics = box('#profile-fav-nav [data-side=front] .silk-targets');
        const header = box('#main-page > header');
        const readings = ['mix-temp', 'steam-temp', 'tank-vol', 'weight'].map(key =>
            box('#data-' + key));
        const icons = Array.from(document.querySelectorAll('#ghc-controls button:not([hidden]) i'),
            icon => getComputedStyle(icon).backgroundImage);
        return {
            badge: getComputedStyle(document.querySelector('.silk-brand > span'), '::after').content,
            neutral: new Set(icons).size === 1,
            centered: lines.length > 0 && lines.every(line => Math.abs(line.left + line.width / 2 - center) < 1),
            compact: deck.height < 107 && title.getBoundingClientRect().bottom < metrics.top && metrics.bottom < deck.bottom,
            graphHeight: box('#plotly-chart').height,
            statusWidth: box('#machine-status').width,
            aligned: readings.every(item => item.bottom <= header.bottom && item.width > 0) &&
                box('.silk-brand').bottom < readings[0].top && box('#header-right-controls').bottom < readings[3].top &&
                readings[1].right < link.left && readings[2].left > link.right,
        };
    });
    assert.equal(result.badge, 'none');
    assert.ok(result.neutral, 'all idle controls use one finish');
    assert.ok(result.centered, 'each line of the selected profile name is centered on its card');
    assert.ok(result.compact, 'compact deck leaves room for title and targets');
    assert.ok(result.graphHeight > 390, 'more height for the graph at 1280x800');
    assert.ok(result.statusWidth < 200, 'ready status fits its content');
    assert.ok(result.aligned, 'readings flank the profile library');
}

export async function checkDashboard(open) {
    const page = await open(1280, 800, { locale: 'de-DE', hasTouch: true }, '?theme=dark&style=satin');
    const stop = page.locator('#ghc-stop-btn');
    await checkSlots(page);
    const water = page.locator('#ghc-water-btn');
    await water.hover();
    await page.mouse.down();
    await page.waitForTimeout(300);
    assert.ok(!await stop.isVisible(), 'holding a control does not start the machine or show Stop');
    await page.mouse.up();
    await stop.waitFor();
    await checkSlots(page, 'water');
    await stop.click();
    await stop.waitFor({ state: 'hidden' });
    await checkSlots(page);
    await page.mouse.move(0, 0);
    await page.focus('#ghc-steam-btn');
    await page.keyboard.down('Enter');
    await stop.waitFor();
    assert.ok(await stop.evaluate(button => button === document.activeElement));
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await page.waitForTimeout(300);
    await checkSlots(page, 'steam');
    await page.keyboard.press('Enter');
    await stop.waitFor({ state: 'hidden' });
    await checkLayout(page);
    assert.equal(await page.innerText('#silk-browse'), 'Profile');
    await page.locator('#profile-fav-nav [data-side=front] .silk-card-title > span')
        .evaluate(el => { el.textContent = 'Klassischer Hebel mit Vorinfusion'; });
    await checkLayout(page);
    for (const name of ['Satin Pearl', 'Classic Light', 'Classic Dark']) {
        await page.click('#silk-theme-btn');
        await page.locator('#silk-appearance').getByRole('button', { name }).click();
        await checkLayout(page);
    }
    for (const name of ['flush', 'coffee']) {
        await page.click('#ghc-' + name + '-btn');
        await stop.waitFor();
        await checkSlots(page, name);
        await stop.click();
        await stop.waitFor({ state: 'hidden' });
        await checkSlots(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.tap('#ghc-water-btn');
    await stop.waitFor();
    await checkSlots(page, 'water');
    await page.waitForSelector('#silk-orbit');
    const toast = await page.locator('#app-toast').boundingBox();
    const controls = await page.locator('#ghc-controls').boundingBox();
    assert.ok(!toast || toast.y + toast.height <= controls.y, 'a previous shot notification must not cover Stop');
    await stop.tap();
    await stop.waitFor({ state: 'hidden' });
    await checkSlots(page);
    await page.close();
    console.log('PASS four stable action slots, release before Stop, compact cards, header readings and chart height');
}
