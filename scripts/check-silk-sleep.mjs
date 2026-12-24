import assert from 'node:assert/strict';

export async function checkSleepWake(open) {
    const page = await open(1280, 800, { hasTouch: true });
    try {
        await page.evaluate(() => {
            localStorage.setItem('wakeProfileEnabled', 'true');
            localStorage.setItem('sleepExitEnabled', 'false');
            const simulated = window.fetch;
            const held = Promise.withResolvers();
            const afterSave = Promise.withResolvers();
            const headerSave = Promise.withResolvers();
            window.finishHeaderSave = headerSave.resolve;
            window.finishScheduleRefresh = afterSave.resolve;
            window.failPresence = () => held.resolve(new Response('{}', { status: 503 }));
            let first = true;
            const schedules = [{ id: 'sun', daysOfWeek: [7], time: '08:00', enabled: false, keepAwakeFor: 60 }];
            window.edits = [];
            window.fetch = async (input, options) => {
                const path = String(input).split('/api/v1/')[1];
                if (path === 'presence/settings') {
                    if (options?.method === 'POST') {
                        const settings = JSON.parse(options.body);
                        window.timeoutWrite = settings.sleepTimeoutMinutes;
                        if (settings.sleepTimeoutMinutes === 179) return Response.json(settings);
                        return new Response('{}', { status: 503 });
                    }
                    if (first) {
                        first = false;
                        return held.promise;
                    }
                    if (schedules.length > 1) await afterSave.promise;
                    if (window.edits.length === 4) await headerSave.promise;
                    const extra = Array.from({ length: 8 }, (_, index) => ({
                        id: 'later-' + index, time: '1' + index + ':00', enabled: false, daysOfWeek: []
                    }));
                    return Response.json({ userPresenceEnabled: true, sleepTimeoutMinutes: 180, schedules: [...schedules, ...extra] });
                }
                if (path === 'presence/schedules' && options?.method === 'POST') {
                    schedules.push({ ...JSON.parse(options.body), id: 'added' });
                    return Response.json(schedules[1]);
                }
                if (path === 'presence/schedules/sun' && options?.method === 'PUT') {
                    const edit = JSON.parse(options.body);
                    window.edits.push(edit);
                    if (window.edits.length === 1) return new Response('{}', { status: 503 });
                    return Response.json(Object.assign(schedules[0], edit));
                }
                if (path === 'presence/schedules/added' && options?.method === 'DELETE') {
                    schedules.pop();
                    return Response.json({});
                }
                return simulated(input, options);
            };
        });
        await page.tap('#settings-btn');
        await page.waitForSelector('#weightFlowMultiplier-label');
        const checkSidebar = async (group, category) => {
            const active = page.locator('#' + group + '-btn');
            const selected = page.locator('#sub-categories-panel [aria-current=page]');
            assert.equal(await selected.getAttribute('data-category'), category);
            assert.ok(await active.evaluate(node => node.nextElementSibling?.id === 'sub-categories-panel'));
            assert.equal(await active.getAttribute('aria-expanded'), 'true');
            assert.equal(await page.innerText('#settings-current-page'), await selected.innerText());
            const content = await page.locator('#settings-content-area > :first-child').elementHandle();
            await active.tap();
            assert.equal(await active.getAttribute('aria-expanded'), 'false');
            assert.ok(await selected.isHidden());
            await active.press('Enter');
            assert.ok(await selected.isVisible());
            assert.ok(await content.evaluate(el => el.isConnected));
        };
        await checkSidebar('quickadjustments', 'flowmultiplier');
        assert.ok(await page.evaluate(() => document.getElementById('volumeFlowMultiplier-label').getBoundingClientRect().x
            > document.getElementById('weightFlowMultiplier-label').getBoundingClientRect().x + 300));
        assert.ok(await page.isHidden('#settings-content-area [data-i18n-key="Shot control"]'));
        await page.fill('#settings-search', 'close the app');
        await page.waitForSelector('.settings-search-result');
        assert.ok(await page.isHidden('#machine-btn'));
        await page.tap('.settings-search-result[data-category="wakeschedules"]');
        await page.waitForSelector('#wake-profile-select-row button[aria-haspopup="listbox"]');
        assert.equal(await page.locator('#sleep-exit-toggle').count(), 0);
        const wake = await page.waitForSelector('#wake-lock-toggle', { state: 'attached' });
        await page.evaluate(() => window.failPresence());
        await page.waitForSelector('#presence-settings-container [role="alert"]');
        assert.ok(await wake.evaluate(node => node.isConnected));
        await page.tap('#presence-settings-container button');
        await page.waitForSelector('[data-schedule-id="sun"]');
        const checkColumns = async wide => {
            const sleep = await page.locator('label[for="presence-enabled-toggle"]').boundingBox();
            const wake = await page.locator('label[for="wake-profile-toggle"]').boundingBox();
            assert.equal(wake.x > sleep.x + 300, wide);
            assert.ok(await page.locator('#right-panel').evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1));
        };
        await checkColumns(true);
        await checkSidebar('machine', 'wakeschedules');
        await page.focus('[data-category="wakeschedules"]');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForFunction(() => document.getElementById('sub-categories-panel').parentElement.id === 'settings-navigation-container');
        assert.ok(await page.isVisible('#sub-categories-panel [aria-current=page]'));
        assert.equal(await page.evaluate(() => document.activeElement.dataset.category), 'wakeschedules');
        await checkColumns(false);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForFunction(() => document.querySelector('#machine-btn + #sub-categories-panel'));
        await page.fill('#settings-search', 'no matches here');
        await page.waitForSelector('[data-settings-search-results] p');
        await page.fill('#settings-search', '');
        await checkSidebar('machine', 'wakeschedules');
        await page.evaluate(() => {
            window.__DECENT_HOST__ = true;
            window.decentApp = { exitApp() { throw Error('unexpected exit'); } };
        });
        await page.tap('#miscellaneous-btn');
        await page.tap('[data-category="screensaver"]');
        await page.waitForSelector('#screensaver-show-clock', { state: 'attached' });
        assert.equal(await page.locator('#sleep-exit-toggle').count(), 0);
        await page.fill('#settings-search', 'wake lock');
        await page.tap('.settings-search-result[data-category="wakeschedules"]');
        await page.waitForSelector('[data-schedule-id="sun"]');
        assert.equal(await page.isChecked('#sleep-exit-toggle'), false);
        assert.equal(await page.isChecked('#wake-profile-toggle'), true);
        assert.equal(await page.inputValue('#sleep-timeout-input'), '180');
        await page.tap('label[for="presence-enabled-toggle"]');
        await page.waitForFunction(() => document.getElementById('presence-enabled-toggle').checked);
        assert.ok(await page.isEnabled('#sleep-timeout-input'));
        const editor = page.locator('#schedule-editor');
        const edit = page.locator('[data-schedule-id="sun"] [data-edit-schedule]');
        await edit.tap();
        assert.equal(await page.inputValue('#schedule-time-input'), '08:00');
        await editor.locator('[data-i18n-key="Save"]').tap();
        assert.ok(await editor.isHidden());
        assert.deepEqual(await page.evaluate(() => window.edits), []);
        await edit.tap();
        assert.equal(await page.inputValue('#keep-awake-hours-input'), '1');
        assert.equal(await editor.locator('input[type=checkbox]:checked').count(), 1);
        await page.fill('#schedule-time-input', '09:30');
        page.once('dialog', dialog => dialog.dismiss());
        await page.tap('#maintenance-btn');
        assert.equal(await page.inputValue('#schedule-time-input'), '09:30');
        assert.ok(await page.isVisible('#machine-btn + #sub-categories-panel'));
        await editor.locator('[data-i18n-key="Cancel"]').tap();
        assert.deepEqual(await page.evaluate(() => window.edits), []);
        await edit.tap();
        assert.equal(await page.inputValue('#schedule-time-input'), '08:00');
        await page.fill('#schedule-time-input', '09:15');
        await editor.locator('label:has([value="6"])').tap();
        await page.evaluate(() => { document.getElementById('keep-awake-hours-input').value = '0'; });
        await editor.locator('[data-i18n-key="Save"]').tap();
        await page.waitForFunction(() => window.edits.length === 1);
        assert.equal(await page.inputValue('#schedule-time-input'), '09:15');
        await editor.locator('[data-i18n-key="Save"]').tap();
        await page.waitForSelector('[data-schedule-id="sun"][data-time="09:15"]');
        assert.deepEqual(await page.evaluate(() => window.edits[1]), { time: '09:15', daysOfWeek: [6, 7], keepAwakeFor: 0 });
        assert.equal(await page.isChecked('[data-schedule-id="sun"] input[type=checkbox]'), false);
        await edit.tap();
        await page.fill('#schedule-time-input', '09:45');
        await editor.locator('[data-i18n-key="Save"]').tap();
        await page.waitForSelector('[data-schedule-id="sun"][data-time="09:45"]');
        assert.deepEqual(await page.evaluate(() => window.edits[2]), { time: '09:45' });
        const panel = page.locator('#right-panel');
        const scroll = () => panel.evaluate(el => el.scrollTop);
        await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
        await page.tap('#presence-settings-container [data-i18n-key="Add Schedule"]');
        assert.equal(await editor.locator('input[type=checkbox]:checked').count(), 7);
        await page.fill('#schedule-time-input', '06:30');
        await editor.locator('[data-i18n-key="Save"]').tap();
        await page.waitForSelector('#presence-settings-container[aria-busy="true"]');
        assert.ok(await page.isDisabled('[data-i18n-key="Add Schedule"]:is(button)'));
        assert.ok(await page.isDisabled('#presence-enabled-toggle'));
        assert.ok(await page.isEnabled('#wake-profile-toggle'));
        await panel.evaluate(el => { el.scrollTop = Math.min(60, el.scrollHeight - el.clientHeight); });
        const before = await scroll();
        assert.ok(before > 0);
        await page.evaluate(() => window.finishScheduleRefresh());
        await page.waitForSelector('[data-schedule-id="added"]');
        assert.ok(await scroll() >= before - 2);
        page.once('dialog', dialog => dialog.accept());
        await page.tap('[data-schedule-id="added"] [data-edit-schedule]');
        await editor.locator('[data-i18n-key="Delete"]').tap();
        await page.waitForSelector('[data-schedule-id="added"]', { state: 'detached' });
        assert.ok(await scroll() >= before - 2);
        await page.tap('#sleep-stepper .sleep-minus');
        await page.waitForFunction(() => window.timeoutWrite === 179);
        await page.tap('#sleep-stepper .sleep-plus');
        await page.waitForFunction(() => window.timeoutWrite === 180 && document.getElementById('sleep-timeout-input').value === '179');
        assert.ok(await page.isEnabled('#sleep-timeout-input'));
        await edit.tap();
        await page.fill('#schedule-time-input', '10:15');
        await page.tap('#save-settings-btn');
        await page.waitForSelector('#presence-settings-container[aria-busy="true"]');
        assert.ok(await page.isDisabled('#save-settings-btn'));
        assert.deepEqual(await page.evaluate(() => window.edits[3]), { time: '10:15' });
        await page.evaluate(() => window.finishHeaderSave());
        await page.waitForSelector('#settings-body', { state: 'hidden' });
        console.log('PASS adaptive sidebar, rotation, two columns, Sleep and Wake recovery, inline edits, add/delete and scroll');
    } finally {
        await page.close();
    }
}
