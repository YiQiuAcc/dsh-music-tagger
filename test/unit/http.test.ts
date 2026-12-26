import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { requestJson } from '../../src/http.ts'
import { resolvePluginConfig } from '../../src/config.ts'
import { ErrorCodes } from '../../src/constants.ts'

const base = {
  signal: new AbortController().signal,
  timeoutMs: 2000,
  maxBytes: 1024,
  retries: 0,
  userAgent: resolvePluginConfig({}).userAgent,
}

test('invalid JSON from a source is SOURCE_UNAVAILABLE', async () => {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json')
    response.end('not json')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  try {
    await assert.rejects(
      () => requestJson(`http://127.0.0.1:${port}/`, base),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
    )
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('an oversized response is bounded', async () => {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ value: 'x'.repeat(5000) }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  try {
    await assert.rejects(
      () => requestJson(`http://127.0.0.1:${port}/`, base),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
    )
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('an oversized chunked response is SOURCE_UNAVAILABLE', async () => {
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json')
    response.write('{"value":"')
    response.write('x'.repeat(5000))
    response.end('"}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  try {
    await assert.rejects(
      () => requestJson(`http://127.0.0.1:${port}/`, base),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
    )
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test('an unreachable source is reported without retrying forever', async () => {
  await assert.rejects(
    () => requestJson('http://127.0.0.1:1/unreachable', { ...base, timeoutMs: 1000 }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.SOURCE_UNAVAILABLE,
  )
})
