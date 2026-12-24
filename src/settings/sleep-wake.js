import { scheduleWeekdays } from '../modules/i18n-parser.js';
import { escapeHtml } from './plugin-view.js';

const label = key => `<span data-i18n-key="${key}">${key}</span>`;
const text = key => `<p data-i18n-key="${key}">${key}</p>`;
const toggle = (attrs, checked, handler) => `
    <label class="sleep-switch">
        <input type="checkbox" ${attrs} ${checked ? 'checked' : ''} onchange="${handler}">
        <span></span>
    </label>`;

function switchRow(id, name, checked, handler, body, icon = '') {
    return `
        <div class="sleep-row">
            <div class="sleep-line">
                <label for="${id}" id="${id}-title" ${icon ? `class="sleep-heading ${icon}"` : ''} data-i18n-key="${name}">${name}</label>
                ${toggle(`id="${id}"`, checked, `${handler}(this.checked)`)}
            </div>
            ${body}
        </div>`;
}

export function renderSleepWake({ canExit, sleepExit, wakeLock, profileEnabled, profileOptions }) {
    const sleep = canExit ? switchRow('sleep-exit-toggle', 'Sleep button', sleepExit, 'setSleepExitEnabled',
        text('Hold Sleep to sleep and close the app') + text('Reopening Decaid wakes the machine.')) : '';
    const lock = switchRow('wake-lock-toggle', 'Wake Lock', wakeLock, 'handleWakeLockToggle',
        text('Keep the screen on while the app is active'), 'sleep-display');
    const profile = switchRow('wake-profile-toggle', 'Load Profile on Wake', profileEnabled, 'handleWakeProfileToggle', `
        ${text('Automatically load a chosen profile when the machine wakes from sleep')}
        <div id="wake-profile-select-row" ${profileEnabled ? '' : 'hidden'}>
            <select id="wake-profile-select" aria-labelledby="wake-profile-toggle-title"
                    class="select select-bordered w-full max-w-xs text-[20px] bg-[var(--presence-input-bg)] text-[var(--presence-input-text)] border-[var(--presence-input-border)]"
                    onchange="handleWakeProfileSelect(this.value)">
                <option value="" data-i18n-key="Select a profile">Select a profile</option>
                ${profileOptions}
            </select>
        </div>`, 'sleep-sun');
    return `
        <div id="silk-sleep-wake">
            <section>
                <h3 class="sleep-heading sleep-moon" data-i18n-key="Sleep">Sleep</h3>
                <fieldset id="sleep-controls" aria-label="Sleep" data-i18n-label="Sleep"></fieldset>
                ${sleep}
                ${lock}
            </section>
            <section>
                ${profile}
                <fieldset id="presence-settings-container" aria-label="Wake Schedules" data-i18n-label="Wake Schedules">
                    <p role="status" data-i18n-key="Loading settings...">Loading settings...</p>
                </fieldset>
            </section>
        </div>`;
}

export function renderPresenceError() {
    return `<div role="alert" class="sleep-line">
        ${text('Failed to load settings')}
        <button type="button" class="sleep-primary" data-i18n-key="Retry">Retry</button>
    </div>`;
}

function formatKeepAwakeDuration(minutes, getTranslation) {
    if (!minutes || minutes < 1) return '';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return [hrs && `${hrs} ${getTranslation('hr')}`, mins && `${mins} ${getTranslation('min')}`].filter(Boolean).join(' ');
}

function renderSleepControls(settings) {
    const enabled = settings.userPresenceEnabled;
    return `
        ${switchRow('presence-enabled-toggle', 'Presence Detection', enabled, 'handlePresenceToggle',
            text('Automatically manage machine sleep/wake based on user presence and schedules.'))}
        <div id="sleep-timeout-row" class="sleep-row sleep-line ${enabled ? '' : 'opacity-50'}">
            <label for="sleep-timeout-input" data-i18n-key="Minutes of inactivity before auto-sleep">Minutes of inactivity before auto-sleep</label>
            <fieldset id="sleep-stepper" ${enabled ? '' : 'disabled'}>
                <button type="button" class="sleep-minus" aria-label="Decrease value" data-i18n-label="Decrease value"
                        data-step="-1"></button>
                <input type="number" id="sleep-timeout-input" value="${Number(settings.sleepTimeoutMinutes ?? 30)}"
                       min="0" max="240" onchange="handleSleepTimeoutChange(this.value)">
                ${label(settings.sleepTimeoutMinutes === 0 ? 'Off' : 'min')}
                <button type="button" class="sleep-plus" aria-label="Increase value" data-i18n-label="Increase value"
                        data-step="1"></button>
            </fieldset>
        </div>`;
}

function scheduleRow(schedule, weekdays, translate) {
    if (typeof schedule?.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(schedule.id)
        || typeof schedule.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)
        || !Array.isArray(schedule.daysOfWeek) || !schedule.daysOfWeek.every(day => Number.isInteger(day) && day >= 1 && day <= 7)
        || (schedule.keepAwakeFor != null && (!Number.isInteger(schedule.keepAwakeFor) || schedule.keepAwakeFor < 0 || schedule.keepAwakeFor > 720))) {
        return text('Failed to load settings');
    }
    const days = schedule.daysOfWeek.length ? schedule.daysOfWeek.map(day => weekdays[day - 1]).join(', ')
        : `${weekdays[0]} - ${weekdays[6]}`;
    const duration = formatKeepAwakeDuration(schedule.keepAwakeFor, translate);
    return `
        <div class="schedule-item" data-schedule-id="${schedule.id}" data-time="${schedule.time}"
             data-days="${schedule.daysOfWeek.join(',')}" data-duration="${schedule.keepAwakeFor || 0}">
            <div class="sleep-line">
                <button type="button" data-edit-schedule aria-controls="schedule-editor" aria-expanded="false" title="${escapeHtml(translate('Edit'))}">
                    <strong>${schedule.time}</strong>
                    <span>${escapeHtml(days)}${duration ? ` &middot; ${escapeHtml(duration)}` : ''}</span>
                    <span class="sr-only" data-i18n-key="Edit">Edit</span>
                </button>
                ${toggle(`aria-label="${schedule.time} ${escapeHtml(days)}"`, schedule.enabled, 'handleScheduleToggle(this)')}
            </div>
        </div>`;
}

function scheduleEditor(weekdays) {
    return `
        <div id="schedule-editor" hidden>
            <div class="sleep-line">
                <label for="schedule-time-input" data-i18n-key="Wake Time">Wake Time</label>
                <input type="time" required id="schedule-time-input">
            </div>
            <fieldset class="schedule-days">
                <legend data-i18n-key="Days of Week">Days of Week</legend>
                <div>${weekdays.map((day, i) => `
                    <label><input type="checkbox" value="${i + 1}"><span>${escapeHtml(day)}</span></label>`).join('')}</div>
            </fieldset>
            <div class="sleep-line">
                ${label('Keep Awake For')}
                <div class="schedule-duration">
                    <input type="number" id="keep-awake-hours-input" min="0" max="12" value="0" aria-label="hours" data-i18n-label="hours">
                    ${label('hr')}
                    <input type="number" id="keep-awake-mins-input" min="0" max="59" value="0" aria-label="minutes" data-i18n-label="minutes">
                    ${label('min')}
                </div>
            </div>
            <div class="schedule-actions">
                <button type="button" data-delete-schedule data-i18n-key="Delete">Delete</button>
                <button type="button" data-cancel-schedule data-i18n-key="Cancel">Cancel</button>
                <button type="button" class="sleep-primary" data-save-schedule data-i18n-key="Save">Save</button>
            </div>
        </div>`;
}

export function renderPresenceControls(settings, language, getTranslation) {
    if (typeof settings?.userPresenceEnabled !== 'boolean') throw new Error('Missing sleep settings');
    const schedules = Array.isArray(settings.schedules) ? settings.schedules : [];
    const remaining = settings.userPresenceEnabled && settings.keepAwakeUntil
        ? formatKeepAwakeDuration(Math.ceil((Date.parse(settings.keepAwakeUntil) - Date.now()) / 60000), getTranslation)
        : '';
    const weekdays = scheduleWeekdays(language);
    return {
        sleep: renderSleepControls(settings),
        schedules: `
            <div class="sleep-line">
                <h3 class="sleep-heading sleep-clock" data-i18n-key="Wake Schedules">Wake Schedules</h3>
                <button type="button" class="sleep-plus" aria-controls="schedule-editor" aria-expanded="false" data-i18n-key="Add Schedule">Add Schedule</button>
            </div>
            ${remaining ? `<p id="keep-awake-remaining">${label('Keep Awake For')} ${escapeHtml(remaining)}</p>` : ''}
            ${scheduleEditor(weekdays)}
            ${schedules.length ? schedules.map(row => scheduleRow(row, weekdays, getTranslation)).join('') : text('No schedules configured')}`
    };
}
