import type { MetadataCandidate } from '../types.js';
import type { MetadataProvider, MetadataQuery, ProviderContext } from './types.js';
/** MusicBrainz WS/2 recording search with per-instance 1 req/s rate limiting. */
export declare class MusicBrainzProvider implements MetadataProvider {
    readonly name = "musicbrainz";
    readonly isMock = false;
    private nextRequestAt;
    private throttle;
    search(query: MetadataQuery, context: ProviderContext): Promise<MetadataCandidate[]>;
}
//# sourceMappingURL=musicbrainz.d.ts.map