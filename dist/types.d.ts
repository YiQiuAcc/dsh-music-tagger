import type { FileFingerprint } from './hash.js';
import type { LyricsFormat, LyricsLayout, LyricsOutput, MetadataField } from './constants.js';
export interface LyricsLine {
    timestampMs?: number | null;
    text: string;
    translation?: string | null;
}
export interface LyricsRecord {
    format: LyricsFormat | 'none';
    lines: LyricsLine[];
    text: string;
    language?: string;
    descriptor?: string;
    source?: string;
    sourceId?: string;
    isMock?: boolean;
}
export interface TrackMetadata {
    title: string | null;
    artist: string | null;
    artists: string[];
    album: string | null;
    albumartist: string | null;
    albumartists: string[];
    year: number | null;
    date: string | null;
    trackNo: number | null;
    trackTotal: number | null;
    diskNo: number | null;
    diskTotal: number | null;
    genre: string[];
    composer: string | null;
    comment: string | null;
    copyright: string | null;
    label: string | null;
    isrc: string | null;
    bpm: number | null;
}
export interface PictureInfo {
    format: string;
    type: string | null;
    description: string | null;
    bytes: number;
    width: number | null;
    height: number | null;
    sha256: string;
}
export interface CoverInfo {
    present: boolean;
    count: number;
    pictures: PictureInfo[];
}
export interface SidecarInfo {
    exists: boolean;
    path: string;
    format: LyricsFormat | 'none';
    lineCount: number;
    preview: string[];
}
export interface TrackInfo {
    path: string;
    format: string;
    codec: string | null;
    durationMs: number | null;
    bitrate: number | null;
    sampleRate: number | null;
    channels: number | null;
    metadata: TrackMetadata;
    cover: CoverInfo;
    lyrics: LyricsRecord;
    translations: LyricsRecord[];
    sidecar: SidecarInfo;
    writable: boolean;
    warnings: string[];
}
export interface FieldChange {
    field: MetadataField | string;
    before: unknown;
    after: unknown;
}
export interface MetadataCandidate {
    source: string;
    sourceId: string;
    title: string;
    artist: string;
    album: string | null;
    year: number | null;
    trackNo: number | null;
    genre: string[];
    coverSource: CoverSource | null;
    matchBasis: string[];
    score: number;
    isMock: boolean;
}
export interface CoverSource {
    provider: string;
    releaseId: string;
}
export interface LyricsQuery {
    title?: string;
    artist?: string;
    album?: string;
    durationMs?: number;
}
export interface LyricsCandidate {
    source: string;
    sourceId: string;
    title: string;
    artist: string;
    album: string | null;
    durationMs: number | null;
    hasSynced: boolean;
    hasPlain: boolean;
    score: number;
    matchBasis: string[];
    isMock: boolean;
}
export interface LyricsSearchResult {
    status: 'ok' | 'no_match' | 'ambiguous';
    candidates: LyricsCandidate[];
    selected: {
        source: string;
        sourceId: string;
        title: string;
        artist: string;
        album: string | null;
        format: LyricsFormat;
        lines: LyricsLine[];
        language?: string;
        isMock: boolean;
    } | null;
    warnings: string[];
}
export interface CachedCover {
    path: string;
    mediaType: string;
    width: number;
    height: number;
    bytes: number;
    sha256: string;
    source: CoverSource;
    isMock: boolean;
}
export interface MetadataOperationPlan {
    supported: boolean;
    reason?: string;
    fields: MetadataField[];
    values: Partial<Record<MetadataField, string | string[] | number | null>>;
    patches: Record<string, unknown>;
    changes: FieldChange[];
    noop: boolean;
}
export interface LyricsOperationPlan {
    supported: boolean;
    reason?: string;
    output: LyricsOutput;
    layout: LyricsLayout;
    language: string;
    descriptor: string;
    lines: LyricsLine[];
    changes: FieldChange[];
    noop: boolean;
    audioPath: string;
    lrcPath: string;
    lrcText: string;
    embedText: string;
    embedSync: Array<{
        timestamp: number;
        text: string;
    }>;
}
export interface CoverOperationPlan {
    supported: boolean;
    reason?: string;
    cover: CachedCover;
    changes: FieldChange[];
    noop: boolean;
}
export interface RollbackOperationPlan {
    supported: boolean;
    reason?: string;
    backupId: string;
    sourcePath: string;
    targetPath: string;
    kind: 'file' | 'absent';
    sha256: string | null;
    size: number | null;
    changes: FieldChange[];
    noop: boolean;
}
export interface ActionTarget {
    path: string;
    role: 'audio' | 'lyrics';
    base: FileFingerprint;
}
export interface BackupRef {
    backupId: string;
    targetPath: string;
    kind: 'file' | 'absent';
    operation: string;
}
export type PlanOperationKind = 'metadata' | 'lyrics' | 'cover' | 'rollback';
export interface PlanAction {
    id: string;
    filePath: string;
    displayPath: string;
    status: 'pending' | 'partial' | 'applied' | 'failed';
    operations: {
        metadata?: MetadataOperationPlan;
        lyrics?: LyricsOperationPlan;
        cover?: CoverOperationPlan;
        rollback?: RollbackOperationPlan;
    };
    appliedOperations: PlanOperationKind[];
    /** Metadata fields already written, so a field-subset apply can be resumed. */
    appliedMetadataFields?: MetadataField[];
    targets: ActionTarget[];
    warnings: string[];
    backups: BackupRef[];
    error?: {
        code: string;
        message: string;
    };
}
export interface Plan {
    id: string;
    createdAt: string;
    expiresAt: string;
    actions: PlanAction[];
    warnings: string[];
}
export interface BackupManifest {
    id: string;
    kind: 'file' | 'absent';
    sourcePath: string;
    originalName: string;
    createdAt: string;
    size: number | null;
    sha256: string | null;
    mtimeMs: number | null;
    operation: string;
    planId: string;
    actionId: string;
    payloadRelativePath: string | null;
}
export interface BackupHandle {
    backupId: string;
    targetPath: string;
    kind: 'file' | 'absent';
    operation: string;
    manifest: BackupManifest;
}
//# sourceMappingURL=types.d.ts.map