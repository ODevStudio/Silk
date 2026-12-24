// The dial-in strip of the full-screen ("zoomed") chart layout.
import { getTranslation } from './i18n.js';

const FIELDS = [
    { key: 'Grind', id: 'grind-value' },
    { key: 'Dose', id: 'dose-in-value' },
    { key: 'Drink', id: 'drink-out-value' },
    { key: 'Brew', id: 'temp-value' },
    { key: 'Steam time', id: 'steam-duration-value' },
    { key: 'Steam Flow', id: 'steam-flow-value', unit: ' ml/s' },
    { key: 'Hot Water', id: 'hot-water-vol-value' },
    { key: 'Water temp', id: 'hot-water-temp-value' },
    { key: 'Flush', id: 'flush-value' },
];

let observers = [];
let pending = 0;

function render() {
    const strip = document.getElementById('zoom-dialin');
    if (!strip) return;
    strip.replaceChildren(...FIELDS.flatMap(field => {
        const source = document.getElementById(field.id);
        const value = source?.textContent?.trim();
        if (!value) return [];
        const label = document.createElement('span');
        label.className = 'zoom-dialin-label';
        const key = source.dataset?.i18nLabel === 'Milk Temp' ? 'Milk Temp' : field.key;
        label.dataset.i18nKey = key;
        label.textContent = getTranslation(key);
        const data = document.createElement('span');
        data.className = 'zoom-dialin-value';
        data.textContent = value + (field.unit || '');
        const pair = document.createElement('span');
        pair.className = 'zoom-dialin-pair';
        pair.append(label, data);
        return [pair];
    }));
}

// Several nodes can change in one tile write; coalesce to one repaint per frame.
function scheduleRender() {
    if (pending) return;
    pending = requestAnimationFrame(() => { pending = 0; render(); });
}

/** Build the strip and keep it in step until stopZoomDialIn(). Idempotent. */
export function startZoomDialIn() {
    stopZoomDialIn();
    render();
    for (const { id } of FIELDS) {
        const element = document.getElementById(id);
        if (!element) continue;
        const observer = new MutationObserver(scheduleRender);
        observer.observe(element, { characterData: true, childList: true, subtree: true });
        observers.push(observer);
    }
}

/** Drop the observers and empty the strip. Safe to call when not started. */
export function stopZoomDialIn() {
    for (const observer of observers) observer.disconnect();
    observers = [];
    if (pending) { cancelAnimationFrame(pending); pending = 0; }
    document.getElementById('zoom-dialin')?.replaceChildren();
}
