import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePluginConfig } from '../../src/config.ts'
import { CoverArtArchiveProvider } from '../../src/providers/coverart.ts'
import { LrclibProvider } from '../../src/providers/lrclib.ts'
import { MusicBrainzProvider } from '../../src/providers/musicbrainz.ts'

const enabled = process.env.DSH_MUSIC_TAGGER_ONLINE === '1'
const config = resolvePluginConfig({})
const context = { signal: new AbortController().signal, config }

test('MusicBrainz returns real candidates', { skip: !enabled }, async () => {
  const candidates = await new MusicBrainzProvider().search(
    { title: 'Yesterday', artist: 'The Beatles', limit: 3 },
    context,
  )
  assert.ok(candidates.length > 0)
  assert.equal(candidates[0]?.isMock, false)
  assert.ok(candidates[0]?.sourceId.length > 10)
})

test('LRCLIB returns synced lyrics for a well-known query', { skip: !enabled }, async () => {
  const candidates = await new LrclibProvider().search(
    { title: 'Yesterday', artist: 'The Beatles', durationMs: 125_000, limit: 5 },
    context,
  )
  assert.ok(candidates.length > 0)
  assert.ok(candidates.some(candidate => candidate.hasSynced && candidate.syncedText !== null))
})

test('Cover Art Archive returns a decodable front cover', { skip: !enabled }, async () => {
  const result = await new CoverArtArchiveProvider().fetch({
    provider: 'cover-art-archive',
    releaseId: '95e9dc60-a6d9-315f-be99-bd5b69a6582f',
  }, context)
  assert.ok(result.data.byteLength > 1000)
  assert.match(result.mediaType, /^image\//)
  assert.equal(result.isMock, false)
})
