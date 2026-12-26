import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { cleanup, hasFfmpeg, makeAudio, makeCover, makeHarness, tempDir } from '../helpers.ts'

test('local cover path is validated, cached, embedded, and verified', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root, 'cover-track.mp3')
    const image = await makeCover(root, 'local-cover.png')
    const preview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, cover: { path: image } }],
    })
    assert.equal(preview.ok, true)
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const cover = (action.operations as Record<string, Record<string, unknown>>).cover
    assert.equal(cover.supported, true)
    const applied = await harness.call('music_embed_cover', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(applied.ok, true, JSON.stringify(applied.error))
    const read = await harness.call('music_read_track_info', { file: audio })
    assert.equal((read.data?.cover as Record<string, unknown>).present, true)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
