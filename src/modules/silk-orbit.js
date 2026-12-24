import { isActionTailSubstate } from './machine-status-policy.js';
import { isSteamDelivering } from './steam-timer.js';

const valid = n => Number.isFinite(n) && n >= 0;
const positive = n => valid(n) && n > 0;
const limit = n => Math.max(0, Math.min(1, n));
const MAX_FLOW_GAP_MS = 1500;

export function advanceOrbit(previous, sample, milk) {
    const { state: mode, substate } = sample?.state ?? {};
    if (mode !== 'hotWater' && mode !== 'flush' && mode !== 'steam') return null;
    if (isActionTailSubstate(substate)) return null;
    const prior = previous?.mode === mode ? previous : null;
    if (mode === 'steam') {
        return {
            mode, substate, running: isSteamDelivering(mode, substate),
            milk: positive(milk) ? milk : null,
            startMilk: prior?.startMilk ?? (positive(milk) ? milk : null),
            steam: sample.steamTemperature
        };
    }

    const now = sample.timestamp == null ? NaN : new Date(sample.timestamp).getTime();
    if (prior && now < prior.now) return prior;
    const running = substate === 'pouring' || substate === 'preinfusion' ||
        (substate === 'idle' && positive(sample.flow));
    const flow = valid(sample.flow) ? sample.flow : null;
    const step = running && prior?.running ? now - prior.now : 0;
    const elapsed = (prior?.elapsed ?? 0) + (Number.isFinite(step) ? step / 1000 : 0);
    let volume = prior ? prior.volume : 0;
    if (running && (!Number.isFinite(now) || flow == null || step > MAX_FLOW_GAP_MS)) {
        volume = null;
    } else if (volume != null && step > 0) {
        volume += prior.flow * step / 1000;
    }
    return { mode, substate, running, now, flow, elapsed, volume, group: sample.groupTemperature };
}

function metric(label, value, unit, decimals = 1) {
    return { label, value: valid(value) ? value : null, unit, decimals };
}

function volume(value) {
    return { ...metric('Volume', value, 'ml', 0), estimate: true };
}

function timeDial(duration, elapsed) {
    if (!positive(duration) || !valid(elapsed) || elapsed > duration) {
        return { center: metric('Time', elapsed, 's'), goal: null, fraction: null };
    }
    return {
        center: metric('Time left', duration - elapsed, 's'),
        goal: metric('Time', duration, 's', 0),
        fraction: (duration - elapsed) / duration
    };
}

export function orbitReadings(run, settings) {
    if (run.mode === 'hotWater') {
        const target = settings.waterVolume;
        return {
            center: volume(run.volume),
            goal: positive(target) ? metric('Target', target, 'ml', 0) : null,
            fraction: positive(target) && run.volume != null ? limit(run.volume / target) : null,
            left: metric('Target temp.', settings.waterTemp, 'temp', 0),
            right: metric('Flow', run.flow, 'ml/s')
        };
    }
    if (run.mode === 'flush') {
        return {
            ...timeDial(settings.rinseSeconds, run.elapsed),
            left: metric('Group', run.group, 'temp'),
            right: volume(run.volume)
        };
    }
    const { milkTarget, steamElapsed, steamFlow, steamSeconds } = settings;
    const right = metric('Target Flow', steamFlow, 'ml/s');
    if (!positive(milkTarget)) {
        return {
            ...timeDial(steamSeconds, steamElapsed),
            left: metric('Steam temperature', run.steam, 'temp', 0), right
        };
    }
    const start = run.startMilk < milkTarget ? run.startMilk : 0;
    return {
        center: metric('Milk Temp', run.milk, 'temp'),
        goal: metric('Target', milkTarget, 'temp', 0),
        fraction: run.milk == null ? null : limit((run.milk - start) / (milkTarget - start)),
        left: metric('Time', steamElapsed, 's'), right
    };
}

export function createOrbitController(loadView, readSettings, report) {
    let active = null;
    let visible = true;
    let paint;
    let loadState = 'idle';

    function render() {
        if (!active || !visible) return;
        if (paint) {
            paint(active, orbitReadings(active, readSettings()));
        } else if (loadState === 'idle') {
            loadState = 'loading';
            loadView().then(view => {
                paint = view;
                loadState = 'ready';
                render();
            }, error => {
                loadState = 'failed';
                report(error);
            });
        }
    }

    return {
        update(sample, milk) {
            const next = advanceOrbit(active, sample, milk);
            if (next === active) return;
            if (loadState === 'failed' && next?.mode !== active?.mode) loadState = 'idle';
            active = next;
            if (active) render();
            else paint?.(null);
        },
        setVisible(on) {
            visible = on;
            if (on) render();
        }
    };
}
