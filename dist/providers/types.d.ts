import type { PluginConfig } from '../config.js';
import type { CoverSource, LyricsCandidate, MetadataCandidate } from '../types.js';
export interface ProviderContext {
    signal: AbortSignal;
    config: PluginConfig;
}
export interface MetadataQuery {
    title?: string;
    artist?: string;
    album?: string;
    durationMs?: number;
    limit: number;
}
export interface MetadataProvider {
    name: string;
    isMock: boolean;
    search(query: MetadataQuery, context: ProviderContext): Promise<MetadataCandidate[]>;
}
export interface LyricsProviderCandidate extends LyricsCandidate {
    syncedText: string | null;
    plainText: string | null;
}
export interface LyricsProvider {
    name: string;
    isMock: boolean;
    search(query: {
        title?: string;
        artist?: string;
        album?: string;
        durationMs?: number;
        limit: number;
    }, context: ProviderContext): Promise<LyricsProviderCandidate[]>;
}
export interface CoverProvider {
    name: string;
    isMock: boolean;
    fetch(source: CoverSource, context: ProviderContext): Promise<{
        data: Uint8Array;
        mediaType: string;
        isMock: boolean;
        source: CoverSource;
    }>;
}
//# sourceMappingURL=types.d.ts.map