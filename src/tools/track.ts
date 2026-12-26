import { readTrackInfo } from '../audio.js'
import { AUDIO_READ_EXTENSIONS, ErrorCodes } from '../constants.js'
import { MusicError } from '../errors.js'
import { resolveReadFile } from '../paths.js'
import { cwdFor, type MusicRuntime } from '../runtime.js'
import { formatBytes, optionalNonEmptyString } from '../utils.js'
import {
  defineMusicTool,
  objectSchema,
  ok,
  renderEnvelope,
  stringSchema,
  type MusicToolDefinition,
  type ToolEnvelope,
  type ToolExec,
} from './common.js'

function display(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.map(entry => String(entry)).join(', ')
  return String(value)
}

function renderRead(_args: Record<string, unknown>, value: ToolEnvelope): Array<{ type: 'text', text: string }> {
  if (!value.ok) return renderEnvelope(value)
  const data = value.data ?? {}
  const metadata = data.metadata as Record<string, unknown> | undefined
  const cover = data.cover as Record<string, unknown> | undefined
  const lyrics = data.lyrics as Record<string, unknown> | undefined
  const sidecar = data.sidecar as Record<string, unknown> | undefined
  const lines = Array.isArray(lyrics?.lines) ? lyrics.lines as Array<Record<string, unknown>> : []
  const pictures = Array.isArray(cover?.pictures) ? cover.pictures as Array<Record<string, unknown>> : []
  const summary = [
    `File: ${String(data.path ?? '')}`,
    `Format: ${String(data.format ?? '?')}${data.codec == null ? '' : ` / ${String(data.codec)}`}${data.durationMs == null ? '' : `, ${Math.round(Number(data.durationMs) / 1000)}s`}`,
    `Writable: ${data.writable === true ? 'yes' : 'no'}`,
    `Title: ${display(metadata?.title)}`,
    `Artist: ${display(metadata?.artist)}`,
    `Artists: ${display(metadata?.artists)}`,
    `Album: ${display(metadata?.album)}`,
    `Album artist: ${display(metadata?.albumartist)}`,
    `Album artists: ${display(metadata?.albumartists)}`,
    `Year: ${display(metadata?.year)}`,
    `Date: ${display(metadata?.date)}`,
    `Track: ${metadata?.trackNo ?? '—'}/${metadata?.trackTotal ?? '—'}  Disc: ${metadata?.diskNo ?? '—'}/${metadata?.diskTotal ?? '—'}`,
    `Genre: ${display(metadata?.genre)}`,
    `Composer: ${display(metadata?.composer)}`,
    `Comment: ${display(metadata?.comment)}`,
    `Copyright: ${display(metadata?.copyright)}`,
    `Label: ${display(metadata?.label)}`,
    `ISRC: ${display(metadata?.isrc)}`,
    `BPM: ${display(metadata?.bpm)}`,
    `Cover: ${cover?.present === true ? `${String(cover.count)} image(s)` : 'none'}`,
    ...pictures.map((picture, index) => {
      const dimensions = picture.width == null || picture.height == null ? 'unknown size' : `${String(picture.width)}x${String(picture.height)}`
      return `  picture ${index + 1}: ${display(picture.format)}, ${display(picture.type)}, ${dimensions}, ${formatBytes(Number(picture.bytes ?? 0))}, sha256 ${display(picture.sha256)}`
    }),
    ...cover?.present === true && Number(cover.count) > pictures.length
      ? [`  … ${Number(cover.count) - pictures.length} more picture(s) not summarized; total ${String(cover.count)}`]
      : [],
    `Embedded lyrics: ${String(lyrics?.format ?? 'none')}${lyrics?.language == null ? '' : `, language ${String(lyrics.language)}`}${lyrics?.descriptor == null ? '' : `, descriptor ${String(lyrics.descriptor)}`}${lines.length > 0 ? `, ${lines.length} lines` : ''}`,
  ]
  if (lines.length > 0) {
    summary.push('Lyrics:')
    for (const line of lines) {
      summary.push(`  ${typeof line.timestampMs === 'number' ? `[${line.timestampMs}ms] ` : ''}${String(line.text)}${typeof line.translation === 'string' && line.translation.length > 0 ? ` → ${line.translation}` : ''}`)
    }
  }
  if (sidecar?.exists === true) {
    const preview = Array.isArray(sidecar.preview) ? sidecar.preview as unknown[] : []
    summary.push(`Sidecar: ${String(sidecar.path)} (${String(sidecar.format ?? 'none')}, ${String(sidecar.lineCount ?? 0)} line(s))`)
    for (const line of preview) summary.push(`  ${String(line)}`)
    if (Number(sidecar.lineCount ?? 0) > preview.length) {
      summary.push(`  … ${Number(sidecar.lineCount ?? 0) - preview.length} more sidecar line(s) are not shown`)
    }
  } else {
    summary.push('Sidecar: none')
  }
  for (const warning of value.warnings) summary.push(`! ${warning}`)
  return [{ type: 'text', text: summary.join('\n') }]
}

export function readTrackTool(runtime: MusicRuntime): MusicToolDefinition {
  return defineMusicTool({
    name: 'music_read_track_info',
    description: 'Read one audio file\'s current tags, cover metadata, all embedded lyric lines, and sidecar `.lrc` state. Read-only; use it before matching, translating, or previewing edits.',
    parameters: objectSchema({
      file: stringSchema('Audio file path, absolute or relative to the Session working directory.'),
    }, ['file']),
    render: renderRead,
    async execute(args, exec: ToolExec) {
      const fileInput = optionalNonEmptyString(args.file, 'file')
      if (fileInput === undefined) throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'file is required')
      const cwd = await cwdFor(runtime, exec)
      const file = await resolveReadFile(fileInput, cwd, runtime.config, AUDIO_READ_EXTENSIONS)
      const info = await readTrackInfo(file.path)
      return ok({ ...info }, info.warnings)
    },
  })
}
