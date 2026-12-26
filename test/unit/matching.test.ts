import test from 'node:test'
import assert from 'node:assert/strict'
import { selectLyricsCandidates, selectMetadataCandidates } from '../../src/matching.ts'
import type { LyricsProviderCandidate } from '../../src/providers/types.ts'
import type { MetadataCandidate } from '../../src/types.ts'

function metadata(overrides: Partial<MetadataCandidate>): MetadataCandidate {
  return {
    source: 'mock',
    sourceId: 'id',
    title: 'Song',
    artist: 'Artist',
    album: 'Album',
    year: 2024,
    trackNo: null,
    genre: [],
    coverSource: null,
    matchBasis: [],
    score: 0.9,
    isMock: false,
    ...overrides,
  }
}

function lyrics(overrides: Partial<LyricsProviderCandidate>): LyricsProviderCandidate {
  return {
    source: 'lrclib',
    sourceId: '1',
    title: 'Song',
    artist: 'Artist',
    album: null,
    durationMs: 1000,
    hasSynced: true,
    hasPlain: true,
    score: 0.9,
    matchBasis: [],
    isMock: false,
    syncedText: '[00:00.000]line',
    plainText: 'line',
    ...overrides,
  }
}

test('no metadata candidates is an explicit no-match', () => {
  const result = selectMetadataCandidates([], 10)
  assert.equal(result.status, 'no_match')
  assert.equal(result.candidates.length, 0)
  assert.ok(result.warnings.some(warning => warning.includes('No candidate')))
})

test('close different-title candidates are ambiguous', () => {
  const result = selectMetadataCandidates([
    metadata({ sourceId: 'one', title: 'Song A', score: 0.92 }),
    metadata({ sourceId: 'two', title: 'Different Song', artist: 'Other Artist', score: 0.90 }),
  ], 10)
  assert.equal(result.status, 'ambiguous')
  assert.ok(result.warnings.some(warning => warning.includes('Multiple')))
})

test('low-confidence metadata is not presented as a match', () => {
  const result = selectMetadataCandidates([metadata({ score: 0.2 })], 10)
  assert.equal(result.status, 'low_confidence')
  assert.ok(result.warnings.some(warning => warning.includes('confidence')))
})

test('mock results carry an explicit mock warning', () => {
  const result = selectMetadataCandidates([metadata({ isMock: true, score: 1 })], 10)
  assert.ok(result.warnings.some(warning => warning.includes('MOCK')))
})

test('ambiguous lyrics return candidates but no selected lyrics', () => {
  const result = selectLyricsCandidates([
    lyrics({ sourceId: 'one', score: 0.9 }),
    lyrics({ sourceId: 'two', score: 0.89, title: 'Other', syncedText: '[00:00.000]other words', plainText: 'other words' }),
  ], true)
  assert.equal(result.status, 'ambiguous')
  assert.equal(result.selected, null)
})

test('selects synced lyrics when available and falls back to plain with a warning', () => {
  const synced = selectLyricsCandidates([lyrics({})], true)
  assert.equal(synced.status, 'ok')
  assert.equal(synced.selected?.format, 'synced')
  assert.equal(synced.selected?.lines[0]?.timestampMs, 0)

  const plain = selectLyricsCandidates([lyrics({ syncedText: null, hasSynced: false })], true)
  assert.equal(plain.status, 'ok')
  assert.equal(plain.selected?.format, 'plain')
  assert.ok(plain.warnings.some(warning => warning.includes('synchronized')))
})
