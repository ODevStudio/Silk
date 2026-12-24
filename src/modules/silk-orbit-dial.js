const start = Math.PI * .714;
const sweep = 3 * Math.PI - 2 * start;
const degrees = sweep * 180 / Math.PI;
const point = (angle, radius) => [Math.cos(angle), Math.sin(angle)].map(n => (n * radius).toFixed(2)).join(' ');

function svg(parent, name, attributes = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    parent.append(node);
    return node;
}

function gradient(defs, name, type, stops) {
    const gradient = svg(defs, type, { id: name });
    for (const [offset, opacity] of stops) {
        svg(gradient, 'stop', { offset, 'stop-color': 'currentColor', 'stop-opacity': opacity });
    }
}

function ticks() {
    let segments = '';
    for (let i = 0; i <= 100; i++) {
        const angle = start + i * sweep / 100;
        segments += 'M' + point(angle, i % 5 ? 189 : 184) + 'L' + point(angle, 196);
    }
    return segments;
}

function steam(svgRoot, disc) {
    const plumes = svg(svgRoot, 'g', { class: 'orbit-steam', 'stroke-width': 3.4 });
    for (const x of [-15, 0, 15]) {
        const y = x === 0 ? -90 : -84;
        svg(plumes, 'path', { d: 'M' + x + ' ' + y + 'c11 -13 -11 -24 0 -41' });
    }
    const ribbon = svg(disc, 'g', { class: 'orbit-steam orbit-ribbon', 'stroke-width': .9 });
    for (let i = 0; i < 32; i++) {
        const q = i / 31;
        let d = '';
        for (let x = -160; x <= 448; x += 8) {
            const a = x * Math.PI / 144;
            const y = 88 + q * 62 + Math.sin(a + q * 3) * 15 + Math.cos(a * 2 - q) * 13 * q;
            d += (d ? 'L' : 'M') + x + ' ' + y.toFixed(1);
        }
        svg(ribbon, 'path', { d, opacity: .21 + .29 * (1 - q) ** 4 });
    }
}

function water(svgRoot, disc) {
    const droplet = svg(svgRoot, 'g', { class: 'orbit-water orbit-drop' });
    svg(droplet, 'path', {
        d: 'M0 -131C-3 -119 -18 -110 -18 -101A18 18 0 0 0 18 -101C18 -111 6 -119 0 -131Z',
        fill: 'url(#orbit-sheen)', 'stroke-width': 2
    });
    svg(droplet, 'path', { d: 'M-10 -101 Q-11 -95 -6 -93', stroke: 'white', 'stroke-width': 2 });
    const pool = svg(disc, 'g', { class: 'orbit-water orbit-pool' });
    for (const y of [0, 4, 8]) {
        svg(pool, 'path', {
            class: 'orbit-wave', transform: 'translate(0 ' + y + ')',
            d: 'M-408 0 q30 -12 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 V350 H-408Z',
            stroke: 'url(#orbit-surface)', 'stroke-width': 1.4, opacity: y ? .52 : 1,
            fill: 'currentColor', 'fill-opacity': .11
        });
    }
    for (let i = 0; i < 16; i++) {
        const bubble = svg(pool, 'circle', {
            class: 'orbit-bubble', cx: (i % 2 ? 1 : -1) * (89 + i * 19 % 62),
            cy: 12, r: 1 + i * 5 % 3, stroke: 'none', fill: 'currentColor'
        });
        bubble.style.animationDelay = '-' + i * .41 + 's';
    }
}

function rinse(svgRoot, disc) {
    const shower = svg(svgRoot, 'g', { class: 'orbit-rinse', 'stroke-width': 2.6 });
    svg(shower, 'path', { d: 'M-21 -114 Q0 -151 21 -114 Z M-25 -112 H25', fill: 'currentColor', 'fill-opacity': .28 });
    for (let i = -2; i <= 2; i++) {
        const stream = svg(shower, 'path', {
            class: 'orbit-jet', d: 'M' + i * 9 + ' -104 L' + i * 13 + ' -79',
            'stroke-dasharray': '4 8'
        });
        stream.style.animationDelay = (i - 2) * .13 + 's';
    }
    const rings = svg(disc, 'g', { class: 'orbit-rinse', transform: 'translate(0 96)' });
    for (let i = 0; i < 7; i++) {
        const ring = svg(rings, 'ellipse', {
            class: 'orbit-ripple', rx: 194, ry: 44, 'vector-effect': 'non-scaling-stroke',
            'stroke-width': 2, opacity: (7 - i) / 9, transform: 'scale(' + (i + 1) / 7 + ')'
        });
        ring.style.animationDelay = '-' + i * .32 + 's';
    }
}

export function createOrbitDial(parent) {
    const root = svg(parent, 'svg', {
        'aria-hidden': 'true', viewBox: '-200 -200 400 400', fill: 'none', stroke: 'currentColor',
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    const defs = svg(root, 'defs');
    gradient(defs, 'orbit-sheen', 'linearGradient', [[0, .45], [.6, 1], [1, .84]]);
    gradient(defs, 'orbit-face', 'radialGradient', [[0, .02], [.86, .025], [1, .11]]);
    gradient(defs, 'orbit-surface', 'linearGradient', [[.26, .8], [.38, .035], [.75, .035], [.87, .8]]);
    const discClip = svg(defs, 'clipPath', { id: 'orbit-disc' });
    svg(discClip, 'circle', { r: 160 });
    const disc = svg(root, 'g', { 'clip-path': 'url(#orbit-disc)' });
    svg(disc, 'circle', { r: 160, fill: 'url(#orbit-face)', stroke: 'none' });
    steam(root, disc);
    water(root, disc);
    rinse(root, disc);

    const arc = 'M' + point(start, 173) + 'A173 173 0 1 1 ' + point(start + sweep, 173);
    const dash = { d: arc, 'stroke-width': 8, pathLength: 100 };
    const marks = { d: ticks(), 'stroke-width': 1.35 };
    svg(root, 'path', { ...dash, stroke: 'var(--silk-edge)' });
    svg(root, 'path', { ...marks, stroke: 'var(--silk-muted)', opacity: .32 });
    const highlight = svg(defs, 'clipPath', { id: 'orbit-highlight' });
    const wedge = svg(highlight, 'path');
    svg(root, 'path', { ...marks, 'clip-path': 'url(#orbit-highlight)', opacity: .85 });
    const progress = svg(root, 'path', { ...dash, class: 'orbit-progress', stroke: 'url(#orbit-sheen)', 'stroke-dasharray': '100 100' });
    const pointer = svg(root, 'g', { class: 'orbit-hand', stroke: 'none', fill: 'currentColor' });
    const pin = svg(pointer, 'g', { transform: 'rotate(' + start * 180 / Math.PI + ') translate(173 0)' });
    svg(pin, 'circle', { r: 14, opacity: .18 });
    svg(pin, 'circle', { r: 8.5 });
    svg(pin, 'circle', { r: 4.7, fill: 'white' });
    let previous;
    return fraction => {
        if (previous === fraction) return;
        previous = fraction;
        const level = fraction ?? 0;
        const angle = start + sweep * level;
        pointer.style.opacity = fraction == null ? 0 : 1;
        pointer.style.transform = 'rotate(' + degrees * level + 'deg)';
        progress.style.strokeDashoffset = 100 * (1 - level);
        progress.style.opacity = level ? 1 : 0;
        parent.style.setProperty('--orbit-level', 158 - 292 * level + 'px');
        wedge.setAttribute('d', level ? 'M0 0 L' + point(start - .01, 200) + 'A200 200 0 ' +
            (angle - start + .02 > Math.PI ? 1 : 0) + ' 1 ' + point(angle + .01, 200) + 'Z' : '');
    };
}
