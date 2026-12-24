import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayColumn, parseTranslationColumn, SUPPORTED_LANGUAGES } from '../src/modules/i18n-parser.js';
import { englishLabel } from '../src/modules/english-labels.js';

const csv = readFileSync(new URL('../src/ui/de1 gui translation - Sheet1.csv', import.meta.url), 'utf8');
const tokens = s => s.match(/\{\w+\}/g)?.sort() ?? [];

test('English display labels preserve the identifiers on the translation sheet', () => {
    const { table } = parseTranslationColumn(csv, 'en');
    for (const key of Object.keys(table)) {
        const label = englishLabel(key);
        assert.equal(label.trim(), label);
        assert.deepEqual(tokens(label), tokens(key), key);
    }
    assert.equal(englishLabel('3) Put a blind basket in the portafilter.'), 'Fit a blind basket in the portafilter.');
    assert.equal(englishLabel('Clean'), 'Backflush');
    assert.equal(englishLabel('Flush'), 'Flush');
    assert.equal(englishLabel('awake'), 'Wake up');
});

for (const language of SUPPORTED_LANGUAGES.filter(lang => lang !== 'en' && lang === displayColumn(lang))) {
    test(`${language}: targets, measurements, shot control and machine warnings`, () => {
        const { table, keyIndex } = parseTranslationColumn(csv, language);
        const t = key => table[key] ?? table[keyIndex[key.toLowerCase()]];
        for (const [key, value] of Object.entries(table)) {
            if (key.includes('{') || value.includes('{')) assert.deepEqual(tokens(value), tokens(key), key);
        }
        for (const keys of [
            ['awake', 'Active', 'Asleep'],
            ['Brew', 'Drink', 'Grind', 'Dose', 'Weight', 'Ratio', 'Volume'],
            ['Coffee', 'Puck', 'Water', 'Water temperature', 'Puck temperature'],
            ['Flush', 'Clean', 'Machine Descaling', 'Transport Mode'],
            ['Follow Grinder', 'Send Grind', 'Grinder'],
            ['Pressure rise', 'Pressure Hold', 'Pressure Decline'],
            ['Steam Duration', 'Steam Flow', 'MILK STOP', 'Hot Water Volume', 'Hot Water Temp'],
            ['Default load settings', 'Load Cells', 'Calibration'],
            ['Calibrate the RIGHT cell', 'Calibrate the LEFT cell'],
            ['Target Pressure', 'Target Flow', 'Flow', 'Pressure'],
        ]) {
            for (const key of keys) assert.ok(t(key), key);
            assert.equal(new Set(keys.map(t)).size, keys.length, keys.join(', '));
        }
        for (const key of [
            'Tap the weight to tare the connected scale.', 'Scale lost — stop at weight disabled',
            'Weight unreliable. Be ready to stop manually.', 'Scale disconnected. Be ready to stop manually.',
            'Weight unreliable. Stop by weight is disabled.', 'Shot aborted: scale zero not confirmed.',
            'Time left', 'Target temp.',
            'Run a cleaning cycle to backflush the group head', 'Step {n} of {total}',
            'Assign to favourite {n}', 'Apply {value}', 'No settings match your search',
            'Steam stops automatically when the milk reaches the target temperature.',
            'Feedback is submitted as a public GitHub issue. Do not include personal or private information.',
        ]) {
            assert.ok(t(key) && t(key) !== englishLabel(key), key);
            assert.deepEqual(tokens(t(key)), tokens(key));
        }
        for (const [phrase, minutes] of [['up to 25', '25'], ['at least 50', '50']]) {
            const key = `The whole update takes ${phrase} minutes. Do not power off the machine and leave this page until it finishes.`;
            assert.ok(t(key).includes(minutes) && t(key) !== englishLabel(key), key);
        }
    });
}
