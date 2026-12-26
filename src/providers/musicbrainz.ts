import { ErrorCodes, MAX_JSON_BYTES, MAX_SEARCH_RESULTS } from '../constants.js'
import { MusicError } from '../errors.js'
import { requestJson } from '../http.js'
import { similarity, sleep } from '../utils.js'
import type { MetadataCandidate } from '../types.js'
import type { MetadataProvider, MetadataQuery, ProviderContext } from './types.js'

interface MbArtistCredit {
  name?: string
  artist?: { id?: string, name?: string }
}

interface MbRelease {
  id?: string
  title?: string
  date?: string
  media?: Array<{ track?: Array<{ number?: string, title?: string }> }>
}

interface MbRecording {
  id?: string
  score?: number
  title?: string
  length?: number
  'artist-credit'?: MbArtistCredit[]
  releases?: MbRelease[]
  tags?: Array<{ name?: string }>
}

interface MbResponse {
  recordings?: MbRecording[]
}

const MIN_INTERVAL_MS = 1100

function escapeLucene(value: string): string {
  return value.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()
}

function artistName(recording: MbRecording): string {
  return (recording['artist-credit'] ?? [])
    .map(credit => credit.artist?.name ?? credit.name ?? '')
    .filter(Boolean)
    .join(', ')
}

function chooseRelease(recording: MbRecording, album: string | undefined): MbRelease | undefined {
  const releases = (recording.releases ?? []).filter(release => typeof release.id === 'string')
  if (releases.length === 0) return undefined
  if (album !== undefined) {
    const scored = releases
      .map(release => ({ release, score: similarity(album, release.title) }))
      .sort((left, right) => right.score - left.score)
    if ((scored[0]?.score ?? 0) >= 0.55) return scored[0]?.release
  }
  return releases.find(release => typeof release.date === 'string' && release.date.length >= 4) ?? releases[0]
}

function trackNumber(release: MbRelease | undefined): number | null {
  const value = release?.media?.[0]?.track?.[0]?.number
  if (value === undefined) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : null
}

function scoreCandidate(
  recording: MbRecording,
  query: MetadataQuery,
  release: MbRelease | undefined,
): { score: number, basis: string[] } {
  const basis: string[] = []
  const mbScore = Math.max(0, Math.min(100, recording.score ?? 0)) / 100
  basis.push(`MusicBrainz score ${recording.score ?? 0}`)
  const titleScore = query.title === undefined ? 0.6 : similarity(query.title, recording.title)
  if (query.title !== undefined) basis.push(`title similarity ${titleScore.toFixed(2)}`)
  const artistScore = query.artist === undefined ? 0.6 : similarity(query.artist, artistName(recording))
  if (query.artist !== undefined) basis.push(`artist similarity ${artistScore.toFixed(2)}`)
  const albumScore = query.album === undefined ? 0.5 : similarity(query.album, release?.title)
  if (query.album !== undefined) basis.push(`album similarity ${albumScore.toFixed(2)}`)
  let durationBonus = 0
  if (query.durationMs !== undefined && typeof recording.length === 'number') {
    const delta = Math.abs(query.durationMs - recording.length)
    durationBonus = delta <= 3000 ? 0.05 : delta <= 8000 ? 0.02 : 0
    basis.push(`duration delta ${Math.round(delta / 1000)}s`)
  }
  const score = Math.min(1, 0.45 * mbScore + 0.35 * titleScore + 0.15 * artistScore + 0.05 * albumScore + durationBonus)
  return { score, basis }
}

/** MusicBrainz WS/2 recording search with per-instance 1 req/s rate limiting. */
export class MusicBrainzProvider implements MetadataProvider {
  readonly name = 'musicbrainz'
  readonly isMock = false
  private nextRequestAt = 0

  private async throttle(signal: AbortSignal): Promise<void> {
    const now = Date.now()
    const scheduled = Math.max(now, this.nextRequestAt)
    this.nextRequestAt = scheduled + MIN_INTERVAL_MS
    const wait = scheduled - now
    if (wait > 0) await sleep(wait, signal)
  }

  async search(query: MetadataQuery, context: ProviderContext): Promise<MetadataCandidate[]> {
    const parts: string[] = []
    if (query.title !== undefined) parts.push(`recording:"${escapeLucene(query.title)}"`)
    if (query.artist !== undefined) parts.push(`artist:"${escapeLucene(query.artist)}"`)
    if (query.album !== undefined) parts.push(`release:"${escapeLucene(query.album)}"`)
    if (parts.length === 0) {
      throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'metadata search requires a title, artist, album, or file path')
    }
    const limit = Math.max(1, Math.min(query.limit, MAX_SEARCH_RESULTS))
    await this.throttle(context.signal)
    const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(parts.join(' AND '))}&fmt=json&limit=${limit}`
    const body = await requestJson<MbResponse>(url, {
      signal: context.signal,
      timeoutMs: context.config.requestTimeoutMs,
      maxBytes: MAX_JSON_BYTES,
      retries: context.config.networkRetries,
      userAgent: context.config.userAgent,
    })
    const recordings = Array.isArray(body.recordings) ? body.recordings : []
    return recordings
      .filter(recording => typeof recording.id === 'string' && typeof recording.title === 'string')
      .map(recording => {
        const release = chooseRelease(recording, query.album)
        const { score, basis } = scoreCandidate(recording, query, release)
        return {
          source: this.name,
          sourceId: recording.id!,
          title: recording.title!,
          artist: artistName(recording),
          album: release?.title ?? null,
          year: release?.date === undefined ? null : Number.parseInt(release.date.slice(0, 4), 10) || null,
          trackNo: trackNumber(release),
          genre: (recording.tags ?? []).map(tag => tag.name ?? '').filter(Boolean),
          coverSource: release?.id === undefined ? null : { provider: 'cover-art-archive', releaseId: release.id },
          matchBasis: basis,
          score,
          isMock: false,
        } satisfies MetadataCandidate
      })
      .sort((left, right) => right.score - left.score)
  }
}
