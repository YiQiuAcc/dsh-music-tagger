import type { PluginConfig } from './config.js';
import { BackupStore } from './backup.js';
import type { PlanStore } from './plans.js';
import type { PlanAction, PlanOperationKind } from './types.js';
export interface ApplyDependencies {
    config: PluginConfig;
    plans: PlanStore;
    backups: BackupStore;
}
export interface ApplyResult {
    planId: string;
    actionId: string;
    operation: PlanOperationKind;
    file: string;
    status: PlanAction['status'];
    noop: boolean;
    backupIds: string[];
    backups: Array<{
        backupId: string;
        targetPath: string;
        kind: 'file' | 'absent';
    }>;
    verification: Record<string, unknown>;
    warnings: string[];
}
export interface ApplyPlanActionResult {
    actionId: string;
    file: string;
    status: PlanAction['status'];
    applied: Array<{
        operation: PlanOperationKind;
        noop: boolean;
        backupIds: string[];
        warnings: string[];
    }>;
    skipped: Array<{
        operation?: PlanOperationKind;
        reason: string;
    }>;
    failed: Array<{
        operation?: PlanOperationKind;
        code: string;
        message: string;
        details?: Record<string, unknown>;
        backupIds?: string[];
    }>;
}
export interface ApplyPlanResult {
    planId: string;
    status: 'completed' | 'partial';
    scope: {
        actionIds: 'all' | string[];
        operations: 'all' | PlanOperationKind[];
    };
    counts: {
        appliedOperations: number;
        noopOperations: number;
        failedActions: number;
        skippedOperations: number;
        planPendingActions: number;
        planFailedActions: number;
        planUnsupportedOperations: number;
    };
    actions: ApplyPlanActionResult[];
    warnings: string[];
}
interface OperationInput {
    planId: unknown;
    actionId: unknown;
    signal?: AbortSignal;
}
/** Apply planned metadata fields to the target audio file after backup and drift checks. */
export declare function applyMetadata(deps: ApplyDependencies, input: OperationInput & {
    confirm: unknown;
    fields?: unknown;
}): Promise<ApplyResult>;
/** Write planned lyrics to the audio file, sidecar `.lrc`, or both. */
export declare function embedLyrics(deps: ApplyDependencies, input: OperationInput & {
    confirm: unknown;
}): Promise<ApplyResult>;
/** Embed the cached cover selected in the plan and verify its SHA-256 digest. */
export declare function embedCover(deps: ApplyDependencies, input: OperationInput & {
    confirm: unknown;
}): Promise<ApplyResult>;
/** Restore a verified backup after creating a pre-rollback backup of the current target. */
export declare function rollbackChanges(deps: ApplyDependencies, input: OperationInput & {
    confirm: unknown;
}): Promise<ApplyResult>;
/**
 * Apply the remaining planned operations for selected actions under one confirmation.
 * A failed action is recorded and skipped for the rest of the call; other actions continue.
 */
export declare function applyPlan(deps: ApplyDependencies, input: {
    planId: unknown;
    confirm: unknown;
    actionIds?: unknown;
    operations?: unknown;
    signal?: AbortSignal;
}): Promise<ApplyPlanResult>;
export {};
//# sourceMappingURL=apply.d.ts.map