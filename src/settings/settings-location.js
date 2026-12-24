const STORAGE_KEY = 'streamline.settings.location';

export function readSettingsLocation() {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (value?.mainCategory === 'miscellaneous' && ['wakelock', 'presence'].includes(value.category)) {
            return { mainCategory: 'machine', category: 'wakeschedules' };
        }
        return typeof value?.mainCategory === 'string' && typeof value?.category === 'string'
            ? value
            : null;
    } catch {
        return null;
    }
}

export function writeSettingsLocation(mainCategory, category) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ mainCategory, category }));
    } catch {}
}
