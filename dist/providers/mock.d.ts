import type { CoverSource } from '../types.js';
import type { CoverProvider, LyricsProvider, LyricsProviderCandidate, MetadataProvider, MetadataQuery, ProviderContext } from './types.js';
/** Offline mock provider for tests; results are always flagged with `isMock: true`. */
export declare class MockMetadataProvider implements MetadataProvider {
    readonly name = "mock";
    readonly isMock = true;
    search(query: MetadataQuery, _context: ProviderContext): Promise<{
        source: string;
        sourceId: string;
        title: string;
        artist: string;
        album: string;
        year: number;
        trackNo: number;
        genre: string[];
        coverSource: {
            provider: string;
            releaseId: string;
        };
        matchBasis: string[];
        score: number;
        isMock: boolean;
    }[]>;
}
export declare class MockLyricsProvider implements LyricsProvider {
    readonly name = "mock";
    readonly isMock = true;
    search(query: {
        title?: string;
        artist?: string;
    }, _context: ProviderContext): Promise<LyricsProviderCandidate[]>;
}
export declare class MockCoverProvider implements CoverProvider {
    readonly name = "mock";
    readonly isMock = true;
    fetch(source: CoverSource, _context: ProviderContext): Promise<{
        data: Uint8Array<ArrayBuffer>;
        mediaType: string;
        isMock: boolean;
        source: CoverSource;
    }>;
}
//# sourceMappingURL=mock.d.ts.map