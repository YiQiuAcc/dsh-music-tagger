import { randomBytes } from 'node:crypto';
import { ErrorCodes } from './constants.js';
import { MusicError } from './errors.js';
/** Return whether `value` is a plain object (not null, array, or class instance). */
export function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
/** Generate a filesystem-safe identifier with an optional prefix. */
export function uniqueId(prefix = '') {
    return `${prefix}${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`;
}
/** Normalize text for fuzzy comparison while preserving non-Latin scripts. */
export function normalizeText(value) {
    return String(value ?? '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
        .replace(/[\s\u3000]+/g, ' ')
        .trim();
}
/** Bigram Dice similarity in `[0, 1]`. */
export function similarity(left, right) {
    const a = normalizeText(left).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const b = normalizeText(right).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (a.length === 0 || b.length === 0)
        return 0;
    if (a === b)
        return 1;
    const grams = (text) => {
        const source = ` ${text} `;
        const out = new Map();
        for (let index = 0; index < source.length - 1; index += 1) {
            const gram = source.slice(index, index + 2);
            out.set(gram, (out.get(gram) ?? 0) + 1);
        }
        return out;
    };
    const ga = grams(a);
    const gb = grams(b);
    let overlap = 0;
    for (const [gram, count] of ga)
        overlap += Math.min(count, gb.get(gram) ?? 0);
    return (2 * overlap) / (a.length + b.length + 2);
}
/** Truncate text to at most `max` UTF-16 code units without splitting a surrogate pair. */
export function truncate(text, max = 12_000) {
    if (text.length <= max)
        return text;
    let end = max;
    if (end > 0) {
        const code = text.charCodeAt(end - 1);
        if (code >= 0xd800 && code <= 0xdbff)
            end -= 1;
    }
    return `${text.slice(0, end)}\n… [truncated ${text.length - end} characters]`;
}
/** Format a byte count into a human-readable unit string. */
export function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0)
        return 'unknown';
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
/** Wait for `ms` milliseconds unless `signal` aborts first. */
export function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
/** Validate an optional trimmed non-empty string argument. */
export function optionalNonEmptyString(value, label) {
    if (value === undefined)
        return undefined;
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `${label} must be a non-empty string`);
    }
    return value.trim();
}
/** Validate an optional safe integer within `[min, max]`, returning `fallback` when omitted. */
export function integerInRange(value, label, fallback, options = {}) {
    if (value === undefined)
        return fallback;
    const min = options.min ?? 1;
    const max = options.max ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(value) || value < min || value > max) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `${label} must be an integer between ${min} and ${max}`);
    }
    return value;
}
//# sourceMappingURL=utils.js.map