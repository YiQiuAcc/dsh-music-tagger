import { type MetadataField } from './constants.js';
import { MusicError } from './errors.js';
import type { BackupRef, Plan, PlanAction, PlanOperationKind } from './types.js';
/** In-memory store for expiring preview plans; does not persist across process restarts. */
export declare class PlanStore {
    private readonly plans;
    private readonly ttlMs;
    private writeTail;
    constructor(ttlMinutes: number);
    /**
     * Serialize mutations in this plugin instance. Tool calls can be issued in
     * parallel, so checking a plan and writing its target must be one critical section.
     */
    runExclusive<T>(task: () => Promise<T>): Promise<T>;
    create(actions: PlanAction[], warnings?: string[]): Plan;
    get(planId: unknown): Plan;
    action(planId: unknown, actionId: unknown): {
        plan: Plan;
        action: PlanAction;
    };
    /** Validate that an operation exists, is supported, and has not already been applied. */
    operation(planId: unknown, actionId: unknown, operation: PlanOperationKind): {
        plan: Plan;
        action: PlanAction;
    };
    /** Metadata fields in the plan that have not been written yet. */
    metadataFieldsRemaining(action: PlanAction): MetadataField[];
    /** Verify every action target still matches its preview fingerprint. */
    verifyTargets(action: PlanAction): Promise<void>;
    /** Record a completed operation and refresh target fingerprints for subsequent operations in the action. */
    recordSuccess(action: PlanAction, operation: PlanOperationKind, backups: BackupRef[], appliedFields?: readonly MetadataField[]): Promise<void>;
    recordFailure(action: PlanAction, error: MusicError): void;
    /** Return backup IDs referenced by active plans so pruning retains them. */
    referencedBackupIds(): Set<string>;
    /** Remove expired plans without affecting active ones. */
    sweep(now?: number): number;
}
//# sourceMappingURL=plans.d.ts.map