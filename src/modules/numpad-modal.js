import { getValueFromStore, setValueInStore, getShots } from './api.js';
import { flashElement } from './ui.js';
import { getTranslation } from './i18n.js';
import { getTempUnit, boundToDisplay } from './units.js';
import { shouldUseNumpad } from './numpad-policy.js';

const fieldDisplayElementIds = {
    'dose-in': 'dose-in-value',
    'drink-out': 'drink-out-value',
    'temperature': 'temp-value',
    'grind': 'grind-value',
    'steam-duration': 'steam-duration-value',
    'steam-flow': 'steam-flow-value',
    'flush': 'flush-value',
    'hot-water-vol': 'hot-water-vol-value',
    'hot-water-temp': 'hot-water-temp-value',
};

let numpadModalInitialized = false;
let currentInputElement = null;
let currentValue = '0';
let originalValue = '0';
let previousValues = [];
let onConfirmCallback = null;
let isFirstInput = false;
let currentConfig = null;

export async function getPreviousValues(fieldType) {
    try {
        const values = await getValueFromStore('numpad', `previous-values-${fieldType}`);
        return values || [];
    } catch {
        return [];
    }
}

export async function savePreviousValue(fieldType, value) {
    try {
        const existing = await getPreviousValues(fieldType);
        const newList = [value, ...existing.filter(v => v !== value)].slice(0, 8);
        await setValueInStore('numpad', `previous-values-${fieldType}`, newList);
    } catch {}
}

export async function getValuesFromShotHistory(fieldType, limit = 8) {
    try {
        const response = await getShots({ limit: 20 });
        
        let shots = [];
        if (Array.isArray(response)) {
            shots = response;
        } else if (Array.isArray(response?.items)) {
            shots = response.items;
        } else if (response && Array.isArray(response.shots)) {
            shots = response.shots;
        } else return [];
        
        const values = [];
        shots.forEach(shot => {
            const workflow = shot.workflow || {};
            const value = {
                'dose-in': workflow.context?.targetDoseWeight ?? workflow.doseData?.doseIn,
                'drink-out': workflow.context?.targetYield ?? workflow.doseData?.drinkOut,
                grind: workflow.context?.grinderSetting ?? workflow.grinderData?.setting
            }[fieldType];
            if (value != null) values.push(String(value));
        });
        return [...new Set(values)].slice(0, limit);
    } catch {
        return [];
    }
}

function createModalHTML() {
    const overlay = document.createElement('dialog');
    overlay.id = 'numpad-modal-overlay';
    overlay.className = 'numpad-modal-overlay';
    overlay.setAttribute('aria-labelledby', 'numpad-title');
    overlay.tabIndex = -1;
    overlay.innerHTML = `
        <div class="numpad-modal-container">
            <div class="numpad-modal-header">
                <button class="numpad-modal-cancel" id="numpad-cancel"></button>
                <span class="numpad-modal-title" id="numpad-title"></span>
                <button class="numpad-modal-confirm" id="numpad-confirm"></button>
            </div>
            <div class="numpad-modal-content">
                <div class="numpad-modal-left">
                    <div class="numpad-modal-input-value" id="numpad-display-value" aria-live="polite"></div>
                    <div class="numpad-modal-input-label"></div>
                    <div id="numpad-previous-values-container">
                        <div class="numpad-modal-previous-title"></div>
                        <div id="numpad-previous-grid"></div>
                    </div>
                </div>
                <div class="numpad-modal-numpad">
                    ${[1,2,3,4,5,6,7,8,9].map(n => `<button class="numpad-modal-numpad-btn" data-number="${n}">${n}</button>`).join('')}
                    <button class="numpad-modal-numpad-btn numpad-decimal" data-action="decimal">.</button>
                    <button class="numpad-modal-numpad-btn" data-number="0">0</button>
                    <button class="numpad-modal-numpad-btn numpad-delete" data-action="delete"></button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    // 'close' fires on EVERY closure path, including ESC (which closes a native
    // <dialog> without going through closeModal) — restore page scroll there so
    // an ESC'd numpad can't leave the body stuck at overflow:hidden.
    overlay.addEventListener('close', () => {
        document.body.style.overflow = '';
    });

    return overlay;
}

function updateDisplay() {
    const displayElement = document.getElementById('numpad-display-value');
    if (!displayElement) return;
    // Prefer the live config set by openModal — covers caller-supplied fieldTypes
    // (e.g. 'pe-temp', 'pe-pump') that aren't keys in the static fieldConfig dict.
    const config = currentConfig || fieldConfig[currentFieldType] || fieldConfig['dose-in'];
    // Built from nodes, never markup: config.unit can come from a plugin.
    const cursor = document.createElement('span');
    cursor.className = 'numpad-modal-input-cursor';
    const unit = document.createElement('span');
    unit.className = 'numpad-unit-text';
    unit.textContent = config.unit || '';
    displayElement.replaceChildren(document.createTextNode(currentValue), cursor, unit);
}

function handleNumberClick(num) {
    if (isFirstInput) {
        currentValue = num;
        isFirstInput = false;
    } else if (currentValue === '0' || currentValue === '') {
        currentValue = num;
    } else if (currentValue === '-0') {
        currentValue = '-' + num;
    } else if (currentValue.replace('-', '').length < 5) {
        currentValue = currentValue + num;
    }
    updateDisplay();
}

function handleDecimalClick() {
    // A caller that needs negative numbers (config.signed) turns this key into +/-.
    if (currentConfig?.signed) {
        // First key press replaces the shown value, so +/- there starts a negative number.
        currentValue = isFirstInput ? '-0'
            : (currentValue.startsWith('-') ? currentValue.slice(1) : '-' + currentValue);
        isFirstInput = false;
        updateDisplay();
        return;
    }
    if (isFirstInput) {
        currentValue = '0.';
        isFirstInput = false;
        updateDisplay();
    } else if (!currentValue.includes('.') && currentValue.length < 5) {
        currentValue = currentValue + '.';
        updateDisplay();
    }
}

function handleBackspace() {
    isFirstInput = false;
    if (currentValue.length > 0) {
        currentValue = currentValue.slice(0, -1);
        if (currentValue === '' || currentValue === '-') {
            currentValue = '0';
        }
        updateDisplay();
    }
}

function handlePreviousValue(value) {
    currentValue = value;
    isFirstInput = false;
    const displayId = fieldDisplayElementIds[currentFieldType];
    if (displayId) flashElement(document.getElementById(displayId));
    handleConfirm();
}

function renderPreviousValues() {
    const container = document.getElementById('numpad-previous-values-container');
    const grid = document.getElementById('numpad-previous-grid');

    if (!previousValues || previousValues.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';
    grid.innerHTML = '';

    const rows = [previousValues.slice(0, 2), previousValues.slice(2, 4)];
    rows.forEach(rowValues => {
        if (rowValues.length === 0) return;
        const row = document.createElement('div');
        row.className = 'numpad-previous-row';
        rowValues.forEach(value => {
            const btn = document.createElement('button');
            btn.className = 'numpad-modal-previous-btn';
            btn.textContent = value;
            btn.addEventListener('click', () => handlePreviousValue(value));
            row.appendChild(btn);
        });
        grid.appendChild(row);
    });
}

let currentFieldType = 'dose-in';

const fieldConfig = {
    'dose-in': { title: 'DOSE', unit: 'g', defaultValue: '20', label: 'Input value between 1–120' },
    'drink-out': { title: 'DRINK OUT', unit: 'g', defaultValue: '40', label: 'Input value between 1–200' },
    'temperature': { title: 'TEMPERATURE', unit: '°c', defaultValue: '93', label: 'Input value between 70–110' },
    'grind': { title: 'GRIND', unit: '', defaultValue: '1', label: 'Input value between 0–9999' },
    'steam-duration': { title: 'STEAM DURATION', unit: 's', defaultValue: '30', label: 'Input value 0–255 (0 = steam off)' },
    'steam-flow': { title: 'STEAM FLOW', unit: 'ml/s', defaultValue: '1.0', label: 'Input value between 0.1–10.0' },
    'flush': { title: 'FLUSH', unit: 's', defaultValue: '5', label: 'Input value 0–60 (0 = no flush)' },
    'hot-water-vol': { title: 'HOT WATER VOL', unit: 'ml', defaultValue: '50', label: 'Input value 0–500 (0 = no limit)' },
    'hot-water-temp': { title: 'HOT WATER TEMP', unit: '°c', defaultValue: '85', label: 'Input value between 70–110' }
};

function getFieldDisplayValue(value, fieldType) {
    const config = fieldConfig[fieldType] || fieldConfig['dose-in'];
    return value + config.unit;
}

async function openModal(inputElement, options = {}) {
    if (!numpadModalInitialized) {
        initializeNumpadModal();
    }
    
    currentInputElement = inputElement;
    currentFieldType = options.fieldType || 'dose-in';

    let config = options.config || fieldConfig[currentFieldType] || fieldConfig['dose-in'];
    // 'temperature' / 'hot-water-temp' are Celsius-canonical fields shown in
    // whichever unit the user picked in Settings — resolve unit/bounds here so
    // every caller (main-page presets, mobile tap-to-edit) gets it for free.
    if (currentFieldType === 'temperature' || currentFieldType === 'hot-water-temp') {
        config = {
            ...config,
            unit: getTempUnit() === 'F' ? '°F' : '°c',
            defaultValue: String(boundToDisplay(Number(config.defaultValue))),
            label: `Input value between ${boundToDisplay(70)}–${boundToDisplay(110)}`,
        };
    }
    currentConfig = config;
    const decimalKey = document.querySelector('.numpad-modal-numpad-btn[data-action="decimal"]');
    if (decimalKey) {
        decimalKey.textContent = config.signed ? '±' : '.';
        decimalKey.setAttribute('aria-label', getTranslation(config.signed ? 'Plus or minus' : 'Decimal point'));
    }
    const inputValue = inputElement.value || inputElement.getAttribute('data-default') || config.defaultValue;
    // Remove any existing units for editing
    currentValue = inputValue.replace(/[g°cF]/g, '').trim() || config.defaultValue;
    originalValue = currentValue;
    
    isFirstInput = true;
    
    const overlay = document.getElementById('numpad-modal-overlay');
    overlay.querySelector('#numpad-title').textContent = getTranslation(config.title);
    overlay.querySelector('#numpad-cancel').textContent = getTranslation('Cancel');
    overlay.querySelector('#numpad-confirm').textContent = getTranslation('Confirm');
    overlay.querySelector('.numpad-modal-previous-title').textContent = getTranslation('Previous Values');
    overlay.querySelector('.numpad-delete').setAttribute('aria-label', getTranslation('Delete'));
    const labelEl = document.querySelector('.numpad-modal-input-label');
    if (labelEl) {
        // Synthesize from min/max when caller supplied them so the helper text
        // always reflects the actual valid range + unit for the field.
        const hasRange = config.min !== undefined && config.max !== undefined;
        const labelText = hasRange
            ? `${config.min}–${config.max}${config.unit ? ' ' + config.unit : ''}`
            : (config.label || '');
        labelEl.textContent = getTranslation(labelText);
    }
    
    // Load previous values
    let storedValues = await getPreviousValues(currentFieldType);
    
    // If no stored values and field supports shot history, get from shots
    if (storedValues.length === 0 && ['dose-in', 'drink-out', 'grind'].includes(currentFieldType)) {
        storedValues = await getValuesFromShotHistory(currentFieldType);
    }
    
    previousValues = storedValues.length > 0 ? storedValues : (options.previousValues || []);
    onConfirmCallback = options.onConfirm || null;
    
    renderPreviousValues();
    updateDisplay();
    if (!overlay.open) overlay.showModal();
    overlay.focus();
    document.body.style.overflow = 'hidden';
}

function closeModal() {
    const overlay = document.getElementById('numpad-modal-overlay');
    if (overlay.open) overlay.close();
    document.body.style.overflow = '';
}

function handleCancel() {
    currentValue = originalValue;
    closeModal();
}

function handleConfirm() {
    // Confirm what is on the display. This used to blank a bare "0" to '',
    // because handleBackspace() lands on "0" when the field is cleared and the
    // two states are indistinguishable in currentValue. But every caller reads
    // the result with parseFloat and drops NaN, so a deliberate 0 was silently
    // discarded -- e.g. 0 bar is how a flow step's pressure limit is switched
    // off, and entering it did nothing at all.
    const finalValue = currentValue;
    
    if (currentInputElement) {
        currentInputElement.value = finalValue;
        currentInputElement.dispatchEvent(new Event('change', { bubbles: true }));
        currentInputElement.dispatchEvent(new Event('input', { bubbles: true }));
    }
    
    // Save to previous values
    savePreviousValue(currentFieldType, finalValue);
    
    if (onConfirmCallback) {
        onConfirmCallback(finalValue);
    }
    
    closeModal();
}

function initializeNumpadModal() {
    if (numpadModalInitialized) return;
    
    createModalHTML();
    document.getElementById('numpad-cancel').addEventListener('click', handleCancel);
    document.getElementById('numpad-confirm').addEventListener('click', handleConfirm);
    
    const numpadButtons = document.querySelectorAll('.numpad-modal-numpad-btn[data-number]');
    numpadButtons.forEach(button => {
        button.addEventListener('click', () => {
            const number = button.getAttribute('data-number');
            handleNumberClick(number);
        });
    });
    
    document.querySelector('.numpad-modal-numpad-btn[data-action="decimal"]').addEventListener('click', handleDecimalClick);
    document.querySelector('.numpad-modal-numpad-btn[data-action="delete"]').addEventListener('click', handleBackspace);
    
    const overlay = document.getElementById('numpad-modal-overlay');
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            handleCancel();
        }
    });
    
    numpadModalInitialized = true;
}

function attachToNumericInputs(selector = 'input[type="number"]', options = {}) {
    if (!shouldUseNumpad()) return;
    
    const inputs = document.querySelectorAll(selector);
    
    inputs.forEach(input => {
        if (input.hasAttribute('data-numpad-attached')) return;
        
        input.setAttribute('data-numpad-attached', 'true');
        
        input.addEventListener('focus', (e) => {
            e.preventDefault();
            openModal(input, {
                previousValues: options.previousValues || [],
                onConfirm: options.onConfirm || null
            });
        });
        
        input.addEventListener('click', (e) => {
            openModal(input, {
                previousValues: options.previousValues || [],
                onConfirm: options.onConfirm || null
            });
        });
        
        input.readOnly = true;
        input.style.cursor = 'pointer';
    });
}

function initNumpadModal() {
    const shouldUse = shouldUseNumpad();
    
    if (shouldUse) {
        initializeNumpadModal();
    }
}

// Reset function to allow reinitialization after DOM changes (e.g., router page loads)
function resetNumpadModal() {
    numpadModalInitialized = false;
}

// Expose for manual testing in browser console
window.initNumpadModal = initNumpadModal;
window.openNumpadModal = openModal;
window.resetNumpadModal = resetNumpadModal;

export { initNumpadModal, attachToNumericInputs, openModal, shouldUseNumpad, initializeNumpadModal, resetNumpadModal };
