import { getTranslation } from '../modules/i18n.js';

function placeSubcategories(button, panel) {
    const focused = panel.contains(document.activeElement) ? document.activeElement : null;
    if (matchMedia('(orientation: portrait)').matches) {
        document.getElementById('main-categories-panel').after(panel);
    } else {
        button.after(panel);
    }
    focused?.focus({ preventScroll: true });
}

export function setSearchVisible(results, visible) {
    results.parentElement.toggleAttribute('data-searching', visible);
    results.hidden = !visible;
    if (!visible) {
        results.replaceChildren();
        revealCurrent(results.parentElement);
    }
}

export function hideRepeatedHeading(content) {
    const heading = content.querySelector(':scope > div > .font-semibold:first-child');
    const label = heading?.matches('p') ? heading : heading?.querySelector(':scope > p:only-child');
    const page = document.getElementById('settings-current-page')?.dataset.i18nKey;
    if (!page || !label) return;
    if (!label.hasAttribute('data-page-title') && label.dataset.i18nKey !== page) return;
    heading.hidden = true;
    const divider = heading.nextElementSibling;
    if (divider?.matches('hr') || divider?.querySelector(':scope > hr:only-child')) divider.hidden = true;
}

export function expandCategory(button) {
    const panel = document.getElementById('sub-categories-panel');
    for (const item of document.querySelectorAll('.settings-nav-btn')) {
        item.setAttribute('aria-expanded', String(item === button));
        if (item === button) item.setAttribute('aria-controls', panel.id);
        else item.removeAttribute('aria-controls');
    }
    panel.hidden = false;
    placeSubcategories(button, panel);
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function toggleCategory(button) {
    if (!button.hasAttribute('aria-controls')) return false;
    const panel = document.getElementById('sub-categories-panel');
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) revealSelection(panel);
    return true;
}

function revealSelection(panel) {
    panel.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function revealCurrent(root) {
    root.querySelector('.settings-nav-btn[aria-controls]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    revealSelection(root.querySelector('#sub-categories-panel'));
}

export function showLocation(button) {
    const main = document.querySelector('.settings-nav-btn[aria-controls]');
    for (const [id, source] of [['settings-current-group', main], ['settings-current-page', button]]) {
        const label = source.querySelector('span').dataset.i18nKey;
        const target = document.getElementById(id);
        target.dataset.i18nKey = label;
        target.textContent = getTranslation(label);
    }
    document.getElementById('right-panel').scrollTop = 0;
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function bindSidebar(root) {
    const portrait = matchMedia('(orientation: portrait)');
    const panel = root.querySelector('#sub-categories-panel');
    const onRotate = () => {
        const current = root.querySelector('.settings-nav-btn[aria-controls]');
        if (!current) return;
        placeSubcategories(current, panel);
        revealCurrent(root);
    };
    portrait.addEventListener('change', onRotate);
    const frame = requestAnimationFrame(() => revealCurrent(root));

    const handle = root.querySelector('#separator');
    const sidebar = root.querySelector('#left-panel');
    handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        const box = sidebar.getBoundingClientRect();
        const scale = sidebar.offsetWidth / box.width;
        handle.onpointermove = move => {
            if (move.pointerId !== event.pointerId) return;
            const width = (move.clientX - box.left) * scale;
            root.style.setProperty('--sidebar-width', Math.round(Math.max(340, Math.min(650, width))) + 'px');
        };
        handle.onlostpointercapture = () => { handle.onpointermove = null; };
    });
    return () => {
        cancelAnimationFrame(frame);
        portrait.removeEventListener('change', onRotate);
    };
}
