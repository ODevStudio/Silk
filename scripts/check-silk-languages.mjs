import assert from 'node:assert/strict';
import { displayColumn, languageTag, SUPPORTED_LANGUAGES } from '../src/modules/i18n-parser.js';

export async function checkLanguages(open) {
    const languages = SUPPORTED_LANGUAGES.filter(code => displayColumn(code) === code);
    const errors = [];
    for (const [width, height, query] of [[1280, 800], [390, 844],
        [1366, 768, '?theme=dark&style=satin'], [360, 800, '?theme=light&style=satin']]) {
        const page = await open(width, height, { isMobile: width < height, hasTouch: true }, query);
        for (const code of languages) {
            const issues = await page.evaluate(async ({ code, tag }) => {
                const { getTranslation, setLanguage } = await import('/src/modules/i18n.js');
                const issues = [];
                if (await setLanguage(code) !== code || document.documentElement.lang !== tag) issues.push('locale');
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const labels = document.querySelectorAll('#shot-settings [id$="-label"]');
                if (labels.length !== 9) issues.push('missing fields');
                const link = document.getElementById('silk-browse');
                if (link.textContent !== getTranslation('Profiles')) issues.push('profile link');
                const box = link.getBoundingClientRect();
                const [left, right] = Array.from(document.querySelectorAll('.silk-telemetry-group'),
                    group => group.getBoundingClientRect());
                if (!left.width || !right.width || left.x < 0 || left.right > box.left ||
                    box.right > right.x || right.right > innerWidth + 1) {
                    issues.push('header readings');
                }
                for (const label of document.querySelectorAll('#ghc-controls button:not([hidden]) span')) {
                    if (!label.clientWidth || label.scrollWidth > label.clientWidth + 1 ||
                        label.getBoundingClientRect().bottom > label.parentElement.getBoundingClientRect().bottom + 1) {
                        issues.push(label.parentElement.id);
                    }
                }
                for (const label of labels) {
                    const box = label.getBoundingClientRect();
                    const row = label.parentElement.getBoundingClientRect();
                    if (!box.width || box.right > row.right + 1 || box.height > row.height * .32 ||
                        label.scrollWidth > label.clientWidth + 1) issues.push(label.id);
                }
                for (const [id, key] of [['steam-duration', 'Steam Duration'], ['steam-flow', 'Steam Flow'],
                    ['hot-water-vol', 'Hot Water Volume'], ['hot-water-temp', 'Hot Water Temp']]) {
                    const value = document.getElementById(id + '-value');
                    if (value.getAttribute('aria-label') !== getTranslation(key)) issues.push(id + ' aria');
                }
                if (tag === 'ar' || tag === 'he') {
                    const text = document.getElementById('data-mix-temp');
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    if (range.getBoundingClientRect().width > text.offsetWidth + 2 ||
                        getComputedStyle(text).unicodeBidi !== 'isolate') issues.push('split temperature');
                }
                return issues;
            }, { code, tag: languageTag(code) });
            if (issues.length) errors.push([width, code, ...issues]);
        }
        await page.click('#plotly-chart');
        await page.waitForSelector('#expanded-chart canvas');
        for (const code of languages) {
            const issues = await page.evaluate(async code => {
                const { getTranslation, setLanguage } = await import('/src/modules/i18n.js');
                await setLanguage(code);
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const strip = document.getElementById('zoom-dialin');
                const issues = [];
                if (strip.children.length !== 9 || strip.scrollWidth > strip.clientWidth + 1 ||
                    strip.scrollHeight > strip.clientHeight + 1) issues.push('zoom fields');
                if (strip.children[5]?.firstElementChild.textContent !== getTranslation('Steam Flow')) issues.push('zoom flow');
                if (document.getElementById('telemetry-row').getBoundingClientRect().bottom > strip.getBoundingClientRect().top + 1 ||
                    strip.getBoundingClientRect().bottom > document.getElementById('expanded-chart').getBoundingClientRect().top + 1) {
                    issues.push('zoom overlap');
                }
                return issues;
            }, code);
            if (issues.length) errors.push([width, code, ...issues]);
        }
        await page.close();
    }
    assert.deepEqual(errors, [], JSON.stringify(errors));
    console.log('PASS Classic and Satin desktop and mobile adjustment, machine and zoom labels for ' + languages.length + ' languages');
}
