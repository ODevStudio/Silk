import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutTransform } from '../src/modules/silk-motion.js';

const compact = { x: 300, y: 120, width: 800, height: 400 };
const expanded = { x: 0, y: 80, width: 1000, height: 800 };

test('motion starts at the old bounds, independent of WebView scale', () => {
    const half = box => Object.fromEntries(Object.entries(box).map(([k, v]) => [k, v / 2]));
    const transform = layoutTransform(expanded, compact);
    assert.equal(transform, 'translate(-37.5%, -10%) scale(1.25, 2)');
    assert.equal(layoutTransform(half(expanded), half(compact)), transform);
    assert.equal(layoutTransform(compact, expanded), 'translate(30%, 5%) scale(0.8, 0.5)');
});

test('hidden and unchanged surfaces do not start a motion', () => {
    assert.equal(layoutTransform(compact, { ...compact }), null);
    assert.equal(layoutTransform({ ...compact, width: 0 }, expanded), null);
    assert.equal(layoutTransform(expanded, { ...compact, height: 0 }), null);
});
