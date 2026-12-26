import { ErrorCodes } from '../constants.js';
import { isMusicError, toMusicError } from '../errors.js';
import { isPlainObject, truncate } from '../utils.js';
export const ENVELOPE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        ok: { type: 'boolean', description: 'True when the call succeeded, including explicit no-match results.' },
        status: { type: 'string', enum: ['success', 'partial', 'error'] },
        data: {
            type: 'object',
            additionalProperties: true,
            description: 'Structured result payload without raw image bytes.',
        },
        error: {
            type: 'object',
            additionalProperties: false,
            properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: { type: 'object', additionalProperties: true },
                retryable: { type: 'boolean' },
            },
            required: ['code', 'message'],
        },
        warnings: { type: 'array', items: { type: 'string' } },
    },
    required: ['ok', 'status', 'warnings'],
};
export function stringSchema(description, options = {}) {
    return {
        type: 'string',
        description,
        ...options.enumValues === undefined ? {} : { enum: [...options.enumValues] },
    };
}
export function booleanSchema(description, defaultValue) {
    return {
        type: 'boolean',
        description,
        ...defaultValue === undefined ? {} : { default: defaultValue },
    };
}
export function integerSchema(description) {
    return { type: 'integer', description };
}
export function arraySchema(items, description) {
    return { type: 'array', description, items };
}
export function objectSchema(properties, required = [], description) {
    return {
        type: 'object',
        additionalProperties: false,
        ...description === undefined ? {} : { description },
        properties,
        ...required.length === 0 ? {} : { required: [...required] },
    };
}
export const LYRICS_LINE_SCHEMA = objectSchema({
    timestampMs: integerSchema('Original timestamp in milliseconds. Omit for plain lyrics.'),
    text: stringSchema('Original lyric text; may be empty to preserve a blank line.'),
    translation: stringSchema('Existing translated text for this line, if any.'),
}, ['text']);
export const LYRICS_LINES_SCHEMA = arraySchema(LYRICS_LINE_SCHEMA, 'Lyric lines in display order.');
export function ok(data, warnings = [], status = warnings.length > 0 ? 'partial' : 'success') {
    return { ok: true, status, data, warnings };
}
export function errorEnvelope(error, fallbackCode = ErrorCodes.WRITE_FAILED) {
    const musicError = toMusicError(error, fallbackCode);
    return {
        ok: false,
        status: 'error',
        error: {
            code: musicError.code,
            message: musicError.message,
            ...Object.keys(musicError.details).length === 0 ? {} : { details: musicError.details },
            ...musicError.retryable ? { retryable: true } : {},
        },
        warnings: [],
    };
}
function stringify(value) {
    try {
        return JSON.stringify(value, null, 2);
    }
    catch {
        return String(value);
    }
}
export function renderEnvelope(value, max = 20_000) {
    if (!value.ok && value.error !== undefined) {
        return [{ type: 'text', text: translateError(value.error) }];
    }
    return [{ type: 'text', text: truncate(stringify({ status: value.status, data: value.data, warnings: value.warnings }), max) }];
}
export function translateError(error) {
    const details = error.details === undefined ? '' : `\n${truncate(stringify(error.details), 8000)}`;
    return `[${error.code}] ${error.message}${details}`;
}
function lossless(value) {
    if (value === null)
        return null;
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
        return undefined;
    if (typeof value === 'string' || typeof value === 'boolean')
        return value;
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : null;
    if (typeof value === 'bigint')
        return value.toString();
    if (value instanceof Uint8Array)
        return '[binary data omitted]';
    if (value instanceof Date)
        return value.toISOString();
    if (Array.isArray(value))
        return value.map(entry => lossless(entry) ?? null);
    if (typeof value === 'object') {
        const out = {};
        for (const [key, entry] of Object.entries(value)) {
            const sanitized = lossless(entry);
            if (sanitized !== undefined)
                out[key] = sanitized;
        }
        return out;
    }
    return String(value);
}
function sanitizeEnvelope(value) {
    return lossless(value);
}
function isAbortFailure(error, signal) {
    if (!signal.aborted || isMusicError(error))
        return false;
    return error === signal.reason || (error instanceof Error && error.name === 'AbortError');
}
/** Wrap a tool handler so business failures return a sanitized {@link ToolEnvelope}. */
export function defineMusicTool(options) {
    return {
        name: options.name,
        description: options.description,
        parameters: options.parameters,
        output: {
            schema: ENVELOPE_SCHEMA,
            render: (args, value) => {
                const parsedArgs = isPlainObject(args) ? args : {};
                return options.render === undefined ? renderEnvelope(value) : options.render(parsedArgs, value);
            },
        },
        async execute(args, exec) {
            try {
                const safeArgs = isPlainObject(args) ? args : {};
                return sanitizeEnvelope(await options.execute(safeArgs, exec));
            }
            catch (error) {
                if (isAbortFailure(error, exec.signal))
                    throw error;
                return sanitizeEnvelope(errorEnvelope(error, options.fallbackCode));
            }
        },
    };
}
//# sourceMappingURL=common.js.map