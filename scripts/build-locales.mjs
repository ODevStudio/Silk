import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { englishLabel } from '../src/modules/english-labels.js';
import { displayColumn, parseTranslationColumn, SUPPORTED_LANGUAGES } from '../src/modules/i18n-parser.js';

const ui = new URL('../src/ui/', import.meta.url);
const csv = (await readFile(new URL('de1 gui translation - Sheet1.csv', ui), 'utf8')).replace(/\r\n/g, '\n');
const revision = createHash('sha256').update(csv).digest('hex');
const { table, keyIndex } = parseTranslationColumn(csv, 'en');
const shadowed = Object.keys(table).filter(key => keyIndex[key.toLowerCase()] !== key);
const keys = [...shadowed, ...Object.values(keyIndex)];
const target = new URL('locales/', ui);

await mkdir(target, { recursive: true });
const save = (name, data) => writeFile(new URL(name + '.json', target), JSON.stringify(data) + '\n');
await save('keys', { revision, keys });
for (const language of new Set(SUPPORTED_LANGUAGES.map(displayColumn))) {
    if (language === 'en') continue;
    const { table } = parseTranslationColumn(csv, language);
    const values = keys.map(key => table[key] === englishLabel(key) ? null : table[key]);
    await save(language, { revision, language, values });
}
