import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import {
  ErrorCodes,
  MAX_IMAGE_BYTES,
  MAX_PLAN_TTL_MINUTES,
  PROVIDER_NAMES,
} from './constants.js'
import { MusicError } from './errors.js'
import { integerInRange, isPlainObject, optionalNonEmptyString } from './utils.js'

export interface PluginConfig {
  readonly allowedRoots: readonly string[]
  readonly backupDir: string
  readonly cacheDir: string
  readonly backupRetentionDays: number
  readonly maxBackups: number
  readonly planTtlMinutes: number
  readonly maxScanFiles: number
  readonly metadataProviders: readonly string[]
  readonly lyricsProviders: readonly string[]
  readonly coverProviders: readonly string[]
  readonly translationProvider: string
  readonly llmProvider: string | undefined
  readonly llmModel: string | undefined
  readonly preferSyncedLyrics: boolean
  readonly requestTimeoutMs: number
  readonly networkRetries: number
  readonly maxImageBytes: number
  readonly coverCacheDays: number
  readonly userAgent: string
}

const CONFIG_KEYS = new Set([
  'allowedRoots',
  'backupDir',
  'cacheDir',
  'backupRetentionDays',
  'maxBackups',
  'planTtlMinutes',
  'maxScanFiles',
  'metadataProviders',
  'lyricsProviders',
  'coverProviders',
  'translationProvider',
  'llmProvider',
  'llmModel',
  'preferSyncedLyrics',
  'requestTimeoutMs',
  'networkRetries',
  'maxImageBytes',
  'coverCacheDays',
  'userAgent',
])

function invalid(message: string): MusicError {
  return new MusicError(ErrorCodes.INVALID_ARGUMENT, message)
}

function expandHome(value: string): string {
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
  return value
}

function stringArray(
  value: unknown,
  name: string,
  allowed?: readonly string[],
  options: { allowEmpty?: boolean } = {},
): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || (!options.allowEmpty && value.length === 0)) {
    throw invalid(`${name} must be a ${options.allowEmpty ? '' : 'non-empty '}array`)
  }
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw invalid(`${name} must contain non-empty strings`)
    }
    if (allowed !== undefined && !allowed.includes(entry)) {
      throw invalid(`${name} contains unsupported value "${entry}"; expected one of ${allowed.join(', ')}`)
    }
    seen.add(entry)
  }
  return [...seen]
}

function absoluteDirectory(value: unknown, name: string, fallback: string): string {
  if (value === undefined) return fallback
  const trimmed = optionalNonEmptyString(value, name)
  if (trimmed === undefined) return fallback
  const expanded = expandHome(trimmed)
  if (!isAbsolute(expanded)) throw invalid(`${name} must be an absolute path`)
  return resolve(expanded)
}

/**
 * Validate and normalize plugin configuration supplied via the host profile.
 * Rejects unknown keys and invalid bounds at activation time.
 */
export function resolvePluginConfig(
  raw: unknown = {},
  defaults: { home?: string } = {},
): PluginConfig {
  if (!isPlainObject(raw)) throw invalid('config must be an object')
  for (const key of Object.keys(raw)) {
    if (!CONFIG_KEYS.has(key)) throw invalid(`unknown config key "${key}"`)
  }
  const home = defaults.home ?? homedir()
  const base = join(home, '.dsh-music-tagger')
  const allowedRoots = raw.allowedRoots === undefined
    ? []
    : stringArray(raw.allowedRoots, 'allowedRoots', undefined, { allowEmpty: true }) ?? []
  if (allowedRoots.some(path => !isAbsolute(expandHome(path)))) {
    throw invalid('allowedRoots must contain absolute paths')
  }
  const preferSyncedLyrics = raw.preferSyncedLyrics === undefined ? true : raw.preferSyncedLyrics
  if (typeof preferSyncedLyrics !== 'boolean') throw invalid('preferSyncedLyrics must be a boolean')
  const config: PluginConfig = {
    allowedRoots: allowedRoots.map(path => resolve(expandHome(path))),
    backupDir: absoluteDirectory(raw.backupDir, 'backupDir', join(base, 'backups')),
    cacheDir: absoluteDirectory(raw.cacheDir, 'cacheDir', join(base, 'cache')),
    backupRetentionDays: integerInRange(raw.backupRetentionDays, 'backupRetentionDays', 14, { min: 1, max: 3650 }),
    maxBackups: integerInRange(raw.maxBackups, 'maxBackups', 200, { min: 1, max: 100_000 }),
    planTtlMinutes: integerInRange(raw.planTtlMinutes, 'planTtlMinutes', 30, { min: 1, max: MAX_PLAN_TTL_MINUTES }),
    maxScanFiles: integerInRange(raw.maxScanFiles, 'maxScanFiles', 5000, { min: 1, max: 200_000 }),
    metadataProviders: stringArray(raw.metadataProviders, 'metadataProviders', PROVIDER_NAMES.metadata)
      ?? ['musicbrainz'],
    lyricsProviders: stringArray(raw.lyricsProviders, 'lyricsProviders', PROVIDER_NAMES.lyrics)
      ?? ['lrclib'],
    coverProviders: stringArray(raw.coverProviders, 'coverProviders', PROVIDER_NAMES.cover)
      ?? ['cover-art-archive'],
    translationProvider: optionalNonEmptyString(raw.translationProvider, 'translationProvider') ?? 'harness',
    llmProvider: optionalNonEmptyString(raw.llmProvider, 'llmProvider'),
    llmModel: optionalNonEmptyString(raw.llmModel, 'llmModel'),
    preferSyncedLyrics,
    requestTimeoutMs: integerInRange(raw.requestTimeoutMs, 'requestTimeoutMs', 15_000, { min: 1_000, max: 120_000 }),
    networkRetries: integerInRange(raw.networkRetries, 'networkRetries', 2, { min: 0, max: 5 }),
    maxImageBytes: integerInRange(raw.maxImageBytes, 'maxImageBytes', MAX_IMAGE_BYTES, { min: 1024, max: 64 * 1024 * 1024 }),
    coverCacheDays: integerInRange(raw.coverCacheDays, 'coverCacheDays', 30, { min: 1, max: 3650 }),
    userAgent: optionalNonEmptyString(raw.userAgent, 'userAgent') ?? 'dsh-music-tagger/0.2.0 (DeepSeek Harness plugin)',
  }
  if (!PROVIDER_NAMES.translation.includes(config.translationProvider as 'harness' | 'mock')) {
    throw invalid('translationProvider must be "harness" or "mock"')
  }
  return Object.freeze(config)
}
