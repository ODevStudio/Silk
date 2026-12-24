import { englishLabel } from './english-labels.js';

export const SUPPORTED_LANGUAGES = Object.freeze([
    'en', 'fr', 'es', 'de', 'de-ch', 'zh-hans', 'zh-hant', 'kr', 'pt', 'ar', 'arb', 'he', 'heb', 'da', 'sv', 'no',
    'it', 'nl', 'jp-unfinished', 'th-unfinished', 'hu-unfinished', 'pl-unfinished', 'sk-unfinished', 'el-unfinished',
    'cs-unfinished', 'ro-unfinished', 'hi-unfinished', 'tr-unfinished', 'ru-unfinished', 'de-oe unfinished',
    'ca-unfinished', 'fi-unfinished',
]);

// Device locale (BCP-47) -> the sheet's column name, where the two disagree.
//
// The columns are named after the sheet's own history, not after language
// codes: Korean is `kr` (the region, not the language `ko`), Chinese is split
// by script, and the partly-translated languages carry an `-unfinished`
// suffix. Without this table a Korean, Chinese or Norwegian tablet matched
// nothing and silently started in English.
//
// `nb`/`nn` are Bokmål and Nynorsk, which both read the `no` column; `iw` is
// the legacy code for Hebrew that older Android still reports.
const LANGUAGE_ALIASES = Object.freeze({
    ko: 'kr',
    iw: 'he',
    nb: 'no',
    nn: 'no',
    ja: 'jp-unfinished',
    th: 'th-unfinished',
    hu: 'hu-unfinished',
    pl: 'pl-unfinished',
    sk: 'sk-unfinished',
    el: 'el-unfinished',
    cs: 'cs-unfinished',
    ro: 'ro-unfinished',
    hi: 'hi-unfinished',
    tr: 'tr-unfinished',
    ru: 'ru-unfinished',
    ca: 'ca-unfinished',
    fi: 'fi-unfinished',
});

// Chinese needs the script, which the primary subtag does not carry: a bare
// `zh-CN` is Simplified and `zh-TW` is Traditional, and only Taiwan, Hong Kong
// and Macau default to Traditional.
const TRADITIONAL_REGIONS = new Set(['tw', 'hk', 'mo']);

function matchChinese(parts) {
    if (parts.includes('hant')) return 'zh-hant';
    if (parts.includes('hans')) return 'zh-hans';
    return parts.some((part) => TRADITIONAL_REGIONS.has(part)) ? 'zh-hant' : 'zh-hans';
}

/**
 * The column a single language tag should read, or null when none fits.
 * Accepts a column name as well, so a stored preference round-trips.
 */
export function matchLanguage(tag) {
    const normalized = String(tag || '').trim().toLowerCase();
    if (!normalized) return null;
    if (SUPPORTED_LANGUAGES.includes(normalized)) return normalized;

    const parts = normalized.split(/[-_]/);
    const primary = parts[0];
    if (primary === 'zh') return matchChinese(parts);

    // `de-CH` style: a region-specific column when the sheet has one.
    const regional = `${primary}-${parts[1]}`;
    if (parts.length > 1 && SUPPORTED_LANGUAGES.includes(regional)) return regional;

    const alias = LANGUAGE_ALIASES[primary];
    if (alias && SUPPORTED_LANGUAGES.includes(alias)) return alias;
    return SUPPORTED_LANGUAGES.includes(primary) ? primary : null;
}

// The sheet's column name -> a tag Intl can name, where the two disagree.
// The rest only carry the `-unfinished` suffix, and their primary subtag is
// already a valid language code.
const COLUMN_TAGS = Object.freeze({
    kr: 'ko',
    arb: 'ar',
    heb: 'he',
    'jp-unfinished': 'ja',
    'de-oe unfinished': 'de-AT',
});

/**
 * The BCP-47 tag a sheet column stands for, for `Intl` and `<html lang>`.
 */
export function languageTag(column) {
    const normalized = String(column || '').trim().toLowerCase();
    if (!normalized) return 'en';
    return COLUMN_TAGS[normalized] || normalized.replace(/[-\s]unfinished$/, '');
}

/**
 * A language's own name, for the picker. Falls back to the tag.
 */
export function languageLabel(column) {
    const tag = languageTag(column);
    try {
        return new Intl.DisplayNames([tag], { type: 'language' }).of(tag) || tag;
    } catch {
        return tag;
    }
}

export function timeAgo(minutes, language) {
    const format = new Intl.RelativeTimeFormat(languageTag(language));
    if (minutes < 60) return format.format(-minutes, 'minute');
    if (minutes < 1440) return format.format(-Math.floor(minutes / 60), 'hour');
    return format.format(-Math.floor(minutes / 1440), 'day');
}

export function scheduleWeekdays(language) {
    const weekday = new Intl.DateTimeFormat(languageTag(language), { weekday: 'short', timeZone: 'UTC' });
    const monday = Date.UTC(2024, 0, 1);
    return Array.from({ length: 7 }, (_, index) => weekday.format(monday + index * 86400000));
}

/**
 * The first of the device's preferred languages we can actually show.
 * `navigator.languages` is ordered by preference, so a user whose first choice
 * we do not carry still gets their second rather than English.
 */
export function resolveLanguage(tags) {
    for (const tag of [].concat(tags ?? [])) {
        const match = matchLanguage(tag);
        if (match) return match;
    }
    return null;
}

/**
 * Which language to start in: the stored one, or the device's.
 *
 * `stored` is only evidence of a preference when the user actually picked it
 * (`chosen`). Boot persists whatever it resolved, so an install that ran a
 * build whose matcher could not read its locale -- every zh-TW, ko-KR, nb-NO
 * and iw-IL tablet before the alias table -- has `en` written in as if it were
 * a choice, and would keep starting in English forever. A stored `en` that
 * nobody chose is therefore re-asked; any other stored language is kept, since
 * that one did match a device once.
 */
export function preferredLanguage({ stored = null, device = null, chosen = false } = {}) {
    if (chosen && stored) return stored;
    if (!chosen && stored && stored !== 'en') return stored;
    return device || stored || 'en';
}

function selectedValues(line, targetColumn) {
    let key = '';
    let start = 0;
    let quote = line.indexOf('"');
    for (let column = 0; column <= targetColumn; column++) {
        const selected = column === 0 || column === targetColumn;
        let end = line.indexOf(',', start);
        let value = '';
        while (quote !== -1 && (end === -1 || quote < end)) {
            if (selected) value += line.slice(start, quote);
            start = quote + 1;
            quote = line.indexOf('"', start);
            while (quote !== -1 && line[quote + 1] === '"') {
                if (selected) value += line.slice(start, quote + 1);
                start = quote + 2;
                quote = line.indexOf('"', start);
            }
            if (quote === -1) {
                end = -1;
                break;
            }
            if (selected) value += line.slice(start, quote);
            start = quote + 1;
            quote = line.indexOf('"', start);
            end = line.indexOf(',', start);
        }
        if (selected) {
            value = (value + line.slice(start, end === -1 ? line.length : end)).trim();
            if (column === 0) key = value;
            if (column === targetColumn) return [key, value];
        }
        if (end === -1) break;
        start = end + 1;
    }
    return [key, ''];
}

export function displayColumn(language) {
    if (language === 'arb') return 'ar';
    if (language === 'heb') return 'he';
    return language;
}

export function unpackTranslations({ revision, keys }, pack, language) {
    if (typeof revision !== 'string' || !revision || revision !== pack.revision || pack.language !== language ||
        !Array.isArray(keys) || !keys.length || !Array.isArray(pack.values) || keys.length !== pack.values.length) {
        throw new Error('Mismatched translation files');
    }
    const table = {};
    const keyIndex = {};
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const value = pack.values[i];
        if (typeof key !== 'string' || !key || Object.prototype.hasOwnProperty.call(table, key) ||
            (value !== null && (typeof value !== 'string' || !value))) throw new Error('Invalid translation entry');
        const folded = key.toLowerCase();
        if (folded === '__proto__') throw new Error('Invalid translation key');
        table[key] = value ?? englishLabel(key);
        keyIndex[folded] = key;
    }
    return { table, keyIndex };
}

export function parseTranslationColumn(csvText, language) {
    const normalizedText = csvText.charCodeAt(0) === 0xFEFF ? csvText.slice(1) : csvText;
    const lines = normalizedText.split(/\r?\n/);
    const headers = lines[0].split(',').map(header => header.trim());
    const targetColumn = headers.indexOf(displayColumn(language));
    if (targetColumn < 0) throw new Error(`Translation column not found: ${language}`);

    const table = {};
    const keyIndex = {};
    for (let index = 1; index < lines.length; index += 1) {
        if (!lines[index]) continue;
        const [key, translation] = selectedValues(lines[index], targetColumn);
        if (!key) continue;
        table[key] = translation || englishLabel(key);
        keyIndex[key.toLowerCase()] = key;
    }
    return { table, keyIndex };
}
