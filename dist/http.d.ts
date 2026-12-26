export interface HttpOptions {
    signal: AbortSignal;
    timeoutMs: number;
    maxBytes: number;
    retries: number;
    userAgent: string;
    accept?: string;
}
/** Fetch bounded JSON with timeout and retry; sends only `User-Agent` and `Accept`. */
export declare function requestJson<T>(url: string, options: HttpOptions): Promise<T>;
/** Fetch bounded binary content and return its normalized content type and final URL. */
export declare function requestBytes(url: string, options: HttpOptions): Promise<{
    body: Uint8Array;
    contentType: string;
    finalUrl: string;
}>;
//# sourceMappingURL=http.d.ts.map