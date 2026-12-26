import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { cleanup, hasFfmpeg, makeAudio, makeHarness, tempDir } from '../helpers.ts'

for (const extension of ['wav', 'aac', 'm4a']) {
  test(`plain lyrics embed and read back in .${extension}`, { skip: !hasFfmpeg() }, async () => {
    const root = await tempDir()
    const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
    try {
      const audio = await makeAudio(root, `track.${extension}`)
      const preview = await harness.call('music_preview_changes', {
        changes: [{
          file: audio,
          lyrics: {
            lines: [{ text: 'plain line one' }, { text: 'plain line two' }],
            output: 'embed',
            layout: 'original',
            language: 'eng',
          },
        }],
      })
      assert.equal(preview.ok, true)
      const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
      const lyrics = (action.operations as Record<string, Record<string, unknown>>).lyrics
      assert.equal(lyrics.supported, true, String(lyrics.reason))
      const applied = await harness.call('music_embed_lyrics', {
        plan_id: preview.data?.plan_id,
        action_id: action.action_id,
        confirm: true,
      })
      assert.equal(applied.ok, true, JSON.stringify(applied.error))
      const read = await harness.call('music_read_track_info', { file: audio })
      assert.equal((read.data?.lyrics as Record<string, unknown>).format, 'plain')
      const lines = (read.data?.lyrics as Record<string, unknown>).lines as Array<Record<string, unknown>>
      assert.ok(lines.some(line => String(line.text).includes('plain line one')))
    } finally {
      harness.dispose()
      await cleanup(root)
    }
  })
}

test('clearing year, trackNo, and genre tags updates and verifies cleanly', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root, 'clear-tags.mp3')
    const setPreview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        metadata: { title: 'Keep', year: 2024, trackNo: 3, genre: ['Rock'] },
      }],
    })
    assert.equal(setPreview.ok, true)
    const setAction = (setPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const setApplied = await harness.call('music_apply_metadata', {
      plan_id: setPreview.data?.plan_id,
      action_id: setAction.action_id,
      confirm: true,
    })
    assert.equal(setApplied.ok, true, JSON.stringify(setApplied.error))

    const clearPreview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        metadata: { year: null, trackNo: null, genre: null },
      }],
    })
    assert.equal(clearPreview.ok, true)
    const clearAction = (clearPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const clearApplied = await harness.call('music_apply_metadata', {
      plan_id: clearPreview.data?.plan_id,
      action_id: clearAction.action_id,
      confirm: true,
    })
    assert.equal(clearApplied.ok, true, JSON.stringify(clearApplied.error))

    const after = await harness.call('music_read_track_info', { file: audio })
    const metadata = after.data?.metadata as Record<string, unknown>
    assert.equal(metadata.title, 'Keep')
    assert.equal(metadata.year, null)
    assert.equal(metadata.trackNo, null)
    assert.deepEqual(metadata.genre, [])

    const noopPreview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, metadata: { genre: null } }],
    })
    assert.equal(noopPreview.ok, true)
    const noopAction = (noopPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    assert.equal((noopAction.operations as Record<string, Record<string, unknown>>).metadata?.noop, true)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('sidecar-only lyrics preview is noop when the .lrc file already matches', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root, 'sidecar-noop.mp3')
    const firstPreview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        lyrics: { lines: [{ timestampMs: 0, text: 'Line 1' }], output: 'lrc', layout: 'original' },
      }],
    })
    assert.equal(firstPreview.ok, true)
    const firstAction = (firstPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const firstApply = await harness.call('music_embed_lyrics', {
      plan_id: firstPreview.data?.plan_id,
      action_id: firstAction.action_id,
      confirm: true,
    })
    assert.equal(firstApply.ok, true)

    const secondPreview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        lyrics: { lines: [{ timestampMs: 0, text: 'Line 1' }], output: 'lrc', layout: 'original' },
      }],
    })
    assert.equal(secondPreview.ok, true)
    const secondAction = (secondPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    assert.equal((secondAction.operations as Record<string, Record<string, unknown>>).lyrics?.noop, true)
    assert.deepEqual(secondAction.warnings, [])
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
