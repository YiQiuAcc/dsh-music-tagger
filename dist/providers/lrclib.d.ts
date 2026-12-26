import type { LyricsProvider, LyricsProviderCandidate, ProviderContext } from './types.js';
/** LRCLIB public lyrics search returning synced LRC and plain text candidates. */
export declare class LrclibProvider implements LyricsProvider {
    readonly name = "lrclib";
    readonly isMock = false;
    search(query: {
        title?: string;
        artist?: string;
        album?: string;
        durationMs?: number;
        limit: number;
    }, context: ProviderContext): Promise<LyricsProviderCandidate[]>;
}
//# sourceMappingURL=lrclib.d.ts.map