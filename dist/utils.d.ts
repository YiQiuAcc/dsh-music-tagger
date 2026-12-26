/** Return whether `value` is a plain object (not null, array, or class instance). */
export declare function isPlainObject(value: unknown): value is Record<string, unknown>;
/** Generate a filesystem-safe identifier with an optional prefix. */
export declare function uniqueId(prefix?: string): string;
/** Normalize text for fuzzy comparison while preserving non-Latin scripts. */
export declare function normalizeText(value: unknown): string;
/** Bigram Dice similarity in `[0, 1]`. */
export declare function similarity(left: unknown, right: unknown): number;
/** Truncate text to at most `max` UTF-16 code units without splitting a surrogate pair. */
export declare function truncate(text: string, max?: number): string;
/** Format a byte count into a human-readable unit string. */
export declare function formatBytes(bytes: number): string;
/** Wait for `ms` milliseconds unless `signal` aborts first. */
export declare function sleep(ms: number, signal?: AbortSignal): Promise<void>;
/** Validate an optional trimmed non-empty string argument. */
export declare function optionalNonEmptyString(value: unknown, label: string): string | undefined;
/** Validate an optional safe integer within `[min, max]`, returning `fallback` when omitted. */
export declare function integerInRange(value: unknown, label: string, fallback: number, options?: {
    min?: number;
    max?: number;
}): number;
//# sourceMappingURL=utils.d.ts.map