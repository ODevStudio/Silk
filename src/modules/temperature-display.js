const IDLE_INTERVAL_MS = 1000;

export function createTemperatureDisplay(paint, {
    now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout,
} = {}) {
    let visible = true;
    let latest = null;
    let shown = null;
    let nextPaint = 0;
    let timer = null;

    function clearTimer() {
        if (timer !== null) cancel(timer);
        timer = null;
    }

    function present() {
        clearTimer();
        if (!visible || !latest) return;
        const { state, mixTemperature: mix, groupTemperature: group, steamTemperature: steam } = latest;
        nextPaint = isIdle(state) ? now() + IDLE_INTERVAL_MS : 0;
        shown = { mix, group, steam };
        paint(shown);
    }

    function isIdle(state) {
        return state?.state === 'idle' && state.substate === 'idle';
    }

    function update(sample) {
        latest = sample;
        if (!visible) return;
        if (!isIdle(sample.state) || nextPaint === 0) return present();
        if (sample.mixTemperature === shown.mix && sample.groupTemperature === shown.group &&
            sample.steamTemperature === shown.steam) return clearTimer();
        const remaining = nextPaint - now();
        if (remaining <= 0) return present();
        if (timer === null) timer = schedule(present, Math.ceil(remaining));
    }

    return {
        update,
        flush() {
            if (timer !== null) present();
        },
        setVisible(on) {
            if (on === visible) return;
            visible = on;
            if (on) present();
            else clearTimer();
        },
        disconnect() {
            clearTimer();
            latest = null;
            shown = null;
            nextPaint = 0;
        },
    };
}
