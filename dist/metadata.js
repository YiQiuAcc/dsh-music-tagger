import { ErrorCodes, METADATA_FIELDS } from './constants.js';
import { MusicError } from './errors.js';
import { isPlainObject } from './utils.js';
const TEXT_FIELDS = new Set([
    'title', 'artist', 'album', 'albumartist', 'date', 'composer', 'comment',
    'copyright', 'label', 'isrc',
]);
const LIST_FIELDS = new Set(['artists', 'albumartists', 'genre']);
const NUMBER_FIELDS = new Set([
    'year', 'trackNo', 'trackTotal', 'diskNo', 'diskTotal', 'bpm',
]);
const FIELD_SET = new Set(METADATA_FIELDS);
function invalid(message) {
    return new MusicError(ErrorCodes.INVALID_ARGUMENT, message);
}
function normalizeTextValue(field, value) {
    if (value === null)
        return null;
    if (typeof value !== 'string')
        throw invalid(`metadata.${field} must be a string or null`);
    const trimmed = value.trim();
    if (trimmed.length === 0)
        throw invalid(`metadata.${field} must not be empty; use null to clear it`);
    if (trimmed.length > 4000)
        throw invalid(`metadata.${field} is too long`);
    if (field === 'date' && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(trimmed)) {
        throw invalid('metadata.date must be YYYY, YYYY-MM, or YYYY-MM-DD');
    }
    return trimmed;
}
function normalizeListValue(field, value) {
    if (value === null)
        return null;
    if (!Array.isArray(value))
        throw invalid(`metadata.${field} must be an array of strings or null`);
    const out = [];
    for (const entry of value) {
        if (typeof entry !== 'string' || entry.trim().length === 0) {
            throw invalid(`metadata.${field} must contain non-empty strings`);
        }
        out.push(entry.trim());
    }
    return out;
}
function normalizeNumberValue(field, value) {
    if (value === null)
        return null;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw invalid(`metadata.${field} must be a finite number or null`);
    }
    if (field === 'year' && (!Number.isInteger(value) || value < 1000 || value > 9999)) {
        throw invalid('metadata.year must be an integer between 1000 and 9999');
    }
    if (field === 'bpm' && (value < 0 || value > 1000))
        throw invalid('metadata.bpm must be between 0 and 1000');
    if (field !== 'year' && field !== 'bpm' && (!Number.isInteger(value) || value < 0 || value > 9999)) {
        throw invalid(`metadata.${field} must be a non-negative integer or null`);
    }
    return value;
}
/** Validate and normalize a model-supplied metadata patch object. */
export function normalizeMetadataInput(input) {
    if (!isPlainObject(input))
        throw invalid('metadata must be an object');
    const fields = [];
    const values = {};
    for (const [key, value] of Object.entries(input)) {
        if (!FIELD_SET.has(key))
            throw invalid(`unknown metadata field "${key}"`);
        const field = key;
        if (TEXT_FIELDS.has(field))
            values[field] = normalizeTextValue(field, value);
        else if (LIST_FIELDS.has(field))
            values[field] = normalizeListValue(field, value);
        else if (NUMBER_FIELDS.has(field))
            values[field] = normalizeNumberValue(field, value);
        else
            throw invalid(`metadata field "${key}" is not supported`);
        fields.push(field);
    }
    if (fields.length === 0)
        throw invalid('metadata must contain at least one field');
    if (fields.includes('date') && fields.includes('year')) {
        throw invalid('metadata.date and metadata.year cannot be provided together');
    }
    return { fields, values };
}
export function currentMetadataValue(info, field) {
    return info.metadata[field];
}
function equalMetadataValue(field, before, after) {
    if (LIST_FIELDS.has(field) && after === null && Array.isArray(before) && before.length === 0) {
        return true;
    }
    return JSON.stringify(before) === JSON.stringify(after);
}
/** Compute per-field diffs between current track metadata and a normalized patch. */
export function metadataChanges(info, fields, values) {
    const changes = [];
    for (const field of fields) {
        const before = currentMetadataValue(info, field);
        const after = values[field];
        if (!equalMetadataValue(field, before, after))
            changes.push({ field, before, after });
    }
    return changes;
}
const LANGUAGE_ALIASES = {
    zh: 'zho', chinese: 'zho', '中文': 'zho', zho: 'zho', chi: 'zho',
    en: 'eng', english: 'eng', eng: 'eng',
    ja: 'jpn', japanese: 'jpn', jpn: 'jpn',
    ko: 'kor', korean: 'kor', kor: 'kor',
    fr: 'fra', french: 'fra', fra: 'fra',
    de: 'deu', german: 'deu', deu: 'deu',
    es: 'spa', spanish: 'spa', spa: 'spa',
    ru: 'rus', russian: 'rus', rus: 'rus',
    pt: 'por', portuguese: 'por', por: 'por',
    it: 'ita', italian: 'ita', ita: 'ita',
};
/** Map a language name or ISO 639-1/2 code to an ID3 three-letter language code. */
export function languageCode(input, fallback = 'und') {
    if (input === undefined)
        return fallback;
    const normalized = input.trim().toLowerCase();
    const mapped = LANGUAGE_ALIASES[normalized];
    if (mapped !== undefined)
        return mapped;
    if (/^[a-z]{3}$/.test(normalized))
        return normalized;
    if (/^[a-z]{2}$/.test(normalized))
        return normalized.padEnd(3, 'x').slice(0, 3);
    return fallback;
}
//# sourceMappingURL=metadata.js.map