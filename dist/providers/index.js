import { ErrorCodes } from '../constants.js';
import { MusicError } from '../errors.js';
import { CoverArtArchiveProvider } from './coverart.js';
import { LrclibProvider } from './lrclib.js';
import { MockCoverProvider, MockLyricsProvider, MockMetadataProvider } from './mock.js';
import { MusicBrainzProvider } from './musicbrainz.js';
/** Registry mapping configured provider names to implementations. */
export class ProviderRegistry {
    metadata;
    lyrics;
    cover;
    constructor(config) {
        const metadata = new Map();
        metadata.set('musicbrainz', new MusicBrainzProvider());
        metadata.set('mock', new MockMetadataProvider());
        const lyrics = new Map();
        lyrics.set('lrclib', new LrclibProvider());
        lyrics.set('mock', new MockLyricsProvider());
        const cover = new Map();
        cover.set('cover-art-archive', new CoverArtArchiveProvider());
        cover.set('mock', new MockCoverProvider());
        for (const name of config.metadataProviders) {
            if (!metadata.has(name))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown metadata provider "${name}"`);
        }
        for (const name of config.lyricsProviders) {
            if (!lyrics.has(name))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown lyrics provider "${name}"`);
        }
        for (const name of config.coverProviders) {
            if (!cover.has(name))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown cover provider "${name}"`);
        }
        this.metadata = metadata;
        this.lyrics = lyrics;
        this.cover = cover;
    }
    metadataList(names) {
        const selected = names ?? [];
        if (selected.length === 0)
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'at least one metadata provider is required');
        return selected.map(name => {
            const provider = this.metadata.get(name);
            if (provider === undefined)
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown metadata provider "${name}"`);
            return provider;
        });
    }
    lyricsList(names) {
        const selected = names ?? [];
        if (selected.length === 0)
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'at least one lyrics provider is required');
        return selected.map(name => {
            const provider = this.lyrics.get(name);
            if (provider === undefined)
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown lyrics provider "${name}"`);
            return provider;
        });
    }
    coverProvider(source) {
        const provider = this.cover.get(source.provider);
        if (provider === undefined) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown cover provider "${source.provider}"`);
        }
        return provider;
    }
    async fetchCover(source, context) {
        return await this.coverProvider(source).fetch(source, context);
    }
}
//# sourceMappingURL=index.js.map