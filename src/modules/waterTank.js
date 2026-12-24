import { connectWaterLevelsWebSocket } from './api.js';
import { logger } from './logger.js';
import { tankReading } from './tank-level.js';
import { setReadingText } from './reading-text.js';

function getWaterTankUnit() {
    return localStorage.getItem('waterTankUnit') === 'ml' ? 'ml' : 'mm';
}

let lastLevelMm = null;
let lastRefillLevelMm = null;
let tankVolElementRef = null;

function renderLevel() {
    if (!tankVolElementRef) return;
    const { text, fraction, low } = tankReading(lastLevelMm, lastRefillLevelMm, getWaterTankUnit());
    const meter = tankVolElementRef.parentElement;
    setReadingText(tankVolElementRef, text);
    if (meter.style.getPropertyValue('--tank-fill') !== String(fraction)) {
        meter.style.setProperty('--tank-fill', String(fraction));
    }
    meter.classList.toggle('silk-low', low);
}

export function refreshWaterTankUnit() {
    renderLevel();
}

if (typeof window !== 'undefined') {
    window.refreshWaterTankUnit = refreshWaterTankUnit;
}

// setWaterLevelWarning lived here: it POSTed to /de1/waterLevels, a path that has
// not existed since the machine namespace rename, carrying a
// warningThresholdPercentage field the WaterLevels schema has no room for. It had
// no callers, so nothing noticed. Use api.js setWaterLevels(refillLevel) — the
// spec's only supported write to this endpoint.

export function initWaterTankSocket() {
    const tankVolElement = document.getElementById('data-tank-vol');
    if (!tankVolElement) {
        logger.error('Element with id "data-tank-vol" not found.');
        return;
    }
    tankVolElementRef = tankVolElement;

    // Socket ownership (close-before-open on re-init / machine resync) lives in
    // api.js; this module only consumes parsed frames.
    connectWaterLevelsWebSocket((data) => {
        if (data.currentLevel !== undefined) lastLevelMm = data.currentLevel;
        // REA is the source of truth for the refill (alert) level. Mirror it into
        // the localStorage key the settings page reads, so the displayed alert
        // level reflects REA when available instead of drifting from a stale local copy.
        if (Number.isFinite(data.refillLevel) && data.refillLevel >= 0) {
            lastRefillLevelMm = Math.round(data.refillLevel);
            localStorage.setItem('waterRefillLevel', String(lastRefillLevelMm));
        }
        renderLevel();
    });
}
