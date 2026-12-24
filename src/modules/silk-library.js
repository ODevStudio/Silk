import { appendTargets, targetDetails } from './silk-deck.js';
import { assignProfile, availableProfiles, favoriteAssignments, getActiveProfileId, translateProfileTitle } from './profileManager.js';
import { getCurrentLanguage, getTranslation as t } from './i18n.js';
import { formatTemp, getTempUnit } from './units.js';
import { profileSwitchDial } from './profile-overrides.js';
import { setReadingText } from './reading-text.js';
import { removeClosedDialog } from './silk-motion.js';

function element(parent, tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
}

function weights({ profile, metadata }) {
    const { targetDoseWeight, targetYield } = profileSwitchDial(metadata, profile.target_weight);
    const grams = n => Number(n) > 0 && Number.isFinite(Number(n)) ? Number(n) + 'g' : '-';
    const ratio = targetDoseWeight > 0 && targetYield > 0 ? '1:' + (targetYield / targetDoseWeight).toFixed(2) : '-';
    return { dose: grams(targetDoseWeight), yield: grams(targetYield), ratio };
}

export function paintRecipeDetail(record) {
    const detail = document.getElementById('silk-recipe-detail');
    if (!detail) return;
    if (!record?.profile) return detail.replaceChildren();
    const values = weights(record);
    const temp = targetDetails(record, t, formatTemp).find(target => target.key === 'temp');
    const entries = [['Brew', temp ? temp.value + temp.unit : '-'], ['Dose', values.dose], ['Drink', values.yield], ['Ratio', values.ratio]];
    for (const [i, [label, value]] of entries.entries()) {
        const cell = detail.children[i] || element(detail, 'div');
        setReadingText(cell.children[0] || element(cell, 'dt'), t(label));
        setReadingText(cell.children[1] || element(cell, 'dd'), value);
    }
}

const NOTES_TRUNCATE_LENGTH = 220;

export function renderProfileNotes(container, notes, expanded = false) {
    let paragraph = container.firstElementChild;
    if (!paragraph) {
        paragraph = document.createElement('p');
        container.replaceChildren(paragraph);
    }
    const body = paragraph.firstElementChild || element(paragraph, 'span');
    const text = String(notes || t('No notes for this profile.'));
    const long = text.length > NOTES_TRUNCATE_LENGTH;
    const visible = long && !expanded ? text.slice(0, NOTES_TRUNCATE_LENGTH).trim() + '\u2026' : text;
    setReadingText(body, long ? visible + ' ' : visible);
    if (!long) {
        paragraph.children[1]?.remove();
        return;
    }
    let toggle = paragraph.children[1];
    if (!toggle) {
        toggle = element(paragraph, 'button');
        toggle.type = 'button';
        toggle.className = 'font-bold text-[var(--mimoja-blue-v2)]';
        toggle.dataset.notesToggle = '';
    }
    toggle.setAttribute('aria-expanded', String(expanded));
    setReadingText(toggle, t(expanded ? 'Read less' : 'Read more'));
    toggle.onclick = () => renderProfileNotes(container, notes, !expanded);
}

function assignments() {
    return Array.from({ length: 5 }, (_, i) => favoriteAssignments[i]);
}

export function librarySnapshot() {
    return JSON.stringify([availableProfiles, assignments(), getActiveProfileId(), getCurrentLanguage(), getTempUnit()]);
}

function setStar(button, key, title) {
    const pinned = assignments().includes(key);
    button.setAttribute('aria-pressed', String(pinned));
    button.title = t(pinned ? 'Remove' : 'Assign favourite') + ': ' + title;
    button.setAttribute('aria-label', button.title);
}

function chooseSlot(source, key, title, refresh) {
    document.querySelector('.silk-slots:not([open])')?.remove();
    const slots = assignments();
    const pin = slots.indexOf(key);
    const dialog = element(document.getElementById('left-panel'), 'dialog');
    dialog.className = 'silk-slots';
    dialog.setAttribute('aria-label', title);
    const header = element(dialog, 'header');
    element(header, 'h2', t(pin < 0 ? 'Assign favourite' : 'Remove') + ': ' + title);
    const cancel = element(header, 'button');
    cancel.className = 'silk-cancel';
    cancel.setAttribute('aria-label', t('Cancel'));
    cancel.title = t('Cancel');
    cancel.onclick = () => dialog.close();
    dialog.onclose = () => removeClosedDialog(dialog);
    const slotsToShow = pin < 0 ? slots.map((_, slot) => slot) : [pin];
    for (const slot of slotsToShow) {
        const previous = availableProfiles[slots[slot]];
        const button = element(dialog, 'button');
        button.dataset.slot = slot;
        button.title = pin >= 0 ? t('Remove') : t('Assign to favourite {n}').replace('{n}', slot + 1);
        element(button, 'span', String(slot + 1));
        const label = element(button, 'strong', previous?.profile ? translateProfileTitle(previous.profile.title) : t('Assign favourite'));
        if (previous?.profile) {
            appendTargets(label, targetDetails(previous, t, formatTemp), button);
            if (pin >= 0) element(button, 'small', t('Remove'));
        }
        button.onclick = async () => {
            if (dialog.hasAttribute('aria-busy')) return;
            if (source.isConnected && slots[slot] === favoriteAssignments[slot] && availableProfiles[key]?.profile) {
                dialog.setAttribute('aria-busy', 'true');
                await assignProfile(slot, pin < 0 ? key : null);
                if (source.isConnected) refresh();
            }
            dialog.close();
        };
    }
    dialog.showModal();
}

export function decorateProfileRow(row, record, refresh) {
    const { profileKey, profileTitle } = row.dataset;
    if (profileKey === getActiveProfileId()) row.setAttribute('aria-current', 'true');
    row.tabIndex = 0;
    row.onkeydown = event => {
        if (event.target !== row || ![' ', 'Enter'].includes(event.key)) return;
        event.preventDefault();
        row.click();
    };
    const label = row.querySelector('div');
    const values = weights(record);
    if (values.dose !== '-' || values.yield !== '-') {
        const summary = element(label, 'small', values.dose + ' \u2192 ' + values.yield);
        summary.className = 'silk-row-summary';
    }
    appendTargets(label, targetDetails(record, t, formatTemp), row);
    if (record.isDraft || record.visibility === 'hidden') return;
    const star = element(row, 'button');
    star.className = 'silk-star';
    setStar(star, profileKey, profileTitle);
    star.onpointerdown = event => event.stopPropagation();
    star.onclick = event => {
        event.stopPropagation();
        chooseSlot(star, profileKey, profileTitle, () => {
            if (onlyFavorites()) return refresh();
            for (const button of row.parentNode.querySelectorAll('.silk-star')) {
                const { profileKey, profileTitle } = button.parentNode.dataset;
                setStar(button, profileKey, profileTitle);
            }
        });
    };
}

function onlyFavorites() {
    return document.getElementById('silk-favorites')?.getAttribute('aria-pressed') === 'true';
}

export function scopedProfiles(records) {
    if (!onlyFavorites()) return Object.entries(records);
    return assignments().filter(key => key && records[key]?.profile).map(key => [key, records[key]]);
}

export function initLibrary(refresh) {
    const filter = document.getElementById('silk-favorites');
    filter.disabled = false;
    filter.title = filter.getAttribute('aria-label');
    filter.onclick = () => {
        filter.setAttribute('aria-pressed', String(!onlyFavorites()));
        refresh();
    };
    document.getElementById('search_profile').dataset.label = t('Search');
    for (const button of document.querySelectorAll('#left-panel button[aria-label]')) {
        button.title = button.getAttribute('aria-label');
    }
}
