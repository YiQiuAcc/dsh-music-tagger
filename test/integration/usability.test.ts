import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ErrorCodes } from '../../src/constants.ts'
import { sha256File } from '../../src/hash.ts'
import { cleanup, hasFfmpeg, makeAudio, makeCover, makeHarness, tempDir } from '../helpers.ts'

test('bulk apply resumes a plan, lists backups, and rolls back through a preview', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir('music-tagger-')
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
  })
  try {
    const audio = await makeAudio(root, 'batch.mp3')
    const image = await makeCover(root)
    const preview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        metadata: { title: 'Batch title', artist: 'Batch artist' },
        lyrics: {
          lines: [{ timestampMs: 0, text: 'Line one' }, { timestampMs: 1200, text: 'Line two' }],
          output: 'both',
          layout: 'original',
          language: 'eng',
        },
        cover: { path: image },
      }],
    })
    assert.equal(preview.ok, true, JSON.stringify(preview.error))
    const planId = preview.data?.plan_id

    const metadataOnly = await harness.call('music_apply_plan', {
      plan_id: planId,
      confirm: true,
      operations: ['metadata'],
    })
    assert.equal(metadataOnly.ok, true, JSON.stringify(metadataOnly.error))
    assert.equal(metadataOnly.data?.status, 'partial')
    const metadataCounts = metadataOnly.data?.counts as Record<string, unknown>
    assert.equal(metadataCounts.appliedOperations, 1)
    assert.equal(metadataCounts.planPendingActions, 1)

    const rest = await harness.call('music_apply_plan', { plan_id: planId, confirm: true })
    assert.equal(rest.ok, true, JSON.stringify(rest.error))
    assert.equal(rest.data?.status, 'completed')
    const restCounts = rest.data?.counts as Record<string, unknown>
    assert.equal(restCounts.appliedOperations, 2)
    assert.equal(restCounts.noopOperations, 0)
    assert.equal(restCounts.failedActions, 0)
    assert.equal(restCounts.skippedOperations, 1)
    assert.equal(restCounts.planPendingActions, 0)

    const read = await harness.call('music_read_track_info', { file: audio })
    assert.equal((read.data?.metadata as Record<string, unknown>).title, 'Batch title')
    assert.equal((read.data?.metadata as Record<string, unknown>).artist, 'Batch artist')
    assert.equal((read.data?.lyrics as Record<string, unknown>).format, 'synced')
    assert.equal((read.data?.cover as Record<string, unknown>).present, true)
    assert.match(await readFile(join(root, 'batch.lrc'), 'utf8'), /Line one/)

    const listed = await harness.call('music_list_backups', { file: audio })
    assert.equal(listed.ok, true, JSON.stringify(listed.error))
    const backups = listed.data?.backups as Array<Record<string, unknown>>
    assert.ok(backups.length >= 4)
    assert.ok(backups.every(backup => {
      const target = String(backup.targetPath).toLowerCase()
      return target === audio.toLowerCase() || target === join(root, 'batch.lrc').toLowerCase()
    }))
    const metadataBackup = backups.find(backup => backup.operation === 'metadata' && backup.kind === 'file')
    assert.ok(metadataBackup?.backupId)

    const rollbackPreview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, rollback: { backupId: metadataBackup.backupId } }],
    })
    assert.equal(rollbackPreview.ok, true, JSON.stringify(rollbackPreview.error))
    const rollback = await harness.call('music_apply_plan', {
      plan_id: rollbackPreview.data?.plan_id,
      confirm: true,
    })
    assert.equal(rollback.ok, true, JSON.stringify(rollback.error))
    assert.equal(rollback.data?.status, 'completed')
    assert.equal((rollback.data?.counts as Record<string, unknown>).appliedOperations, 1)
    const restored = await harness.call('music_read_track_info', { file: audio })
    assert.equal((restored.data?.metadata as Record<string, unknown>).title, null)
    assert.equal((restored.data?.metadata as Record<string, unknown>).artist, null)

    const limited = await harness.call('music_list_backups', { limit: 2 })
    assert.equal(limited.ok, true)
    assert.equal((limited.data?.backups as unknown[]).length, 2)
    assert.ok(Number(limited.data?.total) > 2)
    assert.equal(limited.data?.hasMore, true)
    assert.equal(limited.data?.nextOffset, 2)
    const nextPage = await harness.call('music_list_backups', { limit: 2, offset: 2 })
    assert.equal(nextPage.ok, true)
    assert.equal(nextPage.data?.offset, 2)
    const firstIds = (limited.data?.backups as Array<Record<string, unknown>>).map(backup => backup.backupId)
    const secondIds = (nextPage.data?.backups as Array<Record<string, unknown>>).map(backup => backup.backupId)
    assert.equal(secondIds.length, 2)
    assert.ok(secondIds.every(id => !firstIds.includes(id)))
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('metadata field subsets stay resumable until every planned field is applied', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir('music-tagger-')
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
  })
  try {
    const audio = await makeAudio(root, 'subset.mp3')
    const preview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, metadata: { title: 'New title', artist: 'New artist' } }],
    })
    assert.equal(preview.ok, true)
    const planId = preview.data?.plan_id
    const actionId = (preview.data?.actions as Array<Record<string, unknown>>)[0]!.action_id

    const invalid = await harness.call('music_apply_plan', {
      plan_id: planId,
      confirm: true,
      operations: ['unknown'],
    })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.error?.code, ErrorCodes.INVALID_ARGUMENT)

    const first = await harness.call('music_apply_metadata', {
      plan_id: planId,
      action_id: actionId,
      confirm: true,
      fields: ['title'],
    })
    assert.equal(first.ok, true, JSON.stringify(first.error))
    assert.equal(first.data?.status, 'partial')
    assert.deepEqual((first.data?.verification as Record<string, unknown>).remainingFields, ['artist'])
    const afterFirst = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterFirst.data?.metadata as Record<string, unknown>).title, 'New title')
    assert.equal((afterFirst.data?.metadata as Record<string, unknown>).artist, null)

    const repeat = await harness.call('music_apply_metadata', {
      plan_id: planId,
      action_id: actionId,
      confirm: true,
      fields: ['title'],
    })
    assert.equal(repeat.ok, false)
    assert.equal(repeat.error?.code, ErrorCodes.INVALID_ARGUMENT)
    assert.match(String(repeat.error?.message), /already applied/)

    const rest = await harness.call('music_apply_plan', { plan_id: planId, confirm: true })
    assert.equal(rest.ok, true, JSON.stringify(rest.error))
    assert.equal((rest.data?.counts as Record<string, unknown>).appliedOperations, 1)
    assert.equal(rest.data?.status, 'completed')
    const afterRest = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterRest.data?.metadata as Record<string, unknown>).title, 'New title')
    assert.equal((afterRest.data?.metadata as Record<string, unknown>).artist, 'New artist')

    const duplicate = await harness.call('music_apply_metadata', {
      plan_id: planId,
      action_id: actionId,
      confirm: true,
    })
    assert.equal(duplicate.ok, false)
    assert.equal(duplicate.error?.code, ErrorCodes.PLAN_STATE_MISMATCH)
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('parallel apply calls cannot execute the same plan action twice', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir('music-tagger-')
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
  })
  try {
    const audio = await makeAudio(root, 'concurrent.mp3')
    const preview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, metadata: { title: 'Only once' } }],
    })
    assert.equal(preview.ok, true)
    const actionId = (preview.data?.actions as Array<Record<string, unknown>>)[0]!.action_id
    const results = await Promise.all([
      harness.call('music_apply_metadata', { plan_id: preview.data?.plan_id, action_id: actionId, confirm: true }),
      harness.call('music_apply_metadata', { plan_id: preview.data?.plan_id, action_id: actionId, confirm: true }),
    ])
    assert.equal(results.filter(result => result.ok).length, 1)
    assert.equal(results.filter(result => !result.ok).length, 1)
    assert.equal(results.find(result => !result.ok)?.error?.code, ErrorCodes.PLAN_STATE_MISMATCH)
    const read = await harness.call('music_read_track_info', { file: audio })
    assert.equal((read.data?.metadata as Record<string, unknown>).title, 'Only once')
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('bulk apply reports a drifted action and continues with independent actions', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir('music-tagger-')
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
  })
  try {
    const firstAudio = await makeAudio(root, 'first.mp3')
    const secondAudio = await makeAudio(root, 'second.mp3')
    const preview = await harness.call('music_preview_changes', {
      changes: [
        { file: firstAudio, metadata: { title: 'First new' } },
        { file: secondAudio, metadata: { title: 'Second new' } },
      ],
    })
    assert.equal(preview.ok, true)
    await appendFile(firstAudio, Buffer.from([0]))
    const firstBefore = await sha256File(firstAudio)
    const result = await harness.call('music_apply_plan', {
      plan_id: preview.data?.plan_id,
      confirm: true,
    })
    assert.equal(result.ok, true, JSON.stringify(result.error))
    assert.equal(result.data?.status, 'partial')
    const driftedCounts = result.data?.counts as Record<string, unknown>
    assert.equal(driftedCounts.failedActions, 1)
    assert.equal(driftedCounts.appliedOperations, 1)
    assert.equal(driftedCounts.planFailedActions, 1)
    assert.equal(driftedCounts.planPendingActions, 0)
    const actions = result.data?.actions as Array<Record<string, unknown>>
    assert.ok((actions[0]?.failed as Array<Record<string, unknown>>)[0]?.code === ErrorCodes.PLAN_STATE_MISMATCH)
    assert.equal(await sha256File(firstAudio), firstBefore)
    const secondRead = await harness.call('music_read_track_info', { file: secondAudio })
    assert.equal((secondRead.data?.metadata as Record<string, unknown>).title, 'Second new')
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})

test('a no-op sibling operation does not keep the action pending after the real write', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir('music-tagger-')
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
  })
  try {
    const audio = await makeAudio(root, 'noop-sibling.mp3')
    const preview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        metadata: { title: null },
        lyrics: { lines: [{ text: 'Only lyrics change' }], output: 'lrc', layout: 'original' },
      }],
    })
    assert.equal(preview.ok, true)
    const action = (preview.data?.actions as Array<Record<string, unknown>>)[0]!
    assert.equal((action.operations as Record<string, Record<string, unknown>>).metadata?.noop, true)
    const applied = await harness.call('music_embed_lyrics', {
      plan_id: preview.data?.plan_id,
      action_id: action.action_id,
      confirm: true,
    })
    assert.equal(applied.ok, true, JSON.stringify(applied.error))
    assert.equal(applied.data?.status, 'applied')
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
