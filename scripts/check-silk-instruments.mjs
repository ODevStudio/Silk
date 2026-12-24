import assert from 'node:assert/strict';

async function checkHeader(page) {
    const report = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const header = box('#main-page > header');
        const data = ['mix-temp', 'steam-temp', 'tank-vol', 'weight'].map(id => box('#data-' + id));
        return {
            aboveChart: data.every(item => item.width > 0 && item.left >= header.left &&
                item.right <= header.right + 1 && item.bottom <= header.bottom &&
                item.bottom < box('.chart-header-band').top),
            separated: data.every((item, i) => !i || item.left > data[i - 1].right),
            clear: !document.querySelector('.chart-header-band #telemetry-row')
        };
    });
    assert.deepEqual(report, { aboveChart: true, separated: true, clear: true });
}

async function checkGauges(page, ids) {
    const gauges = await page.locator('#telemetry-row [id^="data-"]:visible').evaluateAll(nodes =>
        nodes.map(value => {
            const box = value.getBoundingClientRect();
            const icon = Array.from(value.parentElement.querySelectorAll('[role=img]')).find(el => el.offsetWidth);
            const symbol = icon?.getBoundingClientRect();
            return {
                id: value.id.slice(5),
                center: box.y + box.height / 2,
                inline: icon?.title && icon.getAttribute('aria-label') && symbol.right < box.left &&
                    Math.abs(symbol.y + symbol.height / 2 - box.y - box.height / 2) < 1,
                left: symbol?.left,
                right: box.right
            };
        }));
    assert.deepEqual(gauges.map(item => item.id), ids);
    for (const [i, gauge] of gauges.entries()) {
        assert.ok(gauge.inline, gauge.id + ' has a labelled inline icon');
        assert.ok(Math.abs(gauge.center - gauges[0].center) < 1, 'one row: ' + gauge.id);
        if (i) assert.ok(gauge.left >= gauges[i - 1].right + 2, 'space before ' + gauge.id);
    }
    assert.equal(await page.locator('#tank-info-container').evaluate(el =>
        getComputedStyle(el, '::before').content), 'none', 'no fill behind the number');
}

async function checkDye(page) {
    assert.ok(await page.isVisible('#dye-open-btn'));
    assert.equal(await page.locator('#settings-btn').evaluate(el => el.offsetWidth),
        page.viewportSize().width < page.viewportSize().height ? 66 : 56);
    const alignment = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const [p, f, r] = ['P', 'F', 'R'].map(key => box('#dye-toggle-' + key));
        const brand = box('.silk-brand');
        const deck = box('#profile-fav-nav');
        return {
            horizontal: p.width > 0 && p.top === f.top && f.top === r.top && p.right <= f.left + .1 && f.right <= r.left + .1,
            underLogo: Math.abs(p.left - brand.left) < 5 && brand.bottom < p.top && r.bottom < box('#mix-info-container').top,
            clear: (r.right < deck.left || r.bottom < deck.top) && box('#header-right-controls').left > brand.right
        };
    });
    assert.deepEqual(alignment, { horizontal: true, underLogo: true, clear: true });
    await page.click('#dye-toggle-F');
    await page.waitForSelector('#dye-toggle-F[aria-selected=true]');
    await page.waitForSelector('#dye-strip button');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('#dye-toggle-R[aria-selected=true]');
    await page.click('#dye-toggle-P');
    await page.locator('#profile-fav-nav').evaluate(nav =>
        Promise.all(nav.getAnimations().map(animation => animation.finished)).then(() => true));
}

async function checkCompactHeader(page) {
    const result = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const link = box('#silk-browse');
        const deck = box('#profile-fav-nav');
        const readings = box('#data-mix-temp');
        return {
            aboveReadings: link.bottom <= readings.top,
            clearOfProfiles: link.bottom <= deck.top + .1 || link.top >= deck.bottom - .1,
            readable: readings.height >= 12,
            clickable: document.elementFromPoint(link.x + link.width / 2, link.y + link.height / 2)?.id === 'silk-browse'
        };
    });
    assert.deepEqual(result, { aboveReadings: true, clearOfProfiles: true, readable: true, clickable: true });
}

async function checkOptionalEquipment(open) {
    const page = await open(1366, 768, { locale: 'de-DE', hasTouch: true }, '?theme=dark&style=satin&milk');
    const sensors = ['mix-temp', 'steam-temp', 'milk-temp', 'tank-vol', 'cupwarmer-temp', 'weight'];
    await page.waitForSelector('#data-milk-temp');
    await page.waitForSelector('#data-cupwarmer-temp');
    await checkGauges(page, sensors);
    await page.evaluate(async () => {
        const simulated = window.fetch;
        window.fetch = (input, options) => String(input).endsWith('/api/v1/plugins')
            ? Promise.resolve(Response.json([{ id: 'dye2.reaplugin', loaded: true }]))
            : simulated(input, options);
        await (await import('/src/modules/dyeStrip.js')).enableDye2Ui();
    });
    for (const [width, height] of [[1366, 768], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(portrait => matchMedia('(orientation: portrait)').matches === portrait, width < height);
        await checkDye(page);
        await checkGauges(page, sensors);
        await checkHeader(page);
        if (width < height) await checkCompactHeader(page);
    }
    const withTabs = await page.locator('#main-page > header').boundingBox();
    await page.evaluate(async () => (await import('/src/modules/dyeStrip.js')).disableDye2Ui());
    assert.ok(!await page.isVisible('#dye-open-btn'));
    assert.ok(!await page.isVisible('#dye-strip-toggle'));
    assert.ok((await page.locator('#main-page > header').boundingBox()).height < withTabs.height);
    await checkGauges(page, sensors);
    await checkCompactHeader(page);
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#silk-stages [aria-current=step]');
    await checkGauges(page, ['mix-temp', 'group-temp', ...sensors.slice(1)]);
    assert.ok(await page.locator('.silk-stage-details').evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.height > 0 && Array.from(el.querySelectorAll('dd')).every(value =>
            value.getBoundingClientRect().bottom <= box.bottom + 1);
    }), 'live stage readings fit below the graph');
    await page.click('#ghc-stop-btn');
    await page.close();
}

export async function checkInstruments(open) {
    const page = await open(390, 844, { isMobile: true, hasTouch: true }, '?theme=light&style=satin');
    await page.waitForFunction(() => document.getElementById('data-weight').textContent === '0.0g');
    await checkHeader(page);
    await checkGauges(page, ['mix-temp', 'steam-temp', 'tank-vol', 'weight']);
    assert.ok(!await page.isVisible('#dye-strip-toggle'));
    const tank = page.locator('#tank-info-container');
    const fill = () => tank.evaluate(el => parseFloat(el.style.getPropertyValue('--tank-fill')));
    assert.equal(await fill(), 1172 / 2058);
    await page.evaluate(() => {
        localStorage.setItem('waterTankUnit', 'ml');
        window.refreshWaterTankUnit();
    });
    assert.equal(await page.innerText('#data-tank-vol'), '1172ml');
    assert.equal(await fill(), 1172 / 2058);
    await checkHeader(page);
    await page.tap('#silk-browse');
    const star = page.locator('[data-profile-title="Blooming"] .silk-star');
    await star.tap();
    await page.tap('.silk-slots [data-slot="1"]');
    await page.waitForSelector('[data-profile-title="Blooming"] .silk-star[aria-pressed=false]');
    await page.tap('#cancel-profile-btn');
    await page.waitForSelector('#profile-fav-nav[data-count="4"]');
    assert.ok(!await page.isVisible('#fav-profile-btn-1'), 'empty favourite must not show a plus');
    await checkHeader(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => matchMedia('(orientation: landscape)').matches);
    await checkHeader(page);
    assert.ok(!await page.isVisible('#fav-profile-btn-1'));
    await page.click('#silk-browse');
    await star.click();
    assert.equal(await page.locator('.silk-slots [data-slot]').count(), 5);
    await page.click('.silk-slots [data-slot="1"]');
    await page.waitForSelector('[data-profile-title="Blooming"] .silk-star[aria-pressed=true]');
    await page.click('#cancel-profile-btn');
    await page.waitForSelector('#fav-profile-btn-1[data-side]');
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#silk-stages [aria-current=step]');
    await checkHeader(page);
    await page.click('#plotly-chart');
    await page.waitForSelector('#expanded-chart canvas');
    await checkHeader(page);
    await checkGauges(page, ['mix-temp', 'group-temp', 'steam-temp', 'tank-vol', 'weight']);
    await page.click('#ghc-stop-btn');
    await page.waitForSelector('#ghc-stop-btn', { state: 'hidden' });
    await page.click('#expanded-chart');
    await page.waitForSelector('#plotly-chart canvas');
    const band = page.locator('.chart-header-band');
    const bandHeight = await band.evaluate(el => el.offsetHeight);
    await page.evaluate(async () => {
        const { setShotStrip } = await import('/src/modules/plugin-shot-strip.js');
        setShotStrip({ show: 'always', layout: 'row', cells: [{ cell: 'tank', noGoal: true }] });
    });
    assert.equal(await page.locator('.chart-header-band #shot-strip').count(), 1);
    assert.ok(await band.evaluate(el => el.offsetHeight) > bandHeight);
    assert.match(await page.innerText('#shot-strip'), /1172ml/);
    assert.ok(!await page.isVisible('#telemetry-row'));
    assert.ok(await page.isVisible('#silk-browse'));
    await page.evaluate(async () => (await import('/src/modules/plugin-shot-strip.js')).setShotStrip(null));
    assert.equal(await band.evaluate(el => el.offsetHeight), bandHeight);
    await checkHeader(page);
    await page.click('#silk-browse');
    const pinned = page.locator('#profile-list .silk-star[aria-pressed=true]');
    for (let count = 5; count > 0; count--) {
        await pinned.first().click();
        await page.click('.silk-slots [data-slot]');
        await page.waitForFunction(n => document.querySelectorAll('#profile-list .silk-star[aria-pressed=true]').length === n, count - 1);
    }
    await page.click('#cancel-profile-btn');
    await page.waitForSelector('#silk-current[data-side=front]');
    assert.equal(await page.locator('#profile-fav-nav button:visible').count(), 0);
    assert.equal(await page.innerText('#silk-current .silk-card-title'), 'Adaptive');
    assert.ok(await page.isVisible('#silk-browse'));
    await page.close();
    await checkOptionalEquipment(open);
    console.log('PASS header instruments, calibrated tank, empty favourites, reassignment, live, zoom, plugin, Bengle and DYE2');
}
