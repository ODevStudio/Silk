import { setReadingText as setText } from './reading-text.js';
import { changeDashboard, motionReduced } from './silk-motion.js';

export function clockTime(now) {
    return String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
}

export function stopSlot(state, previous) {
    switch (state) {
        case 'espresso':
        case 'skipStep': return 'coffee';
        case 'hotWater': return 'water';
        case 'steam':
        case 'steamRinse': return 'steam';
        case 'busy': return previous || 'flush';
        case 'flush':
        case 'cleaning':
        case 'descaling':
        case 'calibration':
        case 'selfTest':
        case 'airPurge': return 'flush';
        default: return null;
    }
}

export function updateGhcStopButton(state) {
    const stop = document.getElementById('ghc-stop-btn');
    if (!stop) return;
    const previous = stop.hidden ? null : stop.dataset.slot;
    const slot = stopSlot(state, previous);
    if (slot === previous) return;
    const action = slot && document.getElementById('ghc-' + slot + '-btn');
    const restore = previous && document.getElementById('ghc-' + previous + '-btn');
    const focused = document.activeElement;
    if (restore) restore.hidden = false;
    if (action) {
        action.before(stop);
        action.hidden = true;
        stop.dataset.slot = slot;
    }
    stop.hidden = !action;
    stop.parentElement.classList.toggle('silk-running', !!action);
    if (focused === action || focused === stop) {
        (action ? stop : restore)?.focus({ preventScroll: true });
    }
}

export function stageWindow(count, index) {
    if (!Number.isInteger(index) || index < 0 || index >= count) return [];
    const first = Math.max(0, Math.min(index - 1, count - 4));
    return Array.from({ length: Math.min(count, 4) }, (_, i) => first + i);
}

export function stockStepName(step, translate) {
    if (typeof step?.name !== 'string') return '';
    const name = step.name;
    const key = name.toLowerCase();
    if (key === 'preinfusion') return translate('Preinfusion');
    if (step.pump === 'pressure') {
        if (key === 'rise') return translate('Pressure rise');
        if (key === 'hold') return translate('Pressure Hold');
        if (key === 'decline') return translate('Pressure Decline');
    }
    return name;
}

export function isBrewSample(sample) {
    const { state, substate } = sample?.state ?? {};
    return state === 'espresso' && (substate === 'preinfusion' || substate === 'pouring');
}

export function nextStage(previous, sample, weight) {
    if (!isBrewSample(sample)) return null;
    const { profileFrame: index, groupTemperature: temp, pressure, timestamp } = sample;
    const now = new Date(timestamp).getTime();
    if (!Number.isInteger(index) || index < 0 || timestamp == null || !Number.isFinite(now)) return null;
    const prior = previous && previous.index <= index && previous.started <= now ? previous : null;
    const current = prior?.index === index ? prior : null;
    const started = current?.started ?? now;
    const startWeight = current ? current.startWeight : weight;
    const durations = current?.durations ?? (prior
        ? { ...prior.durations, [prior.index]: (now - prior.started) / 1000 }
        : {});
    return {
        index, started, startWeight, durations, seconds: (now - started) / 1000,
        startPressure: current?.startPressure ?? (Number.isFinite(pressure) ? pressure : null),
        minTemp: Number.isFinite(temp) ? Math.min(current?.minTemp ?? temp, temp) : current?.minTemp ?? null,
        maxTemp: Number.isFinite(temp) ? Math.max(current?.maxTemp ?? temp, temp) : current?.maxTemp ?? null,
        weightChange: Number.isFinite(startWeight) && Number.isFinite(weight) ? weight - startWeight : null
    };
}

function targetText(step) {
    const unit = step?.pump === 'flow' ? ' ml/s' : step?.pump === 'pressure' ? ' bar' : null;
    const value = unit && step[step.pump];
    return value != null && Number.isFinite(Number(value)) ? Number(value) + unit : '--';
}

function stageValues(stage, sample, formatTemp) {
    if (!stage) return ['--', '--', '--'];
    const { startPressure, minTemp, maxTemp, weightChange } = stage;
    const pressure = Number.isFinite(sample.pressure) && startPressure != null
        ? startPressure.toFixed(1) + ' \u2192 ' + sample.pressure.toFixed(1) + ' bar' : '--';
    const low = formatTemp(minTemp);
    const high = formatTemp(maxTemp);
    const range = low === high ? high : low.slice(0, -2) + '\u2013' + high;
    const delta = weightChange == null ? '--' : (weightChange >= .05 ? '+' : '') + weightChange.toFixed(1) + ' g';
    return [pressure, minTemp == null ? '--' : range, delta];
}

function renderDetails(container, translate, target, animate) {
    const previous = container.lastElementChild;
    const list = document.createElement('dl');
    const cells = [];
    for (const [key, label] of [['target', 'Target'], ['pressure', 'Pressure'], ['puck', 'Puck'], ['weight', 'Weight']]) {
        const metric = document.createElement('div');
        const title = document.createElement('dt');
        title.textContent = (key === 'weight' ? '\u0394 ' : '') + translate(label);
        const value = document.createElement('dd');
        value.dataset.phaseValue = key;
        cells.push(value);
        metric.append(title, value);
        list.append(metric);
    }
    cells[0].textContent = target;
    if (previous && animate) {
        previous.setAttribute('aria-hidden', 'true');
        container.replaceChildren(previous, list);
        const exit = previous.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(-40px)' }],
            { duration: 150, easing: 'ease-in', fill: 'forwards' });
        exit.onfinish = () => previous.remove();
        list.animate([{ opacity: 0, transform: 'translateX(60px)' }, { opacity: 1, transform: 'none' }],
            { delay: 110, duration: 320, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });
    } else {
        container.replaceChildren(list);
    }
    return cells.slice(1);
}

export function initBrewFocus(formatTemp) {
    const main = document.getElementById('main-page');
    const toggle = document.getElementById('silk-focus-btn');
    const stages = document.getElementById('silk-stages');
    const track = stages.querySelector('ol');
    const details = stages.querySelector('.silk-stage-details');
    let lastSteps;
    let lastIndex;
    let lastLanguage;
    let timer;
    let values;

    function focus(on) {
        main.classList.toggle('silk-focus', on);
        toggle.setAttribute('aria-pressed', String(on));
    }
    toggle.onclick = () => changeDashboard(main, () => focus(!main.classList.contains('silk-focus')));

    function reset() {
        lastSteps = lastIndex = timer = values = null;
        track.replaceChildren();
        details.replaceChildren();
        stages.hidden = true;
    }

    function showStep({ steps, stock, sample, stage }, translate) {
        const index = sample.profileFrame;
        const indices = stageWindow(steps?.length ?? 0, index);
        if (!indices.length) return reset();
        const moving = lastIndex != null && index !== lastIndex && main.classList.contains('silk-focus') &&
            !main.classList.contains('chart-zoomed') && !motionReduced();
        const shift = moving && indices[0] !== stageWindow(steps.length, lastIndex)[0];
        stages.hidden = false;
        track.style.setProperty('--count', indices.length);
        track.style.setProperty('--position', indices.indexOf(index));
        if (track.children.length !== indices.length) track.replaceChildren();
        for (const [position, i] of indices.entries()) {
            const step = steps[i] || {};
            let cell = track.children[position];
            if (!cell) {
                cell = document.createElement('li');
                cell.append(document.createElement('small'), document.createElement('span'), document.createElement('strong'));
                track.append(cell);
            }
            const [number, time, name] = cell.children;
            if (i === index) {
                cell.setAttribute('aria-current', 'step');
                timer = time;
            } else {
                cell.removeAttribute('aria-current');
                const seconds = stage?.durations[i];
                setText(time, seconds == null ? targetText(step) : seconds.toFixed(1) + ' s');
            }
            cell.classList.toggle('silk-complete', stage?.durations[i] != null);
            setText(number, String(i + 1));
            setText(name, (stock ? stockStepName(step, translate) : step.name) || translate('Step'));
            if (shift) cell.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }],
                { duration: 420, easing: 'cubic-bezier(.2,.8,.25,1)' });
        }
        values = renderDetails(details, translate, targetText(steps[index]), moving);
    }

    return {
        setLive(active) {
            changeDashboard(main, () => {
                document.getElementById('silk-readings').hidden = !active;
                document.getElementById('shot-settings').classList.toggle('silk-pulling', active);
                toggle.hidden = !active;
                toggle.title = toggle.getAttribute('aria-label');
                focus(active);
                if (!active) reset();
            });
        },
        update(frame, translate) {
            const { steps, sample, stage } = frame;
            const index = sample.profileFrame;
            const language = document.documentElement.lang;
            if (steps !== lastSteps || index !== lastIndex || language !== lastLanguage) {
                showStep(frame, translate);
                lastSteps = steps;
                lastIndex = index;
                lastLanguage = language;
            }
            if (!values) return;
            setText(timer, stage ? stage.seconds.toFixed(1) + ' s' : '--');
            stageValues(stage, sample, formatTemp).forEach((value, i) => setText(values[i], value));
        }
    };
}
