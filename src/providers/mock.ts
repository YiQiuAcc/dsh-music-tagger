import type { CoverSource } from '../types.js'
import type {
  CoverProvider,
  LyricsProvider,
  LyricsProviderCandidate,
  MetadataProvider,
  MetadataQuery,
  ProviderContext,
} from './types.js'

const MOCK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

const MOCK_LRC = [
  '[00:00.000] Mock lyric line 1',
  '[00:03.500] Mock lyric line 2',
  '[00:07.000] Mock lyric line 3',
].join('\n')

/** Offline mock provider for tests; results are always flagged with `isMock: true`. */
export class MockMetadataProvider implements MetadataProvider {
  readonly name = 'mock'
  readonly isMock = true

  async search(query: MetadataQuery, _context: ProviderContext) {
    void _context
    return [{
      source: this.name,
      sourceId: 'mock-recording-1',
      title: query.title ?? 'Mock title',
      artist: query.artist ?? 'Mock artist',
      album: query.album ?? 'Mock album',
      year: 2000,
      trackNo: 1,
      genre: ['Mock'],
      coverSource: { provider: 'mock', releaseId: 'mock-release-1' } satisfies CoverSource,
      matchBasis: ['MOCK PROVIDER — this is test data, not an online match'],
      score: 0.5,
      isMock: true,
    }]
  }
}

export class MockLyricsProvider implements LyricsProvider {
  readonly name = 'mock'
  readonly isMock = true

  async search(query: { title?: string, artist?: string }, _context: ProviderContext): Promise<LyricsProviderCandidate[]> {
    void _context
    return [{
      source: this.name,
      sourceId: 'mock-lyrics-1',
      title: query.title ?? 'Mock title',
      artist: query.artist ?? 'Mock artist',
      album: null,
      durationMs: null,
      hasSynced: true,
      hasPlain: true,
      score: 0.99,
      matchBasis: ['MOCK PROVIDER — this is test data, not an online match'],
      isMock: true,
      syncedText: MOCK_LRC,
      plainText: 'Mock lyric line 1\nMock lyric line 2\nMock lyric line 3',
    }]
  }
}

export class MockCoverProvider implements CoverProvider {
  readonly name = 'mock'
  readonly isMock = true

  async fetch(source: CoverSource, _context: ProviderContext) {
    void _context
    return {
      data: new Uint8Array(MOCK_PNG),
      mediaType: 'image/png',
      isMock: true,
      source,
    }
  }
}
