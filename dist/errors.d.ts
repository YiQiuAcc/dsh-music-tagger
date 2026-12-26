import { type ErrorCode } from './constants.js';
export interface MusicErrorOptions {
    details?: Record<string, unknown>;
    cause?: unknown;
    retryable?: boolean;
}
/** Actionable error with a stable business error code. */
export declare class MusicError extends Error {
    readonly code: ErrorCode | string;
    readonly details: Record<string, unknown>;
    readonly retryable: boolean;
    constructor(code: ErrorCode | string, message: string, options?: MusicErrorOptions);
    /** Serialized error payload for the tool envelope. */
    toJSON(): Record<string, unknown>;
}
/** Return whether a value is a {@link MusicError}. */
export declare function isMusicError(error: unknown): error is MusicError;
/** Normalize an arbitrary thrown value into a {@link MusicError}. */
export declare function toMusicError(error: unknown, fallbackCode?: ErrorCode | string, fallbackMessage?: string): MusicError;
//# sourceMappingURL=errors.d.ts.map