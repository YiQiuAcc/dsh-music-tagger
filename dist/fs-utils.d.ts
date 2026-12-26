export declare function ensureDirectory(path: string): Promise<void>;
/** Write bytes or UTF-8 text via a same-directory temporary file, fsync, and rename. */
export declare function writeFileAtomic(path: string, data: Uint8Array | string, options?: {
    mode?: number;
}): Promise<void>;
/** Copy a file via a same-directory temporary file, fsync, and rename. */
export declare function copyFileAtomic(source: string, target: string): Promise<void>;
export declare function readUtf8(path: string, maxBytes?: number): Promise<string>;
export declare function readBytesLimited(path: string, maxBytes: number): Promise<Uint8Array>;
/** Buffer an async byte stream into memory up to `maxBytes`. */
export declare function readStreamLimited(stream: AsyncIterable<Uint8Array>, maxBytes: number): Promise<Uint8Array>;
export declare function exists(path: string): Promise<boolean>;
export declare function writeJson(path: string, value: unknown): Promise<void>;
//# sourceMappingURL=fs-utils.d.ts.map