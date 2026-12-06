export function toMinutes(hhmm) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

export function fromMinutes(total) {
    const wrapped = ((total % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseSmartTime(raw) {
    const cleaned = (raw || '').trim().toLowerCase();
    if (!cleaned) return null;

    if (cleaned === 'jetzt' || cleaned === 'now') {
        const now = new Date();
        const mins = now.getHours() * 60 + Math.round(now.getMinutes() / 5) * 5;
        return fromMinutes(mins);
    }

    const colonMatch = /^(\d{1,2}):(\d{1,2})$/.exec(cleaned);
    if (colonMatch) {
        const h = Number(colonMatch[1]);
        const m = Number(colonMatch[2]);
        if (h <= 23 && m <= 59) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        }
        return null;
    }

    if (/^\d{1,4}$/.test(cleaned)) {
        let h = 0, m = 0;
        if (cleaned.length <= 2) {
            h = Number(cleaned);
        } else if (cleaned.length === 3) {
            h = Number(cleaned[0]);
            m = Number(cleaned.slice(1));
        } else {
            h = Number(cleaned.slice(0, 2));
            m = Number(cleaned.slice(2));
        }
        if (h <= 23 && m <= 59) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        }
    }
    return null;
}

function parseMinutes(input, maximum) {
    const text = String(input || '').trim().toLowerCase().replace(',', '.');
    if (!text) return 0;

    const hMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:h|std\.?|stunden?)/);
    const mMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:m|min\.?|minuten?)/);

    if (hMatch || mMatch) {
        const h = hMatch ? parseFloat(hMatch[1]) : 0;
        const m = mMatch ? parseFloat(mMatch[1]) : 0;
        return Math.max(0, Math.min(maximum, Math.round(h * 60 + m)));
    }

    if (/^\d+(?:\.\d+)?$/.test(text)) {
        return Math.max(0, Math.min(maximum, Math.round(parseFloat(text))));
    }

    return 0;
}

export function parseDurationToMinutes(input) {
    return parseMinutes(input, 1440);
}

export function parseWeekDuration(input) {
    return parseMinutes(input, 600);
}

export function getMonday(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
}

export function getWeekInfo(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const year = d.getUTCFullYear();
    const start = Date.UTC(year, 0, 1);
    const week = Math.ceil(((d.getTime() - start) / 86400000 + 1) / 7);
    return { week, year };
}

export function formatDate(date) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${day}.${month}.${date.getFullYear()}`;
}

export function parseHoursInput(text) {
    const value = String(text || '').trim().toLowerCase().replace(',', '.');
    if (!value) return null;

    const dMatch = value.match(/(\d+(?:\.\d+)?)\s*(?:d|t|pt|tage?)\b/);
    const hMatch = value.match(/(\d+(?:\.\d+)?)\s*(?:h|std\.?|stunden?)/);
    const mMatch = value.match(/(\d+(?:\.\d+)?)\s*(?:m|min\.?|minuten?)/);

    if (dMatch || hMatch || mMatch) {
        const d = dMatch ? parseFloat(dMatch[1]) : 0;
        const h = hMatch ? parseFloat(hMatch[1]) : 0;
        const m = mMatch ? parseFloat(mMatch[1]) : 0;
        return Math.round((d * 8 + h + m / 60) * 100) / 100;
    }

    if (/^\d+(?:\.\d+)?$/.test(value)) {
        return Math.round(parseFloat(value) * 100) / 100;
    }
    return null;
}

export function formatHoursValue(hours) {
    if (hours == null || isNaN(hours) || hours <= 0) return '';
    return String(Math.round(hours * 100) / 100).replace('.', ',') + 'h';
}

export function parseTableHoursInput(text) {
    const value = text.trim();
    if (!value) return 0;
    if (/^\d+(?:[.,]\d+)?$/.test(value)) {
        const hours = Math.round(Number(value.replace(',', '.')) * 100) / 100;
        return Number.isFinite(hours) ? hours : null;
    }
    const duration = /^\d+(?:[.,]\d+)?\s*(?:d|t|pt|tage?|h|std\.?|stunden?|m|min\.?|minuten?)(?:\s+\d+(?:[.,]\d+)?\s*(?:d|t|pt|tage?|h|std\.?|stunden?|m|min\.?|minuten?))*$/i;
    if (!duration.test(value)) return null;
    const units = new Set();
    let hours = 0;
    for (const match of value.matchAll(/(\d+(?:[.,]\d+)?)\s*(d|t|pt|tage?|h|std\.?|stunden?|m|min\.?|minuten?)(?=\s|$)/gi)) {
        const unit = /^(d|t|pt)/i.test(match[2]) ? 'd' : /^(h|s)/i.test(match[2]) ? 'h' : 'm';
        if (units.has(unit)) return null;
        units.add(unit);
        hours += Number(match[1].replace(',', '.')) * (unit === 'd' ? 8 : unit === 'h' ? 1 : 1 / 60);
    }
    const rounded = Math.round(hours * 100) / 100;
    return Number.isFinite(rounded) ? rounded : null;
}
