import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { AUDIO_READ_EXTENSIONS, DEFAULT_AUDIO_EXTENSIONS, ErrorCodes, MAX_SCAN_PAGE, } from '../constants.js';
import { MusicError, toMusicError } from '../errors.js';
import { formatBytes, integerInRange, optionalNonEmptyString } from '../utils.js';
import { readTrackInfo } from '../audio.js';
import { resolveSafeDirectory } from '../paths.js';
import { cwdFor } from '../runtime.js';
import { arraySchema, booleanSchema, defineMusicTool, integerSchema, objectSchema, ok, renderEnvelope, stringSchema, } from './common.js';
async function walk(root, recursive, extensions, maxFiles, signal) {
    const files = [];
    const warnings = [];
    let skippedSymlinks = 0;
    let visitedDirectories = 0;
    let truncated = false;
    const pending = [root];
    const seen = new Set([await realpath(root).catch(() => root)]);
    while (pending.length > 0) {
        signal.throwIfAborted();
        const directory = pending.pop();
        let entries;
        try {
            entries = await readdir(directory, { withFileTypes: true });
        }
        catch (error) {
            warnings.push(`cannot read directory ${directory}: ${toMusicError(error, ErrorCodes.PERMISSION_DENIED).message}`);
            continue;
        }
        visitedDirectories += 1;
        for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
            const path = join(directory, entry.name);
            if (entry.isSymbolicLink()) {
                skippedSymlinks += 1;
                continue;
            }
            if (entry.isDirectory()) {
                if (!recursive)
                    continue;
                try {
                    const resolved = await realpath(path);
                    if (seen.has(resolved)) {
                        warnings.push(`skipped a directory cycle at ${path}`);
                        continue;
                    }
                    seen.add(resolved);
                    pending.push(resolved);
                }
                catch (error) {
                    warnings.push(`cannot resolve directory ${path}: ${toMusicError(error, ErrorCodes.PERMISSION_DENIED).message}`);
                }
                continue;
            }
            if (!entry.isFile())
                continue;
            if (!extensions.has(extname(entry.name).toLowerCase()))
                continue;
            if (files.length >= maxFiles) {
                truncated = true;
                break;
            }
            files.push(path);
        }
        if (truncated)
            break;
    }
    return { files, warnings, truncated, skippedSymlinks, visitedDirectories };
}
function renderScan(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const files = Array.isArray(data.files) ? data.files : [];
    const fileWarnings = files.flatMap(file => (Array.isArray(file.warnings) ? file.warnings : []).map(warning => `${String(file.path)}: ${String(warning)}`));
    const lines = [
        `Scanned ${String(data.directory ?? '')} — ${String(data.returned ?? files.length)} of ${String(data.totalMatched ?? files.length)} matching files`,
        ...data.truncated === true ? ['! scan reached maxScanFiles; matching files beyond the limit were not collected'] : [],
        ...data.hasMore === true ? [`next offset: ${String(data.nextOffset)}`] : [],
        ...value.warnings.map(warning => `! ${warning}`),
        ...fileWarnings.map(warning => `! ${warning}`),
        ...files.map(file => {
            const metadata = file.metadata;
            const label = metadata == null
                ? ''
                : [metadata.artist, metadata.title].filter(Boolean).join(' — ');
            return `- ${String(file.path)}${label.length > 0 ? ` | ${label}` : ''} | ${String(file.format ?? '?')} | ${formatBytes(Number(file.size ?? 0))} | lyrics ${String(file.lyricsFormat ?? 'none')} | cover ${file.hasCover === true ? 'yes' : 'no'}`;
        }),
    ];
    return [{ type: 'text', text: lines.join('\n') }];
}
export function scanFilesTool(runtime) {
    return defineMusicTool({
        name: 'music_scan_files',
        description: 'Start here: scan an allowed directory for audio files and summarize tags, embedded/sidecar lyrics, and cover presence. Read-only; symlinks are skipped. Use offset and limit for pagination, then music_read_track_info on files that need work.',
        parameters: objectSchema({
            directory: stringSchema('Existing directory path, absolute or relative to the Session working directory.'),
            recursive: booleanSchema('Recurse into subdirectories. Defaults to true.', true),
            extensions: arraySchema(stringSchema('Audio extension (e.g. ".mp3").'), 'Extensions to include. Defaults to MP3, FLAC, M4A/M4B, MP4, OGG/Opus, WAV, and AAC.'),
            limit: integerSchema('Maximum files per page, 1-200. Defaults to 50.'),
            offset: integerSchema('Zero-based offset into the sorted file list. Defaults to 0.'),
            includeMetadata: booleanSchema('Read audio tags for each returned file. Defaults to true.', true),
        }, ['directory']),
        render: renderScan,
        async execute(args, exec) {
            const directoryInput = optionalNonEmptyString(args.directory, 'directory');
            if (directoryInput === undefined)
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'directory is required');
            const limit = integerInRange(args.limit, 'limit', 50, { min: 1, max: MAX_SCAN_PAGE });
            const offset = integerInRange(args.offset, 'offset', 0, { min: 0 });
            const recursive = args.recursive === undefined ? true : args.recursive === true;
            const includeMetadata = args.includeMetadata === undefined ? true : args.includeMetadata === true;
            const cwd = await cwdFor(runtime, exec);
            const directory = await resolveSafeDirectory(directoryInput, cwd, runtime.config);
            const requested = args.extensions === undefined ? DEFAULT_AUDIO_EXTENSIONS : args.extensions;
            if (!Array.isArray(requested) || requested.length === 0 || requested.some(entry => typeof entry !== 'string' || entry.trim().length === 0)) {
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'extensions must be a non-empty array of non-empty strings');
            }
            const extensions = new Set();
            for (const raw of requested) {
                const value = raw.trim().toLowerCase();
                const extension = value.startsWith('.') ? value : `.${value}`;
                if (!AUDIO_READ_EXTENSIONS.has(extension)) {
                    throw new MusicError(ErrorCodes.UNSUPPORTED_FORMAT, `unsupported audio extension "${raw}"`, {
                        details: { supportedExtensions: [...AUDIO_READ_EXTENSIONS] },
                    });
                }
                extensions.add(extension);
            }
            const scan = await walk(directory, recursive, extensions, runtime.config.maxScanFiles, exec.signal);
            const sorted = scan.files
                .map(path => ({ path, key: relative(directory, path) }))
                .sort((left, right) => left.key.localeCompare(right.key));
            const page = sorted.slice(offset, offset + limit);
            const files = [];
            const warnings = [...scan.warnings];
            for (const entry of page) {
                exec.signal.throwIfAborted();
                const base = {
                    path: entry.path,
                    name: basename(entry.path),
                    format: extname(entry.path).replace(/^\./, '').toUpperCase(),
                    size: 0,
                    modifiedAt: null,
                    hasLyrics: false,
                    lyricsFormat: 'none',
                    hasCover: false,
                };
                try {
                    const info = await stat(entry.path);
                    base.size = info.size;
                    base.modifiedAt = info.mtime.toISOString();
                    if (includeMetadata) {
                        const track = await readTrackInfo(entry.path);
                        base.format = track.format;
                        base.writable = track.writable;
                        base.metadata = {
                            title: track.metadata.title,
                            artist: track.metadata.artist,
                            album: track.metadata.album,
                            year: track.metadata.year,
                        };
                        base.hasLyrics = track.lyrics.format !== 'none' || track.sidecar.exists;
                        base.lyricsFormat = track.lyrics.format !== 'none' ? track.lyrics.format : track.sidecar.format;
                        base.hasCover = track.cover.present;
                        base.sidecarLrc = track.sidecar.exists ? track.sidecar.path : null;
                        if (track.warnings.length > 0)
                            base.warnings = track.warnings;
                    }
                }
                catch (error) {
                    base.metadata = null;
                    base.error = toMusicError(error, ErrorCodes.UNSUPPORTED_FORMAT).toJSON();
                    warnings.push(`could not read ${entry.path}: ${toMusicError(error).message}`);
                }
                files.push(base);
            }
            return ok({
                directory,
                recursive,
                extensions: [...extensions],
                files,
                totalMatched: sorted.length,
                returned: files.length,
                offset,
                nextOffset: offset + files.length,
                hasMore: offset + files.length < sorted.length,
                truncated: scan.truncated,
                skippedSymlinks: scan.skippedSymlinks,
                visitedDirectories: scan.visitedDirectories,
            }, warnings);
        },
    });
}
//# sourceMappingURL=scan.js.map