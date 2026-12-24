import { stripReading, stripBarFraction, STRIP_BAR_MAX } from './plugin-surfaces.js';
import { initBrewFocus, isBrewSample } from './silk-instruments.js';
import { setReadingText } from './reading-text.js';
import { motionReduced } from './silk-motion.js';

let brewFocus;

export function initSilkControls(sidebar, formatTemp) {
    brewFocus = initBrewFocus(formatTemp);
    const phases = document.querySelector('.silk-phases');
    const buttons = Array.from(phases.querySelectorAll('button'));
    phases.onclick = event => {
        const tab = event.target.closest('button');
        if (!tab) return;
        phases.style.setProperty('--phase', buttons.indexOf(tab));
        for (const button of buttons) {
            button.setAttribute('aria-pressed', String(button === tab));
            document.getElementById(button.getAttribute('aria-controls')).hidden = button !== tab;
        }
    };
    for (const row of sidebar.querySelectorAll('[id$="-section"]')) {
        row.addEventListener('click', event => {
            if (event.target.closest('[role=button],button,input,[data-plugin-surface]')) return;
            const mode = row.querySelector('[data-plugin-surface^="mode-value:"]');
            if (mode) {
                if (row.id !== 'flush-section') (mode.querySelector('[role=button]') || mode).click();
                return;
            }
            row.querySelector('[id$="-value"]')?.click();
        });
    }
}

export function liveReadings(frame, start) {
    if (!isBrewSample(frame?.sample)) return null;
    const elapsed = start ? (new Date(frame.sample.timestamp).getTime() - start.getTime()) / 1000 : 0;
    const data = { time: { value: Number.isFinite(elapsed) ? Math.max(0, elapsed) : null } };
    for (const key of ['pressure', 'flow', 'weight', 'weightFlow']) {
        const { value, goal } = stripReading(key, frame);
        data[key] = { value, goal, fraction: stripBarFraction(value, goal, STRIP_BAR_MAX[key]) };
    }
    return data;
}

function paintReading(row, { value, fraction }) {
    const label = row.querySelector('strong');
    const next = value === null ? '--' : value.toFixed(1);
    setReadingText(label, next);
    const bar = row.querySelector('i');
    if (!bar) return;
    if (row.dataset.reading === 'weight') {
        const yieldGoal = parseFloat(document.getElementById('drink-out-value')?.textContent);
        fraction = stripBarFraction(value, yieldGoal);
    }
    bar.style.transform = 'scaleX(' + (fraction ?? 0) + ')';
}

export function paintLiveScale(weight, weightFlow) {
    const panel = document.getElementById('silk-readings');
    if (!panel || panel.hidden) return;
    paintReading(panel.querySelector('[data-reading=weight]'), stripReading('weight', { weight }));
    paintReading(panel.querySelector('[data-reading=weightFlow]'), stripReading('weightFlow', { weightFlow }));
}

export function paintReadings(frame, start, translate) {
    const panel = document.getElementById('silk-readings');
    if (!panel) return;
    const live = liveReadings(frame, start);
    if (!live) {
        if (!panel.hidden) brewFocus?.setLive(false);
        return;
    }
    if (panel.hidden) brewFocus?.setLive(true);
    brewFocus?.update(frame, translate);
    for (const row of panel.children) paintReading(row, live[row.dataset.reading]);
}

export function shouldReveal(mode, x, previous, reduced) {
    return mode === 'full' && !reduced && x?.length > 1 && x !== previous;
}

export function revealPlot(element, state, traces, mode) {
    if (mode === 'live') {
        state.revealed = traces[0]?.x;
        if (state.reveal) {
            state.reveal.cancel();
            state.reveal = null;
        }
        return;
    }
    const x = traces.find(trace => trace.x?.length > 1)?.x;
    if (state.revealed === x) return;
    state.reveal?.cancel();
    state.reveal = null;
    if (shouldReveal(mode, x, state.revealed, motionReduced())) {
        state.reveal = element.animate?.([
            { clipPath: 'inset(0 100% 0 0)', opacity: 0.6 },
            { clipPath: 'inset(0 0 0 0)', opacity: 1 }
        ], { duration: 540, easing: 'cubic-bezier(.22,.72,.28,1)' });
        if (state.reveal) {
            const reveal = state.reveal;
            const stop = () => reveal.cancel();
            const cleanup = () => document.removeEventListener('silk:motionchange', stop);
            document.addEventListener('silk:motionchange', stop);
            reveal.finished.then(cleanup, cleanup);
        }
    }
    state.revealed = x;
}
