/** Shared constants and stable model-facing vocabulary for dsh-music-tagger. */
export declare const PLUGIN_ID: "music-tagger";
/** Error codes returned in every music_* tool envelope. */
export declare const ErrorCodes: {
    readonly INVALID_ARGUMENT: "INVALID_ARGUMENT";
    readonly PATH_NOT_ALLOWED: "PATH_NOT_ALLOWED";
    readonly FILE_NOT_FOUND: "FILE_NOT_FOUND";
    readonly UNSUPPORTED_FORMAT: "UNSUPPORTED_FORMAT";
    readonly PERMISSION_DENIED: "PERMISSION_DENIED";
    readonly SOURCE_UNAVAILABLE: "SOURCE_UNAVAILABLE";
    readonly NO_MATCH: "NO_MATCH";
    readonly AMBIGUOUS_MATCH: "AMBIGUOUS_MATCH";
    readonly PLAN_EXPIRED: "PLAN_EXPIRED";
    readonly CONFIRMATION_REQUIRED: "CONFIRMATION_REQUIRED";
    readonly PLAN_STATE_MISMATCH: "PLAN_STATE_MISMATCH";
    readonly BACKUP_FAILED: "BACKUP_FAILED";
    readonly WRITE_FAILED: "WRITE_FAILED";
    readonly ROLLBACK_FAILED: "ROLLBACK_FAILED";
};
export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];
/** Formats supported for inspection. */
export declare const AUDIO_READ_EXTENSIONS: ReadonlySet<string>;
/** Formats the bundled `music-metadata` writer supports for tag edits. */
export declare const AUDIO_WRITE_EXTENSIONS: ReadonlySet<string>;
/** Formats where an embedded lyrics write is attempted. Capability is verified after writing. */
export declare const AUDIO_EMBED_LYRICS_EXTENSIONS: ReadonlySet<string>;
/** Formats where an embedded cover write is attempted. Capability is verified after writing. */
export declare const AUDIO_EMBED_COVER_EXTENSIONS: ReadonlySet<string>;
export declare const IMAGE_MEDIA_TYPES: {
    readonly png: "image/png";
    readonly jpg: "image/jpeg";
    readonly jpeg: "image/jpeg";
    readonly webp: "image/webp";
};
export type ImageKind = keyof typeof IMAGE_MEDIA_TYPES;
export declare const DEFAULT_AUDIO_EXTENSIONS: readonly string[];
export declare const LYRICS_FORMATS: readonly ["synced", "plain"];
export declare const LYRICS_OUTPUTS: readonly ["embed", "lrc", "both"];
export declare const LYRICS_LAYOUTS: readonly ["original", "translation", "bilingual", "merged"];
export type LyricsFormat = typeof LYRICS_FORMATS[number];
export type LyricsOutput = typeof LYRICS_OUTPUTS[number];
export type LyricsLayout = typeof LYRICS_LAYOUTS[number];
export declare const METADATA_FIELDS: readonly ["title", "artist", "artists", "album", "albumartist", "albumartists", "date", "year", "trackNo", "trackTotal", "diskNo", "diskTotal", "genre", "composer", "comment", "copyright", "label", "isrc", "bpm"];
export type MetadataField = typeof METADATA_FIELDS[number];
export declare const METADATA_FIELD_LABELS: Readonly<Record<MetadataField, string>>;
export declare const PROVIDER_NAMES: {
    readonly metadata: readonly ["musicbrainz", "mock"];
    readonly lyrics: readonly ["lrclib", "mock"];
    readonly cover: readonly ["cover-art-archive", "mock"];
    readonly translation: readonly ["harness", "mock"];
};
export declare const MAX_LYRICS_LINES = 1000;
export declare const MAX_LYRICS_CHARS = 60000;
export declare const MAX_PLAN_ACTIONS = 50;
export declare const MAX_PLAN_TTL_MINUTES: number;
export declare const MAX_SCAN_PAGE = 200;
export declare const MAX_SEARCH_RESULTS = 25;
export declare const MAX_JSON_BYTES: number;
export declare const MAX_IMAGE_BYTES: number;
export declare const COVER_PICTURE_TYPE = "Cover (front)";
//# sourceMappingURL=constants.d.ts.map