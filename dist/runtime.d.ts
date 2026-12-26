import type { PluginConfig } from './config.js';
import type { BackupStore } from './backup.js';
import type { PlanStore } from './plans.js';
import type { ProviderRegistry } from './providers/index.js';
import type { LlmLike } from './translate.js';
export interface WorkingDirectoryLike {
    ensure(agent: unknown, signal?: AbortSignal): Promise<string>;
}
export interface MusicRuntime {
    config: PluginConfig;
    plans: PlanStore;
    backups: BackupStore;
    providers: ProviderRegistry;
    getLlm(): LlmLike | undefined;
    getWorkingDirectory(): WorkingDirectoryLike | undefined;
}
/** Resolve the effective working directory for an agent tool invocation. */
export declare function cwdFor(runtime: MusicRuntime, exec: {
    signal: AbortSignal;
    agent?: unknown;
}): Promise<string>;
//# sourceMappingURL=runtime.d.ts.map