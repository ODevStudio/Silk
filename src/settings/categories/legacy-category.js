import { getPendingReaChanges } from '../settings-data.js';

export async function mountSettingsCategory(context) {
    const { cleanupSettings, initializeSettings } = await import('../settings.js');
    if (!context.isCurrent()) return;
    context.activateLegacy(cleanupSettings);
    await initializeSettings({
        isCurrent: context.isCurrent,
        initialMainCategory: context.mainCategory,
        initialCategory: context.category,
        initialReaChanges: getPendingReaChanges()
    });
    return cleanupSettings;
}
