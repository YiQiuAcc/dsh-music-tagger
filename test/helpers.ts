import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, type HostContext } from '../src/index.ts'
import type { MusicToolDefinition, ToolEnvelope } from '../src/tools/common.ts'
import type { LlmChunk, LlmLike, LlmStreamRequest } from '../src/translate.ts'

export interface Harness {
  tools: Map<string, MusicToolDefinition>
  call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolEnvelope>
  dispose(): void
}

export async function makeHarness(
  config: Record<string, unknown>,
  options: { llm?: LlmLike, cwd?: string } = {},
): Promise<Harness> {
  const tools = new Map<string, MusicToolDefinition>()
  let disposer: (() => void) | undefined
  const ctx: HostContext = {
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
    },
    effect(callback) {
      disposer = callback()
      return disposer
    },
    get(key) {
      if (key === 'llm') return options.llm
      if (key === 'workingDirectory') return {
        ensure: async () => options.cwd ?? process.cwd(),
      }
      return undefined
    },
  }
  apply(ctx, config)
  return {
    tools,
    async call(name, args, signal = new AbortController().signal) {
      const tool = tools.get(name)
      if (tool === undefined) throw new Error(`missing tool ${name}`)
      return await tool.execute(args, { signal })
    },
    dispose() {
      disposer?.()
    },
  }
}

let cachedFfmpeg: string | null | undefined

export function ffmpegPath(): string | undefined {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg ?? undefined
  const candidates = [
    process.env.FFMPEG_PATH,
  ].filter((value): value is string => typeof value === 'string' && value.length > 0)
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      cachedFfmpeg = candidate
      return candidate
    }
  }
  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' })
  if (result.status === 0) {
    const first = result.stdout.split(/\r?\n/).map(line => line.trim()).find(Boolean)
    if (first !== undefined) {
      cachedFfmpeg = first
      return first
    }
  }
  cachedFfmpeg = null
  return undefined
}

export function hasFfmpeg(): boolean {
  return ffmpegPath() !== undefined
}

export async function tempDir(prefix = 'music-tagger-test-'): Promise<string> {
  return await mkdtemp(join(tmpdir(), prefix))
}

export async function makeAudio(directory: string, name = 'tone.mp3'): Promise<string> {
  const ffmpeg = ffmpegPath()
  if (ffmpeg === undefined) throw new Error('ffmpeg is not available')
  const path = join(directory, name)
  const extension = name.split('.').pop()?.toLowerCase()
  const codec = extension === 'flac' ? 'flac'
    : extension === 'm4a' ? 'aac'
      : extension === 'ogg' ? 'libvorbis'
        : extension === 'wav' ? 'pcm_s16le'
          : extension === 'aiff' ? 'pcm_s16be'
            : extension === 'aac' ? 'aac'
              : 'libmp3lame'
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-c:a', codec, '-b:a', '64k', path,
  ]
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`)
  return path
}

export async function makeCover(directory: string, name = 'cover.png'): Promise<string> {
  const ffmpeg = ffmpegPath()
  if (ffmpeg === undefined) throw new Error('ffmpeg is not available')
  const path = join(directory, name)
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=red:s=64x64:d=1',
    '-frames:v', '1', path,
  ], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`)
  return path
}

export class FakeLlm implements LlmLike {
  requests: LlmStreamRequest[] = []
  private readonly replies: string[]
  failure: { code: string, message: string } | undefined

  constructor(replies: string[]) {
    this.replies = [...replies]
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmChunk> {
    this.requests.push(request)
    if (this.failure !== undefined) {
      yield { type: 'finish', reason: { kind: 'error', failure: this.failure } }
      return
    }
    const reply = this.replies.shift() ?? '[]'
    yield { type: 'text-delta', index: 0, text: reply }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export async function cleanup(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true })
}
