export type JsonSchema = Record<string, unknown>;
export interface ToolExec {
    signal: AbortSignal;
    agent?: unknown;
}
export interface ToolEnvelope {
    ok: boolean;
    status: 'success' | 'partial' | 'error';
    data?: Record<string, unknown>;
    error?: {
        code: string;
        message: string;
        details?: Record<string, unknown>;
        retryable?: boolean;
    };
    warnings: string[];
}
export interface ToolResultBlock {
    type: 'text';
    text: string;
}
export interface MusicToolDefinition {
    name: string;
    description: string;
    parameters: JsonSchema;
    output: {
        schema: JsonSchema;
        render(args: unknown, value: ToolEnvelope): ToolResultBlock[];
    };
    execute(args: Record<string, unknown>, exec: ToolExec): Promise<ToolEnvelope>;
}
export declare const ENVELOPE_SCHEMA: JsonSchema;
export declare function stringSchema(description: string, options?: {
    enumValues?: readonly string[];
}): JsonSchema;
export declare function booleanSchema(description: string, defaultValue?: boolean): JsonSchema;
export declare function integerSchema(description: string): JsonSchema;
export declare function arraySchema(items: JsonSchema, description: string): JsonSchema;
export declare function objectSchema(properties: Record<string, JsonSchema>, required?: readonly string[], description?: string): JsonSchema;
export declare const LYRICS_LINE_SCHEMA: JsonSchema;
export declare const LYRICS_LINES_SCHEMA: JsonSchema;
export declare function ok(data: Record<string, unknown>, warnings?: string[], status?: 'success' | 'partial'): ToolEnvelope;
export declare function errorEnvelope(error: unknown, fallbackCode?: string): ToolEnvelope;
export declare function renderEnvelope(value: ToolEnvelope, max?: number): ToolResultBlock[];
export declare function translateError(error: NonNullable<ToolEnvelope['error']>): string;
/** Wrap a tool handler so business failures return a sanitized {@link ToolEnvelope}. */
export declare function defineMusicTool(options: {
    name: string;
    description: string;
    parameters: JsonSchema;
    fallbackCode?: string;
    render?: (args: Record<string, unknown>, value: ToolEnvelope) => ToolResultBlock[];
    execute(args: Record<string, unknown>, exec: ToolExec): Promise<ToolEnvelope>;
}): MusicToolDefinition;
//# sourceMappingURL=common.d.ts.map