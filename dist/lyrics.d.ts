import { type LyricsFormat, type LyricsLayout } from './constants.js';
import type { LyricsLine, LyricsRecord } from './types.js';
interface LyricsTagLike {
    text?: string;
    syncText?: Array<{
        text: string;
        timestamp?: number;
    }>;
    language?: string;
    descriptor?: string;
}
/** Parse LRC or plain lyrics text, applying any `[offset:...]` header to timestamps. */
export declare function parseLrc(text: string): {
    format: LyricsFormat;
    lines: LyricsLine[];
};
/** Format a millisecond offset as `[mm:ss.mmm]`. */
export declare function formatTimestamp(ms: number): string;
/** Render lyrics as `.lrc` or plain UTF-8 text according to `layout`. */
export declare function renderLyricsText(lines: readonly LyricsLine[], layout: LyricsLayout, synced: boolean): string;
/** Render un-synchronized text for USLT / Vorbis `LYRICS` / MP4 `©lyr`. */
export declare function renderEmbeddedText(lines: readonly LyricsLine[], layout: LyricsLayout): string;
/** Render SYLT entries; bilingual layouts intentionally emit two entries per timestamp. */
export declare function renderEmbeddedSync(lines: readonly LyricsLine[], layout: LyricsLayout): Array<{
    timestamp: number;
    text: string;
}>;
export declare function hasTimestamps(lines: readonly LyricsLine[]): boolean;
/** Validate and normalize caller-supplied lyric lines. */
export declare function normalizeLyricsLines(input: unknown, options?: {
    requireTranslation?: boolean;
}): LyricsLine[];
export declare function plainLines(text: string): LyricsLine[];
/** Attach translated strings onto `originals` while preserving timestamps and line count. */
export declare function attachTranslations(originals: readonly LyricsLine[], translated: readonly string[]): LyricsLine[];
/** Normalize `music-metadata` embedded lyrics entries into primary lines and translations. */
export declare function fromEmbeddedLyrics(entries: readonly LyricsTagLike[] | undefined): {
    lyrics: LyricsRecord;
    translations: LyricsRecord[];
};
export {};
//# sourceMappingURL=lyrics.d.ts.map