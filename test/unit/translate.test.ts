import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePluginConfig } from '../../src/config.ts'
import { ErrorCodes } from '../../src/constants.ts'
import { translateLyrics } from '../../src/translate.ts'
import { FakeLlm } from '../helpers.ts'

const config = resolvePluginConfig({ translationProvider: 'harness' })
const signal = new AbortController().signal

test('translates missing lines and preserves timestamps, order, and empty lines', async () => {
  const llm = new FakeLlm([JSON.stringify(['你好，世界', '', '第二行'])])
  const result = await translateLyrics({
    llm,
    agent: { model: { current: () => ({ provider: 'p', model: 'm' }) }, session: { id: 'session-1' } },
    lines: [
      { text: 'Hello world', timestampMs: 0 },
      { text: '', timestampMs: 500 },
      { text: 'Second line', timestampMs: 1250 },
    ],
    targetLanguage: 'Chinese',
    config,
    signal,
  })
  assert.equal(result.translatedCount, 3)
  assert.deepEqual(result.lines.map(line => line.timestampMs), [0, 500, 1250])
  assert.deepEqual(result.lines.map(line => line.translation), ['你好，世界', '', '第二行'])
  assert.equal(llm.requests[0]?.sessionId, 'session-1')
})

test('skips lines that already have a translation unless retranslateExisting is used upstream', async () => {
  const llm = new FakeLlm([JSON.stringify(['second'])])
  const result = await translateLyrics({
    llm,
    agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } },
    lines: [
      { text: 'first', translation: 'FIRST', timestampMs: 0 },
      { text: 'second', timestampMs: 1 },
    ],
    targetLanguage: 'English',
    config,
    signal,
  })
  assert.equal(result.skippedCount, 1)
  assert.deepEqual(result.lines.map(line => line.translation), ['FIRST', 'second'])
})

test('fails closed on malformed model output', async () => {
  const llm = new FakeLlm(['not json'])
  await assert.rejects(
    () => translateLyrics({
      llm,
      agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } },
      lines: [{ text: 'a' }],
      targetLanguage: 'Chinese',
      config,
      signal,
    }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
  )
})

test('reports a model failure without pretending a translation exists', async () => {
  const llm = new FakeLlm([])
  llm.failure = { code: 'RATE_LIMIT', message: 'slow down' }
  await assert.rejects(
    () => translateLyrics({
      llm,
      agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } },
      lines: [{ text: 'a' }],
      targetLanguage: 'Chinese',
      config,
      signal,
    }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
  )
})

test('chunks long lyrics and maps translations back without changing order or timestamps', async () => {
  const lines = Array.from({ length: 85 }, (_, index) => ({
    text: `line ${index}`.padEnd(70, ' '),
    timestampMs: index * 100,
  }))
  const replies = [80, 5].map(count => JSON.stringify(
    Array.from({ length: count }, (_, index) => `translated ${index}`),
  ))
  const llm = new FakeLlm(replies)
  const result = await translateLyrics({
    llm,
    agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } },
    lines,
    targetLanguage: 'Chinese',
    config,
    signal,
  })
  assert.equal(llm.requests.length, 2)
  assert.equal(result.lines.length, 85)
  assert.equal(result.translatedCount, 85)
  assert.deepEqual(result.lines.map(line => line.timestampMs), lines.map(line => line.timestampMs))
  assert.equal(result.lines[0]?.translation, 'translated 0')
  assert.equal(result.lines[80]?.translation, 'translated 0')
  assert.equal(result.lines[84]?.translation, 'translated 4')
})
