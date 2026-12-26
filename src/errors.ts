import { ErrorCodes, type ErrorCode } from './constants.js'

export interface MusicErrorOptions {
  details?: Record<string, unknown>
  cause?: unknown
  retryable?: boolean
}

/** Actionable error with a stable business error code. */
export class MusicError extends Error {
  readonly code: ErrorCode | string
  readonly details: Record<string, unknown>
  readonly retryable: boolean

  constructor(code: ErrorCode | string, message: string, options: MusicErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'MusicError'
    this.code = code
    this.details = options.details ?? {}
    this.retryable = options.retryable === true
  }

  /** Serialized error payload for the tool envelope. */
  toJSON(): Record<string, unknown> {
    return {
      code: this.code,
      message: this.message,
      ...Object.keys(this.details).length === 0 ? {} : { details: this.details },
      ...this.retryable ? { retryable: true } : {},
    }
  }
}

/** Return whether a value is a {@link MusicError}. */
export function isMusicError(error: unknown): error is MusicError {
  return error instanceof MusicError
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const value = Reflect.get(error, 'code')
  return typeof value === 'string' ? value : undefined
}

/** Normalize an arbitrary thrown value into a {@link MusicError}. */
export function toMusicError(
  error: unknown,
  fallbackCode: ErrorCode | string = ErrorCodes.WRITE_FAILED,
  fallbackMessage = 'Operation failed.',
): MusicError {
  if (isMusicError(error)) return error
  const code = errorCode(error)
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : fallbackMessage
  if (code === 'ENOENT') return new MusicError(ErrorCodes.FILE_NOT_FOUND, message, { cause: error })
  if (code === 'EACCES' || code === 'EPERM') {
    return new MusicError(ErrorCodes.PERMISSION_DENIED, message, { cause: error })
  }
  return new MusicError(fallbackCode, message, { cause: error })
}
