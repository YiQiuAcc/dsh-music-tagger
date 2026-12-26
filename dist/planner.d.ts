import type { PluginConfig } from './config.js';
import { BackupStore } from './backup.js';
import type { ProviderRegistry } from './providers/index.js';
import type { PlanStore } from './plans.js';
import type { Plan } from './types.js';
export interface PreviewDependencies {
    config: PluginConfig;
    plans: PlanStore;
    backups: BackupStore;
    providers: ProviderRegistry;
}
export interface PreviewOptions {
    cwd: string;
    signal: AbortSignal;
}
/**
 * Build an expiring change plan from requested operations.
 * Reads target files and may write validated covers to the plugin cache,
 * without modifying audio or `.lrc` files.
 */
export declare function previewChanges(rawChanges: unknown, deps: PreviewDependencies, options: PreviewOptions): Promise<Plan>;
//# sourceMappingURL=planner.d.ts.map