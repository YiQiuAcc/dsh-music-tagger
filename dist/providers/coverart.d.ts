import type { CoverSource } from '../types.js';
import type { CoverProvider, ProviderContext } from './types.js';
/** Cover Art Archive front cover provider keyed by MusicBrainz release MBID. */
export declare class CoverArtArchiveProvider implements CoverProvider {
    readonly name = "cover-art-archive";
    readonly isMock = false;
    fetch(source: CoverSource, context: ProviderContext): Promise<{
        data: Uint8Array;
        mediaType: string;
        isMock: boolean;
        source: CoverSource;
    }>;
}
//# sourceMappingURL=coverart.d.ts.map