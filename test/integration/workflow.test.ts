import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sha256File } from '../../src/hash.ts'
import { cleanup, hasFfmpeg, makeAudio, makeCover, makeHarness, tempDir } from '../helpers.ts'

test('end-to-end: mock match, translate, preview, apply tags/lyrics/cover, roll back', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  const harness = await makeHarness({
    allowedRoots: [root],
    backupDir: join(root, 'backups'),
    cacheDir: join(root, 'cache'),
    metadataProviders: ['mock'],
    lyricsProviders: ['mock'],
    coverProviders: ['mock'],
    translationProvider: 'mock',
  })
  try {
    const audio = await makeAudio(root, 'song.mp3')
    const image = await makeCover(root)
    const before = await sha256File(audio)

    const scan = await harness.call('music_scan_files', { directory: root })
    assert.equal(scan.ok, true)
    assert.equal((scan.data?.files as unknown[]).length, 1)

    const read = await harness.call('music_read_track_info', { file: audio })
    assert.equal(read.ok, true)
    assert.equal((read.data?.lyrics as Record<string, unknown>).format, 'none')

    const search = await harness.call('music_search_metadata', { filePath: audio, title: 'Test song', artist: 'Test artist' })
    assert.equal(search.ok, true)
    const candidates = search.data?.candidates as Array<Record<string, unknown>>
    assert.equal(candidates.length, 1)
    assert.equal(candidates[0]?.isMock, true)
    assert.ok((search.warnings ?? []).some(warning => warning.includes('MOCK')))

    const fetched = await harness.call('music_fetch_lyrics', { filePath: audio, title: 'Test song', artist: 'Test artist' })
    assert.equal(fetched.ok, true)
    const selected = fetched.data?.selected as Record<string, unknown>
    assert.equal(selected.format, 'synced')
    assert.equal((selected.lines as unknown[]).length, 3)

    const chosen = await harness.call('music_fetch_lyrics', {
      filePath: audio,
      title: 'Test song',
      artist: 'Test artist',
      source: 'mock',
      sourceId: 'mock-lyrics-1',
    })
    assert.equal(chosen.ok, true, JSON.stringify(chosen))
    assert.equal((chosen.data?.selected as Record<string, unknown>).format, 'synced')

    const translated = await harness.call('music_translate_lyrics', {
      lines: selected.lines,
      targetLanguage: 'Chinese',
      provider: 'mock',
    })
    assert.equal(translated.ok, true)
    const translatedLines = translated.data?.lines as Array<Record<string, unknown>>
    assert.equal(translatedLines.length, 3)
    assert.deepEqual(translatedLines.map(line => line.timestampMs), [0, 3500, 7000])
    assert.ok(translatedLines.every(line => typeof line.translation === 'string' && line.translation.length > 0))

    const cover = await harness.call('music_fetch_cover', { source: { provider: 'mock', releaseId: 'mock-release-1' } })
    assert.equal(cover.ok, true)
    const coverPath = String(cover.data?.path)
    assert.ok(await readFile(coverPath))

    const preview = await harness.call('music_preview_changes', {
      changes: [{
        file: audio,
        metadata: { title: 'Test song', artist: 'Test artist', album: 'Test album', year: 2024, trackNo: 1, genre: ['Rock'] },
        lyrics: {
          lines: translatedLines,
          output: 'both',
          layout: 'bilingual',
          language: 'zho',
        },
        cover: { source: { provider: 'mock', releaseId: 'mock-release-1' } },
      }],
    })
    assert.equal(preview.ok, true)
    assert.equal(await sha256File(audio), before)
    const plan = preview.data as Record<string, unknown>
    const action = (plan.actions as Array<Record<string, unknown>>)[0]!
    const actionId = String(action.action_id)
    const operations = action.operations as Record<string, Record<string, unknown>>
    assert.equal(operations.metadata?.supported, true)
    assert.equal(operations.lyrics?.supported, true)
    assert.equal(operations.cover?.supported, true)
    assert.equal((action.targets as unknown[]).length, 2)

    const metadataApply = await harness.call('music_apply_metadata', {
      plan_id: plan.plan_id,
      action_id: actionId,
      confirm: true,
    })
    assert.equal(metadataApply.ok, true, JSON.stringify(metadataApply.error))
    assert.equal(metadataApply.data?.status, 'partial')

    const afterMetadata = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterMetadata.data?.metadata as Record<string, unknown>).title, 'Test song')

    const lyricsApply = await harness.call('music_embed_lyrics', {
      plan_id: plan.plan_id,
      action_id: actionId,
      confirm: true,
    })
    assert.equal(lyricsApply.ok, true, JSON.stringify(lyricsApply.error))
    const afterLyrics = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterLyrics.data?.lyrics as Record<string, unknown>).format, 'synced')
    const lyricLines = (afterLyrics.data?.lyrics as Record<string, unknown>).lines as Array<Record<string, unknown>>
    assert.ok(lyricLines.length >= 3)
    assert.ok(lyricLines.length >= 6)
    assert.ok(lyricLines.some(line => typeof line.text === 'string' && line.text.startsWith('[Chinese]')))
    const lrc = await readFile(join(root, 'song.lrc'), 'utf8')
    assert.match(lrc, /\[00:00\.000\]/)
    assert.match(lrc, /\[00:03\.500\]/)

    const coverApply = await harness.call('music_embed_cover', {
      plan_id: plan.plan_id,
      action_id: actionId,
      confirm: true,
    })
    assert.equal(coverApply.ok, true, JSON.stringify(coverApply.error))
    const afterCover = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterCover.data?.cover as Record<string, unknown>).present, true)
    assert.equal((afterCover.data?.cover as Record<string, unknown>).pictures instanceof Array, true)

    const audioBackup = (lyricsApply.data?.backups as Array<Record<string, unknown>>)
      .find(backup => backup.kind === 'file')?.backupId
    const lrcBackup = (lyricsApply.data?.backups as Array<Record<string, unknown>>)
      .find(backup => backup.kind === 'absent')?.backupId
    assert.ok(audioBackup)
    assert.ok(lrcBackup)

    const rollbackPreview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, rollback: { backupId: audioBackup } }],
    })
    assert.equal(rollbackPreview.ok, true)
    const rollbackAction = (rollbackPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const rollback = await harness.call('music_rollback_changes', {
      plan_id: rollbackPreview.data?.plan_id,
      action_id: rollbackAction.action_id,
      confirm: true,
    })
    assert.equal(rollback.ok, true, JSON.stringify(rollback.error))
    const afterRollback = await harness.call('music_read_track_info', { file: audio })
    assert.equal((afterRollback.data?.lyrics as Record<string, unknown>).format, 'none')
    assert.equal((afterRollback.data?.metadata as Record<string, unknown>).title, 'Test song')

    const lrcRollbackPreview = await harness.call('music_preview_changes', {
      changes: [{ file: audio, rollback: { backupId: lrcBackup } }],
    })
    assert.equal(lrcRollbackPreview.ok, true)
    const lrcAction = (lrcRollbackPreview.data?.actions as Array<Record<string, unknown>>)[0]!
    const lrcRollback = await harness.call('music_rollback_changes', {
      plan_id: lrcRollbackPreview.data?.plan_id,
      action_id: lrcAction.action_id,
      confirm: true,
    })
    assert.equal(lrcRollback.ok, true, JSON.stringify(lrcRollback.error))
    await assert.rejects(() => readFile(join(root, 'song.lrc')), /ENOENT/)

    void image
  } finally {
    harness.dispose()
    await cleanup(root)
  }
})
