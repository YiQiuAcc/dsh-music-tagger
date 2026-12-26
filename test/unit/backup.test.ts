import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BackupStore } from '../../src/backup.ts'
import { ErrorCodes } from '../../src/constants.ts'
import { sha256File } from '../../src/hash.ts'
import { cleanup, tempDir } from '../helpers.ts'

test('creates, verifies, and restores a file backup', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'song.mp3')
    await writeFile(target, 'original bytes')
    const store = new BackupStore(join(root, 'backups'))
    const handle = await store.create(target, { operation: 'metadata', planId: 'p-test', actionId: 'a-test' })
    assert.equal(handle.kind, 'file')
    await writeFile(target, 'changed bytes')
    await store.restore(handle.backupId, target)
    assert.equal(await readFile(target, 'utf8'), 'original bytes')
    assert.equal(await sha256File(target), handle.manifest.sha256)
  } finally {
    await cleanup(root)
  }
})

test('tombstone backups delete files created after preview', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'new.lrc')
    const store = new BackupStore(join(root, 'backups'))
    const handle = await store.create(target, { operation: 'lyrics', planId: 'p-test', actionId: 'a-test' })
    assert.equal(handle.kind, 'absent')
    await writeFile(target, 'created later')
    await store.restore(handle.backupId, target)
    await assert.rejects(() => readFile(target), /ENOENT/)
  } finally {
    await cleanup(root)
  }
})

test('refuses to restore a backup onto a different target', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'one.mp3')
    await writeFile(target, 'one')
    const store = new BackupStore(join(root, 'backups'))
    const handle = await store.create(target, { operation: 'metadata', planId: 'p', actionId: 'a' })
    await assert.rejects(
      () => store.restore(handle.backupId, join(root, 'two.mp3')),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.ROLLBACK_FAILED,
    )
  } finally {
    await cleanup(root)
  }
})

test('detects a corrupted backup payload', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'song.mp3')
    await writeFile(target, 'original')
    const store = new BackupStore(join(root, 'backups'))
    const handle = await store.create(target, { operation: 'metadata', planId: 'p', actionId: 'a' })
    const payload = join(root, 'backups', handle.backupId, handle.manifest.payloadRelativePath!)
    await writeFile(payload, 'tampered')
    await assert.rejects(
      () => store.restore(handle.backupId, target),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.ROLLBACK_FAILED,
    )
  } finally {
    await cleanup(root)
  }
})

test('reports BACKUP_FAILED when the backup root cannot be created', async () => {
  const root = await tempDir()
  try {
    const blocker = join(root, 'not-a-directory')
    await writeFile(blocker, 'x')
    const store = new BackupStore(blocker)
    await assert.rejects(
      () => store.create(join(root, 'song.mp3'), { operation: 'metadata', planId: 'p', actionId: 'a' }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.BACKUP_FAILED,
    )
  } finally {
    await cleanup(root)
  }
})

test('prunes expired and excess backups while keeping referenced ids', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'song.mp3')
    await writeFile(target, 'x')
    const store = new BackupStore(join(root, 'backups'))
    const oldBackup = await store.create(target, { operation: 'metadata', planId: 'p1', actionId: 'a1' })
    const keptBackup = await store.create(target, { operation: 'lyrics', planId: 'p2', actionId: 'a2' })
    const manifestPath = join(root, 'backups', oldBackup.backupId, 'manifest.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    manifest.createdAt = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
    await writeFile(manifestPath, JSON.stringify(manifest))
    const removed = await store.prune({
      retentionDays: 14,
      maxBackups: 1,
      keepIds: new Set([keptBackup.backupId]),
    })
    assert.equal(removed, 1)
    const rest = await store.list()
    assert.deepEqual(rest.map(item => item.id), [keptBackup.backupId])
  } finally {
    await cleanup(root)
  }
})

test('reports unreadable backup folders without hiding valid backups', async () => {
  const root = await tempDir()
  try {
    const target = join(root, 'song.mp3')
    await writeFile(target, 'x')
    const store = new BackupStore(join(root, 'backups'))
    const valid = await store.create(target, { operation: 'metadata', planId: 'p1', actionId: 'a1' })
    await mkdir(join(root, 'backups', 'b-broken'))
    await writeFile(join(root, 'backups', 'b-broken', 'manifest.json'), '{not json')
    const detailed = await store.listDetailed()
    assert.deepEqual(detailed.manifests.map(item => item.id), [valid.backupId])
    assert.equal(detailed.unreadable, 1)
  } finally {
    await cleanup(root)
  }
})

test('reports an unreadable backup root instead of treating it as empty', async () => {
  const root = await tempDir()
  try {
    const blocker = join(root, 'backup-root-is-a-file')
    await writeFile(blocker, 'not a directory')
    const detailed = await new BackupStore(blocker).listDetailed()
    assert.deepEqual(detailed.manifests, [])
    assert.ok(detailed.rootError !== undefined && detailed.rootError.length > 0)
  } finally {
    await cleanup(root)
  }
})
