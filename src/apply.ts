import type { PluginConfig } from './config.js'
import {
  coverTagPatch,
  lyricsTagPatch,
  metadataTagPatch,
  verifyCover,
  verifyLyrics,
  verifyMetadata,
  writeAudioTags,
} from './audio.js'
import { BackupStore } from './backup.js'
import { ErrorCodes, type MetadataField } from './constants.js'
import { pruneCoverCache, readCachedCover } from './cover.js'
import { MusicError, toMusicError } from './errors.js'
import { readUtf8, writeFileAtomic } from './fs-utils.js'
import { fingerprint, sha256Buffer } from './hash.js'
import type { PlanStore } from './plans.js'
import type { Plan, PlanAction, PlanOperationKind } from './types.js'
import { optionalNonEmptyString } from './utils.js'

export interface ApplyDependencies {
  config: PluginConfig
  plans: PlanStore
  backups: BackupStore
}

export interface ApplyResult {
  planId: string
  actionId: string
  operation: PlanOperationKind
  file: string
  status: PlanAction['status']
  noop: boolean
  backupIds: string[]
  backups: Array<{ backupId: string, targetPath: string, kind: 'file' | 'absent' }>
  verification: Record<string, unknown>
  warnings: string[]
}

export interface ApplyPlanActionResult {
  actionId: string
  file: string
  status: PlanAction['status']
  applied: Array<{
    operation: PlanOperationKind
    noop: boolean
    backupIds: string[]
    warnings: string[]
  }>
  skipped: Array<{ operation?: PlanOperationKind, reason: string }>
  failed: Array<{
    operation?: PlanOperationKind
    code: string
    message: string
    details?: Record<string, unknown>
    backupIds?: string[]
  }>
}

export interface ApplyPlanResult {
  planId: string
  status: 'completed' | 'partial'
  scope: {
    actionIds: 'all' | string[]
    operations: 'all' | PlanOperationKind[]
  }
  counts: {
    appliedOperations: number
    noopOperations: number
    failedActions: number
    skippedOperations: number
    planPendingActions: number
    planFailedActions: number
    planUnsupportedOperations: number
  }
  actions: ApplyPlanActionResult[]
  warnings: string[]
}

const OPERATION_ORDER: readonly PlanOperationKind[] = ['metadata', 'lyrics', 'cover', 'rollback']

function requireConfirm(confirm: unknown): void {
  if (confirm !== true) {
    throw new MusicError(
      ErrorCodes.CONFIRMATION_REQUIRED,
      'confirm must be true and the Agent must have explicit user approval for this exact preview',
    )
  }
}

function dealWithFailure(
  deps: ApplyDependencies,
  plan: Plan,
  action: PlanAction,
  operation: PlanOperationKind,
  error: unknown,
  fallbackCode: string,
  backups: ApplyResult['backups'],
): never {
  const musicError = toMusicError(error, fallbackCode)
  deps.plans.recordFailure(action, musicError)
  throw new MusicError(musicError.code, musicError.message, {
    cause: musicError,
    retryable: musicError.retryable,
    details: {
      ...musicError.details,
      planId: plan.id,
      actionId: action.id,
      operation,
      backupIds: backups.map(backup => backup.backupId),
    },
  })
}

async function createBackups(
  deps: ApplyDependencies,
  plan: Plan,
  action: PlanAction,
  operation: PlanOperationKind,
): Promise<ApplyResult['backups']> {
  const backups: ApplyResult['backups'] = []
  try {
    for (const target of action.targets) {
      const handle = await deps.backups.create(target.path, {
        operation,
        planId: plan.id,
        actionId: action.id,
      })
      backups.push({ backupId: handle.backupId, targetPath: target.path, kind: handle.kind })
    }
  } catch (error) {
    throw toMusicError(error, ErrorCodes.BACKUP_FAILED)
  }
  return backups
}

async function afterSuccess(
  deps: ApplyDependencies,
  plan: Plan,
  action: PlanAction,
  operation: PlanOperationKind,
  backups: ApplyResult['backups'],
  verification: Record<string, unknown>,
  warnings: string[],
  appliedFields: readonly MetadataField[] = [],
): Promise<ApplyResult> {
  await deps.plans.recordSuccess(
    action,
    operation,
    backups.map(backup => ({
      backupId: backup.backupId,
      targetPath: backup.targetPath,
      kind: backup.kind,
      operation,
    })),
    appliedFields,
  )
  await deps.backups.prune({
    retentionDays: deps.config.backupRetentionDays,
    maxBackups: deps.config.maxBackups,
    keepIds: deps.plans.referencedBackupIds(),
  }).catch(() => {})
  await pruneCoverCache(deps.config.cacheDir, deps.config.coverCacheDays).catch(() => {})
  return {
    planId: plan.id,
    actionId: action.id,
    operation,
    file: action.filePath,
    status: action.status,
    noop: false,
    backupIds: backups.map(backup => backup.backupId),
    backups,
    verification: operation === 'metadata'
      ? { ...verification, remainingFields: deps.plans.metadataFieldsRemaining(action) }
      : verification,
    warnings,
  }
}

async function noopResult(
  deps: ApplyDependencies,
  plan: Plan,
  action: PlanAction,
  operation: PlanOperationKind,
): Promise<ApplyResult> {
  await deps.plans.recordSuccess(
    action,
    operation,
    [],
    operation === 'metadata' ? action.operations.metadata?.fields ?? [] : [],
  )
  return {
    planId: plan.id,
    actionId: action.id,
    operation,
    file: action.filePath,
    status: action.status,
    noop: true,
    backupIds: [],
    backups: [],
    verification: { ok: true, noop: true },
    warnings: ['no change was necessary; nothing was written'],
  }
}

function selectMetadataFields(
  raw: unknown,
  remaining: readonly MetadataField[],
  planned: readonly MetadataField[],
): MetadataField[] {
  if (raw === undefined) return [...remaining]
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'fields must be a non-empty array')
  }
  const selected: MetadataField[] = []
  for (const value of raw) {
    if (typeof value !== 'string' || !planned.includes(value as MetadataField)) {
      throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `field "${String(value)}" is not part of this plan`)
    }
    if (!remaining.includes(value as MetadataField)) {
      throw new MusicError(
        ErrorCodes.INVALID_ARGUMENT,
        `metadata field "${value}" was already applied; remaining fields: ${remaining.join(', ') || '(none)'}`,
      )
    }
    if (!selected.includes(value as MetadataField)) selected.push(value as MetadataField)
  }
  return selected
}

interface OperationInput {
  planId: unknown
  actionId: unknown
  signal?: AbortSignal
}

async function applyMetadataLocked(
  deps: ApplyDependencies,
  input: OperationInput & { fields?: unknown },
): Promise<ApplyResult> {
  input.signal?.throwIfAborted()
  const { plan, action } = deps.plans.operation(input.planId, input.actionId, 'metadata')
  const operation = action.operations.metadata
  if (operation === undefined) throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'metadata operation is missing')
  if (operation.noop) return noopResult(deps, plan, action, 'metadata')
  await deps.plans.verifyTargets(action)
  const fields = selectMetadataFields(
    input.fields,
    deps.plans.metadataFieldsRemaining(action),
    operation.fields,
  )
  const { patch, applied } = metadataTagPatch(operation.values, fields)
  input.signal?.throwIfAborted()
  const backups = await createBackups(deps, plan, action, 'metadata')
  try {
    await deps.plans.verifyTargets(action)
    await writeAudioTags(action.filePath, patch, { signal: input.signal })
    const verifiedFields = [...new Set([...(action.appliedMetadataFields ?? []), ...applied])]
    const verification = await verifyMetadata(action.filePath, operation.values, verifiedFields)
    if (!verification.ok) {
      throw new MusicError(ErrorCodes.WRITE_FAILED, 'metadata verification failed after writing', {
        details: { mismatches: verification.mismatches },
      })
    }
    return await afterSuccess(deps, plan, action, 'metadata', backups, {
      ok: true,
      updatedFields: applied,
      verifiedFields,
      mismatches: [],
    }, [], applied as MetadataField[])
  } catch (error) {
    if (input.signal?.aborted) throw input.signal.reason ?? error
    return dealWithFailure(deps, plan, action, 'metadata', error, ErrorCodes.WRITE_FAILED, backups)
  }
}

/** Apply planned metadata fields to the target audio file after backup and drift checks. */
export async function applyMetadata(
  deps: ApplyDependencies,
  input: OperationInput & { confirm: unknown, fields?: unknown },
): Promise<ApplyResult> {
  requireConfirm(input.confirm)
  input.signal?.throwIfAborted()
  return await deps.plans.runExclusive(() => applyMetadataLocked(deps, input))
}

async function embedLyricsLocked(deps: ApplyDependencies, input: OperationInput): Promise<ApplyResult> {
  input.signal?.throwIfAborted()
  const { plan, action } = deps.plans.operation(input.planId, input.actionId, 'lyrics')
  const operation = action.operations.lyrics
  if (operation === undefined) throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'lyrics operation is missing')
  if (operation.noop) return noopResult(deps, plan, action, 'lyrics')
  await deps.plans.verifyTargets(action)
  input.signal?.throwIfAborted()
  const backups = await createBackups(deps, plan, action, 'lyrics')
  const output: Record<string, unknown> = {}
  const warnings: string[] = []
  try {
    await deps.plans.verifyTargets(action)
    if (operation.output === 'embed' || operation.output === 'both') {
      await writeAudioTags(action.filePath, lyricsTagPatch({
        text: operation.embedText,
        sync: operation.embedSync,
        language: operation.language,
        descriptor: operation.descriptor,
      }), { signal: input.signal })
      const verification = await verifyLyrics(action.filePath, operation.embedText, operation.embedSync)
      output.embedded = verification
      if (!verification.ok) {
        throw new MusicError(ErrorCodes.WRITE_FAILED, 'embedded lyrics verification failed after writing', {
          details: { verification },
        })
      }
      if (operation.embedSync.length === 0 && operation.lines.some(line => typeof line.timestampMs === 'number')) {
        warnings.push('this container stored only plain embedded lyrics; use an .lrc sidecar to preserve timestamps')
      }
    }
    if (operation.output === 'lrc' || operation.output === 'both') {
      await writeFileAtomic(operation.lrcPath, operation.lrcText)
      const actual = await readUtf8(operation.lrcPath)
      const ok = actual.replace(/\n+$/, '') === operation.lrcText.replace(/\n+$/, '')
      output.sidecar = { path: operation.lrcPath, ok, bytes: Buffer.byteLength(actual, 'utf8') }
      if (!ok) throw new MusicError(ErrorCodes.WRITE_FAILED, 'sidecar lyrics verification failed after writing')
    }
    return await afterSuccess(deps, plan, action, 'lyrics', backups, { ok: true, ...output }, warnings)
  } catch (error) {
    if (input.signal?.aborted) throw input.signal.reason ?? error
    return dealWithFailure(deps, plan, action, 'lyrics', error, ErrorCodes.WRITE_FAILED, backups)
  }
}

/** Write planned lyrics to the audio file, sidecar `.lrc`, or both. */
export async function embedLyrics(
  deps: ApplyDependencies,
  input: OperationInput & { confirm: unknown },
): Promise<ApplyResult> {
  requireConfirm(input.confirm)
  input.signal?.throwIfAborted()
  return await deps.plans.runExclusive(() => embedLyricsLocked(deps, input))
}

async function embedCoverLocked(deps: ApplyDependencies, input: OperationInput): Promise<ApplyResult> {
  input.signal?.throwIfAborted()
  const { plan, action } = deps.plans.operation(input.planId, input.actionId, 'cover')
  const operation = action.operations.cover
  if (operation === undefined) throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'cover operation is missing')
  if (operation.noop) return noopResult(deps, plan, action, 'cover')
  await deps.plans.verifyTargets(action)
  const data = await readCachedCover(operation.cover.path, deps.config.maxImageBytes)
  if (sha256Buffer(data) !== operation.cover.sha256) {
    throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'cached cover bytes no longer match the preview')
  }
  input.signal?.throwIfAborted()
  const backups = await createBackups(deps, plan, action, 'cover')
  try {
    await deps.plans.verifyTargets(action)
    await writeAudioTags(action.filePath, coverTagPatch({
      mediaType: operation.cover.mediaType,
      data,
    }), { signal: input.signal })
    const verification = await verifyCover(action.filePath, operation.cover.sha256)
    if (!verification.ok) {
      throw new MusicError(ErrorCodes.WRITE_FAILED, 'cover verification failed after writing', {
        details: { verification },
      })
    }
    return await afterSuccess(deps, plan, action, 'cover', backups, {
      ok: true,
      pictures: verification.pictures,
      sha256: operation.cover.sha256,
    }, [])
  } catch (error) {
    if (input.signal?.aborted) throw input.signal.reason ?? error
    return dealWithFailure(deps, plan, action, 'cover', error, ErrorCodes.WRITE_FAILED, backups)
  }
}

/** Embed the cached cover selected in the plan and verify its SHA-256 digest. */
export async function embedCover(
  deps: ApplyDependencies,
  input: OperationInput & { confirm: unknown },
): Promise<ApplyResult> {
  requireConfirm(input.confirm)
  input.signal?.throwIfAborted()
  return await deps.plans.runExclusive(() => embedCoverLocked(deps, input))
}

async function rollbackChangesLocked(deps: ApplyDependencies, input: OperationInput): Promise<ApplyResult> {
  input.signal?.throwIfAborted()
  const { plan, action } = deps.plans.operation(input.planId, input.actionId, 'rollback')
  const operation = action.operations.rollback
  if (operation === undefined) throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'rollback operation is missing')
  if (operation.noop) return noopResult(deps, plan, action, 'rollback')
  await deps.plans.verifyTargets(action)
  input.signal?.throwIfAborted()
  const backups = await createBackups(deps, plan, action, 'rollback')
  try {
    await deps.plans.verifyTargets(action)
    const manifest = await deps.backups.restore(operation.backupId, operation.targetPath)
    const restored = await fingerprint(operation.targetPath)
    const ok = manifest.kind === 'absent' ? !restored.exists : restored.exists && restored.sha256 === manifest.sha256
    if (!ok) throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'restored file does not match the backup manifest')
    return await afterSuccess(deps, plan, action, 'rollback', backups, {
      ok: true,
      restoredFrom: operation.backupId,
      target: operation.targetPath,
      kind: manifest.kind,
      sha256: manifest.sha256,
    }, [])
  } catch (error) {
    if (input.signal?.aborted) throw input.signal.reason ?? error
    return dealWithFailure(deps, plan, action, 'rollback', error, ErrorCodes.ROLLBACK_FAILED, backups)
  }
}

/** Restore a verified backup after creating a pre-rollback backup of the current target. */
export async function rollbackChanges(
  deps: ApplyDependencies,
  input: OperationInput & { confirm: unknown },
): Promise<ApplyResult> {
  requireConfirm(input.confirm)
  input.signal?.throwIfAborted()
  return await deps.plans.runExclusive(() => rollbackChangesLocked(deps, input))
}

function parseActionIds(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'action_ids must be a non-empty array')
  }
  const ids: string[] = []
  for (const value of raw) {
    const id = optionalNonEmptyString(value, 'action_ids entry')
    if (id === undefined) throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'action_ids must contain non-empty strings')
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

function parseOperations(raw: unknown): Set<PlanOperationKind> | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'operations must be a non-empty array')
  }
  const selected = new Set<PlanOperationKind>()
  for (const value of raw) {
    if (typeof value !== 'string' || !OPERATION_ORDER.includes(value as PlanOperationKind)) {
      throw new MusicError(
        ErrorCodes.INVALID_ARGUMENT,
        `unknown operation "${String(value)}"; expected one of ${OPERATION_ORDER.join(', ')}`,
      )
    }
    selected.add(value as PlanOperationKind)
  }
  return selected
}

function operationApplied(deps: ApplyDependencies, action: PlanAction, operation: PlanOperationKind): boolean {
  if (operation === 'metadata') {
    return action.appliedOperations.includes('metadata') || deps.plans.metadataFieldsRemaining(action).length === 0
  }
  return action.appliedOperations.includes(operation)
}

async function runPlanOperation(
  deps: ApplyDependencies,
  planId: string,
  actionId: string,
  operation: PlanOperationKind,
  signal: AbortSignal | undefined,
): Promise<ApplyResult> {
  const input = { planId, actionId, signal }
  switch (operation) {
    case 'metadata': return await applyMetadataLocked(deps, input)
    case 'lyrics': return await embedLyricsLocked(deps, input)
    case 'cover': return await embedCoverLocked(deps, input)
    case 'rollback': return await rollbackChangesLocked(deps, input)
  }
}

async function applyPlanLocked(
  deps: ApplyDependencies,
  input: { planId: unknown, actionIds?: unknown, operations?: unknown, signal?: AbortSignal },
): Promise<ApplyPlanResult> {
  input.signal?.throwIfAborted()
  const plan = deps.plans.get(input.planId)
  const requestedIds = parseActionIds(input.actionIds)
  const requestedOperations = parseOperations(input.operations)
  const selectedActions = requestedIds === undefined
    ? [...plan.actions]
    : requestedIds.map(id => {
      const action = plan.actions.find(candidate => candidate.id === id)
      if (action === undefined) {
        throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, `action_id "${id}" does not belong to this plan`, {
          details: { planId: plan.id, actionId: id },
        })
      }
      return action
  })
  const operationKinds = OPERATION_ORDER.filter(operation => requestedOperations === undefined || requestedOperations.has(operation))
  const actions: ApplyPlanActionResult[] = []
  const warnings = [...plan.warnings]
  let appliedOperations = 0
  let noopOperations = 0
  let failedActions = 0
  let skippedOperations = 0

  for (const action of selectedActions) {
    input.signal?.throwIfAborted()
    const result: ApplyPlanActionResult = {
      actionId: action.id,
      file: action.filePath,
      status: action.status,
      applied: [],
      skipped: [],
      failed: [],
    }
    if (action.status === 'failed') {
      result.failed.push({
        code: action.error?.code ?? ErrorCodes.PLAN_STATE_MISMATCH,
        message: action.error?.message ?? 'this action failed earlier; create a new preview',
        ...action.backups.length === 0 ? {} : { backupIds: action.backups.map(backup => backup.backupId) },
      })
      failedActions += 1
      actions.push(result)
      continue
    }
    for (const operation of operationKinds) {
      input.signal?.throwIfAborted()
      const candidate = action.operations[operation]
      if (candidate === undefined) {
        if (requestedOperations !== undefined) {
          result.skipped.push({ operation, reason: 'operation is not part of this action' })
          skippedOperations += 1
        }
        continue
      }
      if (operationApplied(deps, action, operation)) {
        result.skipped.push({ operation, reason: 'already applied' })
        skippedOperations += 1
        continue
      }
      if (!candidate.supported) {
        result.skipped.push({ operation, reason: candidate.reason ?? 'not supported for this file' })
        skippedOperations += 1
        continue
      }
      try {
        const applied = await runPlanOperation(deps, plan.id, action.id, operation, input.signal)
        result.applied.push({
          operation,
          noop: applied.noop,
          backupIds: applied.backupIds,
          warnings: applied.warnings,
        })
        if (applied.noop) {
          noopOperations += 1
        } else {
          appliedOperations += 1
          warnings.push(...applied.warnings)
        }
      } catch (error) {
        if (input.signal?.aborted) throw input.signal.reason ?? error
        const fallbackCode = operation === 'rollback' ? ErrorCodes.ROLLBACK_FAILED : ErrorCodes.WRITE_FAILED
        const musicError = toMusicError(error, fallbackCode)
        deps.plans.recordFailure(action, musicError)
        const details = { ...musicError.details }
        const rawBackupIds = details.backupIds
        const backupIds = Array.isArray(rawBackupIds)
          ? rawBackupIds.filter((value): value is string => typeof value === 'string')
          : []
        delete details.backupIds
        result.failed.push({
          operation,
          code: musicError.code,
          message: musicError.message,
          ...Object.keys(details).length === 0 ? {} : { details },
          ...backupIds.length === 0 ? {} : { backupIds },
        })
        failedActions += 1
        break
      }
    }
    result.status = action.status
    actions.push(result)
  }

  let planPendingActions = 0
  let planFailedActions = 0
  let planUnsupportedOperations = 0
  for (const action of plan.actions) {
    if (action.status === 'pending' || action.status === 'partial') planPendingActions += 1
    if (action.status === 'failed') planFailedActions += 1
    for (const operation of OPERATION_ORDER) {
      if (action.operations[operation]?.supported === false) planUnsupportedOperations += 1
    }
  }
  const completed = planPendingActions === 0 && planFailedActions === 0 && planUnsupportedOperations === 0
  return {
    planId: plan.id,
    status: completed ? 'completed' : 'partial',
    scope: {
      actionIds: requestedIds === undefined ? 'all' : requestedIds,
      operations: requestedOperations === undefined ? 'all' : operationKinds,
    },
    counts: {
      appliedOperations,
      noopOperations,
      failedActions,
      skippedOperations,
      planPendingActions,
      planFailedActions,
      planUnsupportedOperations,
    },
    actions,
    warnings: [...new Set(warnings)],
  }
}

/**
 * Apply the remaining planned operations for selected actions under one confirmation.
 * A failed action is recorded and skipped for the rest of the call; other actions continue.
 */
export async function applyPlan(
  deps: ApplyDependencies,
  input: { planId: unknown, confirm: unknown, actionIds?: unknown, operations?: unknown, signal?: AbortSignal },
): Promise<ApplyPlanResult> {
  requireConfirm(input.confirm)
  input.signal?.throwIfAborted()
  return await deps.plans.runExclusive(() => applyPlanLocked(deps, input))
}
