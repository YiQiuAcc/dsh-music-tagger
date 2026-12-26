import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { cleanup, hasFfmpeg, makeAudio, makeHarness, tempDir } from '../helpers.ts'

test('scan pagination is explicit and deterministic', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    await makeAudio(root, 'a.mp3')
    await makeAudio(root, 'b.mp3')
    const first = await harness.call('music_scan_files', { directory: root, limit: 1, includeMetadata: false })
    assert.equal(first.ok, true)
    assert.equal((first.data?.files as unknown[]).length, 1)
    assert.equal(first.data?.hasMore, true)
    assert.equal(first.data?.nextOffset, 1)
    assert.equal((first.data?.files as Array<Record<string, unknown>>)[0]?.warnings, undefined)

    const second = await harness.call('music_scan_files', { directory: root, limit: 1, offset: 1, includeMetadata: false })
    assert.equal(second.ok, true)
    assert.equal((second.data?.files as unknown[]).length, 1)
    assert.equal(second.data?.hasMore, false)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
