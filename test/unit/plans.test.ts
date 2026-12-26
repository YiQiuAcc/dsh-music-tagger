import test from 'node:test'
import assert from 'node:assert/strict'
import { ErrorCodes } from '../../src/constants.ts'
import { PlanStore } from '../../src/plans.ts'
import type { PlanAction } from '../../src/types.ts'

function action(id = 'a-test'): PlanAction {
  return {
    id,
    filePath: 'C:\\music\\a.mp3',
    displayPath: 'C:\\music\\a.mp3',
    status: 'pending',
    operations: {
      metadata: {
        supported: true,
        fields: ['title'],
        values: { title: 'X' },
        patches: { title: 'X' },
        changes: [{ field: 'title', before: null, after: 'X' }],
        noop: false,
      },
    },
    appliedOperations: [],
    targets: [],
    warnings: [],
    backups: [],
  }
}

test('expired plans cannot be read or executed', () => {
  const store = new PlanStore(0)
  const plan = store.create([action()])
  assert.throws(
    () => store.get(plan.id),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.PLAN_EXPIRED,
  )
})

test('sweep removes only expired plans', async () => {
  const store = new PlanStore(30)
  const plan = store.create([action()])
  assert.equal(store.sweep(), 0)
  assert.equal(store.get(plan.id).id, plan.id)
})

test('creating a new plan sweeps previously expired plans', () => {
  const store = new PlanStore(0)
  const expired = store.create([action('a-old')])
  const fresh = new PlanStore(30)
  fresh.create([action('a-new')])
  store.create([action('a-second')])
  assert.throws(
    () => store.get(expired.id),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === ErrorCodes.PLAN_EXPIRED,
  )
})
