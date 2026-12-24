import { createPresenceSchedule, updatePresenceSchedule, deletePresenceSchedule } from '../modules/api.js';
import { getTranslation } from '../modules/i18n.js';
import { showToast } from '../modules/ui.js';

export function setPresencePending(container, pending) {
    container.disabled = pending;
    container.closest('#silk-sleep-wake').querySelector('#sleep-controls').disabled = pending;
}

export function canLeaveSchedule() {
    const editor = document.querySelector('#schedule-editor:not([hidden])');
    return !editor || editor.canLeave();
}

export function bindScheduleEditor(container, refresh) {
    const editor = container.querySelector('#schedule-editor');
    const time = editor.querySelector('#schedule-time-input');
    const hours = editor.querySelector('#keep-awake-hours-input');
    const minutes = editor.querySelector('#keep-awake-mins-input');
    const days = [...editor.querySelectorAll('input[type=checkbox]')];
    const remove = editor.querySelector('[data-delete-schedule]');
    const save = editor.querySelector('[data-save-schedule]');
    const triggers = container.querySelectorAll('[aria-controls="schedule-editor"]');
    let trigger;
    let row;
    let original;

    function updateValidity() {
        save.disabled = !days.some(day => day.checked);
    }

    function open(button) {
        trigger = button;
        row = button.closest('[data-schedule-id]');
        const { time: value, days: selected, duration } = row?.dataset || {};
        time.value = value || '';
        hours.value = Math.floor((Number(duration) || 0) / 60);
        minutes.value = (Number(duration) || 0) % 60;
        for (const day of days) day.checked = !selected || selected.split(',').includes(day.value);
        original = values();
        remove.hidden = !row;
        updateValidity();
        button.parentElement.after(editor);
        button.setAttribute('aria-expanded', 'true');
        for (const item of triggers) item.disabled = true;
        editor.hidden = false;
        time.focus({ preventScroll: true });
        editor.scrollIntoView({ block: 'nearest' });
    }

    function close() {
        editor.hidden = true;
        for (const item of triggers) item.disabled = false;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus({ preventScroll: true });
    }

    function values() {
        const selected = days.filter(day => day.checked).map(day => Number(day.value));
        return {
            time: time.value,
            daysOfWeek: selected.length === 7 ? [] : selected,
            keepAwakeFor: Number(hours.value) * 60 + Number(minutes.value)
        };
    }

    function changes() {
        const current = values();
        return Object.fromEntries(Object.entries(current).filter(([key, value]) =>
            JSON.stringify(original[key]) !== JSON.stringify(value)));
    }

    function changed() {
        return save.disabled || Object.keys(changes()).length > 0;
    }

    async function commit(deleting = false) {
        if (container.disabled || editor.hidden) return false;
        const id = row?.dataset.scheduleId;
        if (deleting) {
            if (!id || !confirm(getTranslation('Are you sure you want to delete this schedule?'))) return false;
        } else {
            if (!time.reportValidity()) return false;
            if (save.disabled) {
                days[0].focus();
                return false;
            }
            const h = Number(hours.value);
            const m = Number(minutes.value);
            if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59 || h * 60 + m > 720) {
                showToast('Keep awake duration cannot exceed 12 hours (720 minutes)', 5000, 'error');
                hours.focus();
                return false;
            }
            if (id && !changed()) {
                close();
                return true;
            }
        }
        setPresencePending(container, true);
        try {
            if (deleting) {
                await deletePresenceSchedule(id);
            } else {
                if (id) await updatePresenceSchedule(id, changes());
                else await createPresenceSchedule({ ...values(), enabled: true });
            }
            if (!editor.isConnected) return false;
            showToast(deleting ? 'Schedule deleted' : id ? 'Settings updated' : 'Schedule created', 3000, 'success');
            close();
            await refresh(container);
            return container.isConnected;
        } catch {
            showToast(deleting ? 'Failed to delete schedule' : id ? 'Failed to update schedule' : 'Failed to create schedule', 5000, 'error');
            return false;
        } finally {
            setPresencePending(container, false);
        }
    }

    for (const button of triggers) button.onclick = () => open(button);
    for (const day of days) day.onchange = updateValidity;
    editor.querySelector('[data-cancel-schedule]').onclick = close;
    editor.onkeydown = event => {
        if (event.key === 'Escape' && !container.disabled) {
            event.stopPropagation();
            close();
        }
    };
    remove.onclick = () => commit(true);
    save.onclick = () => commit();
    editor.canLeave = () => !container.disabled && (!changed() || confirm(getTranslation('Discard changes and exit the editor.')));
    editor.saveSchedule = () => !row && !changed() ? !container.disabled : commit();
}
