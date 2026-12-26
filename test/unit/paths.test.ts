import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolvePluginConfig } from '../../src/config.ts'
import { ErrorCodes } from '../../src/constants.ts'
import { resolveCreatableFile, resolveReadFile, resolveSafeDirectory, resolveWriteFile } from '../../src/paths.ts'
import { cleanup, tempDir } from '../helpers.ts'

test('resolves Chinese and relative paths inside an allowed root', async () => {
  const root = await tempDir()
  try {
    const chinese = join(root, '音乐', '歌曲.mp3')
    await mkdir(join(root, '音乐'))
    await writeFile(chinese, 'not really audio')
    const config = resolvePluginConfig({ allowedRoots: [root] })
    const directory = await resolveSafeDirectory('音乐', root, config)
    assert.equal(directory, join(root, '音乐'))
    const file = await resolveReadFile('音乐/歌曲.mp3', root, config, new Set(['.mp3']))
    assert.equal(file.extension, '.mp3')
  } finally {
    await cleanup(root)
  }
})

test('rejects traversal outside the allowed root and directories used as files', async () => {
  const root = await tempDir()
  const other = await tempDir()
  try {
    const config = resolvePluginConfig({ allowedRoots: [root] })
    await writeFile(join(other, 'outside.mp3'), 'x')
    await assert.rejects(
      () => resolveReadFile(join(other, 'outside.mp3'), root, config, new Set(['.mp3'])),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.PATH_NOT_ALLOWED,
    )
    await assert.rejects(
      () => resolveReadFile(root, root, config, new Set(['.mp3'])),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.INVALID_ARGUMENT,
    )
  } finally {
    await cleanup(root)
    await cleanup(other)
  }
})

test('write targets must exist and have a writable extension', async () => {
  const root = await tempDir()
  try {
    const config = resolvePluginConfig({ allowedRoots: [root] })
    const target = join(root, 'a.mp3')
    await writeFile(target, 'x')
    const resolved = await resolveWriteFile('a.mp3', root, config, new Set(['.mp3']))
    assert.equal(resolved.path, target)
    await assert.rejects(() => resolveWriteFile('missing.mp3', root, config, new Set(['.mp3'])), /file not found/)
    await assert.rejects(() => resolveWriteFile('a.mp3', root, config, new Set(['.flac'])), /not writable/)
  } finally {
    await cleanup(root)
  }
})

test('creatable sidecar paths stay beside the audio file', async () => {
  const root = await tempDir()
  try {
    const config = resolvePluginConfig({ allowedRoots: [root] })
    const target = await resolveCreatableFile(join(root, 'track.lrc'), root, config, '.lrc')
    assert.equal(target.exists, false)
    assert.equal(target.path, join(root, 'track.lrc'))
    await assert.rejects(() => resolveCreatableFile(join(root, 'track.txt'), root, config, '.lrc'), /expected/)
  } finally {
    await cleanup(root)
  }
})
