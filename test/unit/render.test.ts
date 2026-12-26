import test from 'node:test'
import assert from 'node:assert/strict'
import { makeHarness, type Harness } from '../helpers.ts'
import type { MusicToolDefinition, ToolEnvelope } from '../../src/tools/common.ts'

function render(harness: Harness, name: string, data: Record<string, unknown>, warnings: string[] = []): string {
  const tool = harness.tools.get(name) as MusicToolDefinition
  const value: ToolEnvelope = { ok: true, status: warnings.length > 0 ? 'partial' : 'success', data, warnings }
  return tool.output.render({}, value).map(block => block.text).join('\n')
}

test('track info render shows every documented tag field and all embedded lyric lines', async () => {
  const harness = await makeHarness({})
  try {
    const lines = Array.from({ length: 60 }, (_, index) => ({
      timestampMs: index * 1000,
      text: `Lyric line ${index}`,
      ...index === 59 ? { translation: '最后一行译文' } : {},
    }))
    const data = {
      path: 'C:\\Music\\track.flac',
      format: 'FLAC',
      codec: 'flac',
      durationMs: 180000,
      bitrate: 900000,
      sampleRate: 44100,
      channels: 2,
      metadata: {
        title: 'Title', artist: 'Artist', artists: ['Alpha', 'Beta'], album: 'Album',
        albumartist: 'Album Artist', albumartists: ['AA1', 'AA2'], year: 2024,
        date: '2024-05-06', trackNo: 2, trackTotal: 10, diskNo: 1, diskTotal: 2,
        genre: ['Rock', 'Indie'], composer: 'Composer', comment: 'Comment text',
        copyright: 'Copyright text', label: 'Label text', isrc: 'ISRC123', bpm: 128,
      },
      cover: {
        present: true,
        count: 1,
        pictures: [{
          format: 'image/png', type: 'Cover (front)', description: 'cover',
          bytes: 2048, width: 500, height: 500, sha256: 'deadbeef',
        }],
      },
      lyrics: { format: 'synced', lines, text: '', language: 'eng', descriptor: 'Lyrics' },
      translations: [],
      sidecar: {
        exists: true,
        path: 'C:\\Music\\track.lrc',
        format: 'synced',
        lineCount: 60,
        preview: ['[00:00.000] Sidecar first'],
      },
      writable: true,
      warnings: ['file warning'],
    }
    const text = render(harness, 'music_read_track_info', data, ['file warning'])
    for (const expected of [
      'Writable: yes',
      'Artists: Alpha, Beta',
      'Album artist: Album Artist',
      'Album artists: AA1, AA2',
      'Date: 2024-05-06',
      'Composer: Composer',
      'Comment: Comment text',
      'Copyright: Copyright text',
      'Label: Label text',
      'ISRC: ISRC123',
      'BPM: 128',
      'sha256 deadbeef',
      'Lyric line 0',
      'Lyric line 59',
      '最后一行译文',
      'Sidecar: C:\\Music\\track.lrc (synced, 60 line(s))',
      'Sidecar first',
      'file warning',
    ]) {
      assert.ok(text.includes(expected), `rendered track info is missing: ${expected}`)
    }
    assert.ok(text.indexOf('Lyric line 0') < text.indexOf('Lyric line 59'))
  } finally {
    harness.dispose()
  }
})

test('lyrics search and translation render every line and every candidate beyond the old cutoffs', async () => {
  const harness = await makeHarness({})
  try {
    const lines = Array.from({ length: 60 }, (_, index) => ({ timestampMs: index * 1000, text: `Lyric line ${index}` }))
    const candidates = Array.from({ length: 20 }, (_, index) => ({
      source: 'mock', sourceId: `candidate-${index}`, title: `Candidate ${index}`,
      artist: 'Artist', score: 1 - index * 0.01, hasSynced: true, isMock: false,
    }))
    const lyricsText = render(harness, 'music_fetch_lyrics', {
      searchStatus: 'ok',
      query: { title: 'Song', artist: 'Artist' },
      selected: {
        source: 'mock', sourceId: 'candidate-0', title: 'Candidate 0', artist: 'Artist',
        album: null, format: 'synced', lines, isMock: false,
      },
      candidates,
    })
    assert.ok(lyricsText.includes('Lyric line 59'))
    assert.ok(lyricsText.includes('Candidate 19'))
    assert.ok(lyricsText.includes('candidate-19'))

    const lowConfidence = render(harness, 'music_fetch_lyrics', {
      searchStatus: 'low_confidence',
      query: { title: 'Song', artist: 'Artist' },
      selected: null,
      candidates: [{ source: 'lrclib', sourceId: 'single-1', title: 'Song', artist: 'Artist', score: 0.4, hasSynced: true, isMock: false }],
    })
    assert.ok(lowConfidence.includes('single-1'))
    assert.ok(lowConfidence.includes('Candidates:'))

    const translated = render(harness, 'music_translate_lyrics', {
      translatedCount: 60,
      skippedCount: 0,
      provider: 'mock',
      model: null,
      lines: lines.map(line => ({ ...line, translation: `译文 ${line.timestampMs / 1000}` })),
    })
    assert.ok(translated.includes('Lyric line 59 → 译文 59'))
    assert.ok(translated.includes('Translated 60 line(s)'))
  } finally {
    harness.dispose()
  }
})

test('large preview render keeps every action and warning without global truncation', async () => {
  const harness = await makeHarness({})
  try {
    const actions = Array.from({ length: 50 }, (_, index) => ({
      action_id: `a-${index}`,
      file: `C:\\Music\\track-${index}.mp3`,
      operations: {
        metadata: {
          supported: true,
          noop: false,
          changes: ['title', 'artist', 'album', 'genre', 'comment', 'copyright'].map(field => ({
            field,
            before: `before-${index}-${field}-${'x'.repeat(300)}`,
            after: `after-${index}-${field}-${'y'.repeat(300)}`,
          })),
        },
      },
      warnings: [`warning for action ${index}`],
    }))
    const text = render(harness, 'music_preview_changes', {
      plan_id: 'p-large-plan',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      actions,
    })
    assert.ok(text.length > 24_000, 'fixture should exceed the former truncation limit')
    assert.ok(!text.includes('truncated'))
    for (let index = 0; index < actions.length; index += 1) {
      assert.ok(text.includes(`Action a-${index}:`), `missing action ${index}`)
      assert.ok(text.includes(`warning for action ${index}`), `missing warning ${index}`)
    }
  } finally {
    harness.dispose()
  }
})

test('long metadata changes show a window around their first difference', async () => {
  const harness = await makeHarness({})
  try {
    const prefix = 'same-prefix-'.repeat(30)
    const text = render(harness, 'music_preview_changes', {
      plan_id: 'p-long-change',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      actions: [{
        action_id: 'a-long',
        file: 'C:\\Music\\long.mp3',
        operations: {
          metadata: {
            supported: true,
            noop: false,
            changes: [{ field: 'comment', before: `${prefix}-OLD-SUFFIX`, after: `${prefix}-NEW-SUFFIX` }],
          },
        },
        warnings: [],
      }],
    })
    assert.ok(text.includes('OLD-SUFFIX'))
    assert.ok(text.includes('NEW-SUFFIX'))
    assert.ok(text.includes('differs at'))
  } finally {
    harness.dispose()
  }
})

test('scan render includes per-file warnings and pagination before the file rows', async () => {
  const harness = await makeHarness({})
  try {
    const text = render(harness, 'music_scan_files', {
      directory: 'D:\\Music',
      returned: 1,
      totalMatched: 1,
      nextOffset: 1,
      hasMore: true,
      truncated: true,
      files: [{
        path: 'D:\\Music\\a.mp3', format: 'MP3', size: 1024,
        lyricsFormat: 'none', hasCover: false, warnings: ['sidecar parse problem'],
      }],
    })
    assert.ok(text.includes('sidecar parse problem'))
    assert.ok(text.includes('scan reached maxScanFiles'))
    assert.ok(text.indexOf('sidecar parse problem') < text.indexOf('D:\\Music\\a.mp3 |'))
  } finally {
    harness.dispose()
  }
})

test('backup render exposes paging state and unreadable-folder warnings', async () => {
  const harness = await makeHarness({})
  try {
    const text = render(harness, 'music_list_backups', {
      returned: 1,
      total: 5,
      totalStored: 7,
      offset: 2,
      hasMore: true,
      nextOffset: 3,
      backups: [{
        backupId: 'b-one', operation: 'metadata', kind: 'file', createdAt: '2026-01-01T00:00:00.000Z',
        targetPath: 'D:\\Music\\a.mp3', size: 2048,
      }],
    }, ['1 backup folder(s) are unreadable and were skipped; inspect the backup directory manually if needed.'])
    assert.ok(text.includes('showing 3-3 of 5 matching (7 stored, newest first)'))
    assert.ok(text.includes('next offset: 3'))
    assert.ok(text.includes('b-one'))
    assert.ok(text.includes('unreadable'))
  } finally {
    harness.dispose()
  }
})

test('bulk apply render separates call results from plan state and gives reason-specific next steps', async () => {
  const harness = await makeHarness({})
  try {
    const text = render(harness, 'music_apply_plan', {
      planId: 'p-partial',
      status: 'partial',
      scope: { actionIds: 'all', operations: 'all' },
      counts: {
        appliedOperations: 1,
        noopOperations: 0,
        failedActions: 1,
        skippedOperations: 1,
        planPendingActions: 1,
        planFailedActions: 1,
        planUnsupportedOperations: 1,
      },
      actions: [
        {
          actionId: 'a-1', file: 'D:\\Music\\a.mp3', status: 'failed',
          applied: [],
          failed: [{ operation: 'metadata', code: 'PLAN_STATE_MISMATCH', message: 'target file changed after preview' }],
          skipped: [],
        },
        {
          actionId: 'a-2', file: 'D:\\Music\\b.m4a', status: 'partial',
          applied: [{ operation: 'metadata', noop: false, backupIds: ['b-1'], warnings: [] }],
          failed: [],
          skipped: [{ operation: 'lyrics', reason: 'unsupported for this format' }],
        },
      ],
      warnings: [],
    })
    assert.ok(text.includes('Scope: all actions; operations: all operations.'))
    assert.ok(text.includes('This call: 1 operation(s) applied, 0 no-op, 1 failed action(s), 1 skipped operation(s).'))
    assert.ok(text.includes('Plan state: 1 pending action(s), 1 failed action(s), 1 unsupported operation(s).'))
    assert.ok(text.includes('failed actions need a new preview'))
    assert.ok(text.includes('unsupported operations were not written'))
  } finally {
    harness.dispose()
  }
})
