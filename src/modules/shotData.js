import { logger } from './logger.js';
import { getTempUnit, celsiusToFahrenheit } from './units.js';
import { fitTextToWidth } from './i18n.js';
import { fitShapeKey } from './text-fit.js';
import { measure } from './perf-probe.js';
import { setReadingText as updateText } from './reading-text.js';
import { appendShotSample, createShotSamples } from './shot-samples.js';

// Holds the raw data for the current shot
let currentShot = {};
let paintedSamples = 0;

// Function to get DOM element references fresh each time
function getElements() {
    return {
        pi: {
            time: document.getElementById('shot-data-pi-time'),
            weight: document.getElementById('shot-data-pi-weight'),
            volume: document.getElementById('shot-data-pi-volume'),
            temp: document.getElementById('shot-data-pi-temp'),
            flow: document.getElementById('shot-data-pi-flow'),
            pressure: document.getElementById('shot-data-pi-pressure'),
        },
        ex: {
            time: document.getElementById('shot-data-ex-time'),
            weight: document.getElementById('shot-data-ex-weight'),
            volume: document.getElementById('shot-data-ex-volume'),
            temp: document.getElementById('shot-data-ex-temp'),
            flow: document.getElementById('shot-data-ex-flow'),
            pressure: document.getElementById('shot-data-ex-pressure'),
        },
        total: {
            time: document.getElementById('shot-data-total-time'),
            weight: document.getElementById('shot-data-total-weight'),
            volume: document.getElementById('shot-data-total-volume'),
            ratio: document.getElementById('shot-data-total-ratio'),
        }
    };
}

// --- UTILITY FUNCTIONS ---
const ARROW = '\u2192';
const fittedShapes = new WeakMap();

function fitRange(element, shape) {
    const nodes = shape.split(ARROW).map(part => document.createTextNode(part));
    const children = [nodes[0]];
    for (let i = 1; i < nodes.length; i++) {
        const arrow = document.createElement('span');
        arrow.className = 'range-arrow';
        arrow.textContent = ARROW;
        children.push(arrow, nodes[i]);
    }
    element.replaceChildren(...children);
    measure('sdFit', () => fitTextToWidth(element));
    const range = { shape, nodes };
    fittedShapes.set(element, range);
    return range;
}

function updateRangeText(element, value) {
    if (!element || element.textContent === value) return;
    const shape = fitShapeKey(value);
    let range = fittedShapes.get(element);
    if (range?.shape !== shape || range.nodes[0] !== element.firstChild) {
        range = fitRange(element, shape);
    }
    const parts = value.split(ARROW);
    for (let i = 0; i < parts.length; i++) {
        const node = range.nodes[i];
        if (node.data !== parts[i]) node.data = parts[i];
    }
}

function formatTemperatureRange({ minTemp, maxTemp }) {
    const fahrenheit = getTempUnit() === 'F';
    const min = (fahrenheit ? celsiusToFahrenheit(minTemp) : minTemp).toFixed(0);
    const max = (fahrenheit ? celsiusToFahrenheit(maxTemp) : maxTemp).toFixed(0);
    if (min === max) return min;
    return `${min}${ARROW}${max}`;
}

function formatStartPeakEnd(first, highest, last) {
    if (!Number.isFinite(first) || !Number.isFinite(last)) return '-';
    const start = first.toFixed(1);
    const end = last.toFixed(1);
    const peak = highest.toFixed(1);
    if (start === end) return start;
    if (peak === start || peak === end) return `${start}${ARROW}${end}`;
    return `${start}${ARROW}${peak}${ARROW}${end}`;
}

function renderRanges(elements, range, { flows, pressures }, start, end) {
    updateRangeText(elements.temp, formatTemperatureRange(range));
    updateRangeText(elements.flow, formatStartPeakEnd(flows[start], range.maxFlow, flows[end]) + ' ');
    updateRangeText(elements.pressure, formatStartPeakEnd(pressures[start], range.maxPressure, pressures[end]));
}

function updateTempHeader() {
    const unit = getTempUnit() === 'F' ? '°F' : '°C';
    for (const header of document.querySelectorAll('[data-phase-temperature]')) updateText(header, unit);
}

// --- CORE LOGIC ---

export function clearShotData() {
    logger.info('Clearing shot data table.');
    currentShot = createShotSamples();
    paintedSamples = 0;

    const elements = getElements();
    for (const phase of Object.values(elements)) {
        for (const element of Object.values(phase)) {
            if (!element) continue;
            fittedShapes.delete(element);
            element.style.removeProperty('font-size');
            updateText(element, '-');
        }
    }
    updateTempHeader();
}

// Re-render the shot-data table's temperature column in the newly chosen
// unit, without waiting for the next sample.
document.addEventListener('streamline:unitchange', () => {
    updateTempHeader();
    if (!paintSuspended && currentShot.timestamps?.length) calculateAndRender(currentShot);
});

// Set while the user reviews a past shot (history.js owns it). Live frames keep
// accumulating into currentShot -- the stop toast and totals still read true --
// but the panel stays on the shot they picked instead of the running one.
// Gated at the two LIVE paint calls, not inside calculateAndRender: that one is
// also how renderPastShot() draws the reviewed shot itself.
let paintSuspended = false;
export function setPaintSuspended(on) {
    paintSuspended = !!on;
    if (paintSuspended) paintedSamples = 0;
}

function renderYield(shotData, lastIndex, exTime) {
    const total = shotData.finalWeight ?? shotData.weights[lastIndex];
    if (exTime > 0) {
        const pi = shotData.weights[shotData.preinfusionEndIndex];
        const weight = total != null && pi != null ? total - pi : null;
        updateText(document.getElementById('shot-data-ex-weight'), Number.isFinite(weight) ? weight.toFixed(1) : '-');
    }
    const dose = shotData === currentShot
        ? parseFloat(document.getElementById('dose-in-value')?.textContent)
        : Number(shotData.dose);
    updateText(document.getElementById('shot-data-total-weight'), Number.isFinite(total) ? total.toFixed(1) : '-');
    updateText(document.getElementById('shot-data-total-ratio'), Number.isFinite(total) && dose > 0
        ? '1:' + (total / dose).toFixed(2) : '-');
}

function calculateAndRender(shotData, yieldOnly = false) {
    try {
        if (!shotData || !shotData.timestamps || shotData.timestamps.length === 0) {
            logger.warn('calculateAndRender called with invalid or empty shotData. Aborting render.');
            return;
        }

        const lastIndex = shotData.timestamps.length - 1;
        const piEndIndex = shotData.preinfusionEndIndex !== -1 ? shotData.preinfusionEndIndex : lastIndex;
        const exStartIndex = shotData.preinfusionEndIndex !== -1 ? shotData.preinfusionEndIndex + 1 : -1;
        const exTime = exStartIndex !== -1 ? (shotData.timestamps[lastIndex] - shotData.timestamps[exStartIndex]) / 1000 : 0;
        if (yieldOnly) return measure('sdWrite', () => renderYield(shotData, lastIndex, exTime));

        const elements = getElements();
        const totalTime = (shotData.timestamps[lastIndex] - shotData.timestamps[0]) / 1000;
        const piTime = (shotData.timestamps[piEndIndex] - shotData.timestamps[0]) / 1000;
        const totalVolume = shotData.volumes[lastIndex] || 0;
        const piWeight = shotData.weights[piEndIndex];
        const piVolume = shotData.volumes[piEndIndex] || 0;
        const exVolume = totalVolume - piVolume;

        measure('sdWrite', () => {
            updateText(elements.pi.time, `${Math.round(piTime)}`);
            updateText(elements.pi.weight, Number.isFinite(piWeight) ? piWeight.toFixed(1) : '-');
            updateText(elements.pi.volume, `${piVolume.toFixed(0)}`);
            renderRanges(elements.pi, shotData.pi, shotData, 0, piEndIndex);

            if (exTime > 0) {
                updateText(elements.ex.time, `${Math.round(exTime)}`);
                updateText(elements.ex.volume, `${exVolume.toFixed(0)}`);
                renderRanges(elements.ex, shotData.ex, shotData, exStartIndex, lastIndex);
            }

            updateText(elements.total.time, `${Math.round(totalTime)}`);
            updateText(elements.total.volume, `${totalVolume.toFixed(0)}`);
            renderYield(shotData, lastIndex, exTime);
        });
        if (shotData === currentShot) paintedSamples = shotData.timestamps.length;
    } catch (error) {
        logger.error('Error in calculateAndRender:', error);
    }
}

export function renderPastShot(shotRecord) {
    if (!shotRecord || !shotRecord.measurements) {
        logger.error('Invalid shot record provided to renderPastShot.');
        return;
    }
    clearShotData();
    logger.info('Rendering past shot:', shotRecord.id);

    const pastShotData = createShotSamples();
    pastShotData.dose = shotRecord.annotations?.actualDoseWeight ?? shotRecord.workflow?.context?.targetDoseWeight ?? shotRecord.workflow?.doseData?.doseIn;
    pastShotData.finalWeight = shotRecord.annotations?.actualYield ?? null;

    // Fallback: scan unfiltered measurements for the last non-null scale weight —
    // captures drip-down after pouringDone that the substate filter below would skip.
    if (pastShotData.finalWeight === null) {
        for (let i = shotRecord.measurements.length - 1; i >= 0; i--) {
            const w = shotRecord.measurements[i].scale?.weight;
            if (w !== null && w !== undefined) {
                pastShotData.finalWeight = w;
                break;
            }
        }
    }

    for (const { machine, scale } of shotRecord.measurements) {
        appendShotSample(pastShotData, machine, scale?.weight);
    }

    if (pastShotData.timestamps.length === 0 && shotRecord.measurements.length > 0) {
        logger.warn(`Shot record ${shotRecord.id} contains measurements, but none had valid machine data to process.`);
    }

    calculateAndRender(pastShotData);
}

export function updateShotData(de1Data, scaleWeight) {
    if (!currentShot.timestamps || !appendShotSample(currentShot, de1Data, scaleWeight)) return;
    if (!paintSuspended) calculateAndRender(currentShot);
}

export function getCurrentShot() {
    return currentShot;
}

// Updated from every scale frame regardless of machine substate — captures the
// settled weight after pouringDone that the substate filter in updateShotData drops.
export function setFinalWeight(weight) {
    if (!currentShot.timestamps) return;
    if (weight === null || weight === undefined) return;
    // Scale frames arrive on their own stream, so this runs between machine
    // frames as well as on them: measured on a tablet, the table rendered 370
    // times during a 247-frame shot. A weight that has not moved renders the
    // same numbers, so it is not worth a pass over the table.
    if (weight === currentShot.finalWeight) return;
    currentShot.finalWeight = weight;
    const count = currentShot.timestamps.length;
    if (count > 0 && !paintSuspended) calculateAndRender(currentShot, count === paintedSamples);
}

export function getTotalTime() {
    if (!currentShot.timestamps || currentShot.timestamps.length < 2) return 0;
    return (currentShot.timestamps[currentShot.timestamps.length - 1] - currentShot.timestamps[0]) / 1000;
}
