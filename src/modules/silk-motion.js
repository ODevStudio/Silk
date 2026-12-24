const timing = { duration: 360, easing: 'cubic-bezier(.2,.8,.25,1)' };
const active = new WeakMap();

export function motionReduced(media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')) {
    return !!media?.matches || globalThis.document?.documentElement?.dataset?.reducedMotion != null;
}

export function layoutTransform(from, to) {
    if (!from.width || !from.height || !to.width || !to.height) return null;
    const dx = (from.x - to.x) / to.width * 100;
    const dy = (from.y - to.y) / to.height * 100;
    const sx = from.width / to.width;
    const sy = from.height / to.height;
    if (!dx && !dy && sx === 1 && sy === 1) return null;
    return `translate(${dx}%, ${dy}%) scale(${sx}, ${sy})`;
}

function surface(main) {
    return main.querySelector(main.hasAttribute('data-orbit') ? '#silk-orbit' : '#main-row > div:first-child');
}

function currentPlot(main) {
    return main.querySelector(main.classList.contains('chart-zoomed') ? '#expanded-chart' : '#plotly-chart');
}

function plotFrame(main, from) {
    const outgoing = main.querySelector('.silk-plot-frame');
    const source = outgoing && Number(getComputedStyle(outgoing).opacity) > .5
        ? outgoing : currentPlot(main).querySelector('canvas');
    if (!source?.width || !source.height) return;
    const bounds = source.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const frame = document.createElement('canvas');
    frame.width = Math.min(source.width, Math.ceil(bounds.width));
    frame.height = Math.min(source.height, Math.ceil(bounds.height));
    const context = frame.getContext('2d');
    if (!context) return;
    context.drawImage(source, 0, 0, frame.width, frame.height);
    frame.style.top = (bounds.top - from.top) / from.height * 100 + '%';
    frame.style.height = bounds.height / from.height * 100 + '%';
    frame.className = 'silk-plot-frame';
    frame.setAttribute('aria-hidden', 'true');
    return frame;
}

function arrive(main, from, to, animations) {
    if (window.matchMedia('(orientation: portrait)').matches) return;
    const side = main.querySelector('#silk-readings[hidden]') ? '#shot-settings' : '#silk-readings';
    const slide = (selector, offset) => {
        for (const el of main.querySelectorAll(selector)) {
            animations.push(el.animate([{ transform: offset, opacity: .1 }, { transform: 'none', opacity: 1 }], timing));
        }
    };
    if (to.left > from.left) slide(side, 'translateX(-104%)');
    if (to.right < from.right) slide('#ghc-controls:not(.silk-running) button:not([hidden])', 'translateX(135%)');
    if (to.bottom < from.bottom) slide('#shot-history-panel, #shot-data-panel, #silk-stages', 'translateY(112%)');
}

function moveHeader(header, before, after, changingSurface, animations) {
    for (const [i, el] of header.entries()) {
        const old = before[i], current = after[i];
        if (!old.height || !current.height) continue;
        const distance = old.y - current.y;
        if (el.id === 'telemetry-row' && (distance > 0 || changingSurface)) {
            animations.push(el.animate([{ opacity: .5 }, { opacity: 1 }], timing));
            continue;
        }
        if (el.id === 'profile-fav-nav' && old.height !== current.height) {
            const y = (distance + (old.height - current.height) / 2) / current.height * 100;
            animations.push(el.animate([
                { translate: '0 ' + y + '%', scale: '1 ' + old.height / current.height },
                { translate: 'none', scale: 'none' }
            ], timing));
            continue;
        }
        const y = distance / current.height * 100;
        if (y && Math.abs(y) < 150) animations.push(el.animate([{ translate: '0 ' + y + '%' }, { translate: 'none' }], timing));
    }
}

function play(main, animations, reduced, frame) {
    const listeners = new AbortController();
    const { signal } = listeners;
    function clear() {
        listeners.abort();
        frame?.remove();
        if (active.get(main) === cancel) active.delete(main);
    }
    function cancel() {
        clear();
        for (const animation of animations) animation.cancel();
    }
    active.set(main, cancel);
    document.addEventListener('streamline:mainpagehidden', cancel, { signal });
    document.addEventListener('visibilitychange', cancel, { signal });
    document.addEventListener('silk:motionchange', cancel, { signal });
    window.addEventListener('resize', cancel, { signal });
    reduced.addEventListener?.('change', cancel, { signal });
    Promise.allSettled(animations.map(a => a.finished)).then(clear);
}

export function returnToDashboard(main) {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!main?.animate || !reduced || motionReduced(reduced) || document.hidden || active.has(main)) return;
    const animation = main.animate([{ opacity: .48 }, { opacity: 1 }],
        { ...timing, duration: 240, id: 'silk-return' });
    play(main, [animation], reduced);
}

export async function removeClosedDialog(dialog, cleanup) {
    dialog.inert = true;
    const exit = dialog.getAnimations?.().find(a => a.transitionProperty === 'display');
    if (exit) await exit.finished.catch(() => {});
    cleanup?.();
    dialog.remove();
}

export function changeDashboard(main, change, { zoom = false } = {}) {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!main?.animate || main.style.display === 'none' || document.hidden || !reduced || motionReduced(reduced)) {
        if (main) active.get(main)?.();
        return change();
    }

    const previous = surface(main);
    const from = previous.getBoundingClientRect();
    const header = [...main.querySelectorAll('.silk-identity, #header-right-controls, #telemetry-row, #profile-fav-nav')];
    const before = header.map(el => el.getBoundingClientRect());
    const frame = zoom ? plotFrame(main, from) : null;
    active.get(main)?.();
    change();
    const next = surface(main);
    const to = next.getBoundingClientRect();
    const initial = layoutTransform(from, to);
    if (!initial) return;
    const after = header.map(el => el.getBoundingClientRect());
    const animations = [];
    const start = { transform: initial };
    if (previous !== next) start.opacity = .25;
    animations.push(next.animate([start, { transform: 'none', opacity: 1 }], { ...timing, id: 'silk-layout' }));
    if (!main.hasAttribute('data-orbit') && !main.classList.contains('chart-zoomed')) arrive(main, from, to, animations);
    moveHeader(header, before, after, previous !== next, animations);
    if (frame) {
        const plot = currentPlot(main);
        next.append(frame);
        animations.push(frame.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 115, fill: 'forwards' }));
        animations.push(plot.animate([{ opacity: 0 }, { opacity: 1 }], {
            delay: 74, duration: 175, easing: timing.easing, fill: 'backwards'
        }));
    }
    play(main, animations, reduced, frame);
}
