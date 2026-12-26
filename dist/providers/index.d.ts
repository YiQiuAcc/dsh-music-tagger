import type { PluginConfig } from '../config.js';
import type { CoverSource } from '../types.js';
import type { CoverProvider, LyricsProvider, MetadataProvider, ProviderContext } from './types.js';
/** Registry mapping configured provider names to implementations. */
export declare class ProviderRegistry {
    readonly metadata: ReadonlyMap<string, MetadataProvider>;
    readonly lyrics: ReadonlyMap<string, LyricsProvider>;
    readonly cover: ReadonlyMap<string, CoverProvider>;
    constructor(config: PluginConfig);
    metadataList(names?: readonly string[]): MetadataProvider[];
    lyricsList(names?: readonly string[]): LyricsProvider[];
    coverProvider(source: CoverSource): CoverProvider;
    fetchCover(source: CoverSource, context: ProviderContext): Promise<{
        data: Uint8Array;
        mediaType: string;
        isMock: boolean;
        source: CoverSource;
    }>;
}
//# sourceMappingURL=index.d.ts.map