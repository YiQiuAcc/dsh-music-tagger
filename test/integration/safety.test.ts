import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, copyFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ErrorCodes } from '../../src/constants.ts'
import { sha256File } from '../../src/hash.ts'
import { cleanup, hasFfmpeg, makeAudio, makeHarness, tempDir } from '../helpers.ts'

test('confirmation is required before any write', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root)
    const preview = await harness.call('music_preview_changes', { changes: [{ file: audio, metadata: { title: 'X' } }] })
    assert.equal(preview.ok, true)
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const result = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: false,
    })
    assert.equal(result.ok, false)
    assert.equal(result.error?.code, ErrorCodes.CONFIRMATION_REQUIRED)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('detects target drift after preview and refuses to overwrite another program\'s edit', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root)
    const preview = await harness.call('music_preview_changes', { changes: [{ file: audio, metadata: { title: 'X' } }] })
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    await appendFile(audio, Buffer.from([0]))
    const result = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(result.ok, false)
    assert.equal(result.error?.code, ErrorCodes.PLAN_STATE_MISMATCH)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('cannot execute the same plan action twice', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root)
    const preview = await harness.call('music_preview_changes', { changes: [{ file: audio, metadata: { title: 'Twice' } }] })
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const first = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(first.ok, true)
    const second = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(second.ok, false)
    assert.equal(second.error?.code, ErrorCodes.PLAN_STATE_MISMATCH)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('a backup failure leaves the audio file byte-identical', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  try {
    const audio = await makeAudio(root)
    const blocker = join(root, 'backup-blocker')
    await writeFile(blocker, 'not a directory')
    const harness = await makeHarness({
      allowedRoots: [root],
      backupDir: blocker,
      cacheDir: join(root, 'cache'),
    })
    try {
      const preview = await harness.call('music_preview_changes', { changes: [{ file: audio, metadata: { title: 'No write' } }] })
      const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
      const before = await sha256File(audio)
      const result = await harness.call('music_apply_metadata', {
        plan_id: preview.data?.plan_id,
        action_id: action.action_id,
        confirm: true,
      })
      assert.equal(result.ok, false)
      assert.equal(result.error?.code, ErrorCodes.BACKUP_FAILED)
      assert.equal(await sha256File(audio), before)
    } finally {
      harness.dispose()
    }
  } finally {
    await cleanup(root)
  }
})

test('unsupported write formats are reported before execution', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const aiff = await makeAudio(root, 'readonly.aiff')
    const preview = await harness.call('music_preview_changes', { changes: [{ file: aiff, metadata: { title: 'Nope' } }] })
    assert.equal(preview.ok, true)
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const metadata = (action.operations as Record<string, Record<string, unknown>>).metadata
    assert.equal(metadata.supported, false)
    const result = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(result.ok, false)
    assert.equal(result.error?.code, ErrorCodes.UNSUPPORTED_FORMAT)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('MP4 embedded synced lyrics are rejected because they would lose timestamps', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root, 'song.m4a')
    const preview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        lyrics: {
          lines: [{ text: 'line', timestampMs: 0 }],
          output: 'both',
          layout: 'original',
          language: 'eng',
        },
      }],
    })
    assert.equal(preview.ok, true)
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const lyrics = (action.operations as Record<string, Record<string, unknown>>).lyrics
    assert.equal(lyrics.supported, false)
    assert.match(String(lyrics.reason), /timestamps/)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('outside paths and corrupt audio fail with stable codes', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const other = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const outside = await makeAudio(other, 'outside.mp3')
    const denied = await harness.call('music_read_track_info', { file: outside })
    assert.equal(denied.ok, false)
    assert.equal(denied.error?.code, ErrorCodes.PATH_NOT_ALLOWED)

    const corrupt = join(root, 'corrupt.mp3')
    await writeFile(corrupt, 'not audio')
    const bad = await harness.call('music_read_track_info', { file: corrupt })
    assert.equal(bad.ok, false)
    assert.ok([ErrorCodes.UNSUPPORTED_FORMAT, ErrorCodes.INVALID_ARGUMENT].includes(bad.error?.code as never))
  } finally {
    harness.dispose()
    await cleanup(root)
    await cleanup(other)
  }
})

test('rollback plans verify the backup manifest and target identity', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({ allowedRoots: [root], backupDir: join(root, 'backups'), cacheDir: join(root, 'cache') })
  try {
    const audio = await makeAudio(root)
    const preview = await harness.call('music_preview_changes', { changes: [{ file: audio, metadata: { title: 'Backup me' } }] })
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    const applied = await harness.call('music_apply_metadata', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    const backupId = (applied.data?.backups as Array<Record<string, unknown>>)[0]?.backupId
    assert.ok(backupId)
    const rollbackPreview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, rollback: { backupId } }],
    })
    assert.equal(rollbackPreview.ok, true)
    const rollbackAction = (rollbackPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const result = await harness.call('music_rollback_changes', {
      plan_id: rollbackPreview.data?.plan_id,
      action_id: rollbackAction.action_id,
      confirm: true,
    })
    assert.equal(result.ok, true)
    const unchanged = await harness.call('music_read_track_info', { file: audio })
    assert.equal((unchanged.data?.metadata as Record<string, unknown>).title, null)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
