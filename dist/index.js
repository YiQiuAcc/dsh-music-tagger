/**
 * dsh-music-tagger — DeepSeek Harness Host plugin for inspecting, matching,
 * translating, previewing, writing, and rolling back local audio metadata,
 * lyrics, and cover art.
 */
import { BackupStore } from './backup.js';
import { resolvePluginConfig } from './config.js';
import { PlanStore } from './plans.js';
import { ProviderRegistry } from './providers/index.js';
import { fetchCoverTool, fetchLyricsTool, searchMetadataTool, translateLyricsTool } from './tools/online.js';
import { listBackupsTool } from './tools/backups.js';
import { applyPlanTool, applyMetadataTool, embedCoverTool, embedLyricsTool, previewChangesTool, rollbackTool, } from './tools/plan.js';
import { scanFilesTool } from './tools/scan.js';
import { readTrackTool } from './tools/track.js';
export const name = 'music-tagger';
export const inject = ['tools'];
function service(ctx, key) {
    if (typeof ctx.get === 'function') {
        try {
            const resolved = ctx.get(key);
            if (resolved !== undefined)
                return resolved;
        }
        catch {
            // Fall back to direct property lookup when ctx.get throws for unmounted services.
        }
    }
    return Reflect.get(ctx, key);
}
/**
 * Mount the plugin and register all `music_*` tools in the current Cordis effect scope.
 * @param ctx Cordis host context providing `tools` and optional `llm`/`workingDirectory` services.
 * @param rawConfig plugin configuration; unknown keys or invalid values fail activation.
 */
export function apply(ctx, rawConfig = {}) {
    const config = resolvePluginConfig(rawConfig);
    const runtime = {
        config,
        plans: new PlanStore(config.planTtlMinutes),
        backups: new BackupStore(config.backupDir),
        providers: new ProviderRegistry(config),
        getLlm: () => service(ctx, 'llm'),
        getWorkingDirectory: () => service(ctx, 'workingDirectory'),
    };
    const tools = [
        scanFilesTool(runtime),
        readTrackTool(runtime),
        searchMetadataTool(runtime),
        fetchLyricsTool(runtime),
        translateLyricsTool(runtime),
        fetchCoverTool(runtime),
        previewChangesTool(runtime),
        applyPlanTool(runtime),
        applyMetadataTool(runtime),
        embedLyricsTool(runtime),
        embedCoverTool(runtime),
        listBackupsTool(runtime),
        rollbackTool(runtime),
    ];
    ctx.effect(() => {
        const disposers = tools.map(tool => ctx.tools.register(tool));
        return () => {
            for (const dispose of disposers.reverse())
                dispose();
        };
    });
}
//# sourceMappingURL=index.js.map