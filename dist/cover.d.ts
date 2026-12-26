import { type ImageKind } from './constants.js';
import type { CachedCover, CoverSource } from './types.js';
export interface ImageInfo {
    kind: ImageKind;
    mediaType: string;
    width: number;
    height: number;
    bytes: number;
    sha256: string;
}
/** Validate magic bytes, MIME type, dimensions, and size without decoding pixels. */
export declare function inspectImage(data: Uint8Array, maxBytes: number): ImageInfo;
/** Read a local image for preview; the caller has already resolved it inside a root. */
export declare function readLocalCover(path: string, maxBytes: number): Promise<Uint8Array>;
/**
 * Persist a validated cover under a content-addressed cache key so preview and
 * later embed read identical bytes.
 */
export declare function cacheCover(cacheDir: string, data: Uint8Array, source: CoverSource, isMock: boolean, maxBytes: number): Promise<CachedCover>;
export declare function readCachedCover(path: string, maxBytes: number): Promise<Uint8Array>;
/** Remove cache entries older than the configured number of days. */
export declare function pruneCoverCache(cacheDir: string, days: number, now?: number): Promise<number>;
//# sourceMappingURL=cover.d.ts.map