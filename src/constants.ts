/** Shared constants and stable model-facing vocabulary for dsh-music-tagger. */

export const PLUGIN_ID = 'music-tagger' as const

/** Error codes returned in every music_* tool envelope. */
export const ErrorCodes = {
  INVALID_ARGUMENT: 'INVALID_ARGUMENT',
  PATH_NOT_ALLOWED: 'PATH_NOT_ALLOWED',
  FILE_NOT_FOUND: 'FILE_NOT_FOUND',
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  NO_MATCH: 'NO_MATCH',
  AMBIGUOUS_MATCH: 'AMBIGUOUS_MATCH',
  PLAN_EXPIRED: 'PLAN_EXPIRED',
  CONFIRMATION_REQUIRED: 'CONFIRMATION_REQUIRED',
  PLAN_STATE_MISMATCH: 'PLAN_STATE_MISMATCH',
  BACKUP_FAILED: 'BACKUP_FAILED',
  WRITE_FAILED: 'WRITE_FAILED',
  ROLLBACK_FAILED: 'ROLLBACK_FAILED',
} as const

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes]

/** Formats supported for inspection. */
export const AUDIO_READ_EXTENSIONS: ReadonlySet<string> = new Set([
  '.aac', '.aif', '.aiff', '.ape', '.flac', '.m4a', '.m4b', '.m4p', '.mp1', '.mp2',
  '.mp3', '.mp4', '.oga', '.ogg', '.opus', '.wav', '.wma', '.wv',
])

/** Formats the bundled `music-metadata` writer supports for tag edits. */
export const AUDIO_WRITE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.aac', '.flac', '.m4a', '.m4b', '.mp3', '.mp4', '.ogg', '.oga', '.opus', '.wav',
])

/** Formats where an embedded lyrics write is attempted. Capability is verified after writing. */
export const AUDIO_EMBED_LYRICS_EXTENSIONS: ReadonlySet<string> = AUDIO_WRITE_EXTENSIONS

/** Formats where an embedded cover write is attempted. Capability is verified after writing. */
export const AUDIO_EMBED_COVER_EXTENSIONS: ReadonlySet<string> = AUDIO_WRITE_EXTENSIONS

export const IMAGE_MEDIA_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
} as const

export type ImageKind = keyof typeof IMAGE_MEDIA_TYPES

export const DEFAULT_AUDIO_EXTENSIONS: readonly string[] = [
  '.mp3', '.flac', '.m4a', '.m4b', '.mp4', '.ogg', '.oga', '.opus', '.wav', '.aac',
]

export const LYRICS_FORMATS = ['synced', 'plain'] as const
export const LYRICS_OUTPUTS = ['embed', 'lrc', 'both'] as const
export const LYRICS_LAYOUTS = ['original', 'translation', 'bilingual', 'merged'] as const

export type LyricsFormat = typeof LYRICS_FORMATS[number]
export type LyricsOutput = typeof LYRICS_OUTPUTS[number]
export type LyricsLayout = typeof LYRICS_LAYOUTS[number]

export const METADATA_FIELDS = [
  'title', 'artist', 'artists', 'album', 'albumartist', 'albumartists', 'date', 'year',
  'trackNo', 'trackTotal', 'diskNo', 'diskTotal', 'genre', 'composer', 'comment',
  'copyright', 'label', 'isrc', 'bpm',
] as const

export type MetadataField = typeof METADATA_FIELDS[number]

export const METADATA_FIELD_LABELS: Readonly<Record<MetadataField, string>> = {
  title: 'title',
  artist: 'artist',
  artists: 'artists',
  album: 'album',
  albumartist: 'album artist',
  albumartists: 'album artists',
  date: 'date',
  year: 'year',
  trackNo: 'track number',
  trackTotal: 'track total',
  diskNo: 'disc number',
  diskTotal: 'disc total',
  genre: 'genre',
  composer: 'composer',
  comment: 'comment',
  copyright: 'copyright',
  label: 'label',
  isrc: 'ISRC',
  bpm: 'BPM',
}

export const PROVIDER_NAMES = {
  metadata: ['musicbrainz', 'mock'],
  lyrics: ['lrclib', 'mock'],
  cover: ['cover-art-archive', 'mock'],
  translation: ['harness', 'mock'],
} as const

export const MAX_LYRICS_LINES = 1000
export const MAX_LYRICS_CHARS = 60_000
export const MAX_PLAN_ACTIONS = 50
export const MAX_PLAN_TTL_MINUTES = 24 * 60
export const MAX_SCAN_PAGE = 200
export const MAX_SEARCH_RESULTS = 25
export const MAX_JSON_BYTES = 4 * 1024 * 1024
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export const COVER_PICTURE_TYPE = 'Cover (front)'
