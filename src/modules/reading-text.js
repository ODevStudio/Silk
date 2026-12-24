export function setReadingText(element, value) {
    if (!element) return false;
    const text = String(value ?? '');
    const node = element.firstChild;
    if (node?.nodeType === 3 && !node.nextSibling) {
        if (node.data === text) return false;
        node.data = text;
    } else {
        if (!node && !text) return false;
        element.textContent = text;
    }
    return true;
}
