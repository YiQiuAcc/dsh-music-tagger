import type { PluginConfig } from './config.js'
import { ErrorCodes, MAX_LYRICS_CHARS } from './constants.js'
import { MusicError } from './errors.js'
import { attachTranslations } from './lyrics.js'
import type { LyricsLine } from './types.js'

export interface LlmChunk {
  type: string
  text?: string
  reason?: {
    kind: string
    failure?: { code?: string, message?: string }
  }
}

export interface LlmStreamRequest {
  provider: string
  model: string
  messages: Array<{ role: 'user', content: Array<{ type: 'text', text: string }> }>
  system?: string
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  sessionId?: string
}

export interface LlmLike {
  stream(request: LlmStreamRequest): AsyncIterable<LlmChunk>
}

export interface ModelSelectionLike {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface AgentLike {
  model?: { current(): Readonly<ModelSelectionLike> | undefined }
  session?: { id?: string }
}

export interface TranslateResult {
  lines: LyricsLine[]
  provider: string
  model: string | null
  translatedCount: number
  skippedCount: number
  warnings: string[]
}

function sourceError(message: string, details: Record<string, unknown> = {}, retryable = false): MusicError {
  return new MusicError(ErrorCodes.SOURCE_UNAVAILABLE, message, { details, retryable })
}

function hasTranslation(line: LyricsLine): boolean {
  return line.translation != null && line.translation.trim().length > 0
}

const MAX_TRANSLATION_LINES_PER_REQUEST = 80
const MAX_TRANSLATION_CHARS_PER_REQUEST = 6000

function chunkEntries(
  entries: ReadonlyArray<{ line: LyricsLine, index: number }>,
): Array<Array<{ line: LyricsLine, index: number }>> {
  const chunks: Array<Array<{ line: LyricsLine, index: number }>> = []
  let current: Array<{ line: LyricsLine, index: number }> = []
  let chars = 0
  for (const entry of entries) {
    const length = entry.line.text.length
    if (current.length > 0 && (current.length >= MAX_TRANSLATION_LINES_PER_REQUEST
      || chars + length > MAX_TRANSLATION_CHARS_PER_REQUEST)) {
      chunks.push(current)
      current = []
      chars = 0
    }
    current.push(entry)
    chars += length
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

function stripFence(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
}

function parseTranslations(raw: string, expected: number): string[] {
  const text = stripFence(raw)
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) throw new Error('model did not return a JSON array')
  const parsed: unknown = JSON.parse(text.slice(start, end + 1))
  if (!Array.isArray(parsed) || parsed.length !== expected) {
    throw new Error(`model returned ${Array.isArray(parsed) ? parsed.length : 'non-array'} translations for ${expected} lines`)
  }
  return parsed.map((value, index) => {
    if (typeof value !== 'string') throw new Error(`translation at index ${index} is not a string`)
    return value
  })
}

function mockTranslate(lines: readonly LyricsLine[], targetLanguage: string): TranslateResult {
  let translatedCount = 0
  let skippedCount = 0
  const translated = lines.map(line => {
    if (hasTranslation(line)) {
      skippedCount += 1
      return line.translation!
    }
    translatedCount += 1
    return line.text.length === 0 ? '' : `[${targetLanguage}] ${line.text}`
  })
  return {
    lines: attachTranslations(lines, translated),
    provider: 'mock',
    model: null,
    translatedCount,
    skippedCount,
    warnings: ['MOCK TRANSLATION — deterministic test data, not a model translation'],
  }
}

async function streamOnce(
  llm: LlmLike,
  request: LlmStreamRequest,
  signal: AbortSignal,
): Promise<string> {
  const chunks: string[] = []
  let terminal: LlmChunk['reason']
  for await (const chunk of llm.stream({ ...request, signal })) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') chunks.push(chunk.text)
    if (chunk.type === 'finish') terminal = chunk.reason
  }
  if (terminal?.kind === 'error' || terminal?.kind === 'aborted') {
    if (signal.aborted && terminal.kind === 'aborted') {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    }
    const failure = terminal.failure
    throw sourceError('the Harness model call failed', {
      code: failure?.code,
      message: failure?.message,
      aborted: terminal.kind === 'aborted',
    }, terminal.kind === 'aborted' ? false : failure?.code === 'RATE_LIMIT' || failure?.code === 'TIMEOUT')
  }
  const text = chunks.join('').trim()
  if (text.length === 0) throw sourceError('the Harness model returned no translation text')
  return text
}

/**
 * Translate lyric lines using the Agent's active model or configured fallback.
 * Timestamps, line count, and order remain fixed because only line text is sent
 * to the model and translations are mapped back by index.
 */
export async function translateLyrics(options: {
  llm: LlmLike | undefined
  agent: AgentLike | undefined
  lines: readonly LyricsLine[]
  targetLanguage: string
  config: PluginConfig
  signal: AbortSignal
}): Promise<TranslateResult> {
  const { lines, targetLanguage, config, signal } = options
  if (targetLanguage.trim().length === 0) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'targetLanguage must be a non-empty string')
  }
  if (targetLanguage.length > 80) throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'targetLanguage is too long')
  if (config.translationProvider === 'mock') return mockTranslate(lines, targetLanguage)
  const llm = options.llm
  if (llm === undefined) {
    throw sourceError('the Harness LLM service is not available in this profile')
  }
  let selection: ModelSelectionLike | undefined
  try {
    selection = options.agent?.model?.current()
  } catch {
    selection = undefined
  }
  const provider = config.llmProvider ?? selection?.provider
  const model = config.llmModel ?? selection?.model
  if (provider === undefined || model === undefined) {
    throw sourceError('no model is selected for translation; select a model in this session or configure llmProvider and llmModel')
  }
  const missing = lines
    .map((line, index) => ({ line, index }))
    .filter(entry => !hasTranslation(entry.line))
  if (missing.length === 0) {
    return {
      lines: [...lines],
      provider: 'harness',
      model,
      translatedCount: 0,
      skippedCount: lines.length,
      warnings: [],
    }
  }
  const totalChars = missing.reduce((sum, entry) => sum + entry.line.text.length, 0)
  if (totalChars > MAX_LYRICS_CHARS) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `lyrics exceed ${MAX_LYRICS_CHARS} characters`)
  }
  const system = [
    `You are a precise lyric translation engine. Translate every line into ${targetLanguage}.`,
    'Return ONLY a JSON array of strings with exactly the same length and order as the input array.',
    'Never merge, split, reorder, or omit lines. Empty input lines must remain empty strings.',
    'Do not include timestamps, numbering, explanations, or Markdown fences.',
    'Preserve meaning, tone, and singability; do not translate proper names unless a conventional translation exists.',
  ].join(' ')
  const values = lines.map(line => line.translation ?? '')
  for (const chunk of chunkEntries(missing)) {
    const sourceTexts = chunk.map(entry => entry.line.text)
    const chunkChars = sourceTexts.reduce((sum, text) => sum + text.length, 0)
    if (chunkChars === 0) {
      for (const entry of chunk) values[entry.index] = ''
      continue
    }
    const prompt = JSON.stringify(sourceTexts)
    const request: LlmStreamRequest = {
      provider,
      model,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: `Input lines:\n${prompt}` }] }],
      temperature: 0,
      maxTokens: Math.max(512, Math.min(8192, Math.ceil(chunkChars / 2) + 256)),
      ...options.agent?.session?.id === undefined ? {} : { sessionId: options.agent.session.id },
    }
    let lastError: unknown
    let translated: string[] | undefined
    for (let attempt = 0; attempt < 2; attempt += 1) {
      signal.throwIfAborted()
      try {
        const text = await streamOnce(llm, request, signal)
        translated = parseTranslations(text, sourceTexts.length)
        break
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error
        lastError = error
        if (error instanceof MusicError && error.code !== ErrorCodes.WRITE_FAILED) throw error
      }
    }
    if (translated === undefined) {
      throw sourceError('could not parse the model translation; no file was changed', {
        reason: lastError instanceof Error ? lastError.message : String(lastError),
        provider,
        model,
        chunkStartLine: chunk[0]?.index,
        chunkLineCount: chunk.length,
      })
    }
    for (const [index, entry] of chunk.entries()) {
      values[entry.index] = translated[index] ?? ''
    }
  }
  return {
    lines: attachTranslations(lines, values),
    provider: 'harness',
    model,
    translatedCount: missing.length,
    skippedCount: lines.length - missing.length,
    warnings: [],
  }
}
