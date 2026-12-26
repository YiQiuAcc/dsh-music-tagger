import { readTrackInfo } from '../audio.js';
import { AUDIO_READ_EXTENSIONS, ErrorCodes, MAX_SEARCH_RESULTS, PROVIDER_NAMES, } from '../constants.js';
import { cacheCover } from '../cover.js';
import { MusicError, toMusicError } from '../errors.js';
import { normalizeLyricsLines } from '../lyrics.js';
import { selectLyricsCandidates, selectMetadataCandidates } from '../matching.js';
import { resolveReadFile } from '../paths.js';
import { cwdFor } from '../runtime.js';
import { translateLyrics } from '../translate.js';
import { integerInRange, isPlainObject, optionalNonEmptyString } from '../utils.js';
import { LYRICS_LINES_SCHEMA, arraySchema, booleanSchema, defineMusicTool, integerSchema, objectSchema, ok, renderEnvelope, stringSchema, } from './common.js';
function optionalProviders(value, allowed, fallback) {
    if (value === undefined)
        return [...fallback];
    if (!Array.isArray(value) || value.length === 0) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'providers must be a non-empty array');
    }
    const names = value.map(entry => {
        if (typeof entry !== 'string' || !allowed.includes(entry)) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `unknown provider "${String(entry)}"; allowed: ${allowed.join(', ')}`);
        }
        return entry;
    });
    return [...new Set(names)];
}
async function inferQuery(args, runtime, exec, includeDuration) {
    let query = {
        title: optionalNonEmptyString(args.title, 'title'),
        artist: optionalNonEmptyString(args.artist, 'artist'),
        album: optionalNonEmptyString(args.album, 'album'),
    };
    const warnings = [];
    let filePath;
    if (args.filePath !== undefined) {
        const rawPath = optionalNonEmptyString(args.filePath, 'filePath');
        if (rawPath === undefined)
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'filePath must be a non-empty string');
        const cwd = await cwdFor(runtime, exec);
        const file = await resolveReadFile(rawPath, cwd, runtime.config, AUDIO_READ_EXTENSIONS);
        filePath = file.path;
        const info = await readTrackInfo(file.path);
        query = {
            title: query.title ?? info.metadata.title ?? undefined,
            artist: query.artist ?? info.metadata.artist ?? undefined,
            album: query.album ?? info.metadata.album ?? undefined,
            ...includeDuration && info.durationMs !== null ? { durationMs: info.durationMs } : {},
        };
        if (info.metadata.title === null && query.title !== undefined) {
            warnings.push('the file has no title tag; the supplied title was used');
        }
    }
    if (args.durationMs !== undefined) {
        query.durationMs = integerInRange(args.durationMs, 'durationMs', 0, { min: 0 });
    }
    if (query.title === undefined && query.artist === undefined) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'provide title, artist, or filePath with readable tags');
    }
    return { query, warnings, ...filePath === undefined ? {} : { filePath } };
}
function renderSearch(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    const lines = [
        `Metadata search: ${String(data.searchStatus ?? 'unknown')}${data.matchCode == null ? '' : ` [${String(data.matchCode)}]`}`,
        `Query: ${JSON.stringify(data.query ?? {})}`,
    ];
    for (const [index, candidate] of candidates.entries()) {
        lines.push(`${index + 1}. [${(Number(candidate.score ?? 0) * 100).toFixed(0)}%] ${String(candidate.title)} — ${String(candidate.artist)} | ${String(candidate.album ?? 'unknown album')}${candidate.year == null ? '' : ` (${String(candidate.year)})`} | ${String(candidate.source)}:${String(candidate.sourceId)}${candidate.isMock === true ? ' | MOCK DATA' : ''}`);
        lines.push(`   basis: ${Array.isArray(candidate.matchBasis) ? candidate.matchBasis.join('; ') : '—'}`);
    }
    if (candidates.length === 0)
        lines.push('No candidates returned.');
    for (const warning of value.warnings)
        lines.push(`! ${warning}`);
    return [{ type: 'text', text: lines.join('\n') }];
}
function renderLyrics(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const selected = data.selected;
    const lines = [
        `Lyrics search: ${String(data.searchStatus ?? 'unknown')}${data.matchCode == null ? '' : ` [${String(data.matchCode)}]`}`,
        `Query: ${JSON.stringify(data.query ?? {})}`,
    ];
    if (selected !== null && selected !== undefined) {
        lines.push(`Selected: ${String(selected.title)} — ${String(selected.artist)} (${String(selected.source)}:${String(selected.sourceId)}, ${String(selected.format)})`);
        const lyricLines = Array.isArray(selected.lines) ? selected.lines : [];
        for (const line of lyricLines) {
            lines.push(`${typeof line.timestampMs === 'number' ? `[${line.timestampMs}ms] ` : ''}${String(line.text)}`);
        }
    }
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    if (candidates.length > 0 && (selected === null || selected === undefined || candidates.length > 1)) {
        lines.push('Candidates:');
        for (const candidate of candidates) {
            lines.push(`- [${(Number(candidate.score ?? 0) * 100).toFixed(0)}%] ${String(candidate.title)} — ${String(candidate.artist)} | synced ${candidate.hasSynced === true ? 'yes' : 'no'} | ${String(candidate.source)}:${String(candidate.sourceId)}${candidate.isMock === true ? ' | MOCK' : ''}`);
        }
    }
    for (const warning of value.warnings)
        lines.push(`! ${warning}`);
    return [{ type: 'text', text: lines.join('\n') }];
}
function renderTranslate(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const lines = Array.isArray(data.lines) ? data.lines : [];
    const out = [
        `Translated ${String(data.translatedCount ?? 0)} line(s), skipped ${String(data.skippedCount ?? 0)}; provider ${String(data.provider ?? '?')}${data.model == null ? '' : `/${String(data.model)}`}`,
    ];
    for (const line of lines) {
        out.push(`${typeof line.timestampMs === 'number' ? `[${line.timestampMs}ms] ` : ''}${String(line.text)} → ${String(line.translation ?? '')}`);
    }
    for (const warning of value.warnings)
        out.push(`! ${warning}`);
    return [{ type: 'text', text: out.join('\n') }];
}
export function searchMetadataTool(runtime) {
    return defineMusicTool({
        name: 'music_search_metadata',
        description: 'Search online metadata candidates by title/artist/album or from an audio file\'s tags. Read-only. Review candidate fields and match status; ask the user before applying when candidates are ambiguous or low-confidence.',
        parameters: objectSchema({
            title: stringSchema('Song title, if known.'),
            artist: stringSchema('Artist name, if known.'),
            album: stringSchema('Album title, if known.'),
            filePath: stringSchema('Optional audio file whose tags supply missing query fields.'),
            providers: arraySchema(stringSchema('Metadata provider name.', { enumValues: PROVIDER_NAMES.metadata }), 'Providers to query. Defaults to the configured list.'),
            limit: integerSchema('Maximum candidates, 1-25. Defaults to 10.'),
        }),
        render: renderSearch,
        async execute(args, exec) {
            const { query, warnings } = await inferQuery(args, runtime, exec, false);
            const providers = optionalProviders(args.providers, PROVIDER_NAMES.metadata, runtime.config.metadataProviders);
            const limit = integerInRange(args.limit, 'limit', 10, { min: 1, max: MAX_SEARCH_RESULTS });
            const candidates = [];
            for (const provider of runtime.providers.metadataList(providers)) {
                try {
                    const found = await provider.search({ ...query, limit }, { signal: exec.signal, config: runtime.config });
                    candidates.push(...found);
                    if (provider.isMock && found.length > 0)
                        warnings.push(`${provider.name}: MOCK DATA — not a real online result`);
                }
                catch (error) {
                    if (exec.signal.aborted)
                        throw exec.signal.reason ?? error;
                    const musicError = toMusicError(error, ErrorCodes.SOURCE_UNAVAILABLE);
                    warnings.push(`${provider.name} unavailable: ${musicError.message}`);
                    if (musicError.code === ErrorCodes.INVALID_ARGUMENT)
                        throw musicError;
                }
            }
            const selection = selectMetadataCandidates(candidates, limit);
            warnings.push(...selection.warnings);
            const matchCode = selection.status === 'ambiguous'
                ? 'AMBIGUOUS_MATCH'
                : selection.status === 'no_match' || selection.status === 'low_confidence'
                    ? 'NO_MATCH'
                    : null;
            return ok({ query, searchStatus: selection.status, matchCode, candidates: selection.candidates }, warnings);
        },
    });
}
export function fetchLyricsTool(runtime) {
    return defineMusicTool({
        name: 'music_fetch_lyrics',
        description: 'Search online lyrics candidates, preferring synchronized LRC when available. Read-only. Sets `selected` only when the match is unambiguous or explicitly identified by source and sourceId. Pass the selected lines (and optional translations) to music_preview_changes.',
        parameters: objectSchema({
            filePath: stringSchema('Optional audio file used for title, artist, album, and duration.'),
            title: stringSchema('Song title, if known.'),
            artist: stringSchema('Artist name, if known.'),
            album: stringSchema('Album title, if known.'),
            durationMs: integerSchema('Track duration in milliseconds, used for matching.'),
            providers: arraySchema(stringSchema('Lyrics provider name.', { enumValues: PROVIDER_NAMES.lyrics }), 'Providers to query. Defaults to the configured list.'),
            preferSynced: booleanSchema('Prefer synchronized (timestamped) lyrics. Defaults to true.'),
            source: stringSchema('Provider name of a user-chosen candidate; requires sourceId.'),
            sourceId: stringSchema('Candidate id of a user-chosen candidate; requires source.'),
        }),
        render: renderLyrics,
        async execute(args, exec) {
            const { query, warnings } = await inferQuery(args, runtime, exec, true);
            const providers = optionalProviders(args.providers, PROVIDER_NAMES.lyrics, runtime.config.lyricsProviders);
            const preferSynced = args.preferSynced === undefined ? runtime.config.preferSyncedLyrics : args.preferSynced === true;
            const chosenSource = optionalNonEmptyString(args.source, 'source');
            const chosenSourceId = optionalNonEmptyString(args.sourceId, 'sourceId');
            if ((chosenSource === undefined) !== (chosenSourceId === undefined)) {
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'source and sourceId must be provided together');
            }
            const candidates = [];
            for (const provider of runtime.providers.lyricsList(providers)) {
                try {
                    const found = await provider.search({ ...query, limit: 10 }, { signal: exec.signal, config: runtime.config });
                    if (provider.isMock && found.length > 0)
                        warnings.push(`${provider.name}: MOCK DATA — not real online lyrics`);
                    candidates.push(...found);
                }
                catch (error) {
                    if (exec.signal.aborted)
                        throw exec.signal.reason ?? error;
                    const musicError = toMusicError(error, ErrorCodes.SOURCE_UNAVAILABLE);
                    warnings.push(`${provider.name} unavailable: ${musicError.message}`);
                    if (musicError.code === ErrorCodes.INVALID_ARGUMENT)
                        throw musicError;
                }
            }
            const chosen = chosenSource === undefined
                ? candidates
                : candidates
                    .filter(candidate => candidate.source === chosenSource && candidate.sourceId === chosenSourceId)
                    .map(candidate => ({ ...candidate, score: 1 }));
            if (chosenSource !== undefined && chosen.length === 0) {
                throw new MusicError(ErrorCodes.NO_MATCH, 'the selected candidate was not returned by the provider', {
                    details: { source: chosenSource, sourceId: chosenSourceId },
                });
            }
            const selection = selectLyricsCandidates(chosen, preferSynced);
            warnings.push(...selection.warnings);
            const matchCode = selection.status === 'ambiguous'
                ? 'AMBIGUOUS_MATCH'
                : selection.status === 'no_match' || selection.status === 'low_confidence'
                    ? 'NO_MATCH'
                    : null;
            return ok({
                query,
                searchStatus: selection.status,
                matchCode,
                candidates: candidates
                    .map(({ syncedText, plainText, ...candidate }) => ({
                    ...candidate,
                    hasSynced: syncedText !== null && syncedText.trim().length > 0,
                    hasPlain: plainText !== null && plainText.trim().length > 0,
                }))
                    .sort((left, right) => right.score - left.score),
                selected: selection.selected,
            }, warnings, selection.selected === null || warnings.length > 0 ? 'partial' : 'success');
        },
    });
}
export function fetchCoverTool(runtime) {
    return defineMusicTool({
        name: 'music_fetch_cover',
        description: 'Download and validate one cover by provider release ID into the plugin cache, returning its path and SHA-256. Does not modify audio files. Usually unnecessary before embedding: music_preview_changes accepts cover.source directly.',
        parameters: objectSchema({
            source: objectSchema({
                provider: stringSchema('Cover provider.', { enumValues: PROVIDER_NAMES.cover }),
                releaseId: stringSchema('Provider-specific release id (e.g. MusicBrainz release MBID).'),
            }, ['provider', 'releaseId'], 'Validated cover source.'),
        }, ['source']),
        async execute(args, exec) {
            if (!isPlainObject(args.source))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'source must be an object');
            const provider = optionalNonEmptyString(args.source.provider, 'source.provider');
            const releaseId = optionalNonEmptyString(args.source.releaseId, 'source.releaseId');
            if (provider === undefined || releaseId === undefined) {
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'source requires provider and releaseId');
            }
            const source = { provider, releaseId };
            const fetched = await runtime.providers.fetchCover(source, { signal: exec.signal, config: runtime.config });
            const cached = await cacheCover(runtime.config.cacheDir, fetched.data, source, fetched.isMock, runtime.config.maxImageBytes);
            const warnings = [];
            if (fetched.isMock)
                warnings.push('MOCK COVER — test data, not a real online cover');
            return ok({ ...cached }, warnings);
        },
    });
}
export function translateLyricsTool(runtime) {
    return defineMusicTool({
        name: 'music_translate_lyrics',
        description: 'Translate lyric lines using the active Harness model (or configured fallback). Preserves line count, order, and timestamps; skips lines that already have translations unless `retranslateExisting` is true. Returned lines are ready to pass to music_preview_changes. Does not write files.',
        parameters: objectSchema({
            lines: LYRICS_LINES_SCHEMA,
            targetLanguage: stringSchema('Target language name or code (e.g. "Chinese", "zh", "English").'),
            provider: stringSchema('Translation provider. Defaults to the configured provider.', { enumValues: PROVIDER_NAMES.translation }),
            retranslateExisting: booleanSchema('Retranslate lines that already have translations. Defaults to false.', false),
        }, ['lines', 'targetLanguage']),
        render: renderTranslate,
        async execute(args, exec) {
            if (!Array.isArray(args.lines))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'lines must be an array');
            const targetLanguage = optionalNonEmptyString(args.targetLanguage, 'targetLanguage');
            if (targetLanguage === undefined)
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'targetLanguage is required');
            const provider = args.provider === undefined
                ? runtime.config.translationProvider
                : optionalNonEmptyString(args.provider, 'provider');
            if (provider !== 'harness' && provider !== 'mock') {
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'provider must be "harness" or "mock"');
            }
            const config = { ...runtime.config, translationProvider: provider };
            const normalized = normalizeLyricsLines(args.lines)
                .map(line => args.retranslateExisting === true
                ? { text: line.text, ...typeof line.timestampMs === 'number' ? { timestampMs: line.timestampMs } : {} }
                : line);
            if (!normalized.some(line => line.text.trim().length > 0)) {
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'lines contains no translatable text');
            }
            const result = await translateLyrics({
                llm: runtime.getLlm(),
                agent: exec.agent,
                lines: normalized,
                targetLanguage,
                config,
                signal: exec.signal,
            });
            return ok({
                targetLanguage,
                provider: result.provider,
                model: result.model,
                lines: result.lines,
                translatedCount: result.translatedCount,
                skippedCount: result.skippedCount,
                lineCount: result.lines.length,
            }, result.warnings);
        },
    });
}
//# sourceMappingURL=online.js.map