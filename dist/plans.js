import { ErrorCodes } from './constants.js';
import { MusicError } from './errors.js';
import { fingerprint, fingerprintSummary, sameFingerprint } from './hash.js';
import { uniqueId } from './utils.js';
const PLAN_ID = /^p-[a-z0-9-]+$/;
const ACTION_ID = /^a-[a-z0-9-]+$/;
function supportedOperations(action) {
    const operations = [];
    if (action.operations.metadata?.supported === true && !action.operations.metadata.noop)
        operations.push('metadata');
    if (action.operations.lyrics?.supported === true && !action.operations.lyrics.noop)
        operations.push('lyrics');
    if (action.operations.cover?.supported === true && !action.operations.cover.noop)
        operations.push('cover');
    if (action.operations.rollback?.supported === true && !action.operations.rollback.noop)
        operations.push('rollback');
    return operations;
}
/** In-memory store for expiring preview plans; does not persist across process restarts. */
export class PlanStore {
    plans = new Map();
    ttlMs;
    writeTail = Promise.resolve();
    constructor(ttlMinutes) {
        this.ttlMs = ttlMinutes * 60_000;
    }
    /**
     * Serialize mutations in this plugin instance. Tool calls can be issued in
     * parallel, so checking a plan and writing its target must be one critical section.
     */
    async runExclusive(task) {
        const previous = this.writeTail;
        let release;
        this.writeTail = new Promise(resolve => {
            release = resolve;
        });
        await previous;
        try {
            return await task();
        }
        finally {
            release();
        }
    }
    create(actions, warnings = []) {
        const now = Date.now();
        this.sweep(now);
        const plan = {
            id: uniqueId('p-'),
            createdAt: new Date(now).toISOString(),
            expiresAt: new Date(now + this.ttlMs).toISOString(),
            actions,
            warnings,
        };
        this.plans.set(plan.id, plan);
        return plan;
    }
    get(planId) {
        if (typeof planId !== 'string' || !PLAN_ID.test(planId)) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'plan_id is not a valid plan identifier');
        }
        const plan = this.plans.get(planId);
        if (plan === undefined) {
            throw new MusicError(ErrorCodes.PLAN_EXPIRED, 'plan does not exist or has already been discarded', {
                details: { planId },
            });
        }
        if (Date.parse(plan.expiresAt) <= Date.now()) {
            this.plans.delete(plan.id);
            throw new MusicError(ErrorCodes.PLAN_EXPIRED, 'plan has expired; preview the change again', {
                details: { planId, expiresAt: plan.expiresAt },
            });
        }
        return plan;
    }
    action(planId, actionId) {
        const plan = this.get(planId);
        if (typeof actionId !== 'string' || !ACTION_ID.test(actionId)) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'action_id is not a valid action identifier');
        }
        const action = plan.actions.find(candidate => candidate.id === actionId);
        if (action === undefined) {
            throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'action_id does not belong to this plan', {
                details: { planId: plan.id, actionId },
            });
        }
        if (action.status === 'failed') {
            throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'this action failed; create a new preview', {
                details: { planId: plan.id, actionId, status: action.status, error: action.error },
            });
        }
        return { plan, action };
    }
    /** Validate that an operation exists, is supported, and has not already been applied. */
    operation(planId, actionId, operation) {
        const { plan, action } = this.action(planId, actionId);
        const candidate = action.operations[operation];
        if (candidate === undefined) {
            throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, `action has no "${operation}" operation`, {
                details: { planId: plan.id, actionId, available: Object.keys(action.operations) },
            });
        }
        const alreadyApplied = operation === 'metadata'
            ? action.appliedOperations.includes('metadata') || this.metadataFieldsRemaining(action).length === 0
            : action.appliedOperations.includes(operation);
        if (alreadyApplied) {
            throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, `operation "${operation}" was already applied`, {
                details: { planId: plan.id, actionId, operation },
            });
        }
        if (!candidate.supported) {
            throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, candidate.reason ?? `"${operation}" is not supported for this file`, {
                details: { planId: plan.id, actionId, operation },
            });
        }
        return { plan, action };
    }
    /** Metadata fields in the plan that have not been written yet. */
    metadataFieldsRemaining(action) {
        const operation = action.operations.metadata;
        if (operation === undefined)
            return [];
        const applied = new Set(action.appliedMetadataFields ?? []);
        return operation.fields.filter(field => !applied.has(field));
    }
    /** Verify every action target still matches its preview fingerprint. */
    async verifyTargets(action) {
        for (const target of action.targets) {
            const current = await fingerprint(target.path);
            if (!sameFingerprint(current, target.base)) {
                throw new MusicError(ErrorCodes.PLAN_STATE_MISMATCH, 'target file changed after preview; read it again and create a new preview', {
                    details: {
                        path: target.path,
                        expected: fingerprintSummary(target.base),
                        actual: fingerprintSummary(current),
                    },
                });
            }
        }
    }
    /** Record a completed operation and refresh target fingerprints for subsequent operations in the action. */
    async recordSuccess(action, operation, backups, appliedFields = []) {
        if (operation === 'metadata') {
            action.appliedMetadataFields = [...new Set([...(action.appliedMetadataFields ?? []), ...appliedFields])];
            if (this.metadataFieldsRemaining(action).length === 0)
                action.appliedOperations.push('metadata');
        }
        else {
            action.appliedOperations.push(operation);
        }
        action.backups.push(...backups);
        for (const target of action.targets) {
            target.base = await fingerprint(target.path);
        }
        const supported = supportedOperations(action);
        action.status = supported.every(kind => action.appliedOperations.includes(kind)) ? 'applied' : 'partial';
        if (action.status === 'applied')
            delete action.error;
    }
    recordFailure(action, error) {
        action.status = 'failed';
        action.error = { code: error.code, message: error.message };
    }
    /** Return backup IDs referenced by active plans so pruning retains them. */
    referencedBackupIds() {
        const ids = new Set();
        for (const plan of this.plans.values()) {
            for (const action of plan.actions) {
                for (const backup of action.backups)
                    ids.add(backup.backupId);
                const referenced = action.operations.rollback?.backupId;
                if (referenced !== undefined)
                    ids.add(referenced);
            }
        }
        return ids;
    }
    /** Remove expired plans without affecting active ones. */
    sweep(now = Date.now()) {
        let removed = 0;
        for (const [id, plan] of this.plans) {
            if (Date.parse(plan.expiresAt) <= now) {
                this.plans.delete(id);
                removed += 1;
            }
        }
        return removed;
    }
}
//# sourceMappingURL=plans.js.map