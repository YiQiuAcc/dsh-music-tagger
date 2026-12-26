import type { PluginConfig } from './config.js';
export interface SafeFile {
    readonly path: string;
    readonly displayPath: string;
    readonly extension: string;
    readonly size: number;
}
/** Resolve a directory that must already exist inside a configured root. */
export declare function resolveSafeDirectory(input: unknown, cwd: string, config: PluginConfig): Promise<string>;
/** Resolve an existing regular audio file for reading. */
export declare function resolveReadFile(input: unknown, cwd: string, config: PluginConfig, extensions: ReadonlySet<string>): Promise<SafeFile>;
/** Resolve an existing regular image file for a local cover. */
export declare function resolveImageFile(input: unknown, cwd: string, config: PluginConfig): Promise<SafeFile>;
/** Resolve an existing regular file that will be modified in place. */
export declare function resolveWriteFile(input: unknown, cwd: string, config: PluginConfig, extensions: ReadonlySet<string>): Promise<SafeFile>;
/** Resolve a sidecar target that may not exist yet. */
export declare function resolveCreatableFile(input: unknown, cwd: string, config: PluginConfig, expectedExtension: string): Promise<{
    path: string;
    displayPath: string;
    exists: boolean;
}>;
/** Derive `<track>.lrc` in the same directory as `audioPath`. */
export declare function sidecarPath(audioPath: string): string;
//# sourceMappingURL=paths.d.ts.map