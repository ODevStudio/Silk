import { motionReduced } from './silk-motion.js';

export function profileTargets(record) {
    const steps = record?.profile?.steps;
    const saved = record?.metadata?.brewTemperature;
    const start = Number.isFinite(saved) ? saved : Number(steps?.[0]?.temperature);
    const targets = { pressure: null, flow: null, temp: Number.isFinite(start) && start > 0 ? start : null };
    if (!Array.isArray(steps)) return targets;
    for (const step of steps) {
        const pump = step?.pump;
        if (pump !== 'pressure' && pump !== 'flow') continue;
        const duration = Number(step.seconds);
        if (!Number.isFinite(duration) || duration <= 0) continue;
        const value = Number(step[pump]);
        if (Number.isFinite(value) && value > (targets[pump] ?? 0)) targets[pump] = value;
    }
    return targets;
}

export function targetDetails(record, translate, formatTemp) {
    const { pressure, flow, temp } = profileTargets(record);
    const details = [];
    const peak = (key, label, value, unit) => {
        if (!value) return;
        const caption = translate(label) + ' (' + translate('Max') + ')';
        details.push({ key, label: caption, value: Number(value.toFixed(1)), unit });
    };
    peak('pressure', 'Target Pressure', pressure, ' bar');
    peak('flow', 'Target Flow', flow, ' ml/s');
    if (temp) {
        const [value, unit] = formatTemp(temp, Number.isInteger(temp) ? 0 : 1).split('°');
        details.push({ key: 'temp', label: translate('Brew'), value, unit: '°' + unit.toUpperCase() });
    }
    return details;
}

function paintDeckCard(card, title, details) {
    const face = document.createElement('span');
    face.className = 'silk-face';
    const heading = document.createElement('span');
    heading.className = 'silk-card-title';
    const name = document.createElement('span');
    name.textContent = title;
    heading.append(name);
    card.replaceChildren(face, heading);
    card.title = title;
    card.removeAttribute('aria-description');
    appendTargets(card, details);
}

export function appendTargets(host, details, owner = host) {
    if (!details?.length) return;
    const row = document.createElement('span');
    row.className = 'silk-targets';
    if (details.some(({ value }) => String(value).length > 3)) row.classList.add('silk-wide-values');
    row.setAttribute('aria-hidden', 'true');
    const descriptions = [];
    for (const { key, label, value, unit } of details) {
        const metric = document.createElement('b');
        metric.dataset.target = key;
        metric.textContent = value;
        const suffix = document.createElement('small');
        suffix.textContent = unit;
        metric.append(suffix);
        row.append(metric);
        descriptions.push(label + ': ' + value + unit);
    }
    host.append(row);
    host.title = [host.title, ...descriptions].filter(Boolean).join('\n');
    owner.setAttribute('aria-description', descriptions.join(', '));
}

export function paintFavorite(button, title, details, active) {
    button.setAttribute('aria-pressed', String(active));
    if (!button.dataset.slotLabel) button.dataset.slotLabel = button.getAttribute('aria-label') || button.textContent;
    button.setAttribute('aria-label', title || button.dataset.slotLabel);
    if (title) paintDeckCard(button, title, details);
    else {
        button.replaceChildren();
        button.title = button.dataset.slotLabel;
        button.removeAttribute('aria-description');
    }
}

export function deckSlots(keys, active) {
    const order = keys.flatMap((id, i) => id ? [i] : []);
    const activeSlot = active ? keys.indexOf(active) : -1;
    if (active && activeSlot < 0) order.push(keys.length);
    return { order, center: active ? order.indexOf(activeSlot < 0 ? keys.length : activeSlot) : 0 };
}

export function deckDistance(index, center, size) {
    const difference = (index - center) % size;
    if (difference > size / 2) return difference - size;
    if (difference < -size / 2) return difference + size;
    return difference;
}

export function swipeSteps(pixels, velocity, spacing, count) {
    if (count < 2 || spacing <= 0 || Math.abs(pixels) < 12) return 0;
    const projected = Math.abs(pixels) + Math.min(spacing * .65, Math.max(0, Math.sign(pixels) * velocity * 140));
    if (projected < Math.min(42, spacing * .33)) return 0;
    return -Math.sign(pixels) * Math.min(count - 1, Math.max(1, Math.round(projected / spacing)));
}

function positionTargets(row, face, right, portrait) {
    const slide = right * right * (portrait ? right : 1);
    const shift = (portrait ? 66.667 : 46) * slide;
    const scale = portrait ? 1 : .81 + .19 * face;
    row.style.transform = 'translateX(' + shift + '%) scale(' + scale + ')';
    const [first, second, third] = row.children;
    if (!second) {
        first.style.transform = portrait ? '' : 'translateX(' + (100 * slide) + '%)';
        return;
    }
    const reveal = String(Math.max(0, Math.min(1, 2 * face - .8)));
    second.style.opacity = portrait ? reveal : '';
    if (third) {
        third.style.opacity = reveal;
    } else {
        first.style.transform = 'translateX(' + (25 * face) + '%)';
        second.style.transform = 'translateX(' + (75 * face) + '%)';
    }
}

function position(button, offset, count, portrait) {
    const gap = Math.abs(offset);
    const near = Math.min(1, gap);
    const far = Math.max(0, gap - 1);
    const outer = Math.min(1, far);
    const clearance = 44 * near * (1 - near) + 24 * outer * (1 - outer);
    const shift = Math.sign(offset) * (near * 66 + far * 43 + clearance);
    const scale = 1 - near * .22 - far * .16;
    const wrap = count % 2 ? Math.min(1, count - 2 * gap) : 1;
    button.style.transform = 'translate(-50%, -50%) translateX(' + shift + '%) scale(' + scale + ')';
    button.style.zIndex = String(Math.round(100 - gap * 25));
    button.style.opacity = String(Math.max(0, 1 - near * .23 - far * .40) * wrap);
    button.style.visibility = gap >= 2.9 ? 'hidden' : '';
    const side = gap < .5 ? 'front' : offset < 0 ? 'left' : 'right';
    if (button.dataset.side !== side) button.dataset.side = side;
    const heading = button.querySelector('.silk-card-title');
    if (!heading) return;
    const face = 1 - near;
    const right = offset > 0 ? near : 0;
    button.querySelector('.silk-face').style.opacity = String(face);
    heading.style.transform = 'translateX(' + ((2 * right + face - 1) * 19) + '%)';
    heading.firstElementChild.style.transform = 'scale(' + (1 - .18 * near - .16 * outer) + ')';
    const row = button.querySelector('.silk-targets');
    if (row) positionTargets(row, face, right, portrait);
}

export function createDeck(nav, buttons, onSelect) {
    const controller = new AbortController();
    const signal = controller.signal;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const portrait = matchMedia('(orientation: portrait)');
    const current = document.createElement('div');
    current.id = 'silk-current';
    current.setAttribute('aria-current', 'true');
    current.hidden = true;
    nav.append(current);
    const cards = [...buttons, current];
    let order = [];
    let center = 0;
    let positionNow = 0;
    let target = 0;
    let frame;
    let settling = false;
    let drag;
    let suppress = false;
    let pending = false;

    function draw(at) {
        positionNow = at;
        const narrow = portrait.matches;
        order.forEach((slot, i) => position(cards[slot], deckDistance(i, at, order.length), order.length, narrow));
    }

    function stopMotion() {
        cancelAnimationFrame(frame);
        settling = false;
    }

    function settle(index, instant = false) {
        const skip = instant || motionReduced(reduced);
        if (signal.aborted || (settling && target === index && !skip)) return;
        stopMotion();
        target = index;
        const distance = deckDistance(index, positionNow, order.length);
        if (!order.length || skip || Math.abs(distance) < .001) return draw(index);
        const start = positionNow;
        const fromRest = Number.isInteger(start);
        const began = performance.now();
        settling = true;
        function move(now) {
            const progress = Math.max(0, (now - began) / 410);
            if (progress >= 1 || motionReduced(reduced)) {
                settling = false;
                return draw(index);
            }
            const eased = fromRest ? progress * progress * (3 - 2 * progress) : 1 - (1 - progress) ** 3;
            draw(start + distance * eased);
            frame = requestAnimationFrame(move);
        }
        frame = requestAnimationFrame(move);
    }

    function refresh(keys, activeId, details, title) {
        const next = deckSlots(keys, activeId);
        const changed = order.join() !== next.order.join();
        if (changed || next.center !== center) drag = null;
        order = next.order;
        center = next.center;
        current.hidden = !order.includes(buttons.length);
        if (!current.hidden) paintDeckCard(current, title, details);
        for (const [slot, button] of buttons.entries()) {
            button.hidden = !keys[slot];
            if (button.hidden) button.removeAttribute('data-side');
        }
        nav.dataset.count = String(order.length);
        if (!changed && (drag || settling || positionNow !== center)) draw(positionNow);
        if (!drag && (!pending || changed || center === target)) settle(center, changed);
    }

    async function select(slot) {
        if (pending) return;
        const index = order.indexOf(slot);
        if (slot === buttons.length) return;
        pending = true;
        nav.setAttribute('aria-busy', 'true');
        if (index >= 0) settle(index);
        try {
            await onSelect(slot);
        } finally {
            pending = false;
            nav.removeAttribute('aria-busy');
            if (target !== center) settle(center);
        }
    }

    function relative(steps, focus) {
        if (pending) return;
        if (steps === 0 || order.length < 2) return settle(center);
        const next = order[(center + steps + order.length) % order.length];
        if (focus) cards[next].focus({ preventScroll: true });
        return select(next);
    }

    function cancel() {
        if (!drag) return;
        drag = null;
        settle(center);
    }

    portrait.addEventListener('change', () => draw(positionNow), { signal });
    nav.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        relative(event.key === 'ArrowLeft' ? -1 : 1, true);
    }, { signal });

    nav.addEventListener('pointerdown', event => {
        suppress = false;
        if (!event.isPrimary || event.button || pending || drag || order.length < 2) return;
        const x = event.clientX;
        const stride = nav.getBoundingClientRect().width * .235;
        drag = { id: event.pointerId, x, last: x, at: event.timeStamp, stride, speed: 0 };
        event.target.setPointerCapture(event.pointerId);
    }, { signal });

    nav.addEventListener('pointermove', event => {
        if (event.pointerId !== drag?.id) return;
        const dx = event.clientX - drag.x;
        if (!suppress && Math.abs(dx) <= 10) return;
        suppress = true;
        const elapsed = Math.max(1, event.timeStamp - drag.at);
        drag.speed = .6 * drag.speed + .4 * (event.clientX - drag.last) / elapsed;
        drag.last = event.clientX;
        drag.at = event.timeStamp;
        stopMotion();
        const max = order.length - 1;
        const at = center - Math.max(-max, Math.min(max, dx / drag.stride));
        frame = requestAnimationFrame(() => draw(at));
    }, { signal });

    nav.addEventListener('pointerup', event => {
        if (event.pointerId !== drag?.id) return;
        const gesture = drag;
        drag = null;
        if (suppress) {
            const speed = event.timeStamp - gesture.at < 85 ? gesture.speed : 0;
            relative(swipeSteps(event.clientX - gesture.x, speed, gesture.stride, order.length), false);
        }
    }, { signal });
    nav.addEventListener('click', event => {
        if (!suppress || !event.detail) return;
        suppress = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, { capture: true, signal });
    nav.addEventListener('lostpointercapture', cancel, { signal });
    nav.addEventListener('pointercancel', cancel, { signal });
    document.addEventListener('streamline:mainpagehidden', cancel, { signal });
    return { refresh, select, cancel, dispose() {
        controller.abort();
        stopMotion();
        current.remove();
    } };
}
