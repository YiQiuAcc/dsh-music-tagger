import test from 'node:test'
import assert from 'node:assert/strict'
import {
  attachTranslations,
  formatTimestamp,
  fromEmbeddedLyrics,
  normalizeLyricsLines,
  parseLrc,
  renderEmbeddedSync,
  renderEmbeddedText,
  renderLyricsText,
} from '../../src/lyrics.ts'

test('parses LRC timestamps, metadata tags, multiple timestamps, and offset', () => {
  const parsed = parseLrc([
    '[ar:Artist]',
    '[offset:+500]',
    '[00:01.25]First line',
    '[00:03.000][00:04.50]Repeated',
    '',
  ].join('\n'))
  assert.equal(parsed.format, 'synced')
  assert.deepEqual(parsed.lines, [
    { timestampMs: 1750, text: 'First line' },
    { timestampMs: 3500, text: 'Repeated' },
    { timestampMs: 5000, text: 'Repeated' },
  ])
})

test('renders timestamps without translating or dropping them', () => {
  const lines = [
    { timestampMs: 0, text: 'Hello', translation: '你好' },
    { timestampMs: 1250, text: 'World', translation: '世界' },
  ]
  assert.equal(formatTimestamp(0), '[00:00.000]')
  assert.equal(renderLyricsText(lines, 'original', true), '[00:00.000]Hello\n[00:01.250]World\n')
  assert.equal(renderLyricsText(lines, 'translation', true), '[00:00.000]你好\n[00:01.250]世界\n')
  assert.equal(renderLyricsText(lines, 'bilingual', true), '[00:00.000]Hello\n[00:00.000]你好\n[00:01.250]World\n[00:01.250]世界\n')
  assert.equal(renderLyricsText(lines, 'merged', true), '[00:00.000]Hello / 你好\n[00:01.250]World / 世界\n')
  assert.equal(renderEmbeddedText(lines, 'original'), 'Hello\nWorld\n')
  assert.deepEqual(renderEmbeddedSync(lines, 'bilingual'), [
    { timestamp: 0, text: 'Hello' },
    { timestamp: 0, text: '你好' },
    { timestamp: 1250, text: 'World' },
    { timestamp: 1250, text: '世界' },
  ])
})

test('validates line count, timestamps, and mandatory translations', () => {
  assert.throws(() => normalizeLyricsLines([{ text: 'a', timestampMs: 10 }, { text: 'b', timestampMs: 5 }]), /non-decreasing/)
  assert.throws(() => normalizeLyricsLines([{ text: 'a' }], { requireTranslation: true }), /no translation/)
  assert.deepEqual(normalizeLyricsLines([{ text: 'a', timestamp: 10 }]), [{ text: 'a', timestampMs: 10 }])
})

test('attaches translations without changing timestamps', () => {
  const lines = attachTranslations([{ text: 'a', timestampMs: 7 }, { text: 'b' }], ['A', 'B'])
  assert.deepEqual(lines, [{ text: 'a', timestampMs: 7, translation: 'A' }, { text: 'b', translation: 'B' }])
  assert.throws(() => attachTranslations([{ text: 'a' }], []), /line count/)
})

test('normalizes embedded lyrics and detects translation entries', () => {
  const normalized = fromEmbeddedLyrics([
    { language: 'eng', descriptor: 'original', text: 'Hello\nWorld', syncText: [{ timestamp: 0, text: 'Hello' }] },
    { language: 'zho', descriptor: 'translation', syncText: [{ timestamp: 0, text: '你好' }] },
  ])
  assert.equal(normalized.lyrics.format, 'synced')
  assert.deepEqual(normalized.lyrics.lines, [{ text: 'Hello', timestampMs: 0, translation: '你好' }])
  assert.equal(normalized.translations.length, 1)
})

test('strips CR characters when normalizing and rendering synced lyrics', () => {
  const lines = normalizeLyricsLines([{ timestampMs: 100, text: 'Line 1\r\nLine 2' }])
  assert.deepEqual(renderEmbeddedSync(lines, 'original'), [
    { timestamp: 100, text: 'Line 1' },
    { timestamp: 100, text: 'Line 2' },
  ])
})
