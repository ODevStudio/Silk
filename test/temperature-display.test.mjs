import test from 'node:test';
import assert from 'node:assert/strict';
import { createTemperatureDisplay } from '../src/modules/temperature-display.js';

function setup() {
    let time = 0;
    let pending = null;
    const paints = [];
    const display = createTemperatureDisplay(values => paints.push(values), {
        now: () => time,
        schedule(fn, delay) {
            assert.equal(pending, null, 'only one timer');
            pending = { fn, at: time + delay };
            return 0;
        },
        cancel(id) {
            assert.equal(id, 0);
            pending = null;
        },
    });
    function tick(ms) {
        time += ms;
        if (pending && time >= pending.at) {
            const { fn } = pending;
            pending = null;
            fn();
        }
    }
    function send(temp, state = 'idle', substate = 'idle', extra = {}) {
        display.update({
            state: { state, substate },
            mixTemperature: temp, groupTemperature: temp + 1, steamTemperature: temp + 2,
            ...extra,
        });
    }
    return { display, send, tick, paints, deadline: () => pending?.at };
}

test('idle paints immediately, then delivers the latest complete sample even if the feed stops', () => {
    const { send, tick, paints, deadline } = setup();
    send(10);
    tick(550);
    send(11);
    tick(449);
    send(12);
    assert.deepEqual(paints, [{ mix: 10, group: 11, steam: 12 }]);
    assert.equal(deadline(), 1000);
    tick(1);
    assert.deepEqual(paints[1], { mix: 12, group: 13, steam: 14 });
    assert.equal(deadline(), undefined);
    tick(1500);
    send(15);
    assert.equal(paints[2].mix, 15);
});

test('settled temperatures need no timer; reverting a pending change cancels it', () => {
    const { send, tick, paints, deadline } = setup();
    send(90);
    tick(500);
    send(90);
    assert.equal(deadline(), undefined);
    send(90, 'idle', 'idle', { steamTemperature: 150 });
    assert.equal(deadline(), 1000);
    send(90);
    assert.equal(deadline(), undefined);
    tick(500);
    send(90, 'idle', 'idle', { groupTemperature: 89 });
    assert.equal(paints[1].group, 89);
});

test('only idle/idle waits; transitions cancel the old reading and return to idle immediately', () => {
    for (const [state, substate] of [
        ['espresso', 'pouring'], ['steam', 'idle'], ['error', 'idle'], ['hotWater', 'idle'],
        ['idle', 'preparingForShot'], ['idle', 'preinfusion'], ['idle', null], ['heating', 'idle'],
    ]) {
        const { send, tick, paints, deadline } = setup();
        send(1);
        send(2);
        send(3, state, substate);
        send(4, state, substate);
        send(5);
        assert.equal(deadline(), undefined);
        tick(1200);
        assert.deepEqual(paints.map(x => x.mix), [1, 3, 4, 5]);
    }
});

test('hide cancels pending work, return paints the newest hidden sample just once', () => {
    const { display, send, tick, paints, deadline } = setup();
    send(1);
    send(2);
    display.setVisible(false);
    assert.equal(deadline(), undefined);
    send(3, 'espresso');
    send(4);
    tick(2000);
    display.flush();
    assert.equal(paints.length, 1);
    display.setVisible(true);
    display.setVisible(true);
    assert.deepEqual(paints.map(x => x.mix), [1, 4]);
});

test('unit changes flush the latest pending sample, without a delayed duplicate', () => {
    const { display, send, tick, paints, deadline } = setup();
    send(1);
    send(2);
    display.flush();
    assert.equal(deadline(), undefined);
    tick(1000);
    assert.deepEqual(paints.map(x => x.mix), [1, 2]);
});

test('disconnect discards queued and hidden samples; first reconnect is immediate', () => {
    const { display, send, tick, paints, deadline } = setup();
    send(1);
    send(2);
    display.disconnect();
    assert.equal(deadline(), undefined);
    display.setVisible(false);
    send(3);
    display.disconnect();
    display.setVisible(true);
    send(4);
    tick(1000);
    assert.deepEqual(paints.map(x => x.mix), [1, 4]);
});
