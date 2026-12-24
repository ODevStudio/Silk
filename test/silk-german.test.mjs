import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTranslationColumn } from '../src/modules/i18n-parser.js';
import { ranges } from '../src/modules/silk-scale.js';

const csv = readFileSync(new URL('../src/ui/de1 gui translation - Sheet1.csv', import.meta.url), 'utf8');
const { table, keyIndex } = parseTranslationColumn(csv, 'de');
const de = key => table[key] ?? table[keyIndex[key.toLowerCase()]];

test('German rulers distinguish the setpoint, coffee dose and output from live readings', () => {
    const expected = {
        grind: 'Mahlgrad', 'dose-in': 'Dosis', 'drink-out': 'Zielgewicht', temperature: 'Brühtemperatur',
        'steam-duration': 'Dampfdauer', 'milk-stop': 'Milchtemperatur', 'steam-flow': 'Dampffluss',
        flush: 'Spülen', 'hot-water-vol': 'Heißwassermenge', 'hot-water-temp': 'Heißwassertemperatur',
    };
    for (const [field, label] of Object.entries(expected)) assert.equal(de(ranges[field][3]), label, field);
    assert.equal(de('Weight'), 'Gewicht');
    assert.equal(de('Volume'), 'Volumen');
    assert.equal(de('Ratio'), 'Brühverhältnis');
});

test('German controls distinguish rinsing, backflushing and resetting machine parameters', () => {
    assert.match(de('Run a cleaning cycle to backflush the group head'), /Brühgruppe.*rückspülen/i);
    assert.doesNotMatch(de('Cleaning/Forward Flush x5'), /Rückspül/i);
    assert.match(de('Default Load Settings'), /Werkseinstellungen/);
    assert.match(de('Load Cells'), /Wägezellen/);
    assert.notEqual(de('Follow Grinder'), de('Send Grind'));
    assert.match(de('Scale lost — stop at weight disabled'), /Zielgewicht.*deaktiviert/);
});

test('German editor, history and help text keep parameters and units intact', () => {
    assert.equal(de('NEWEST'), 'Letzter Bezug');
    assert.equal(de('SHOT HISTORY'), 'Bezugsverlauf');
    assert.equal(de('Target Pressure'), 'Solldruck');
    assert.equal(de('Target Flow'), 'Solldurchfluss');
    assert.match(de('Tap the weight to tare the connected scale.'), /tarieren/);
    for (const key of ['Assign to favourite {n}', 'Apply {value}', 'Step {n} of {total}']) {
        assert.notEqual(de(key), key);
        assert.deepEqual(de(key).match(/\{\w+\}/g), key.match(/\{\w+\}/g));
    }
});

test('German firmware and feedback warnings retain duration, power and privacy information', () => {
    for (const [duration, expected] of [['up to 25', 'bis zu 25'], ['at least 50', 'mindestens 50']]) {
        const warning = de(`The whole update takes ${duration} minutes. Do not power off the machine and leave this page until it finishes.`);
        assert.ok(warning.includes(expected));
        assert.match(warning, /nicht aus/);
        assert.match(warning, /Seite nicht/);
    }
    const notice = de('Feedback is submitted as a public GitHub issue. Do not include personal or private information.');
    assert.match(notice, /öffentlich/);
    assert.match(notice, /keine persönlichen/);
});
