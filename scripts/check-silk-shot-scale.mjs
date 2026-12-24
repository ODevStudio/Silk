import assert from 'node:assert/strict';
import { enableSnapshotReplay } from './simulator-replay.mjs';

async function checkIdleScale(page) {
    const result = await page.evaluate(async () => {
        const { getScaleReading } = await import('/src/modules/api.js');
        const sample = { weight: 5.2, weightFlow: 0 };
        window.handleScaleData(sample);
        let fresh = 0;
        let lookups = 0;
        const find = document.getElementById;
        document.getElementById = function (id) {
            if (['data-weight', 'weight-text', 'silk-readings'].includes(id)) lookups++;
            return find.call(this, id);
        };
        try {
            for (let i = 0; i < 100; i++) {
                const before = getScaleReading();
                window.handleScaleData(sample);
                if (getScaleReading() !== before) fresh++;
            }
        } finally {
            delete document.getElementById;
        }
        window.handleScaleData({ weight: 0 });
        return { lookups, fresh, tare: document.getElementById('data-weight').textContent };
    });
    assert.deepEqual(result, { lookups: 0, fresh: 100, tare: '0.0g' });
}

export async function checkShotScale(page) {
    await enableSnapshotReplay(page, '?theme=dark&style=satin&milk');
    await page.waitForFunction(() => window.getIsScaleConnected?.());
    await checkIdleScale(page);
    await page.click('#ghc-coffee-btn');
    await page.waitForSelector('#ghc-stop-btn');
    const alert = page.locator('#app-toast');
    const message = page.locator('#app-toast-message');
    const send = (frame, samples = []) => page.evaluate(async ({ frame, samples }) => {
        (await import('/src/modules/ui.js')).hideToast();
        const timestamp = new Date().toISOString();
        for (const sample of samples) window.emitSample('scale/snapshot', { timestamp, ...sample });
        window.emitSample('machine/shotState', {
            timestamp, event: frame.decision ? 'decision' : 'state',
            shotId: 'bengle-1', state: 'pouring', machineHasAutonomousSAW: true,
            scaleConnected: true, scaleLost: true, ...frame,
        });
        return {
            connected: window.getIsScaleConnected(), weight: document.querySelector('#data-weight').textContent,
            live: document.querySelector('[data-reading=weight] strong').textContent,
        };
    }, { frame, samples });
    const expectAlert = async text => {
        assert.ok(await alert.isVisible());
        assert.equal(await alert.getAttribute('role'), 'alert');
        assert.equal(await message.textContent(), text);
    };

    await send({ state: 'preheating', scaleLost: false }, [{ weight: 0 }]);
    assert.ok(!await alert.isVisible());
    const start = await send({}, [{ weight: 0.8 }]);
    assert.deepEqual(start, { connected: true, weight: '0.8g', live: '0.8' });
    const scaleLostMessage = 'Scale disconnected: stop by weight is disabled.';
    await expectAlert(scaleLostMessage);
    await page.locator('#ghc-stop-btn').click({ trial: true });
    const later = await send({}, [{ weight: 5.2 }]);
    assert.deepEqual(later, { connected: true, weight: '5.2g', live: '5.2' });
    assert.ok(!await alert.isVisible(), 'replaying the same frame must not repeat the warning');

    const dropped = await send({ scaleConnected: false }, [{ status: 'disconnected' }]);
    assert.ok(!dropped.connected);
    assert.equal(dropped.live, '--', 'the last weight must not look live while disconnected');
    assert.ok(!await alert.isVisible(), 'disconnect must not repeat the scale-loss warning');
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('[data-reading=weight] strong'), '--', 'a machine frame cannot restore the old weight');
    const awaiting = await send({}, [{ status: 'connected' }]);
    assert.deepEqual(awaiting, { connected: true, weight: '--', live: '--' });
    const back = await send({}, [{ weight: 5.2 }]);
    assert.deepEqual(back, { connected: true, weight: '5.2g', live: '5.2' });
    assert.ok(!await alert.isVisible());
    const stop = { state: 'stopping', decision: { kind: 'stop', reason: 'machineEnded' } };
    await send(stop, [{ weight: 36.1 }]);
    assert.equal(await message.textContent(), 'Stopped by weight');

    await send({ shotId: 'bengle-2' });
    await expectAlert(scaleLostMessage);
    await send({ shotId: 'bengle-2', state: 'finished' });
    assert.ok(!await alert.isVisible());
    await send({ ...stop, shotId: 'bengle-3', scaleLost: false }, [{ weight: 36.1 }]);
    assert.equal(await message.textContent(), 'Stopped by weight');

    await page.evaluate(async () => (await import('/src/modules/i18n.js')).setLanguage('de'));
    await send({ shotId: 'bengle-4' });
    await expectAlert('Verbindung zur Waage unterbrochen. Stopp bei Zielgewicht deaktiviert.');
    await send({ shotId: 'bengle-5', state: 'preheating', scaleLost: false,
        decision: { kind: 'abort', reason: 'tareUnconfirmed', details: 'Scale zero could not be confirmed before flow' } });
    await expectAlert('Bezug abgebrochen: Nullpunkt der Waage nicht bestätigt.');
    await send({ shotId: 'de1', state: 'idle', scaleLost: false, scaleConnected: false,
        machineHasAutonomousSAW: false, decision: { kind: 'abort', reason: 'noScale' } });
    await expectAlert('Bezug gesperrt: Keine Waage verbunden');
    await page.close();
    console.log('PASS Bengle scale alerts, true disconnect, reconnect, shot boundaries and tare aborts');
}
