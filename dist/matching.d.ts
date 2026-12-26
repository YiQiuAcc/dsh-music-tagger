import type { LyricsProviderCandidate } from './providers/types.js';
import type { LyricsLine, MetadataCandidate } from './types.js';
export type MatchStatus = 'ok' | 'no_match' | 'ambiguous' | 'low_confidence';
export interface MetadataSelection {
    status: MatchStatus;
    candidates: MetadataCandidate[];
    warnings: string[];
}
/** Rank and deduplicate metadata candidates without treating score as user confirmation. */
export declare function selectMetadataCandidates(candidates: readonly MetadataCandidate[], limit: number): MetadataSelection;
export interface SelectedLyrics {
    source: string;
    sourceId: string;
    title: string;
    artist: string;
    album: string | null;
    format: 'synced' | 'plain';
    lines: LyricsLine[];
    isMock: boolean;
}
export interface LyricsSelection {
    status: MatchStatus;
    selected: SelectedLyrics | null;
    warnings: string[];
}
/** Rank lyrics candidates and return `selected` only when the top match is clear. */
export declare function selectLyricsCandidates(candidates: readonly LyricsProviderCandidate[], preferSynced: boolean): LyricsSelection;
//# sourceMappingURL=matching.d.ts.map