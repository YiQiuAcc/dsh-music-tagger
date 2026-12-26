import {
  ErrorCodes,
  MAX_LYRICS_CHARS,
  MAX_LYRICS_LINES,
  type LyricsFormat,
  type LyricsLayout,
} from './constants.js'
import { MusicError } from './errors.js'
import type { LyricsLine, LyricsRecord } from './types.js'

interface LyricsTagLike {
  text?: string
  syncText?: Array<{ text: string, timestamp?: number }>
  language?: string
  descriptor?: string
}

const TIMESTAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
const METADATA_TAG = /^\[(ar|ti|al|by|offset|re|ve|length):(.*)\]$/i
const TRANSLATION_DESCRIPTOR = /translat|译文|翻译|translation/i

function invalid(message: string): MusicError {
  return new MusicError(ErrorCodes.INVALID_ARGUMENT, message)
}

function timestampToMs(minutes: string, seconds: string, fraction: string | undefined): number {
  const fractionMs = fraction === undefined
    ? 0
    : Number(fraction.padEnd(3, '0').slice(0, 3))
  return (Number(minutes) * 60 + Number(seconds)) * 1000 + fractionMs
}

function stripMatchedRanges(raw: string, ranges: ReadonlyArray<{ index: number, length: number }>): string {
  let cursor = 0
  let result = ''
  for (const range of ranges) {
    result += raw.slice(cursor, range.index)
    cursor = range.index + range.length
  }
  result += raw.slice(cursor)
  return result.trim()
}

/** Parse LRC or plain lyrics text, applying any `[offset:...]` header to timestamps. */
export function parseLrc(text: string): { format: LyricsFormat, lines: LyricsLine[] } {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '')
  let offsetMs = 0
  const parsed: LyricsLine[] = []
  let foundTimestamp = false
  for (const raw of source.split('\n')) {
    const metadata = raw.match(METADATA_TAG)
    if (metadata !== null) {
      if (metadata[1]?.toLowerCase() === 'offset') {
        const value = Number(metadata[2]?.trim())
        if (Number.isFinite(value)) offsetMs = value
      }
      continue
    }
    const stamps: Array<{ index: number, length: number, ms: number }> = []
    TIMESTAMP.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = TIMESTAMP.exec(raw)) !== null) {
      stamps.push({
        index: match.index,
        length: match[0].length,
        ms: timestampToMs(match[1] ?? '0', match[2] ?? '0', match[3]),
      })
    }
    if (stamps.length === 0) {
      parsed.push({ text: raw })
      continue
    }
    foundTimestamp = true
    const body = stripMatchedRanges(raw, stamps)
    for (const stamp of stamps) {
      parsed.push({ timestampMs: Math.max(0, stamp.ms + offsetMs), text: body })
    }
  }
  return { format: foundTimestamp ? 'synced' : 'plain', lines: parsed }
}

/** Format a millisecond offset as `[mm:ss.mmm]`. */
export function formatTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms))
  const minutes = Math.floor(safe / 60_000)
  const seconds = Math.floor((safe % 60_000) / 1000)
  const millis = safe % 1000
  return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}]`
}

function lineText(line: LyricsLine, layout: LyricsLayout): string {
  const original = line.text
  const translation = line.translation ?? ''
  if (layout === 'original') return original
  if (layout === 'translation') return translation
  if (layout === 'merged') return translation.length === 0 ? original : `${original} / ${translation}`
  return `${original}\n${translation}`
}

/** Render lyrics as `.lrc` or plain UTF-8 text according to `layout`. */
export function renderLyricsText(lines: readonly LyricsLine[], layout: LyricsLayout, synced: boolean): string {
  const rendered: string[] = []
  for (const line of lines) {
    const body = lineText(line, layout)
    for (const part of body.split(/\r?\n|\r/)) {
      rendered.push(synced && typeof line.timestampMs === 'number'
        ? `${formatTimestamp(line.timestampMs)}${part}`
        : part)
    }
  }
  return `${rendered.join('\n').replace(/\n+$/, '')}\n`
}

/** Render un-synchronized text for USLT / Vorbis `LYRICS` / MP4 `©lyr`. */
export function renderEmbeddedText(lines: readonly LyricsLine[], layout: LyricsLayout): string {
  const rendered = lines.map(line => lineText(line, layout).replace(/\r\n?/g, '\n'))
  return `${rendered.join('\n').replace(/\n+$/, '')}\n`
}

/** Render SYLT entries; bilingual layouts intentionally emit two entries per timestamp. */
export function renderEmbeddedSync(
  lines: readonly LyricsLine[],
  layout: LyricsLayout,
): Array<{ timestamp: number, text: string }> {
  const rendered: Array<{ timestamp: number, text: string }> = []
  for (const line of lines) {
    if (typeof line.timestampMs !== 'number') continue
    const body = lineText(line, layout)
    for (const part of body.split(/\r?\n|\r/)) {
      rendered.push({ timestamp: line.timestampMs, text: part })
    }
  }
  return rendered
}

export function hasTimestamps(lines: readonly LyricsLine[]): boolean {
  return lines.some(line => typeof line.timestampMs === 'number')
}

/** Validate and normalize caller-supplied lyric lines. */
export function normalizeLyricsLines(input: unknown, options: { requireTranslation?: boolean } = {}): LyricsLine[] {
  if (!Array.isArray(input) || input.length === 0) throw invalid('lyrics.lines must be a non-empty array')
  if (input.length > MAX_LYRICS_LINES) throw invalid(`lyrics.lines may contain at most ${MAX_LYRICS_LINES} lines`)
  const out: LyricsLine[] = []
  let totalChars = 0
  let previousTimestamp = -1
  for (const [index, value] of input.entries()) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw invalid(`lyrics.lines[${index}] must be an object`)
    }
    const record = value as Record<string, unknown>
    const rawText = typeof record.text === 'string' ? record.text : undefined
    if (rawText === undefined) throw invalid(`lyrics.lines[${index}].text must be a string`)
    const text = rawText.replace(/\r\n?/g, '\n')
    const rawTimestamp = record.timestampMs ?? record.timestamp
    let timestampMs: number | null = null
    if (rawTimestamp !== undefined && rawTimestamp !== null) {
      if (!Number.isSafeInteger(rawTimestamp) || (rawTimestamp as number) < 0 || (rawTimestamp as number) > 24 * 60 * 60 * 1000) {
        throw invalid(`lyrics.lines[${index}].timestampMs must be an integer between 0 and 86400000`)
      }
      timestampMs = rawTimestamp as number
      if (timestampMs < previousTimestamp) {
        throw invalid('lyrics.lines timestamps must be non-decreasing')
      }
      previousTimestamp = timestampMs
    }
    let translation: string | null = null
    if (record.translation !== undefined && record.translation !== null) {
      if (typeof record.translation !== 'string') throw invalid(`lyrics.lines[${index}].translation must be a string`)
      translation = record.translation.replace(/\r\n?/g, '\n')
    }
    totalChars += text.length + (translation?.length ?? 0)
    if (totalChars > MAX_LYRICS_CHARS) throw invalid(`lyrics text exceeds ${MAX_LYRICS_CHARS} characters`)
    out.push({ text, ...timestampMs === null ? {} : { timestampMs }, ...translation === null ? {} : { translation } })
  }
  if (options.requireTranslation === true) {
    for (const [index, line] of out.entries()) {
      if (line.text.trim().length > 0 && (line.translation == null || line.translation.trim().length === 0)) {
        throw invalid(`lyrics.lines[${index}] has no translation; use a layout that does not require translations or translate it first`)
      }
    }
  }
  return out
}

export function plainLines(text: string): LyricsLine[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => ({ text: line }))
}

/** Attach translated strings onto `originals` while preserving timestamps and line count. */
export function attachTranslations(originals: readonly LyricsLine[], translated: readonly string[]): LyricsLine[] {
  if (originals.length !== translated.length) {
    throw new MusicError(ErrorCodes.WRITE_FAILED, 'translation output does not match the input line count', {
      details: { inputLines: originals.length, outputLines: translated.length },
    })
  }
  return originals.map((line, index) => ({ ...line, translation: translated[index] ?? '' }))
}

function mergeTranslation(
  originals: readonly LyricsLine[],
  translation: LyricsTagLike | undefined,
): LyricsLine[] {
  if (translation === undefined) return [...originals]
  if (translation.syncText !== undefined && translation.syncText.length > 0) {
    const byTimestamp = new Map<number, string[]>()
    for (const line of translation.syncText) {
      if (typeof line.timestamp === 'number') {
        const list = byTimestamp.get(line.timestamp) ?? []
        list.push(line.text)
        byTimestamp.set(line.timestamp, list)
      }
    }
    return originals.map(line => {
      const queue = typeof line.timestampMs === 'number' ? byTimestamp.get(line.timestampMs) : undefined
      const translated = queue?.shift()
      return translated === undefined ? { ...line } : { ...line, translation: translated }
    })
  }
  const translatedLines = (translation.text ?? '').replace(/\r\n?/g, '\n').split('\n')
  if (translatedLines.length !== originals.length) return [...originals]
  return originals.map((line, index) => ({ ...line, translation: translatedLines[index] ?? '' }))
}

function tagToLines(entry: LyricsTagLike): { format: LyricsFormat, lines: LyricsLine[] } {
  if ((entry.syncText?.length ?? 0) > 0) {
    return {
      format: 'synced',
      lines: entry.syncText!.map(line => ({
        text: line.text,
        ...typeof line.timestamp === 'number' ? { timestampMs: line.timestamp } : {},
      })),
    }
  }
  return { format: 'plain', lines: plainLines(entry.text ?? '') }
}

/** Normalize `music-metadata` embedded lyrics entries into primary lines and translations. */
export function fromEmbeddedLyrics(entries: readonly LyricsTagLike[] | undefined): {
  lyrics: LyricsRecord
  translations: LyricsRecord[]
} {
  if (entries === undefined || entries.length === 0) {
    return { lyrics: { format: 'none', lines: [], text: '' }, translations: [] }
  }
  const originalCandidates = entries.filter(entry => !TRANSLATION_DESCRIPTOR.test(entry.descriptor ?? ''))
  const primary = originalCandidates.find(entry => (entry.syncText?.length ?? 0) > 0)
    ?? originalCandidates.find(entry => (entry.text?.length ?? 0) > 0)
  if (primary === undefined) {
    return { lyrics: { format: 'none', lines: [], text: '' }, translations: [] }
  }
  const { format, lines } = tagToLines(primary)
  const translationEntries = entries.filter(entry => TRANSLATION_DESCRIPTOR.test(entry.descriptor ?? ''))
  let merged = [...lines]
  for (const translation of translationEntries) merged = mergeTranslation(merged, translation)
  return {
    lyrics: {
      format,
      lines: merged,
      text: lines.map(line => line.text).join('\n'),
      ...primary.language === undefined ? {} : { language: primary.language },
      ...primary.descriptor === undefined ? {} : { descriptor: primary.descriptor },
    },
    translations: translationEntries.map(entry => {
      const converted = tagToLines(entry)
      return {
        format: converted.format,
        lines: converted.lines,
        text: entry.text ?? '',
        ...entry.language === undefined ? {} : { language: entry.language },
        ...entry.descriptor === undefined ? {} : { descriptor: entry.descriptor },
      }
    }),
  }
}
