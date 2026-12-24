import { getTranslation as t } from './i18n.js';
import { boundToDisplay, getTempUnit } from './units.js';
import { getPreviousValues, savePreviousValue, getValuesFromShotHistory } from './numpad-modal.js';
import { draftAt, inRange, presetsFor, ranges, rulerTicks } from './silk-scale.js';
import { motionReduced, removeClosedDialog } from './silk-motion.js';

function fieldFor(type, limits) {
    const [min, max, step, title, unit, suggestions] = ranges[type];
    const convert = unit === 'C' ? boundToDisplay : n => n;
    const saved = {
        'steam-duration': 'steam-presets', 'steam-flow': 'steam-flow-presets', 'drink-out': 'drink-out-presets',
        'milk-stop': 'steam-milk-presets', temperature: 'temp-presets', flush: 'flush-presets',
        'hot-water-vol': 'hotwater-presets', 'hot-water-temp': 'hotwater-presets'
    }[type];
    return {
        min: convert(min), max: convert(max), step, title: t(title), saved, ...limits,
        unit: unit === 'C' ? '\u00b0' + getTempUnit() : unit,
        suggestions: saved ? [] : suggestions.map(n => convert(n)),
    };
}

function make(tag, parent, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
}

function control(parent, name, icon, action) {
    const button = make('button', parent, icon || '', icon ? undefined : name);
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.title = name;
    button.onclick = action;
    return button;
}

function bindTrack(track, field, getValue, change) {
    const tape = make('div', track, 'silk-tape');
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-label', field.title);
    track.setAttribute('aria-valuemin', field.min);
    track.setAttribute('aria-valuemax', field.max);
    let anchor = null;
    let drag;
    const distance = () => track.getBoundingClientRect().width / 40;
    const move = event => {
        if (!drag || drag.id !== event.pointerId) return;
        const offset = (drag.x - event.clientX) / drag.spacing;
        if (Math.abs(offset) >= .35) drag.moved = true;
        if (drag.moved) change(draftAt(field, drag.value, offset), false);
    };
    track.onpointerdown = event => {
        if (event.button !== 0 || drag) return;
        track.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, value: getValue(), spacing: distance() };
    };
    track.onpointermove = move;
    track.onpointerup = event => {
        if (event.pointerId !== drag?.id) return;
        move(event);
        if (!drag.moved) {
            const rect = track.getBoundingClientRect();
            const offset = (event.clientX - rect.left - rect.width / 2) / drag.spacing;
            change(draftAt(field, drag.value, offset));
        }
        drag = null;
    };
    track.onlostpointercapture = () => { drag = null; };
    track.onkeydown = event => {
        const offsets = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
        if (!Object.prototype.hasOwnProperty.call(offsets, event.key)) return;
        event.preventDefault();
        change(draftAt(field, getValue(), offsets[event.key]));
    };
    return (value, animate) => {
        const index = Math.round((value - field.min) / field.step);
        const rebuild = anchor === null || Math.abs(index - anchor) >= 18;
        if (rebuild) {
            const previous = anchor;
            anchor = index;
            tape.replaceChildren();
            for (const tick of rulerTicks(field, value)) {
                const mark = make('i', tape, tick.major ? 'major' : '');
                mark.style.left = (50 + (tick.index - index) * 2.5) + '%';
                if (tick.major) make('span', mark, '', tick.value);
            }
            if (previous !== null && animate && !motionReduced()) {
                tape.animate?.([{ translate: Math.sign(index - previous) * 28 + '%' }, { translate: 'none' }],
                    { duration: 330, easing: 'cubic-bezier(.2,.8,.25,1)' });
            }
        }
        tape.style.transitionDuration = animate && !rebuild ? '240ms' : '0s';
        tape.style.transform = 'translateX(' + ((anchor - index) * 2.5) + '%)';
        track.setAttribute('aria-valuenow', value);
        track.setAttribute('aria-valuetext', value + field.unit);
    };
}

function restorePresets(dialog) {
    const saved = dialog.querySelector('[id$="-presets"]');
    if (saved) document.getElementById('silk-saved').append(saved);
}

export function openRuler({ type, initial, commit, canSave, anchor, settings, limits }) {
    if (document.querySelector('.silk-picker[open]')) return;
    const previous = document.querySelector('.silk-picker:not([open])');
    if (previous) {
        restorePresets(previous);
        previous.remove();
    }
    const field = fieldFor(type, limits);
    const saved = field.saved && document.getElementById(field.saved);
    let pair;
    const tempUnit = getTempUnit();
    const dialog = make('dialog', document.body, 'silk-picker');
    dialog.dataset.anchor = anchor.id;
    dialog.setAttribute('aria-label', field.title);
    const top = make('header', dialog);
    const close = () => dialog.close();
    control(top, t('Cancel'), 'silk-cancel', close);
    make('h2', top, '', field.title);
    const save = control(top, t('Save'), '', () => {
        if (save.disabled || !inRange(field, value) || getTempUnit() !== tempUnit || !canSave()) return close();
        close();
        if (pair) pair.apply();
        else commit(String(value));
        void savePreviousValue(type, String(value));
    });
    save.className = 'silk-save';
    const row = make('div', dialog, 'silk-dial');
    const minus = control(row, '-', 'silk-minus', () => change(draftAt(field, value, -1)));
    const readout = make('div', row, 'silk-readout');
    const entry = make('input', readout);
    entry.type = 'text';
    const decimals = Math.max(...[field.min, field.step].map(n => String(n).split('.')[1]?.length || 0));
    entry.inputMode = decimals ? 'decimal' : 'numeric';
    entry.autocomplete = 'off';
    entry.maxLength = 8;
    entry.setAttribute('aria-label', field.title);
    make('span', readout, '', field.unit);
    const plus = control(row, '+', 'silk-plus', () => change(draftAt(field, value, 1)));
    const range = make('p', dialog);
    const track = make('div', dialog, 'silk-track');
    const presets = make('div', dialog, 'silk-options');
    const reset = control(presets, t('Reset'), 'silk-reset', () => change(initial));
    if (settings) control(presets, t('Settings'), 'silk-settings', () => {
        close();
        settings();
    });
    const format = n => n.toFixed(decimals);
    let value = draftAt(field, initial, 0);
    const paint = bindTrack(track, field, () => value, change);

    function change(next, animate = true, typing = false, recipe = null) {
        pair = recipe;
        const valid = inRange(field, next);
        if (valid) value = next;
        entry.setAttribute('aria-invalid', String(!valid));
        if (!typing) entry.value = format(value);
        save.disabled = !valid || (!pair && value === initial);
        minus.disabled = value <= field.min;
        plus.disabled = value >= field.max;
        reset.disabled = !pair && value === initial && valid;
        range.textContent = field.min + ' \u2013 ' + field.max + ' ' + field.unit;
        if (type === 'drink-out' && valid) {
            const dose = pair?.dose ?? parseFloat(document.getElementById('dose-in-value')?.textContent);
            if (dose > 0) range.textContent = dose + 'g \u2192 ' + value + 'g   (1 : ' + (value / dose).toFixed(2) + ')';
        }
        if (value === 0 && valid && type === 'steam-duration') range.textContent = t('Off');
        paint(value, animate);
        for (const button of presets.querySelectorAll('[data-value]')) {
            button.setAttribute('aria-pressed', String(valid && value === Number(button.dataset.value)));
        }
    }

    function showOptions(values) {
        for (const b of presets.querySelectorAll('[data-value]')) b.remove();
        const suggestions = saved ? values : [...values, initial, ...field.suggestions];
        for (const n of presetsFor(field, suggestions)) {
            const button = control(presets, String(n), '', () => change(n));
            button.dataset.value = n;
            button.setAttribute('aria-pressed', String(value === n));
        }
    }

    entry.onfocus = () => entry.select();
    entry.oninput = () => {
        const text = entry.value.trim().replace(',', '.');
        change(/^\d+(?:\.\d*)?$/.test(text) ? Number(text) : NaN, true, true);
    };
    entry.onkeydown = event => {
        if (event.key === 'Enter') save.click();
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) track.onkeydown(event);
    };
    const abort = new AbortController();
    if (saved) {
        dialog.append(saved);
        saved.addEventListener('silk:pick', event => {
            const text = event.target.textContent;
            if (type !== 'drink-out') return change(parseFloat(text));
            const [dose, yieldValue] = text.split(':').map(Number);
            if (dose > 0 && dose <= 30) change(yieldValue, true, false, { dose, apply: event.detail });
        }, { signal: abort.signal });
    }
    for (const signal of ['streamline:espresso-start', 'streamline:mainpagehidden']) {
        document.addEventListener(signal, close, { signal: abort.signal });
    }
    dialog.onclose = () => {
        abort.abort();
        void removeClosedDialog(dialog, () => restorePresets(dialog));
    };
    dialog.onkeydown = event => event.stopPropagation();
    dialog.onclick = event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
    };
    showOptions([]);
    change(initial, false);
    dialog.showModal();
    track.focus({ preventScroll: true });
    getPreviousValues(type).then(async values => {
        if (!Array.isArray(values)) return;
        if (!values.length && ['grind', 'dose-in', 'drink-out'].includes(type)) {
            values = await getValuesFromShotHistory(type, 4);
        }
        if (dialog.open) showOptions(values);
    });
}
