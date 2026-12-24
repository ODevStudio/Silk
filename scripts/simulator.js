(() => {
    const params = new URLSearchParams(location.search);
    const milkProbe = params.has('milk');
    const benchmark = params.has('benchmark');
    const theme = params.get('theme');
    if (['light', 'dark'].includes(theme)) {
        localStorage.setItem('theme', theme);
        localStorage.setItem('silk.style', params.get('style') === 'satin' ? 'satin' : 'classic');
    }
    localStorage.setItem('theme-decaid', 'dark');
    sessionStorage.setItem('fullscreenPromptDismissed', 'true');
    document.documentElement.dataset.simulator = 'true';
    const devices = [
        { id: 'silk-de1', name: 'MockDe1', type: 'machine', state: 'connected' },
        { id: 'silk-scale', name: 'MockScale', type: 'scale', state: 'connected' }
    ];
    const iso = ms => new Date(ms).toISOString();
    const profiles = [
        ['Adaptive', 8, 4, 8.6, 5.2],
        ['Blooming', 13, 6, 8, 8],
        ['Turbo', 5, 7, 6, 4],
        ['Gentle and sweet', 9, 3, 5.5, 3],
        ['Classic lever', 4, 5, 9.5, 2],
        ['London', 10, 4, 8, 3]
    ].map(([title, wet, flow, pressure, end], i) => ({
        id: 'demo-' + i, visibility: 'visible', isDefault: true,
        metadata: { targetDoseWeight: [18, 19, 16, 18, 20, 18][i] },
        profile: { title, author: 'Silk Simulator', beverage_type: 'espresso',
            target_weight: [36, 44, 48, 40, 35, 36][i], target_volume: 60, tank_temperature: 0,
            steps: [
                { name: 'Preinfusion', pump: 'flow', seconds: wet, flow },
                { name: 'Rise', pump: 'pressure', seconds: 4, pressure, transition: 'smooth' },
                { name: 'Hold', pump: 'pressure', seconds: 6, pressure },
                { name: 'Decline', pump: 'pressure', seconds: 13, pressure: end, transition: 'smooth' }
            ].map(step => ({ temperature: [93, 94, 92, 91, 94, 93][i], transition: 'fast', ...step })) }
    }));
    if (benchmark) {
        const originals = profiles.length;
        for (let i = originals; i < 100; i++) {
            const record = structuredClone(profiles[i % originals]);
            record.id = 'batch-' + i;
            record.profile.title = 'Recipe ' + String((i * 71) % 997).padStart(3, '0');
            profiles.push(record);
        }
    }
    const recipe = ({ profile, id }) => ({
        id, profile, profileId: id,
        context: { targetDoseWeight: 18, targetYield: 36, grinderSetting: '14.5' },
        doseData: { doseIn: 18, drinkOut: 36 }, grinderData: { setting: '14.5' },
        steamSettings: { duration: 35, flow: 1.2, targetTemperature: 155, stopAtTemperature: milkProbe ? 62 : 0 },
        hotWaterData: { volume: 120, targetTemperature: 90, flow: 5 },
        rinseData: { duration: 5, flow: 6 }
    });
    let workflow = recipe(profiles[0]);
    let state = 'idle';
    let start = 0;
    const clamp = x => Math.max(0, Math.min(1, x));
    const ramp = x => (1 - Math.cos(Math.PI * clamp(x))) / 2;
    function sample(t, time, profile, active = 'espresso') {
        const [pre, rise, , tail] = profile.steps;
        const s = t - pre.seconds;
        const pressure = rise.pressure + (tail.pressure - rise.pressure) * clamp((s - 10) / 13);
        const timestamp = iso(time);
        const weight = 36 * clamp((s + 1) / 24) ** 1.22;
        const weightFlow = s < -1 ? 0 : 1.83 * clamp((s + 1) / 24) ** 0.22 + .06 * Math.sin(s * 2);
        const noise = Math.sin(t * 3.8) * .047 + Math.sin(t * 8) * .028;
        return {
            machine: {
                timestamp, state: { state: active, substate: active === 'espresso' ? (s < 0 ? 'preinfusion' : 'pouring') : 'ready' },
                profileFrame: s < 0 ? 0 : s < 4 ? 1 : s < 10 ? 2 : 3,
                pressure: pressure * ramp((s + 1) / 5) + 1.6 * ramp(t / pre.seconds) * (1 - ramp((s + 1) / 5)) + noise,
                flow: pre.flow * ramp(t / 1.6) * (1 - ramp((s + 2) / 5)) + weightFlow * 1.4 + noise,
                targetPressure: s < 0 ? 0 : pressure * clamp(s / 4),
                targetFlow: s < 0 ? pre.flow : 0,
                mixTemperature: 93.2, groupTemperature: 92.8 - 19 * Math.exp(-t / 3.2) + noise * 3,
                targetGroupTemperature: 93, targetMixTemperature: 93,
                steamTemperature: 154, weightFlow, volume: t * 1.8
            },
            scale: { timestamp, weight, weightFlow }
        };
    }
    const shots = profiles.slice(0, 5).map((record, i) => {
        const time = Date.now() - 300000 - i * 3600000;
        const duration = record.profile.steps[0].seconds + 23;
        return { id: 'example-' + i, timestamp: iso(time), workflow: recipe(record), duration, annotations: {},
            measurements: Array.from({ length: duration * 5 + 1 }, (_, n) => sample(n / 5, time + n * 200, record.profile)) };
    });
    const sockets = new Set();
    function broadcast(socket, data) {
        socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) }));
    }
    function reading() {
        const now = Date.now();
        const t = (now - start) / 1000;
        if (state === 'espresso' && t > workflow.profile.steps[0].seconds + 23) state = 'idle';
        const steam = state === 'steam';
        const water = state === 'hotWater';
        if (steam || water || state === 'flush') {
            const config = steam ? workflow.steamSettings : water ? workflow.hotWaterData : workflow.rinseData;
            const milk = milkProbe && steam ? Math.min(80, 24 + 1.6 * t) : 24;
            const duration = water ? config.volume / config.flow : config.duration;
            if ((duration > 0 && t >= duration) || (steam && config.stopAtTemperature > 0 && milk >= config.stopAtTemperature)) {
                state = 'idle';
            } else {
                const frame = sample(0, now, workflow.profile, state);
                frame.milk = milk;
                Object.assign(frame.machine, {
                    state: { state, substate: 'pouring' }, flow: config.flow + .08 * Math.sin(t * 3),
                    groupTemperature: 93.2 - .7 * ramp(t / 5), targetFlow: config.flow,
                    targetMixTemperature: water ? config.targetTemperature : 93
                });
                return frame;
            }
        }
        return sample(state === 'espresso' ? t : 0, now, workflow.profile, state);
    }
    const settings = { targetSteamTemperature: 155, targetSteamDuration: 35, targetSteamFlow: 1.2 };
    window.WebSocket = class {
        static OPEN = 1;
        static CLOSED = 3;
        static CONNECTING = 0;
        static CLOSING = 2;
        readyState = 0;
        constructor(url) {
            this.url = url;
            this.path = new URL(url).pathname.split('/ws/v1/')[1];
            sockets.add(this);
            queueMicrotask(() => {
                if (!sockets.has(this)) return;
                this.readyState = 1;
                this.onopen?.(new Event('open'));
                const initial = {
                    devices: { devices, connectionStatus: { phase: 'connected' } },
                    'machine/waterLevels': { currentLevel: 42, refillLevel: 8 },
                    'machine/shotSettings': settings
                }[this.path];
                if (initial) broadcast(this, initial);
            });
        }
        send() {}
        close() {
            sockets.delete(this);
            this.readyState = 3;
        }
    };
    let recording = null;
    setInterval(() => {
        const { machine, scale, milk = 24 } = reading();
        for (const socket of sockets) {
            if (socket.path === 'machine/snapshot') broadcast(socket, machine);
            if (socket.path === 'scale/snapshot') broadcast(socket, scale);
            if (milkProbe && socket.path === 'sensors/milk/snapshot') broadcast(socket, { temperature: milk });
        }
        if (!params.has('saveShot')) return;
        if (state === 'espresso') {
            recording ??= { id: 'recording-' + start, timestamp: machine.timestamp, workflow, measurements: [] };
            recording.measurements.push({ machine, scale });
        } else if (recording) {
            recording.duration = (Date.parse(recording.measurements.at(-1).machine.timestamp) - Date.parse(recording.timestamp)) / 1000;
            shots.unshift(recording);
            recording = null;
        }
    }, benchmark ? 67 : 200);
    const store = new Map();
    function merge(base, patch) {
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
        const result = { ...base };
        for (const [key, value] of Object.entries(patch)) {
            if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
            result[key] = merge(result[key], value);
        }
        return result;
    }
    const local = window.fetch.bind(window);
    window.fetch = async (input, options = {}) => {
        const url = new URL(input.url ?? input, location.href);
        if (url.origin === location.origin) return local(input, options);
        const path = url.pathname.split('/api/v1/')[1];
        const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
        const notFound = () => new Response('{}', { status: 404 });
        if (!path) return notFound();
        if (path === 'workflow') {
            if (options.method === 'PUT') workflow = merge(workflow, JSON.parse(options.body));
            return json(workflow);
        }
        if (path.startsWith('machine/state/')) {
            state = path.split('/').pop();
            start = Date.now();
            return json(reading().machine);
        }
        if (path.startsWith('store/')) {
            if (path.split('/').length === 2) {
                const entries = [...store].filter(([key]) => key.startsWith(path + '/'))
                    .map(([key, value]) => [key.slice(path.length + 1), value]);
                return json(url.searchParams.get('full') === '1' ? Object.fromEntries(entries) : entries.map(([key]) => key));
            }
            if (options.method === 'DELETE') return store.delete(path) ? json({}) : notFound();
            if (['PUT', 'POST'].includes(options.method)) store.set(path, JSON.parse(options.body));
            return store.has(path) ? json(store.get(path)) : notFound();
        }
        if (path === 'shots') {
            const items = shots.map(({ measurements, ...rest }) => rest);
            return json({ items, total: items.length, hasMore: false });
        }
        if (path === 'shots/latest') return json(shots[0]);
        if (path.startsWith('shots/')) return json(shots.find(s => path === 'shots/' + s.id) ?? {});
        const responses = {
            'machine/info': { GHC: params.has('ghc'), model: milkProbe ? 'Bengle' : 'DE1', extra: {} },
            'machine/state': reading().machine, 'machine/settings': settings,
            'machine/shotSettings': settings, 'machine/settings/advanced': {},
            'scale/info': devices[1], profiles, devices, plugins: [],
            sensors: milkProbe ? [{ id: 'milk', info: { name: 'Bengle Milk Probe' } }] : [],
            settings: { themeMode: 'dark', gatewayMode: 'full', simulatedDevices: ['MockDe1', 'MockScale'] },
            'display/wakelock': {}, 'machine/heartbeat': {}, 'app/info': { version: 'Simulated' }
        };
        return Object.hasOwn(responses, path) ? json(responses[path]) : notFound();
    };
})();
