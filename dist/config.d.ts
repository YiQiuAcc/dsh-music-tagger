export interface PluginConfig {
    readonly allowedRoots: readonly string[];
    readonly backupDir: string;
    readonly cacheDir: string;
    readonly backupRetentionDays: number;
    readonly maxBackups: number;
    readonly planTtlMinutes: number;
    readonly maxScanFiles: number;
    readonly metadataProviders: readonly string[];
    readonly lyricsProviders: readonly string[];
    readonly coverProviders: readonly string[];
    readonly translationProvider: string;
    readonly llmProvider: string | undefined;
    readonly llmModel: string | undefined;
    readonly preferSyncedLyrics: boolean;
    readonly requestTimeoutMs: number;
    readonly networkRetries: number;
    readonly maxImageBytes: number;
    readonly coverCacheDays: number;
    readonly userAgent: string;
}
/**
 * Validate and normalize plugin configuration supplied via the host profile.
 * Rejects unknown keys and invalid bounds at activation time.
 */
export declare function resolvePluginConfig(raw?: unknown, defaults?: {
    home?: string;
}): PluginConfig;
//# sourceMappingURL=config.d.ts.map