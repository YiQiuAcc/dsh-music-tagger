import { extname } from 'node:path';
import { AUDIO_EMBED_COVER_EXTENSIONS, AUDIO_READ_EXTENSIONS, AUDIO_WRITE_EXTENSIONS, ErrorCodes, LYRICS_LAYOUTS, LYRICS_OUTPUTS, MAX_PLAN_ACTIONS, } from './constants.js';
import { metadataTagPatch, readTrackInfo } from './audio.js';
import { BackupStore, sameTargetPath } from './backup.js';
import { cacheCover, readLocalCover } from './cover.js';
import { MusicError, toMusicError } from './errors.js';
import { exists, readUtf8 } from './fs-utils.js';
import { fingerprint } from './hash.js';
import { hasTimestamps, normalizeLyricsLines, renderEmbeddedSync, renderEmbeddedText, renderLyricsText, } from './lyrics.js';
import { languageCode, metadataChanges, normalizeMetadataInput } from './metadata.js';
import { resolveCreatableFile, resolveImageFile, resolveReadFile, sidecarPath } from './paths.js';
import { isPlainObject, optionalNonEmptyString, uniqueId } from './utils.js';
function invalid(message) {
    return new MusicError(ErrorCodes.INVALID_ARGUMENT, message);
}
function assertKeys(record, allowed, label) {
    for (const key of Object.keys(record)) {
        if (!allowed.includes(key))
            throw invalid(`${label} contains unknown key "${key}"`);
    }
}
function object(value, label) {
    if (!isPlainObject(value))
        throw invalid(`${label} must be an object`);
    return value;
}
function fileKey(path) {
    return process.platform === 'win32' ? path.toLowerCase() : path;
}
async function addTarget(targets, path, role) {
    if (targets.has(path))
        return;
    targets.set(path, { path, role, base: await fingerprint(path) });
}
async function previewMetadata(raw, info, writable) {
    const { fields, values } = normalizeMetadataInput(raw);
    if (!writable) {
        return {
            supported: false,
            reason: `format ${info.format} is not writable for tag updates; supported: ${[...AUDIO_WRITE_EXTENSIONS].join(', ')}`,
            fields,
            values,
            patches: {},
            changes: [],
            noop: true,
        };
    }
    const { patch } = metadataTagPatch(values, fields);
    const changes = metadataChanges(info, fields, values);
    return {
        supported: true,
        fields,
        values,
        patches: patch,
        changes,
        noop: changes.length === 0,
    };
}
function previewLyrics(raw, info, writable, lrcPath, lrcExists, currentLrc) {
    const input = object(raw, 'lyrics');
    assertKeys(input, ['lines', 'output', 'layout', 'language', 'descriptor'], 'lyrics');
    const output = (input.output ?? 'both');
    if (!LYRICS_OUTPUTS.includes(output))
        throw invalid(`lyrics.output must be one of ${LYRICS_OUTPUTS.join(', ')}`);
    const layout = (input.layout ?? 'original');
    if (!LYRICS_LAYOUTS.includes(layout))
        throw invalid(`lyrics.layout must be one of ${LYRICS_LAYOUTS.join(', ')}`);
    const lines = normalizeLyricsLines(input.lines, { requireTranslation: layout !== 'original' });
    const synced = hasTimestamps(lines);
    const embedText = renderEmbeddedText(lines, layout);
    const embedSync = synced ? renderEmbeddedSync(lines, layout) : [];
    const lrcText = renderLyricsText(lines, layout, synced);
    const language = languageCode(optionalNonEmptyString(input.language, 'lyrics.language'), 'und');
    const descriptor = optionalNonEmptyString(input.descriptor, 'lyrics.descriptor') ?? 'Music Tagger';
    const embedRequested = output === 'embed' || output === 'both';
    const lrcRequested = output === 'lrc' || output === 'both';
    if (embedRequested && !writable) {
        return {
            supported: false,
            reason: `format ${info.format} cannot be written by the embedded lyrics writer; use output "lrc" to write a sidecar file`,
            output,
            layout,
            language,
            descriptor,
            lines,
            changes: [],
            noop: true,
            audioPath: info.path,
            lrcPath,
            lrcText,
            embedText,
            embedSync,
        };
    }
    if (embedRequested && synced && ['.m4a', '.mp4', '.m4b'].includes(extname(info.path).toLowerCase())) {
        return {
            supported: false,
            reason: 'MP4/M4A embedded lyrics store only plain text and would lose per-line timestamps; use output "lrc" to preserve timing',
            output,
            layout,
            language,
            descriptor,
            lines,
            changes: [],
            noop: true,
            audioPath: info.path,
            lrcPath,
            lrcText,
            embedText,
            embedSync,
        };
    }
    const currentText = info.lyrics.lines.map(line => line.text).join('\n').replace(/\n+$/, '');
    const expectedText = embedText.replace(/\n+$/, '');
    const currentSync = info.lyrics.lines
        .filter(line => typeof line.timestampMs === 'number')
        .map(line => ({ timestamp: line.timestampMs, text: line.text }));
    const embedSame = currentText === expectedText
        && (embedSync.length === 0 || (currentSync.length === embedSync.length
            && currentSync.every((line, index) => line.timestamp === embedSync[index]?.timestamp && line.text === embedSync[index]?.text)));
    const lrcSame = currentLrc !== null && currentLrc.replace(/\n+$/, '') === lrcText.replace(/\n+$/, '');
    const changes = [];
    if ((embedRequested && !embedSame) || (lrcRequested && !lrcSame)) {
        changes.push({
            field: 'lyrics',
            before: { format: info.lyrics.format, lines: info.lyrics.lines.length, preview: currentText.slice(0, 240) },
            after: { output, layout, lines: lines.length, preview: lrcText.slice(0, 240) },
        });
    }
    if (lrcRequested && !lrcSame) {
        changes.push({
            field: 'lyricsFile',
            before: { path: lrcPath, exists: lrcExists },
            after: { path: lrcPath, willWrite: true },
        });
    }
    return {
        supported: true,
        output,
        layout,
        language,
        descriptor,
        lines,
        changes,
        noop: (!embedRequested || embedSame) && (!lrcRequested || lrcSame),
        audioPath: info.path,
        lrcPath,
        lrcText,
        embedText,
        embedSync,
    };
}
async function previewCover(raw, info, writable, deps, options) {
    const input = object(raw, 'cover');
    assertKeys(input, ['source', 'path'], 'cover');
    if ((input.source === undefined) === (input.path === undefined)) {
        throw invalid('cover requires exactly one of source or path');
    }
    let data;
    let source;
    let isMock = false;
    if (input.path !== undefined) {
        const image = await resolveImageFile(input.path, options.cwd, deps.config);
        data = await readLocalCover(image.path, deps.config.maxImageBytes);
        source = { provider: 'local', releaseId: image.path };
    }
    else {
        const rawSource = object(input.source, 'cover.source');
        assertKeys(rawSource, ['provider', 'releaseId'], 'cover.source');
        const provider = optionalNonEmptyString(rawSource.provider, 'cover.source.provider');
        const releaseId = optionalNonEmptyString(rawSource.releaseId, 'cover.source.releaseId');
        if (provider === undefined || releaseId === undefined)
            throw invalid('cover.source requires provider and releaseId');
        source = { provider, releaseId };
        const fetched = await deps.providers.fetchCover(source, { signal: options.signal, config: deps.config });
        data = fetched.data;
        isMock = fetched.isMock;
    }
    const cover = await cacheCover(deps.config.cacheDir, data, source, isMock, deps.config.maxImageBytes);
    if (!writable) {
        return {
            supported: false,
            reason: `format ${info.format} is not writable for cover art; supported: ${[...AUDIO_EMBED_COVER_EXTENSIONS].join(', ')}`,
            cover,
            changes: [],
            noop: true,
        };
    }
    const same = info.cover.pictures.some(picture => picture.sha256 === cover.sha256);
    return {
        supported: true,
        cover,
        changes: same ? [] : [{
                field: 'cover',
                before: {
                    present: info.cover.present,
                    count: info.cover.count,
                    sha256: info.cover.pictures.map(picture => picture.sha256),
                },
                after: {
                    mediaType: cover.mediaType,
                    width: cover.width,
                    height: cover.height,
                    bytes: cover.bytes,
                    sha256: cover.sha256,
                    source: cover.source,
                },
            }],
        noop: same,
    };
}
async function previewRollback(raw, deps, options) {
    const input = object(raw, 'rollback');
    assertKeys(input, ['backupId'], 'rollback');
    const backupId = optionalNonEmptyString(input.backupId, 'rollback.backupId');
    if (backupId === undefined)
        throw invalid('rollback.backupId is required');
    const manifest = await deps.backups.manifest(backupId);
    const targetPath = manifest.sourcePath.toLowerCase().endsWith('.lrc')
        ? (await resolveCreatableFile(manifest.sourcePath, options.cwd, deps.config, '.lrc')).path
        : (await resolveReadFile(manifest.sourcePath, options.cwd, deps.config, AUDIO_READ_EXTENSIONS)).path;
    if (!sameTargetPath(targetPath, manifest.sourcePath)) {
        throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'backup target does not match the resolved file');
    }
    await deps.backups.verify(backupId, targetPath);
    const current = await fingerprint(targetPath);
    const same = manifest.kind === 'absent'
        ? !current.exists
        : current.exists && current.sha256 === manifest.sha256;
    return {
        operation: {
            supported: true,
            backupId,
            sourcePath: manifest.sourcePath,
            targetPath,
            kind: manifest.kind,
            sha256: manifest.sha256,
            size: manifest.size,
            changes: same ? [] : [{
                    field: 'file',
                    before: current.exists ? { exists: true, size: current.size, sha256: current.sha256 } : { exists: false },
                    after: manifest.kind === 'file' ? { exists: true, size: manifest.size, sha256: manifest.sha256 } : { exists: false },
                }],
            noop: same,
        },
        target: { path: targetPath, role: manifest.sourcePath.toLowerCase().endsWith('.lrc') ? 'lyrics' : 'audio', base: current },
        displayPath: targetPath,
        warnings: [`restoring backup ${backupId} from ${manifest.createdAt}`],
    };
}
async function currentLrcText(lrcPath) {
    if (!await exists(lrcPath))
        return null;
    try {
        return await readUtf8(lrcPath);
    }
    catch {
        return null;
    }
}
/**
 * Build an expiring change plan from requested operations.
 * Reads target files and may write validated covers to the plugin cache,
 * without modifying audio or `.lrc` files.
 */
export async function previewChanges(rawChanges, deps, options) {
    if (!Array.isArray(rawChanges) || rawChanges.length === 0)
        throw invalid('changes must be a non-empty array');
    if (rawChanges.length > MAX_PLAN_ACTIONS)
        throw invalid(`at most ${MAX_PLAN_ACTIONS} changes are allowed per plan`);
    const actions = [];
    const planWarnings = [];
    const seenFiles = new Set();
    for (const [index, rawChange] of rawChanges.entries()) {
        options.signal.throwIfAborted();
        const change = object(rawChange, `changes[${index}]`);
        assertKeys(change, ['file', 'metadata', 'lyrics', 'cover', 'rollback'], `changes[${index}]`);
        const fileInput = optionalNonEmptyString(change.file, `changes[${index}].file`);
        if (fileInput === undefined)
            throw invalid(`changes[${index}].file is required`);
        const rollback = change.rollback !== undefined;
        const operationCount = [change.metadata, change.lyrics, change.cover, change.rollback]
            .filter(value => value !== undefined).length;
        if (operationCount === 0)
            throw invalid(`changes[${index}] contains no operation`);
        if (rollback && operationCount > 1)
            throw invalid('rollback cannot be combined with other operations in one change');
        if (rollback) {
            const rollbackPreview = await previewRollback(change.rollback, deps, options);
            const key = fileKey(rollbackPreview.target.path);
            if (seenFiles.has(key)) {
                throw invalid('each file may appear only once per plan; merge operations into one change');
            }
            seenFiles.add(key);
            actions.push({
                id: uniqueId('a-'),
                filePath: rollbackPreview.target.path,
                displayPath: rollbackPreview.displayPath,
                status: 'pending',
                operations: { rollback: rollbackPreview.operation },
                appliedOperations: [],
                appliedMetadataFields: [],
                targets: [rollbackPreview.target],
                warnings: rollbackPreview.warnings,
                backups: [],
            });
            continue;
        }
        const file = await resolveReadFile(fileInput, options.cwd, deps.config, AUDIO_READ_EXTENSIONS);
        const key = fileKey(file.path);
        if (seenFiles.has(key)) {
            throw invalid('each file may appear only once per plan; merge metadata, lyrics, and cover into one change');
        }
        seenFiles.add(key);
        const info = await readTrackInfo(file.path);
        const writable = AUDIO_WRITE_EXTENSIONS.has(file.extension);
        const targets = new Map();
        const warnings = [];
        const operations = {};
        const lrcPath = sidecarPath(file.path);
        if (change.metadata !== undefined) {
            const operation = await previewMetadata(change.metadata, info, writable);
            operations.metadata = operation;
            if (!operation.supported && operation.reason !== undefined)
                warnings.push(operation.reason);
            if (!operation.noop)
                await addTarget(targets, file.path, 'audio');
        }
        if (change.lyrics !== undefined) {
            const lrc = await resolveCreatableFile(lrcPath, options.cwd, deps.config, '.lrc');
            const operation = previewLyrics(change.lyrics, info, writable, lrc.path, lrc.exists, await currentLrcText(lrc.path));
            operations.lyrics = operation;
            if (!operation.supported && operation.reason !== undefined)
                warnings.push(operation.reason);
            if (lrc.exists && !operation.noop && (operation.output === 'lrc' || operation.output === 'both')) {
                warnings.push('an existing .lrc file will be backed up and replaced');
            }
            if (!operation.noop) {
                if (operation.output === 'embed' || operation.output === 'both')
                    await addTarget(targets, file.path, 'audio');
                if (operation.output === 'lrc' || operation.output === 'both')
                    await addTarget(targets, lrc.path, 'lyrics');
            }
        }
        if (change.cover !== undefined) {
            try {
                const operation = await previewCover(change.cover, info, writable, deps, options);
                operations.cover = operation;
                if (!operation.supported && operation.reason !== undefined)
                    warnings.push(operation.reason);
                if (operation.cover.isMock)
                    warnings.push('MOCK COVER — test data, not a real online cover');
                if (!operation.noop)
                    await addTarget(targets, file.path, 'audio');
            }
            catch (error) {
                if (options.signal.aborted)
                    throw options.signal.reason ?? error;
                const musicError = toMusicError(error, ErrorCodes.SOURCE_UNAVAILABLE);
                if (musicError.code === ErrorCodes.PATH_NOT_ALLOWED || musicError.code === ErrorCodes.INVALID_ARGUMENT)
                    throw musicError;
                operations.cover = {
                    supported: false,
                    reason: musicError.message,
                    cover: {
                        path: '',
                        mediaType: '',
                        width: 0,
                        height: 0,
                        bytes: 0,
                        sha256: '',
                        source: { provider: 'unknown', releaseId: '' },
                        isMock: false,
                    },
                    changes: [],
                    noop: true,
                };
                warnings.push(`cover source unavailable: ${musicError.message}`);
            }
        }
        actions.push({
            id: uniqueId('a-'),
            filePath: file.path,
            displayPath: file.displayPath,
            status: 'pending',
            operations,
            appliedOperations: [],
            appliedMetadataFields: [],
            targets: [...targets.values()],
            warnings,
            backups: [],
        });
    }
    if (actions.some(action => action.operations.cover?.cover.isMock === true)) {
        planWarnings.push('This plan includes MOCK provider data. It must never be presented as a real online match.');
    }
    return deps.plans.create(actions, [...new Set(planWarnings)]);
}
//# sourceMappingURL=planner.js.map