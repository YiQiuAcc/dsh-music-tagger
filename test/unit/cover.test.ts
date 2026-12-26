import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { cacheCover, inspectImage, pruneCoverCache } from '../../src/cover.ts'
import { ErrorCodes } from '../../src/constants.ts'
import { cleanup, hasFfmpeg, makeCover, tempDir } from '../helpers.ts'

test('validates PNG/JPEG magic and dimensions', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  try {
    const path = await makeCover(root)
    const data = await readFile(path)
    const info = inspectImage(data, 1024 * 1024)
    assert.equal(info.kind, 'png')
    assert.equal(info.width, 64)
    assert.equal(info.height, 64)
    assert.throws(() => inspectImage(new Uint8Array([1, 2, 3]), 1024), /PNG/)
  } finally {
    await cleanup(root)
  }
})

test('caches by digest and prunes old covers', { skip: !hasFfmpeg() }, async () => {
  const root = await tempDir()
  try {
    const path = await makeCover(root)
    const data = await readFile(path)
    const cached = await cacheCover(join(root, 'cache'), data, { provider: 'local', releaseId: path }, false, 1024 * 1024)
    assert.ok(await readFile(cached.path))
    await utimes(cached.path, new Date(Date.now() - 90 * 24 * 60 * 60 * 1000), new Date(Date.now() - 90 * 24 * 60 * 60 * 1000))
    assert.equal(await pruneCoverCache(join(root, 'cache'), 30), 1)
    await assert.rejects(() => readFile(cached.path), /ENOENT/)
  } finally {
    await cleanup(root)
  }
})

test('rejects oversized or non-image cover bytes', () => {
  assert.throws(
    () => inspectImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 2),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.INVALID_ARGUMENT,
  )
})
