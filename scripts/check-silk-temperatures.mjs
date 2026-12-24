import assert from 'node:assert/strict';
import { enableSnapshotReplay } from './simulator-replay.mjs';

export async function checkTemperatures(page) {
    await enableSnapshotReplay(page, '?theme=dark&style=satin');
    await page.waitForFunction(() => window.getIsScaleConnected?.() &&
        document.getElementById('data-mix-temp').textContent.includes('93.2'));
    const result = await page.evaluate(async () => {
        const { getLastMachineSnapshot, reconnectingWebSocket } = await import('/src/modules/api.js');
        const { setTempUnit } = await import('/src/modules/units.js');
        const values = () => ['mix', 'group', 'steam'].map(k => document.getElementById('data-' + k + '-temp').textContent);
        const send = (n, state = 'idle', substate = 'idle') => {
            window.emitSample('machine/snapshot', {
                ...getLastMachineSnapshot(), state: { state, substate },
                mixTemperature: n, groupTemperature: n + 1, steamTemperature: n + 2,
            });
            return values();
        };
        send(50, 'idle', 'preparingForShot');
        const first = send(60);
        const waiting = send(70);
        const raw = getLastMachineSnapshot().mixTemperature;
        setTempUnit('F');
        const units = values();
        setTempUnit('C');
        send(71);
        document.dispatchEvent(new Event('streamline:mainpagehidden'));
        const hidden = send(72);
        document.dispatchEvent(new Event('streamline:mainpagevisible'));
        const returned = values();
        send(73);
        reconnectingWebSocket.onclose();
        await new Promise(resolve => setTimeout(resolve, 1100));
        const disconnected = values();
        const reconnect = send(74);
        send(75);
        send(76);
        await new Promise(resolve => setTimeout(resolve, 1100));
        return { first, waiting, raw, units, hidden, returned, disconnected, reconnect, latest: values() };
    });
    const c = n => [n + '.0\u00b0c', (n + 1) + '.0\u00b0c', (n + 2) + '\u00b0c'];
    assert.deepEqual(result, {
        first: c(60), waiting: c(60), raw: 70, units: ['158.0\u00b0F', '159.8\u00b0F', '162\u00b0F'],
        hidden: c(70), returned: c(72), disconnected: c(72), reconnect: c(74), latest: c(76),
    });
    await page.close();
    console.log('PASS idle temperature timing, raw samples, units, navigation, socket close and return');
}
