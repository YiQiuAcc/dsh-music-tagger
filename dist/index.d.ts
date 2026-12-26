import type { MusicToolDefinition } from './tools/common.js';
export declare const name = "music-tagger";
export declare const inject: string[];
export interface HostContext {
    tools: {
        register(definition: MusicToolDefinition): () => void;
    };
    effect(callback: () => () => void): unknown;
    get?(name: string): unknown;
    llm?: unknown;
    workingDirectory?: unknown;
}
/**
 * Mount the plugin and register all `music_*` tools in the current Cordis effect scope.
 * @param ctx Cordis host context providing `tools` and optional `llm`/`workingDirectory` services.
 * @param rawConfig plugin configuration; unknown keys or invalid values fail activation.
 */
export declare function apply(ctx: HostContext, rawConfig?: unknown): void;
//# sourceMappingURL=index.d.ts.map