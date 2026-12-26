import type { BackupHandle, BackupManifest } from './types.js';
export declare function sameTargetPath(left: string, right: string): boolean;
/** Per-operation backup store with manifest and SHA-256 verification. */
export declare class BackupStore {
    readonly root: string;
    constructor(root: string);
    private directory;
    /**
     * Back up an existing file or record an `absent` tombstone when the target did
     * not exist prior to the operation (for example a newly created `.lrc` sidecar).
     */
    create(targetPath: string, meta: {
        operation: string;
        planId: string;
        actionId: string;
    }): Promise<BackupHandle>;
    manifest(id: string): Promise<BackupManifest>;
    /** Verify backup manifest, target identity, payload existence, size, and SHA-256. */
    verify(id: string, targetPath: string): Promise<BackupManifest>;
    /** Restore a verified backup onto its original `targetPath`. */
    restore(id: string, targetPath: string): Promise<BackupManifest>;
    /** List valid backup manifests newest first and count unreadable backup folders. */
    listDetailed(): Promise<{
        manifests: BackupManifest[];
        unreadable: number;
        rootError?: string;
    }>;
    /** List valid backup manifests newest first; unreadable entries are skipped. */
    list(): Promise<BackupManifest[]>;
    /**
     * Prune expired or excess backups while keeping IDs referenced by active plans.
     * Failed deletions are skipped so pruning never fails a completed write.
     */
    prune(options: {
        retentionDays: number;
        maxBackups: number;
        keepIds?: ReadonlySet<string>;
        now?: number;
    }): Promise<number>;
}
//# sourceMappingURL=backup.d.ts.map