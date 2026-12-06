export function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function safeTagColor(value) {
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value;
    if (value != null) console.warn('Invalid tag color; using the default color.');
    return '#475569';
}

export function safeExternalUrl(value) {
    if (!value) return null;
    try {
        const url = new URL(value, window.location.href);
        if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (error) {
        if (!(error instanceof TypeError)) throw error;
    }
    console.warn('Invalid or unsafe task link was not rendered.');
    return null;
}
