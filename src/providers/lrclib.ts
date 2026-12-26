import { ErrorCodes, MAX_JSON_BYTES } from '../constants.js'
import { MusicError } from '../errors.js'
import { requestJson } from '../http.js'
import { similarity } from '../utils.js'
import type { LyricsProvider, LyricsProviderCandidate, ProviderContext } from './types.js'

interface LrclibRecord {
  id?: number
  trackName?: string
  artistName?: string
  albumName?: string | null
  duration?: number
  instrumental?: boolean
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

function score(record: LrclibRecord, query: {
  title?: string
  artist?: string
  album?: string
  durationMs?: number
}): { score: number, basis: string[] } {
  const basis: string[] = []
  const title = query.title === undefined ? 0.6 : similarity(query.title, record.trackName)
  if (query.title !== undefined) basis.push(`title similarity ${title.toFixed(2)}`)
  const artist = query.artist === undefined ? 0.65 : similarity(query.artist, record.artistName)
  if (query.artist !== undefined) basis.push(`artist similarity ${artist.toFixed(2)}`)
  const album = query.album === undefined ? 0.5 : similarity(query.album, record.albumName)
  if (query.album !== undefined) basis.push(`album similarity ${album.toFixed(2)}`)
  let durationScore = 0.5
  if (query.durationMs !== undefined && typeof record.duration === 'number') {
    const delta = Math.abs(query.durationMs / 1000 - record.duration)
    durationScore = delta <= 2 ? 1 : delta <= 4 ? 0.8 : delta <= 8 ? 0.4 : 0
    basis.push(`duration delta ${delta.toFixed(1)}s`)
  }
  const total = 0.45 * title + 0.3 * artist + 0.1 * album + 0.15 * durationScore
  return { score: Math.max(0, Math.min(1, total)), basis }
}

/** LRCLIB public lyrics search returning synced LRC and plain text candidates. */
export class LrclibProvider implements LyricsProvider {
  readonly name = 'lrclib'
  readonly isMock = false

  async search(
    query: { title?: string, artist?: string, album?: string, durationMs?: number, limit: number },
    context: ProviderContext,
  ): Promise<LyricsProviderCandidate[]> {
    if (query.title === undefined && query.artist === undefined) {
      throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'lyrics search requires a title, artist, or file path')
    }
    const params = new URLSearchParams()
    if (query.title !== undefined) params.set('track_name', query.title)
    if (query.artist !== undefined) params.set('artist_name', query.artist)
    if (query.album !== undefined) params.set('album_name', query.album)
    const url = `https://lrclib.net/api/search?${params.toString()}`
    const records = await requestJson<LrclibRecord[]>(url, {
      signal: context.signal,
      timeoutMs: context.config.requestTimeoutMs,
      maxBytes: MAX_JSON_BYTES,
      retries: context.config.networkRetries,
      userAgent: context.config.userAgent,
    })
    if (!Array.isArray(records)) return []
    return records
      .filter(record => typeof record.id === 'number' && typeof record.trackName === 'string')
      .map(record => {
        const { score: value, basis } = score(record, query)
        return {
          source: this.name,
          sourceId: String(record.id),
          title: record.trackName!,
          artist: record.artistName ?? '',
          album: record.albumName ?? null,
          durationMs: typeof record.duration === 'number' ? Math.round(record.duration * 1000) : null,
          hasSynced: typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim().length > 0,
          hasPlain: typeof record.plainLyrics === 'string' && record.plainLyrics.trim().length > 0,
          score: value,
          matchBasis: basis,
          isMock: false,
          syncedText: record.syncedLyrics ?? null,
          plainText: record.plainLyrics ?? null,
        } satisfies LyricsProviderCandidate
      })
      .sort((left, right) => right.score - left.score)
      .slice(0, Math.max(1, query.limit))
  }
}
