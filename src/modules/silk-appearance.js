import { SETTINGS_RESTORED_EVENT } from './settingsSync.js';

const motionKey = 'silk.reducedMotion';

function applyMotion(reduce) {
    const root = document.documentElement;
    const changed = root.hasAttribute('data-reduced-motion') !== reduce;
    root.toggleAttribute('data-reduced-motion', reduce);
    document.getElementById('silk-reduced-motion').checked = reduce;
    if (changed) document.dispatchEvent(new Event('silk:motionchange'));
}

export function syncAppearance() {
    const root = document.documentElement;
    const style = root.hasAttribute('data-satin') ? 'satin' : 'classic';
    const theme = root.dataset.theme;
    for (const button of document.querySelectorAll('#silk-appearance [data-mode]')) {
        const selected = button.dataset.style === style && button.dataset.mode === theme;
        button.setAttribute('aria-pressed', String(selected));
    }
    const toggle = document.getElementById('theme-toggle');
    if (toggle) toggle.checked = theme === 'dark';
}

export function initAppearance(paintTheme) {
    const trigger = document.getElementById('silk-theme-btn');
    const dialog = document.getElementById('silk-appearance');
    if (!trigger || !dialog || trigger.onclick) return;
    syncAppearance();
    const motion = document.getElementById('silk-reduced-motion');
    applyMotion(localStorage.getItem(motionKey) === 'true');
    motion.onchange = () => {
        applyMotion(motion.checked);
        localStorage.setItem(motionKey, String(motion.checked));
    };

    function dismiss(event) {
        if (!dialog.contains(event.target) && !trigger.contains(event.target)) dialog.close();
    }

    function escape(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        event.preventDefault();
        dialog.close();
        trigger.focus({ preventScroll: true });
    }

    trigger.onclick = () => {
        if (dialog.open) return dialog.close();
        dialog.show();
        trigger.setAttribute('aria-expanded', 'true');
        dialog.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
        document.addEventListener('pointerdown', dismiss, true);
        document.addEventListener('focusin', dismiss, true);
        window.addEventListener('keydown', escape, true);
    };
    dialog.onclose = () => {
        if (dialog.open) return;
        trigger.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', dismiss, true);
        document.removeEventListener('focusin', dismiss, true);
        window.removeEventListener('keydown', escape, true);
    };
    dialog.onclick = event => {
        const option = event.target.closest('button[data-mode]');
        if (!option) return;
        const { mode, style } = option.dataset;
        localStorage.setItem('silk.style', style);
        localStorage.setItem('theme', mode);
        document.documentElement.toggleAttribute('data-satin', style === 'satin');
        paintTheme(mode);
        dialog.close();
        trigger.focus({ preventScroll: true });
    };
    window.addEventListener(SETTINGS_RESTORED_EVENT, ({ detail }) => {
        if (detail.theme === 'light' || detail.theme === 'dark') paintTheme(detail.theme);
        else if ('silk.style' in detail) syncAppearance();
    });
    window.addEventListener('storage', ({ key, newValue }) => {
        if (key === motionKey || key === null) applyMotion(newValue === 'true');
        if (key === 'silk.style') {
            document.documentElement.toggleAttribute('data-satin', newValue === 'satin');
            syncAppearance();
        }
        if (key === 'theme' && (newValue === 'light' || newValue === 'dark')) paintTheme(newValue);
    });
}
