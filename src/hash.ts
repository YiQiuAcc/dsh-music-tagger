import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

export interface FileFingerprint {
  readonly exists: boolean
  readonly size: number
  readonly mtimeMs: number
  readonly sha256: string
  readonly ino: number
  readonly dev: number
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(path)
    stream.on('error', reject)
    stream.on('data', (chunk: string | Buffer) => hash.update(chunk))
    stream.on('end', resolve)
  })
  return hash.digest('hex')
}

export function sha256Buffer(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export async function fingerprint(
  path: string,
): Promise<FileFingerprint> {
  try {
    const info = await stat(path)
    return {
      exists: true,
      size: info.size,
      mtimeMs: info.mtimeMs,
      sha256: await sha256File(path),
      ino: typeof info.ino === 'number' ? info.ino : 0,
      dev: typeof info.dev === 'number' ? info.dev : 0,
    }
  } catch (error) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') {
      return { exists: false, size: 0, mtimeMs: 0, sha256: '', ino: 0, dev: 0 }
    }
    throw error
  }
}

export function sameFingerprint(left: FileFingerprint, right: FileFingerprint): boolean {
  if (left.exists !== right.exists) return false
  if (!left.exists) return true
  return left.size === right.size && left.sha256 === right.sha256
}

/** Summary payload included in `PLAN_STATE_MISMATCH` details. */
export function fingerprintSummary(value: FileFingerprint): Record<string, unknown> {
  return value.exists
    ? { exists: true, size: value.size, mtimeMs: value.mtimeMs, sha256: value.sha256 }
    : { exists: false }
}
