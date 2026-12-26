import { ErrorCodes } from '../constants.js';
import { inspectImage } from '../cover.js';
import { isMusicError, MusicError } from '../errors.js';
import { requestBytes } from '../http.js';
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Cover Art Archive front cover provider keyed by MusicBrainz release MBID. */
export class CoverArtArchiveProvider {
    name = 'cover-art-archive';
    isMock = false;
    async fetch(source, context) {
        if (source.provider !== this.name) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `cover provider "${source.provider}" is not ${this.name}`);
        }
        if (!MBID.test(source.releaseId)) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'cover releaseId must be a MusicBrainz release MBID', {
                details: { releaseId: source.releaseId },
            });
        }
        const url = `https://coverartarchive.org/release/${source.releaseId}/front-500`;
        try {
            const result = await requestBytes(url, {
                signal: context.signal,
                timeoutMs: context.config.requestTimeoutMs,
                maxBytes: context.config.maxImageBytes,
                retries: context.config.networkRetries,
                userAgent: context.config.userAgent,
                accept: 'image/*',
            });
            if (!result.contentType.startsWith('image/')) {
                throw new MusicError(ErrorCodes.SOURCE_UNAVAILABLE, 'cover source did not return an image', {
                    details: { contentType: result.contentType, url: result.finalUrl },
                });
            }
            const info = inspectImage(result.body, context.config.maxImageBytes);
            return { data: result.body, mediaType: info.mediaType, isMock: false, source };
        }
        catch (error) {
            if (isMusicError(error) && error.code === ErrorCodes.SOURCE_UNAVAILABLE
                && (error.details.status === 404 || error.details.status === 410)) {
                throw new MusicError(ErrorCodes.SOURCE_UNAVAILABLE, 'no cover art is available for this release', {
                    details: { releaseId: source.releaseId, status: 404 },
                });
            }
            throw error;
        }
    }
}
//# sourceMappingURL=coverart.js.map