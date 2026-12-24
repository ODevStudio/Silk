export function draftAt({ min, max, step }, value, offset) {
    const ticks = Math.round((value - min) / step + offset);
    return Math.max(min, Math.min(max, Number((min + ticks * step).toFixed(3))));
}

export function inRange(field, value) {
    return Number.isFinite(value) && value === draftAt(field, value, 0);
}

export function presetsFor(field, values) {
    const valid = values.filter(v => typeof v === 'number' || (typeof v === 'string' && v.trim()))
        .map(Number).filter(n => inRange(field, n));
    return [...new Set(valid)].slice(0, 6).sort((a, b) => a - b);
}

export function rulerTicks(field, value) {
    const anchor = Math.round((value - field.min) / field.step);
    const base = Math.round(field.min / field.step);
    const interval = field.step === 1 ? 5 : 10;
    const ticks = [];
    for (let i = anchor - 40; i <= anchor + 40; i++) {
        const tick = Number((field.min + i * field.step).toFixed(3));
        if (tick >= field.min && tick <= field.max) {
            ticks.push({ value: tick, major: (base + i) % interval === 0, index: i });
        }
    }
    return ticks;
}

export const ranges = {
    'dose-in': [0, 30, .1, 'Dose', 'g', [16, 18, 19, 20, 22]],
    'drink-out': [0, 2000, .1, 'Drink', 'g', [30, 36, 40, 45, 54]],
    'grind': [0, 9999, .1, 'Grind', '', []],
    'temperature': [0, 105, 1, 'Brew', 'C', [88, 90, 92, 93, 94, 96]],
    'steam-duration': [0, 255, 1, 'Steam Duration', 's', [15, 30, 45, 60]],
    'milk-stop': [30, 80, 1, 'MILK STOP', 'C', [55, 60, 65, 70]],
    'steam-flow': [.4, 2.5, .1, 'Steam Flow', 'ml/s', [.5, 1, 1.5, 2]],
    'flush': [0, 255, 1, 'Flush', 's', [3, 5, 10, 15, 20]],
    'hot-water-vol': [0, 255, 1, 'Hot Water Volume', 'ml', [50, 100, 150, 200]],
    'hot-water-temp': [0, 100, 1, 'Hot Water Temp', 'C', [75, 80, 85, 92]]
};
