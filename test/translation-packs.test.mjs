import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { displayColumn, parseTranslationColumn, SUPPORTED_LANGUAGES, unpackTranslations } from '../src/modules/i18n-parser.js';

const ui = new URL('../src/ui/', import.meta.url);
const csv = readFileSync(new URL('de1 gui translation - Sheet1.csv', ui), 'utf8');
const read = name => JSON.parse(readFileSync(new URL('locales/' + name + '.json', ui), 'utf8'));

test('each local translation pack exactly preserves the sheet, fallbacks and case lookup', () => {
    const keys = read('keys');
    for (const language of SUPPORTED_LANGUAGES) {
        const code = displayColumn(language);
        if (code === 'en') continue;
        const file = read(code);
        assert.deepEqual(unpackTranslations(keys, file, code), parseTranslationColumn(csv, language), language);
        const payload = Buffer.byteLength(JSON.stringify(keys)) + Buffer.byteLength(JSON.stringify(file));
        assert.ok(payload < Buffer.byteLength(csv) / 5, code + ' cold payload');
    }
});

test('an incomplete, mixed-version or wrong-language pack cannot silently shift machine labels', () => {
    const keys = read('keys');
    const de = read('de');
    for (const invalid of [
        { ...de, revision: 'old' }, { ...de, language: 'fr' },
        { ...de, values: de.values.slice(1) }, { ...de, values: de.values.map(() => ({})) }
    ]) assert.throws(() => unpackTranslations(keys, invalid, 'de'));
    for (const invalid of [
        { ...keys, revision: '' }, { ...keys, keys: keys.keys.slice(1) },
        { ...keys, keys: keys.keys.map(() => 'Pressure') }, { ...keys, keys: keys.keys.map(() => null) }
    ]) assert.throws(() => unpackTranslations(invalid, de, 'de'));
});
