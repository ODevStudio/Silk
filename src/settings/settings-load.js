const dependencies = {
    rea: ['rea', 'appInfo'],
    quickadjustments: ['rea'],
    flowmultiplier: ['rea'],
    ble_machine: ['rea'],
    ble_scale: ['rea'],
    de1: ['de1'],
    fanthreshold: ['de1'],
    calib_fan: ['de1'],
    watertank: ['de1'],
    flush: ['de1', 'workflow'],
    steam: ['de1', 'workflow', 'machineInfo'],
    hotwater: ['de1', 'workflow', 'rea'],
    'hot water': ['de1', 'workflow', 'rea'],
    usbchargermode: ['de1', 'rea'],
    machineinfo: ['machineInfo'],
    firmware: ['machineInfo'],
    firmwareupdate: ['machineInfo'],
    de1advanced: ['de1Advanced'],
    calib_refillkit: ['de1Advanced'],
    calib_voltage: ['de1Advanced'],
    skin: ['skinInfo', 'allSkins'],
    appearance: ['skinInfo', 'allSkins']
};

function sourcesFor(category) {
    return Object.prototype.hasOwnProperty.call(dependencies, category) ? dependencies[category] : [];
}

function required(category, key) {
    if (key === 'appInfo') return false;
    if (key === 'machineInfo') return category === 'machineinfo';
    return !(category === 'flush' && key === 'workflow');
}

export function createSettingsLoad(readers, publish, activeCategory, render) {
    const pending = new Set();
    const errors = new Map();
    let disposed = false;

    function state(category) {
        const keys = sourcesFor(category);
        const failed = keys.find(key => errors.has(key) && required(category, key));
        return { loading: keys.some(key => pending.has(key)), error: errors.get(failed) ?? null };
    }

    async function read(key) {
        let value = null;
        try {
            value = await readers[key]();
            if (value == null) throw new Error('Failed to load settings');
        } catch (error) {
            errors.set(key, error?.message || 'Failed to load settings');
        }
        if (disposed) return;
        pending.delete(key);
        publish(key, value);
        const category = activeCategory();
        if (sourcesFor(category).includes(key) && !state(category).loading) render(category);
    }

    function run(keys) {
        if (disposed) return Promise.resolve();
        for (const key of keys) {
            pending.add(key);
            errors.delete(key);
        }
        return Promise.all(keys.map(read));
    }

    return {
        start: () => run(Object.keys(readers)),
        retry: () => run([...errors.keys()]),
        get settled() { return pending.size === 0; },
        state,
        dispose() { disposed = true; }
    };
}
