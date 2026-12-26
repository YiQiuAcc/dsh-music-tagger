import type { PluginConfig } from './config.js';
import type { LyricsLine } from './types.js';
export interface LlmChunk {
    type: string;
    text?: string;
    reason?: {
        kind: string;
        failure?: {
            code?: string;
            message?: string;
        };
    };
}
export interface LlmStreamRequest {
    provider: string;
    model: string;
    messages: Array<{
        role: 'user';
        content: Array<{
            type: 'text';
            text: string;
        }>;
    }>;
    system?: string;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    sessionId?: string;
}
export interface LlmLike {
    stream(request: LlmStreamRequest): AsyncIterable<LlmChunk>;
}
export interface ModelSelectionLike {
    provider: string;
    model: string;
    reasoningEffort?: string;
}
export interface AgentLike {
    model?: {
        current(): Readonly<ModelSelectionLike> | undefined;
    };
    session?: {
        id?: string;
    };
}
export interface TranslateResult {
    lines: LyricsLine[];
    provider: string;
    model: string | null;
    translatedCount: number;
    skippedCount: number;
    warnings: string[];
}
/**
 * Translate lyric lines using the Agent's active model or configured fallback.
 * Timestamps, line count, and order remain fixed because only line text is sent
 * to the model and translations are mapped back by index.
 */
export declare function translateLyrics(options: {
    llm: LlmLike | undefined;
    agent: AgentLike | undefined;
    lines: readonly LyricsLine[];
    targetLanguage: string;
    config: PluginConfig;
    signal: AbortSignal;
}): Promise<TranslateResult>;
//# sourceMappingURL=translate.d.ts.map