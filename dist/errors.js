import { ErrorCodes } from './constants.js';
/** Actionable error with a stable business error code. */
export class MusicError extends Error {
    code;
    details;
    retryable;
    constructor(code, message, options = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'MusicError';
        this.code = code;
        this.details = options.details ?? {};
        this.retryable = options.retryable === true;
    }
    /** Serialized error payload for the tool envelope. */
    toJSON() {
        return {
            code: this.code,
            message: this.message,
            ...Object.keys(this.details).length === 0 ? {} : { details: this.details },
            ...this.retryable ? { retryable: true } : {},
        };
    }
}
/** Return whether a value is a {@link MusicError}. */
export function isMusicError(error) {
    return error instanceof MusicError;
}
function errorCode(error) {
    if (typeof error !== 'object' || error === null)
        return undefined;
    const value = Reflect.get(error, 'code');
    return typeof value === 'string' ? value : undefined;
}
/** Normalize an arbitrary thrown value into a {@link MusicError}. */
export function toMusicError(error, fallbackCode = ErrorCodes.WRITE_FAILED, fallbackMessage = 'Operation failed.') {
    if (isMusicError(error))
        return error;
    const code = errorCode(error);
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : fallbackMessage;
    if (code === 'ENOENT')
        return new MusicError(ErrorCodes.FILE_NOT_FOUND, message, { cause: error });
    if (code === 'EACCES' || code === 'EPERM') {
        return new MusicError(ErrorCodes.PERMISSION_DENIED, message, { cause: error });
    }
    return new MusicError(fallbackCode, message, { cause: error });
}
//# sourceMappingURL=errors.js.map