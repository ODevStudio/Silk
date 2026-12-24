import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { APP_VERSION, SKIN_ID } from '../src/version.js';

const manifestPath = fileURLToPath(new URL('../skin-manifest.json', import.meta.url));
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

test('Silk identifies its own installation, separate from stock Streamline', () => {
    assert.equal(SKIN_ID, 'streamline.silk');
    assert.equal(manifest.id, SKIN_ID);
    assert.equal(manifest.version, APP_VERSION);
});

test('package and lockfile use the same Silk version as Decaid', () => {
    const read = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
    const lock = read('package-lock.json');
    assert.equal(read('package.json').version, APP_VERSION);
    assert.equal(lock.version, APP_VERSION);
    assert.equal(lock.packages[''].version, APP_VERSION);
});

test('baked APP_VERSION looks like a version string', () => {
    assert.match(APP_VERSION, /^\d+\.\d+\.\d+/);
});

test('manifest version looks like a version string', () => {
    assert.match(manifest.version, /^\d+\.\d+\.\d+/);
});
