import { type TagPatch } from 'music-metadata';
import { type LyricsFormat } from './constants.js';
import type { TrackInfo } from './types.js';
/**
 * Inspect an audio file and its optional sidecar `.lrc` without modifying disk state.
 * Embedded cover bytes are hashed and discarded before returning.
 */
export declare function readTrackInfo(filePath: string): Promise<TrackInfo>;
export interface LyricsWritePayload {
    text: string;
    sync: Array<{
        timestamp: number;
        text: string;
    }>;
    language: string;
    descriptor: string;
}
/** Apply a tag patch atomically through `music-metadata`'s file writer. */
export declare function writeAudioTags(filePath: string, patch: TagPatch, options?: {
    signal?: AbortSignal;
}): Promise<{
    format: string;
    bytesWritten: number;
    atomic: boolean;
}>;
export declare function lyricsTagPatch(payload: LyricsWritePayload): TagPatch;
export declare function coverTagPatch(cover: {
    mediaType: string;
    data: Uint8Array;
}): TagPatch;
/** Build a `TagPatch` for only the requested fields, preserving unspecified tags. */
export declare function metadataTagPatch(metadata: Record<string, unknown>, fields: readonly string[]): {
    patch: TagPatch;
    applied: string[];
};
/** Re-read tags after a write and report any field whose stored value differs from `expected`. */
export declare function verifyMetadata(filePath: string, expected: Record<string, unknown>, fields: readonly string[]): Promise<{
    ok: boolean;
    mismatches: Array<{
        field: string;
        expected: unknown;
        actual: unknown;
    }>;
}>;
/** Verify that embedded lyrics match `expectedText` and `expectedSync` when re-parsed. */
export declare function verifyLyrics(filePath: string, expectedText: string, expectedSync: readonly {
    timestamp: number;
    text: string;
}[]): Promise<{
    ok: boolean;
    format: LyricsFormat | 'none';
    actualText: string;
    actualSyncLines: number;
}>;
/** Verify that at least one embedded picture matches `expectedSha256`. */
export declare function verifyCover(filePath: string, expectedSha256: string): Promise<{
    ok: boolean;
    actualSha256: string | null;
    pictures: number;
}>;
//# sourceMappingURL=audio.d.ts.map