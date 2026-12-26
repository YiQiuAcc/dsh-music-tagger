import { ErrorCodes, MAX_JSON_BYTES } from './constants.js';
import { MusicError } from './errors.js';
import { readStreamLimited } from './fs-utils.js';
import { sleep } from './utils.js';
function retryableStatus(status) {
    return status === 408 || status === 425 || status === 429 || status >= 500;
}
function sourceError(message, details = {}, retryable = false) {
    return new MusicError(ErrorCodes.SOURCE_UNAVAILABLE, message, { details, retryable });
}
async function request(url, options) {
    options.signal.throwIfAborted();
    for (let attemptIndex = 0;; attemptIndex += 1) {
        const timeout = AbortSignal.timeout(options.timeoutMs);
        const signal = AbortSignal.any([options.signal, timeout]);
        let response;
        try {
            response = await fetch(url, {
                redirect: 'follow',
                signal,
                headers: {
                    'User-Agent': options.userAgent,
                    'Accept': options.accept ?? 'application/json',
                },
            });
        }
        catch (error) {
            if (options.signal.aborted) {
                throw options.signal.reason ?? error;
            }
            const timedOut = timeout.aborted;
            if (attemptIndex < options.retries) {
                await sleep(350 * (attemptIndex + 1), options.signal);
                continue;
            }
            throw sourceError(timedOut ? 'request timed out' : 'network request failed', {
                url,
                timedOut,
                attempt: attemptIndex + 1,
                reason: error instanceof Error ? error.message : String(error),
            }, true);
        }
        if (!response.ok) {
            await response.body?.cancel().catch(() => { });
            if (retryableStatus(response.status) && attemptIndex < options.retries) {
                const retryAfter = Number(response.headers.get('retry-after'));
                const delay = Number.isFinite(retryAfter) && retryAfter > 0
                    ? Math.min(retryAfter * 1000, 5000)
                    : 350 * (attemptIndex + 1);
                await sleep(delay, options.signal);
                continue;
            }
            throw sourceError(`source returned HTTP ${response.status}`, {
                url,
                status: response.status,
                attempt: attemptIndex + 1,
            }, retryableStatus(response.status));
        }
        const declared = Number(response.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > options.maxBytes) {
            await response.body?.cancel().catch(() => { });
            throw sourceError('source response exceeds the configured size limit', {
                url,
                declaredBytes: declared,
                maxBytes: options.maxBytes,
            });
        }
        if (response.body === null) {
            options.signal.throwIfAborted();
            return { response, body: new Uint8Array(0) };
        }
        try {
            const body = await readStreamLimited(response.body, options.maxBytes);
            options.signal.throwIfAborted();
            return { response, body };
        }
        catch (error) {
            if (options.signal.aborted)
                throw options.signal.reason ?? error;
            if (error instanceof MusicError) {
                throw sourceError(error.message, {
                    url,
                    maxBytes: options.maxBytes,
                    reason: error.code,
                });
            }
            throw sourceError('could not read source response', {
                url,
                reason: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
/** Fetch bounded JSON with timeout and retry; sends only `User-Agent` and `Accept`. */
export async function requestJson(url, options) {
    const { response, body } = await request(url, { ...options, maxBytes: Math.min(options.maxBytes, MAX_JSON_BYTES) });
    const text = new TextDecoder().decode(body);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('json') && text.trim().length === 0) {
        throw sourceError('source returned an empty non-JSON response', { url, contentType });
    }
    try {
        return JSON.parse(text);
    }
    catch (error) {
        throw sourceError('source returned invalid JSON', {
            url,
            contentType,
            reason: error instanceof Error ? error.message : String(error),
        });
    }
}
/** Fetch bounded binary content and return its normalized content type and final URL. */
export async function requestBytes(url, options) {
    const { response, body } = await request(url, options);
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    return { body, contentType, finalUrl: response.url || url };
}
//# sourceMappingURL=http.js.map