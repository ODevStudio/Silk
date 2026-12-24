import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettingsLoad } from '../src/settings/settings-load.js';

function setup() {
    const keys = ['rea', 'de1', 'de1Advanced', 'workflow', 'appInfo', 'machineInfo', 'skinInfo', 'allSkins'];
    const requests = {};
    const reads = Object.fromEntries(keys.map(key => [key, () => {
        requests[key] = Promise.withResolvers();
        return requests[key].promise;
    }]));
    const values = [];
    const renders = [];
    let page = 'steam';
    const load = createSettingsLoad(reads, (key, value) => values.push([key, value]), () => page, key => renders.push(key));
    const done = load.start();
    async function settle(...keys) {
        for (const key of keys) requests[key].resolve({ key });
        await new Promise(resolve => setImmediate(resolve));
    }
    return { load, requests, values, renders, done, settle, select(key) { page = key; } };
}

test('slow skin list cannot block three quick adjustments or redraw an active edit', async () => {
    const { load, renders, settle, done } = setup();
    assert.equal(load.state('steam').loading, true);
    assert.equal(load.state('theme').loading, false);
    await settle('de1', 'rea', 'machineInfo');
    assert.deepEqual(renders, []);
    await settle('workflow');
    assert.deepEqual(renders, ['steam']);
    for (const category of ['steam', 'hotwater', 'flush']) {
        assert.equal(load.state(category).loading, false);
    }
    await settle('de1Advanced', 'appInfo', 'skinInfo');
    assert.equal(load.state('appearance').loading, true);
    await settle('allSkins');
    await done;
    assert.equal(load.state('appearance').loading, false);
    assert.deepEqual(renders, ['steam']);
});

test('switching pages while requests are in flight refreshes only the current page', async () => {
    const { load, renders, select, settle } = setup();
    select('hotwater');
    await settle('workflow', 'de1', 'machineInfo');
    assert.equal(load.state('hotwater').loading, true);
    assert.equal(load.state('flush').loading, false);
    assert.equal(load.state('calib_voltage').loading, true);
    await settle('rea');
    assert.deepEqual(renders, ['hotwater']);
    select('calib_voltage');
    await settle('de1Advanced');
    assert.deepEqual(renders, ['hotwater', 'calib_voltage']);
});

test('a failed required read is retryable without waiting for or restarting pending requests', async () => {
    const { load, renders, requests, settle } = setup();
    const skins = requests.allSkins;
    requests.workflow.reject(new Error('offline'));
    await settle('de1', 'machineInfo');
    assert.equal(load.state('steam').error, 'offline');
    assert.equal(load.state('watertank').error, null);
    const retry = load.retry();
    assert.equal(load.state('steam').loading, true);
    assert.equal(requests.allSkins, skins);
    await settle('workflow');
    await retry;
    assert.equal(load.state('steam').error, null);
    assert.deepEqual(renders, ['steam', 'steam']);
});

test('machine information offers retry on failure without disabling the firmware fallback', async () => {
    const { load, requests, settle } = setup();
    requests.machineInfo.reject(new Error('offline'));
    await settle('de1', 'workflow');
    assert.equal(load.state('machineinfo').error, 'offline');
    assert.equal(load.state('firmware').error, null);
    assert.equal(load.state('steam').error, null);
    assert.equal(load.settled, false);
    await settle('rea', 'de1Advanced', 'skinInfo', 'appInfo', 'allSkins');
    assert.equal(load.settled, true);
});

test('missing machine values block only dependent controls', async () => {
    const { load, requests, settle } = setup();
    requests.de1.resolve(null);
    requests.de1Advanced.reject(new Error('unavailable'));
    await settle('rea', 'workflow', 'machineInfo');
    assert.ok(load.state('steam').error);
    assert.equal(load.state('calib_voltage').error, 'unavailable');
    assert.equal(load.state('theme').error, null);
});

test('leaving Settings prevents late requests from publishing or repainting', async () => {
    const { load, renders, values, settle } = setup();
    load.dispose();
    await settle('de1', 'workflow', 'machineInfo');
    assert.deepEqual(renders, []);
    assert.deepEqual(values, []);
});
