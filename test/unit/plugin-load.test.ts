import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { apply, inject, name } from '../../src/index.ts'
import { makeHarness } from '../helpers.ts'

test('exports a native Cordis plugin entry and registers all thirteen tools', async () => {
  const harness = await makeHarness({})
  try {
    assert.equal(name, 'music-tagger')
    assert.deepEqual(inject, ['tools'])
    assert.deepEqual([...harness.tools.keys()], [
      'music_scan_files',
      'music_read_track_info',
      'music_search_metadata',
      'music_fetch_lyrics',
      'music_translate_lyrics',
      'music_fetch_cover',
      'music_preview_changes',
      'music_apply_plan',
      'music_apply_metadata',
      'music_embed_lyrics',
      'music_embed_cover',
      'music_list_backups',
      'music_rollback_changes',
    ])
    for (const [toolName, tool] of harness.tools) {
      assert.equal(tool.name, toolName)
      assert.ok(tool.description.length > 40)
      assert.equal(tool.parameters.type, 'object')
      assert.equal(tool.output.schema.type, 'object')
      assert.equal(typeof tool.execute, 'function')
    }
  } finally {
    harness.dispose()
  }
})

test('rejects invalid config at activation', () => {
  const ctx = {
    tools: { register: () => () => {} },
    effect: (callback: () => () => void) => callback(),
  }
  assert.throws(() => apply(ctx as never, { planTtlMinutes: 0 }), /between/)
})

test('the built package exposes the named plugin entry without a default export', async () => {
  const built = await import('../../dist/index.js') as Record<string, unknown>
  assert.equal(built.name, 'music-tagger')
  assert.equal(typeof built.apply, 'function')
  assert.equal(built.default, undefined)
  const manifest = JSON.parse(await readFile(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8'))
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.exports['.'], './dist/index.js')
})

test('resolves optional services lazily and propagates caller cancellation', async () => {
  let mountedLlm: unknown
  const tools = new Map<string, { execute: (args: Record<string, unknown>, exec: { signal: AbortSignal, agent?: unknown }) => Promise<unknown> }>()
  let disposer: (() => void) | undefined
  apply({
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
      return key === 'llm' ? mountedLlm : undefined
    },
  } as never, {})
  try {
    mountedLlm = {
      async *stream() {
        yield { type: 'text-delta', text: '["你好"]' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const translate = tools.get('music_translate_lyrics')!
    const okResult = await translate.execute(
      { lines: [{ text: 'Hello' }], targetLanguage: 'Chinese' },
      { signal: new AbortController().signal, agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } } },
    ) as { ok: boolean, data?: { lines?: Array<{ translation?: string }> } }
    assert.equal(okResult.ok, true)
    assert.equal(okResult.data?.lines?.[0]?.translation, '你好')

    const controller = new AbortController()
    controller.abort(new DOMException('cancelled', 'AbortError'))
    await assert.rejects(
      () => translate.execute(
        { lines: [{ text: 'Hello' }], targetLanguage: 'Chinese' },
        { signal: controller.signal, agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } } },
      ),
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    )
  } finally {
    disposer?.()
  }
})
