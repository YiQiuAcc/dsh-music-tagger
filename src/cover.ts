import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { imageSize } from 'image-size'
import { ErrorCodes, IMAGE_MEDIA_TYPES, type ImageKind } from './constants.js'
import { MusicError } from './errors.js'
import { ensureDirectory, readBytesLimited, writeFileAtomic } from './fs-utils.js'
import { sha256Buffer } from './hash.js'
import type { CachedCover, CoverSource } from './types.js'

const MAX_PIXELS = 50_000_000

function sniffImage(data: Uint8Array): ImageKind | undefined {
  if (data.length >= 8
    && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg'
  if (data.length >= 12
    && data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46
    && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) return 'webp'
  return undefined
}

export interface ImageInfo {
  kind: ImageKind
  mediaType: string
  width: number
  height: number
  bytes: number
  sha256: string
}

/** Validate magic bytes, MIME type, dimensions, and size without decoding pixels. */
export function inspectImage(data: Uint8Array, maxBytes: number): ImageInfo {
  if (data.byteLength === 0) throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'image is empty')
  if (data.byteLength > maxBytes) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `image is larger than the ${maxBytes}-byte limit`, {
      details: { bytes: data.byteLength, maxBytes },
    })
  }
  const kind = sniffImage(data)
  if (kind === undefined) {
    throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, 'image must be a PNG, JPEG, or WebP file')
  }
  let dimensions: { width?: number, height?: number }
  try {
    dimensions = imageSize(data)
  } catch (error) {
    throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, 'image cannot be decoded', { cause: error })
  }
  const width = dimensions.width ?? 0
  const height = dimensions.height ?? 0
  if (width <= 0 || height <= 0) {
    throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, 'image dimensions cannot be determined')
  }
  if (width * height > MAX_PIXELS) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `image dimensions are too large: ${width}x${height}`, {
      details: { width, height, maxPixels: MAX_PIXELS },
    })
  }
  return {
    kind,
    mediaType: IMAGE_MEDIA_TYPES[kind],
    width,
    height,
    bytes: data.byteLength,
    sha256: sha256Buffer(data),
  }
}

/** Read a local image for preview; the caller has already resolved it inside a root. */
export async function readLocalCover(path: string, maxBytes: number): Promise<Uint8Array> {
  return readBytesLimited(path, maxBytes)
}

/**
 * Persist a validated cover under a content-addressed cache key so preview and
 * later embed read identical bytes.
 */
export async function cacheCover(
  cacheDir: string,
  data: Uint8Array,
  source: CoverSource,
  isMock: boolean,
  maxBytes: number,
): Promise<CachedCover> {
  const info = inspectImage(data, maxBytes)
  const directory = join(cacheDir, 'covers')
  await ensureDirectory(directory)
  const path = join(directory, `${info.sha256}.${info.kind}`)
  try {
    await stat(path)
  } catch {
    await writeFileAtomic(path, data)
  }
  return {
    path,
    mediaType: info.mediaType,
    width: info.width,
    height: info.height,
    bytes: info.bytes,
    sha256: info.sha256,
    source,
    isMock,
  }
}

export async function readCachedCover(path: string, maxBytes: number): Promise<Uint8Array> {
  return readBytesLimited(path, maxBytes)
}

/** Remove cache entries older than the configured number of days. */
export async function pruneCoverCache(cacheDir: string, days: number, now = Date.now()): Promise<number> {
  const directory = join(cacheDir, 'covers')
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch {
    return 0
  }
  let removed = 0
  const cutoff = now - days * 24 * 60 * 60 * 1000
  for (const entry of entries) {
    const path = join(directory, entry)
    try {
      const info = await stat(path)
      if (info.isFile() && info.mtimeMs < cutoff) {
        await rm(path, { force: true })
        removed += 1
      }
    } catch {
      // A concurrent prune may have removed it already.
    }
  }
  return removed
}
