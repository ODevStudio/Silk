import { getTranslation, fitTextToWidth } from './i18n.js';
import { formatTemp } from './units.js';
import { setReadingText } from './reading-text.js';
import { createOrbitDial } from './silk-orbit-dial.js';
import { changeDashboard } from './silk-motion.js';

const modes = { steam: 'Steaming', hotWater: 'Hot Water', flush: 'Flush' };

function status(run) {
    if (run.substate === 'pausedSteam') return 'Pause';
    if (run.substate === 'preparingForShot') return 'Heating';
    return modes[run.mode];
}

function reading({ unit, value, decimals }) {
    if (value == null) return ['--', ''];
    if (unit === 'temp') {
        const text = formatTemp(value, decimals);
        return [text.slice(0, -2), text.slice(-2).toUpperCase()];
    }
    return [value.toFixed(decimals), unit];
}

function metricView(row) {
    const label = row.querySelector('dt');
    label.setAttribute('data-fit-text', '');
    const number = row.querySelector('bdi');
    const estimate = document.createElement('span');
    estimate.className = 'orbit-estimate';
    number.before(estimate);
    const unit = row.querySelector('small');
    return metric => {
        if (setReadingText(label, getTranslation(metric.label))) fitTextToWidth(label);
        const [text, suffix] = reading(metric);
        setReadingText(estimate, metric.estimate && metric.value != null ? '\u2248' : '');
        setReadingText(number, text);
        setReadingText(unit, suffix);
    };
}

function supportLegacyPanelSize(panel) {
    if (CSS.supports('width', '1cqw')) return;
    new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (!width || !height) return;
        panel.style.setProperty('--orbit-width', width + 'px');
        panel.style.setProperty('--orbit-height', height + 'px');
        panel.toggleAttribute('data-compact', width < 1100 && height < 820);
    }).observe(panel);
}

export function initOrbitView() {
    const main = document.getElementById('main-page');
    const panel = document.getElementById('silk-orbit');
    supportLegacyPanelSize(panel);
    const back = document.getElementById('silk-orbit-back');
    const open = document.getElementById('silk-orbit-open');
    const name = back.querySelector('span');
    const goal = panel.querySelector('.orbit-goal');
    goal.setAttribute('data-fit-text', '');
    const dial = createOrbitDial(panel.querySelector('.orbit-dial'));
    const center = metricView(panel.querySelector('.orbit-main'));
    const left = metricView(panel.querySelector('.orbit-left'));
    const right = metricView(panel.querySelector('.orbit-right'));
    let active;
    let minimized = false;
    let scroll = 0;

    function show(expanded) {
        if (expanded === panel.hidden) changeDashboard(main, () => setPanel(expanded));
        else setPanel(expanded);
    }

    function setPanel(expanded) {
        panel.hidden = !expanded;
        back.hidden = !expanded;
        open.hidden = !active || expanded;
        if (expanded) {
            if (!main.hasAttribute('data-orbit')) scroll = main.scrollTop;
            main.dataset.orbit = active.mode;
            main.scrollTop = 0;
        } else if (main.hasAttribute('data-orbit')) {
            delete main.dataset.orbit;
            main.scrollTop = scroll;
        }
    }

    function paint() {
        const { run, readings } = active;
        const title = getTranslation(modes[run.mode]);
        const phase = status(run);
        const text = phase === modes[run.mode] ? title : title + ' \u00b7 ' + getTranslation(phase);
        if (setReadingText(name, text)) {
            name.style.fontSize = '';
            if (name.scrollWidth > name.clientWidth) fitTextToWidth(name);
        }
        if (panel.hasAttribute('data-running') !== run.running) panel.toggleAttribute('data-running', run.running);
        if (panel.dataset.metric !== readings.center.unit) panel.dataset.metric = readings.center.unit;
        center(readings.center);
        left(readings.left);
        right(readings.right);
        const target = readings.goal;
        const line = target ? getTranslation(target.label) + ' ' + reading(target).join(' ') : '';
        if (setReadingText(goal, line)) fitTextToWidth(goal);
        dial(readings.fraction);
    }

    back.onclick = () => {
        minimized = true;
        show(false);
        open.focus({ preventScroll: true });
    };
    open.onclick = () => {
        if (!active) return;
        minimized = false;
        show(true);
        paint();
        back.focus({ preventScroll: true });
    };
    return (run, readings) => {
        if (!run) {
            const restoreFocus = document.activeElement === back || document.activeElement === open;
            active = null;
            minimized = false;
            show(false);
            panel.removeAttribute('data-running');
            if (restoreFocus) document.getElementById('profile-edit-btn')?.focus({ preventScroll: true });
            return;
        }
        const entering = active?.mode !== run.mode;
        active = { mode: run.mode, run, readings };
        if (entering) {
            minimized = false;
            show(true);
            open.title = open.ariaLabel = 'Orbit: ' + getTranslation(modes[run.mode]);
            back.title = back.getAttribute('aria-label');
        }
        if (!minimized) paint();
    };
}
