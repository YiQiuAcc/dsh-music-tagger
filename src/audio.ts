import { extname } from 'node:path'
import {
  parseFile,
  updateFile,
  type IAudioMetadata,
  type IPicture,
  type LyricsEntry,
  type TagPatch,
} from 'music-metadata'
import { imageSize } from 'image-size'
import {
  AUDIO_WRITE_EXTENSIONS,
  COVER_PICTURE_TYPE,
  ErrorCodes,
  type LyricsFormat,
} from './constants.js'
import { MusicError, toMusicError } from './errors.js'
import { exists, readUtf8 } from './fs-utils.js'
import { sha256Buffer } from './hash.js'
import { fromEmbeddedLyrics, parseLrc } from './lyrics.js'
import { sidecarPath } from './paths.js'
import type {
  CoverInfo,
  PictureInfo,
  SidecarInfo,
  TrackInfo,
  TrackMetadata,
} from './types.js'

function first(values: readonly string[] | undefined): string | null {
  return values?.find(value => value.trim().length > 0) ?? null
}

function joinValues(values: readonly string[] | undefined): string[] {
  return values?.map(value => value.trim()).filter(value => value.length > 0) ?? []
}

function commentText(common: IAudioMetadata['common']): string | null {
  if (common.comment === undefined || common.comment.length === 0) return null
  return common.comment.map(comment => comment.text ?? '').filter(Boolean).join('\n') || null
}

function pictureInfo(picture: IPicture): PictureInfo {
  let width: number | null = null
  let height: number | null = null
  try {
    const size = imageSize(picture.data)
    width = size.width ?? null
    height = size.height ?? null
  } catch {
    // Embedded image stays reportable even if dimension decoding fails.
  }
  return {
    format: picture.format,
    type: picture.type ?? null,
    description: picture.description ?? null,
    bytes: picture.data.byteLength,
    width,
    height,
    sha256: sha256Buffer(picture.data),
  }
}

function normalizeMetadata(common: IAudioMetadata['common']): TrackMetadata {
  return {
    title: common.title ?? null,
    artist: common.artist ?? null,
    artists: joinValues(common.artists),
    album: common.album ?? null,
    albumartist: common.albumartist ?? null,
    albumartists: joinValues(common.albumartists),
    year: typeof common.year === 'number' ? common.year : null,
    date: common.date ?? null,
    trackNo: common.track?.no ?? null,
    trackTotal: common.track?.of ?? null,
    diskNo: common.disk?.no ?? null,
    diskTotal: common.disk?.of ?? null,
    genre: joinValues(common.genre),
    composer: first(common.composer),
    comment: commentText(common),
    copyright: common.copyright ?? null,
    label: first(common.label),
    isrc: first(common.isrc),
    bpm: typeof common.bpm === 'number' ? common.bpm : null,
  }
}

async function readSidecar(audioPath: string): Promise<SidecarInfo> {
  const lrcPath = sidecarPath(audioPath)
  if (!await exists(lrcPath)) {
    return { exists: false, path: lrcPath, format: 'none', lineCount: 0, preview: [] }
  }
  try {
    const text = await readUtf8(lrcPath)
    const parsed = parseLrc(text)
    return {
      exists: true,
      path: lrcPath,
      format: parsed.format,
      lineCount: parsed.lines.length,
      preview: parsed.lines.slice(0, 12).map(line => `${typeof line.timestampMs === 'number' ? `[${line.timestampMs}ms] ` : ''}${line.text}`),
    }
  } catch (error) {
    return {
      exists: true,
      path: lrcPath,
      format: 'none',
      lineCount: 0,
      preview: [`Could not read sidecar lyrics: ${toMusicError(error).message}`],
    }
  }
}

/**
 * Inspect an audio file and its optional sidecar `.lrc` without modifying disk state.
 * Embedded cover bytes are hashed and discarded before returning.
 */
export async function readTrackInfo(filePath: string): Promise<TrackInfo> {
  let metadata: IAudioMetadata
  try {
    metadata = await parseFile(filePath, { duration: true, skipCovers: false })
  } catch (error) {
    throw toMusicError(error, ErrorCodes.UNSUPPORTED_FORMAT, `Cannot parse audio file: ${filePath}`)
  }
  if (metadata.format.hasAudio !== true) {
    throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, 'file does not contain a recognized audio stream', {
      details: { path: filePath },
    })
  }
  const extension = extname(filePath).toLowerCase()
  const pictures = metadata.common.picture ?? []
  const cover: CoverInfo = {
    present: pictures.length > 0,
    count: pictures.length,
    pictures: pictures.slice(0, 10).map(pictureInfo),
  }
  const embedded = fromEmbeddedLyrics(metadata.common.lyrics)
  const sidecar = await readSidecar(filePath)
  const warnings = (metadata.quality?.warnings ?? []).map(warning => warning.message)
  if (sidecar.exists && sidecar.format === 'none' && sidecar.preview.length > 0) warnings.push(sidecar.preview[0] ?? '')
  return {
    path: filePath,
    format: metadata.format.container ?? extension.replace(/^\./, '').toUpperCase(),
    codec: metadata.format.codec ?? null,
    durationMs: typeof metadata.format.duration === 'number' ? Math.round(metadata.format.duration * 1000) : null,
    bitrate: typeof metadata.format.bitrate === 'number' ? metadata.format.bitrate : null,
    sampleRate: typeof metadata.format.sampleRate === 'number' ? metadata.format.sampleRate : null,
    channels: typeof metadata.format.numberOfChannels === 'number' ? metadata.format.numberOfChannels : null,
    metadata: normalizeMetadata(metadata.common),
    cover,
    lyrics: embedded.lyrics,
    translations: embedded.translations,
    sidecar,
    writable: AUDIO_WRITE_EXTENSIONS.has(extension),
    warnings,
  }
}

export interface LyricsWritePayload {
  text: string
  sync: Array<{ timestamp: number, text: string }>
  language: string
  descriptor: string
}

/** Apply a tag patch atomically through `music-metadata`'s file writer. */
export async function writeAudioTags(
  filePath: string,
  patch: TagPatch,
  options: { signal?: AbortSignal } = {},
): Promise<{ format: string, bytesWritten: number, atomic: boolean }> {
  options.signal?.throwIfAborted()
  try {
    const result = await updateFile(filePath, patch, { atomic: true, backup: false })
    return { format: result.format, bytesWritten: result.bytesWritten, atomic: result.atomic }
  } catch (error) {
    throw toMusicError(error, ErrorCodes.WRITE_FAILED, `Cannot write audio metadata: ${filePath}`)
  }
}

export function lyricsTagPatch(payload: LyricsWritePayload): TagPatch {
  const entry: LyricsEntry = {
    text: payload.text,
    language: payload.language,
    descriptor: payload.descriptor,
    ...payload.sync.length > 0 ? { timeStampFormat: 2, syncText: payload.sync } : {},
  }
  return { lyrics: [entry] }
}

export function coverTagPatch(cover: { mediaType: string, data: Uint8Array }): TagPatch {
  return {
    picture: [{
      format: cover.mediaType,
      data: cover.data,
      type: COVER_PICTURE_TYPE,
      description: 'Music Tagger cover',
    }],
  }
}

function assignNumberPair(
  patch: TagPatch,
  values: Record<string, unknown>,
  fields: readonly string[],
  target: 'track' | 'disk',
  noField: string,
  ofField: string,
  applied: string[],
): void {
  const pair: { no?: number | null, of?: number | null } = {}
  if (fields.includes(noField) && values[noField] !== undefined) {
    pair.no = values[noField] as number | null
    applied.push(noField)
  }
  if (fields.includes(ofField) && values[ofField] !== undefined) {
    pair.of = values[ofField] as number | null
    applied.push(ofField)
  }
  if (Object.keys(pair).length > 0) patch[target] = pair
}

/** Build a `TagPatch` for only the requested fields, preserving unspecified tags. */
export function metadataTagPatch(
  metadata: Record<string, unknown>,
  fields: readonly string[],
): { patch: TagPatch, applied: string[] } {
  const patch: TagPatch = {}
  const applied: string[] = []
  const set = (field: string, value: unknown): void => {
    if (!fields.includes(field) || value === undefined) return
    Reflect.set(patch, field, value)
    applied.push(field)
  }
  set('title', metadata.title)
  set('artist', metadata.artist)
  set('artists', metadata.artists)
  set('album', metadata.album)
  set('albumartist', metadata.albumartist)
  set('albumartists', metadata.albumartists)
  set('date', metadata.date)
  if (fields.includes('year') && metadata.year !== undefined) {
    patch.date = metadata.year === null ? null : String(metadata.year)
    applied.push('year')
  }
  assignNumberPair(patch, metadata, fields, 'track', 'trackNo', 'trackTotal', applied)
  assignNumberPair(patch, metadata, fields, 'disk', 'diskNo', 'diskTotal', applied)
  set('genre', metadata.genre)
  set('composer', metadata.composer)
  set('comment', metadata.comment)
  set('copyright', metadata.copyright)
  set('label', metadata.label)
  set('isrc', metadata.isrc)
  set('bpm', metadata.bpm)
  return { patch, applied }
}

/** Re-read tags after a write and report any field whose stored value differs from `expected`. */
export async function verifyMetadata(
  filePath: string,
  expected: Record<string, unknown>,
  fields: readonly string[],
): Promise<{ ok: boolean, mismatches: Array<{ field: string, expected: unknown, actual: unknown }> }> {
  const info = await readTrackInfo(filePath)
  const actual = info.metadata as unknown as Record<string, unknown>
  const mismatches: Array<{ field: string, expected: unknown, actual: unknown }> = []
  for (const field of fields) {
    const want = expected[field]
    const got = actual[field]
    if (want === null && Array.isArray(got) && got.length === 0) continue
    if (Array.isArray(want)) {
      const left = want.map(value => String(value)).join('\u0000')
      const right = Array.isArray(got) ? got.map(value => String(value)).join('\u0000') : String(got ?? '')
      if (left !== right) mismatches.push({ field, expected: want, actual: got })
      continue
    }
    if (want !== got) mismatches.push({ field, expected: want, actual: got })
  }
  return { ok: mismatches.length === 0, mismatches }
}

/** Verify that embedded lyrics match `expectedText` and `expectedSync` when re-parsed. */
export async function verifyLyrics(
  filePath: string,
  expectedText: string,
  expectedSync: readonly { timestamp: number, text: string }[],
): Promise<{ ok: boolean, format: LyricsFormat | 'none', actualText: string, actualSyncLines: number }> {
  const info = await readTrackInfo(filePath)
  const actualText = info.lyrics.lines.map(line => line.text).join('\n')
  const expected = expectedText.replace(/\n+$/, '')
  const actual = actualText.replace(/\n+$/, '')
  const actualSync = info.lyrics.lines.filter(line => typeof line.timestampMs === 'number')
  const syncMatches = expectedSync.length === 0 || (actualSync.length >= expectedSync.length
    && expectedSync.every((item, index) => actualSync[index]?.timestampMs === item.timestamp
      && actualSync[index]?.text === item.text))
  return {
    ok: (actual === expected || expected.length === 0) && syncMatches,
    format: info.lyrics.format,
    actualText,
    actualSyncLines: actualSync.length,
  }
}

/** Verify that at least one embedded picture matches `expectedSha256`. */
export async function verifyCover(
  filePath: string,
  expectedSha256: string,
): Promise<{ ok: boolean, actualSha256: string | null, pictures: number }> {
  let metadata: IAudioMetadata
  try {
    metadata = await parseFile(filePath, { duration: false, skipCovers: false })
  } catch (error) {
    throw toMusicError(error, ErrorCodes.UNSUPPORTED_FORMAT, `Cannot verify cover in ${filePath}`)
  }
  const pictures = metadata.common.picture ?? []
  for (const picture of pictures) {
    if (sha256Buffer(picture.data) === expectedSha256) {
      return { ok: true, actualSha256: expectedSha256, pictures: pictures.length }
    }
  }
  return { ok: false, actualSha256: null, pictures: pictures.length }
}
