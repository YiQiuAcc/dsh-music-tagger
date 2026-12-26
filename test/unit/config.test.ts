import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { resolvePluginConfig } from '../../src/config.ts'
import { ErrorCodes } from '../../src/constants.ts'

test('defaults keep the allowed roots empty and use a private backup/cache root', () => {
  const config = resolvePluginConfig({}, { home: resolve('/home/tester') })
  assert.deepEqual(config.allowedRoots, [])
  assert.equal(config.planTtlMinutes, 30)
  assert.equal(config.translationProvider, 'harness')
  assert.match(config.backupDir, /\.dsh-music-tagger[\\/]backups$/)
  assert.match(config.cacheDir, /\.dsh-music-tagger[\\/]cache$/)
})

test('accepts absolute roots, provider overrides, userAgent, and an explicit empty root list', () => {
  const music = resolve('/music')
  const audio = resolve('/audio')
  const config = resolvePluginConfig({
    allowedRoots: [music, audio],
    metadataProviders: ['mock'],
    lyricsProviders: ['mock'],
    coverProviders: ['mock'],
    translationProvider: 'mock',
    preferSyncedLyrics: false,
    userAgent: 'CustomAgent/1.0',
  }, { home: resolve('/home/tester') })
  assert.deepEqual(config.allowedRoots, [music, audio])
  assert.deepEqual(config.metadataProviders, ['mock'])
  assert.equal(config.preferSyncedLyrics, false)
  assert.equal(config.userAgent, 'CustomAgent/1.0')
  assert.equal(resolvePluginConfig({ allowedRoots: [] }).allowedRoots.length, 0)
})

test('rejects unknown keys and unsupported providers', () => {
  assert.throws(() => resolvePluginConfig({ nope: true }), (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.INVALID_ARGUMENT)
  assert.throws(() => resolvePluginConfig({ metadataProviders: ['spotify'] }), /unsupported value/)
  assert.throws(() => resolvePluginConfig({ translationProvider: 'google' }), /harness/)
})

test('rejects relative roots and malformed bounds', () => {
  assert.throws(() => resolvePluginConfig({ allowedRoots: ['Music'] }), /absolute/)
  assert.throws(() => resolvePluginConfig({ planTtlMinutes: 0 }), /between/)
  assert.throws(() => resolvePluginConfig({ preferSyncedLyrics: 'yes' }), /boolean/)
})

test('backup locations must be absolute', () => {
  assert.throws(() => resolvePluginConfig({ backupDir: 'relative/backups' }), /absolute/)
  const backup = resolve('/backup')
  const config = resolvePluginConfig({ backupDir: backup })
  assert.equal(config.backupDir, backup)
})
