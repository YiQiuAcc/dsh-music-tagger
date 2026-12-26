export interface FileFingerprint {
    readonly exists: boolean;
    readonly size: number;
    readonly mtimeMs: number;
    readonly sha256: string;
    readonly ino: number;
    readonly dev: number;
}
export declare function sha256File(path: string): Promise<string>;
export declare function sha256Buffer(data: Uint8Array): string;
export declare function fingerprint(path: string): Promise<FileFingerprint>;
export declare function sameFingerprint(left: FileFingerprint, right: FileFingerprint): boolean;
/** Summary payload included in `PLAN_STATE_MISMATCH` details. */
export declare function fingerprintSummary(value: FileFingerprint): Record<string, unknown>;
//# sourceMappingURL=hash.d.ts.map