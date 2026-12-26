import { lstat, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { PluginConfig } from './config.js'
import { ErrorCodes } from './constants.js'
import { MusicError } from './errors.js'

export interface SafeFile {
  readonly path: string
  readonly displayPath: string
  readonly extension: string
  readonly size: number
}

const WINDOWS = process.platform === 'win32'

function pathError(code: string, message: string, details: Record<string, unknown> = {}): MusicError {
  return new MusicError(code, message, { details })
}

function comparable(path: string): string {
  return WINDOWS ? path.toLowerCase() : path
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

function validateInputPath(input: unknown): string {
  if (typeof input !== 'string' || input.trim().length === 0) {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, 'file path must be a non-empty string')
  }
  if (input.includes('\0')) throw pathError(ErrorCodes.INVALID_ARGUMENT, 'file path contains a NUL byte')
  if (input.length > 32_000) throw pathError(ErrorCodes.INVALID_ARGUMENT, 'file path is too long')
  return input.trim()
}

function validateBasename(path: string): void {
  const name = basename(path)
  if (name.length === 0 || name === '.' || name === '..') {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, `invalid file name: ${name}`)
  }
  if (/[<>:"|?*\u0000-\u001F]/.test(name)) {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, `file name contains characters Windows cannot store: ${name}`)
  }
  if (WINDOWS && /[. ]$/.test(name)) {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, `file name ends with a dot or space: ${name}`)
  }
}

async function effectiveRoots(cwd: string, config: PluginConfig): Promise<string[]> {
  const configured = config.allowedRoots.length > 0 ? config.allowedRoots : [cwd]
  const roots: string[] = []
  for (const root of configured) {
    try {
      roots.push(await realpath(root))
    } catch (error) {
      throw pathError(ErrorCodes.PATH_NOT_ALLOWED, `allowed root does not exist or is inaccessible: ${root}`, { root, cause: String(error) })
    }
  }
  if (roots.length === 0) throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'no allowed music root is configured')
  return roots
}

function containingRoot(roots: readonly string[], target: string): string | undefined {
  return roots.find(root => isInside(comparable(root), comparable(target)))
}

async function assertNoSymlinkPath(absolutePath: string, roots: readonly string[]): Promise<void> {
  const root = containingRoot(roots, absolutePath)
  if (root === undefined) {
    throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'path is outside the configured music roots', {
      path: absolutePath,
      allowedRoots: roots,
    })
  }
  let current = root
  const rel = relative(root, absolutePath)
  for (const segment of rel.length === 0 ? [] : rel.split(sep)) {
    if (segment.length === 0) continue
    current = join(current, segment)
    try {
      const entry = await lstat(current)
      if (entry.isSymbolicLink()) {
        throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'writes through symbolic links or junctions are not allowed', {
          path: current,
        })
      }
    } catch (error) {
      if (error instanceof MusicError) throw error
      if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') return
      throw error
    }
  }
}

function normalizeExt(path: string): string {
  return extname(path).toLowerCase()
}

async function assertInsideAndRegular(
  absolutePath: string,
  roots: readonly string[],
  expected: 'file' | 'directory',
): Promise<string> {
  let real: string
  try {
    real = await realpath(absolutePath)
  } catch (error) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') {
      throw pathError(ErrorCodes.FILE_NOT_FOUND, `file not found: ${absolutePath}`, { path: absolutePath })
    }
    throw pathError(ErrorCodes.PERMISSION_DENIED, `cannot resolve path: ${absolutePath}`, { path: absolutePath })
  }
  if (containingRoot(roots, real) === undefined) {
    throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'path resolves outside the configured music roots', {
      path: absolutePath,
      resolvedPath: real,
      allowedRoots: roots,
    })
  }
  const info = await stat(real)
  if (expected === 'file' && !info.isFile()) {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, `not a regular file: ${absolutePath}`, { path: absolutePath })
  }
  if (expected === 'directory' && !info.isDirectory()) {
    throw pathError(ErrorCodes.INVALID_ARGUMENT, `not a directory: ${absolutePath}`, { path: absolutePath })
  }
  return real
}

/** Resolve a directory that must already exist inside a configured root. */
export async function resolveSafeDirectory(
  input: unknown,
  cwd: string,
  config: PluginConfig,
): Promise<string> {
  const raw = validateInputPath(input)
  const absolute = isAbsolute(raw) ? raw : resolve(cwd, raw)
  const roots = await effectiveRoots(cwd, config)
  return assertInsideAndRegular(absolute, roots, 'directory')
}

/** Resolve an existing regular audio file for reading. */
export async function resolveReadFile(
  input: unknown,
  cwd: string,
  config: PluginConfig,
  extensions: ReadonlySet<string>,
): Promise<SafeFile> {
  const raw = validateInputPath(input)
  const absolute = isAbsolute(raw) ? raw : resolve(cwd, raw)
  const roots = await effectiveRoots(cwd, config)
  const real = await assertInsideAndRegular(absolute, roots, 'file')
  const extension = normalizeExt(real)
  if (!extensions.has(extension)) {
    throw pathError(ErrorCodes.UNSUPPORTED_FORMAT, `unsupported audio extension "${extension || '(none)'}"`, {
      path: real,
      supportedExtensions: [...extensions],
    })
  }
  const info = await stat(real)
  return { path: real, displayPath: real, extension, size: info.size }
}

/** Resolve an existing regular image file for a local cover. */
export async function resolveImageFile(
  input: unknown,
  cwd: string,
  config: PluginConfig,
): Promise<SafeFile> {
  const raw = validateInputPath(input)
  const absolute = isAbsolute(raw) ? raw : resolve(cwd, raw)
  const roots = await effectiveRoots(cwd, config)
  const real = await assertInsideAndRegular(absolute, roots, 'file')
  const extension = normalizeExt(real)
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extension)) {
    throw pathError(ErrorCodes.UNSUPPORTED_FORMAT, 'cover image must be PNG, JPEG, or WebP', {
      path: real,
      extension,
    })
  }
  const info = await stat(real)
  return { path: real, displayPath: real, extension, size: info.size }
}

/** Resolve an existing regular file that will be modified in place. */
export async function resolveWriteFile(
  input: unknown,
  cwd: string,
  config: PluginConfig,
  extensions: ReadonlySet<string>,
): Promise<SafeFile> {
  const raw = validateInputPath(input)
  const absolute = isAbsolute(raw) ? raw : resolve(cwd, raw)
  const roots = await effectiveRoots(cwd, config)
  const entry = await lstat(absolute).catch((error: unknown) => {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') {
      throw pathError(ErrorCodes.FILE_NOT_FOUND, `file not found: ${absolute}`, { path: absolute })
    }
    throw pathError(ErrorCodes.PERMISSION_DENIED, `cannot access path: ${absolute}`, { path: absolute })
  })
  if (entry.isSymbolicLink()) {
    throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'symbolic links cannot be modified in place; pass the real file path', {
      path: absolute,
    })
  }
  await assertNoSymlinkPath(absolute, roots)
  const real = await assertInsideAndRegular(absolute, roots, 'file')
  const extension = normalizeExt(real)
  if (!extensions.has(extension)) {
    throw pathError(ErrorCodes.UNSUPPORTED_FORMAT, `format "${extension || '(none)'}" is not writable by this plugin`, {
      path: real,
      supportedExtensions: [...extensions],
    })
  }
  const info = await stat(real)
  return { path: real, displayPath: real, extension, size: info.size }
}

/** Resolve a sidecar target that may not exist yet. */
export async function resolveCreatableFile(
  input: unknown,
  cwd: string,
  config: PluginConfig,
  expectedExtension: string,
): Promise<{ path: string, displayPath: string, exists: boolean }> {
  const raw = validateInputPath(input)
  const absolute = isAbsolute(raw) ? raw : resolve(cwd, raw)
  if (normalizeExt(absolute) !== expectedExtension) {
    throw pathError(ErrorCodes.UNSUPPORTED_FORMAT, `expected a ${expectedExtension} file`, { path: absolute })
  }
  validateBasename(absolute)
  const roots = await effectiveRoots(cwd, config)
  const existing = await lstat(absolute).catch(() => undefined)
  if (existing !== undefined) {
    if (existing.isSymbolicLink()) {
      throw pathError(ErrorCodes.PATH_NOT_ALLOWED, 'symbolic links cannot be overwritten', { path: absolute })
    }
    await assertNoSymlinkPath(absolute, roots)
    const real = await assertInsideAndRegular(absolute, roots, 'file')
    return { path: real, displayPath: real, exists: true }
  }
  const parent = await assertInsideAndRegular(dirname(absolute), roots, 'directory')
  const target = join(parent, basename(absolute))
  await assertNoSymlinkPath(target, roots)
  return { path: target, displayPath: target, exists: false }
}

/** Derive `<track>.lrc` in the same directory as `audioPath`. */
export function sidecarPath(audioPath: string): string {
  return join(dirname(audioPath), `${basename(audioPath, extname(audioPath))}.lrc`)
}
