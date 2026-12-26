import { parseLrc, plainLines } from './lyrics.js'
import type { LyricsProviderCandidate } from './providers/types.js'
import type { LyricsLine, MetadataCandidate } from './types.js'
import { normalizeText, similarity } from './utils.js'

export type MatchStatus = 'ok' | 'no_match' | 'ambiguous' | 'low_confidence'

export interface MetadataSelection {
  status: MatchStatus
  candidates: MetadataCandidate[]
  warnings: string[]
}

/** Rank and deduplicate metadata candidates without treating score as user confirmation. */
export function selectMetadataCandidates(candidates: readonly MetadataCandidate[], limit: number): MetadataSelection {
  const deduped = [...new Map(candidates.map(candidate => [`${candidate.source}:${candidate.sourceId}`, candidate])).values()]
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
  let status: MatchStatus = 'ok'
  if (deduped.length === 0) status = 'no_match'
  else if ((deduped[0]?.score ?? 0) < 0.55) status = 'low_confidence'
  else if (deduped[1] !== undefined
    && (deduped[0]?.score ?? 0) - deduped[1]!.score < 0.05
    && (similarity(deduped[0]?.title, deduped[1]?.title) < 0.95
      || similarity(deduped[0]?.artist, deduped[1]?.artist) < 0.9)) {
    status = 'ambiguous'
  }
  const warnings: string[] = []
  if (status === 'ambiguous') warnings.push('Multiple candidates score similarly; show them to the user and ask which one to use.')
  if (status === 'low_confidence') warnings.push('No candidate reached the confidence threshold; do not treat one as a confirmed match.')
  if (status === 'no_match') warnings.push('No candidate was returned; do not invent metadata.')
  if (deduped.some(candidate => candidate.isMock)) {
    warnings.push('MOCK DATA — these are test results, not a real online match.')
  }
  return { status, candidates: deduped, warnings }
}

export interface SelectedLyrics {
  source: string
  sourceId: string
  title: string
  artist: string
  album: string | null
  format: 'synced' | 'plain'
  lines: LyricsLine[]
  isMock: boolean
}

export interface LyricsSelection {
  status: MatchStatus
  selected: SelectedLyrics | null
  warnings: string[]
}

/** Rank lyrics candidates and return `selected` only when the top match is clear. */
export function selectLyricsCandidates(
  candidates: readonly LyricsProviderCandidate[],
  preferSynced: boolean,
): LyricsSelection {
  const byId = [...new Map(candidates.map(candidate => [`${candidate.source}:${candidate.sourceId}`, candidate])).values()]
    .sort((left, right) => right.score - left.score)
  const byContent = new Map<string, LyricsProviderCandidate>()
  for (const candidate of byId) {
    const rawText = candidate.plainText
      ?? candidate.syncedText?.replace(/\[[^\]]*\]/g, ' ')
    const normalized = normalizeText(rawText ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    const key = normalized.length === 0
      ? `${candidate.source}:${candidate.sourceId}`
      : `text:${normalized}`
    const previous = byContent.get(key)
    if (previous === undefined || candidate.score > previous.score) byContent.set(key, candidate)
  }
  const deduped = [...byContent.values()].sort((left, right) => right.score - left.score)
  const warnings: string[] = []
  if (deduped.length === 0) {
    warnings.push('No lyrics were found; do not invent lyrics.')
    return { status: 'no_match', selected: null, warnings }
  }
  if ((deduped[0]?.score ?? 0) < 0.55) {
    warnings.push('No lyrics candidate reached the confidence threshold; do not use these as the target song.')
    return { status: 'low_confidence', selected: null, warnings }
  }
  if (deduped[1] !== undefined
    && (deduped[0]?.score ?? 0) - deduped[1]!.score < 0.05
    && deduped[0]?.sourceId !== deduped[1]?.sourceId) {
    warnings.push('Multiple lyrics candidates match similarly; ask the user before using any lyrics.')
    return { status: 'ambiguous', selected: null, warnings }
  }
  const top = deduped[0]!
  const syncedText = top.syncedText !== null && top.syncedText.trim().length > 0 ? top.syncedText : null
  const plainText = top.plainText !== null && top.plainText.trim().length > 0 ? top.plainText : null
  const parsed = preferSynced && syncedText !== null
    ? parseLrc(syncedText)
    : plainText !== null
      ? { format: 'plain' as const, lines: plainLines(plainText) }
      : null
  if (parsed === null || parsed.lines.length === 0) {
    warnings.push('The best candidate did not include usable lyrics text.')
    return { status: 'no_match', selected: null, warnings }
  }
  if (preferSynced && syncedText === null) {
    warnings.push('synchronized lyrics were not available; plain lyrics were selected')
  }
  if (top.isMock) warnings.push('MOCK LYRICS — test data, not real lyrics')
  return {
    status: 'ok',
    selected: {
      source: top.source,
      sourceId: top.sourceId,
      title: top.title,
      artist: top.artist,
      album: top.album,
      format: parsed.format,
      lines: parsed.lines,
      isMock: top.isMock,
    },
    warnings,
  }
}
