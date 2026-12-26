import { extname, isAbsolute, resolve } from 'node:path';
import { sameTargetPath } from '../backup.js';
import { AUDIO_READ_EXTENSIONS, ErrorCodes } from '../constants.js';
import { MusicError } from '../errors.js';
import { sidecarPath } from '../paths.js';
import { cwdFor } from '../runtime.js';
import { formatBytes, integerInRange, optionalNonEmptyString } from '../utils.js';
import { defineMusicTool, integerSchema, objectSchema, ok, renderEnvelope, stringSchema, } from './common.js';
function renderBackups(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const backups = Array.isArray(data.backups) ? data.backups : [];
    const offset = Number(data.offset ?? 0);
    const total = Number(data.total ?? backups.length);
    const range = backups.length === 0 ? '0' : `${offset + 1}-${offset + backups.length}`;
    const lines = [
        `Backups: showing ${range} of ${total} matching (${String(data.totalStored ?? total)} stored, newest first)`,
    ];
    if (data.filter !== undefined)
        lines.push(`Filter: ${JSON.stringify(data.filter)}`);
    if (data.hasMore === true)
        lines.push(`next offset: ${String(data.nextOffset)}`);
    for (const backup of backups) {
        const size = typeof backup.size === 'number' ? ` | ${formatBytes(backup.size)}` : '';
        lines.push(`- ${String(backup.createdAt)} | ${String(backup.backupId)} | ${String(backup.operation)} | ${String(backup.kind)} | ${String(backup.targetPath)}${size}`);
    }
    if (backups.length === 0) {
        lines.push(total === 0 ? 'No matching backups were found.' : `No backups at offset ${offset}; ${total} matching backup(s) exist in total.`);
    }
    lines.push('To restore one, preview with music_preview_changes using rollback: { backupId } and confirm that preview.');
    for (const warning of value.warnings)
        lines.push(`! ${warning}`);
    return [{ type: 'text', text: lines.join('\n') }];
}
export function listBackupsTool(runtime) {
    return defineMusicTool({
        name: 'music_list_backups',
        description: 'List recent write and rollback backups, newest first, with the backup ids needed to preview a rollback. Read-only; pass file to focus on one audio file and its .lrc sidecar, and use limit/offset to page older backups.',
        parameters: objectSchema({
            file: stringSchema('Optional audio or .lrc path to filter backups for; audio paths also match their same-name .lrc sidecar.'),
            limit: integerSchema('Maximum backups to return, 1-100. Defaults to 20.'),
            offset: integerSchema('Zero-based offset into matching backups, newest first. Defaults to 0.'),
        }),
        render: renderBackups,
        async execute(args, exec) {
            const limit = integerInRange(args.limit, 'limit', 20, { min: 1, max: 100 });
            const offset = integerInRange(args.offset, 'offset', 0, { min: 0 });
            let filter;
            if (args.file !== undefined) {
                const raw = optionalNonEmptyString(args.file, 'file');
                if (raw === undefined)
                    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'file must be a non-empty string');
                if (raw.includes('\0'))
                    throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'file path contains a NUL byte');
                const cwd = await cwdFor(runtime, exec);
                const absolute = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);
                const extension = extname(absolute).toLowerCase();
                const targets = extension === '.lrc' || !AUDIO_READ_EXTENSIONS.has(extension)
                    ? [absolute]
                    : [absolute, sidecarPath(absolute)];
                filter = { file: absolute, targets };
            }
            const { manifests: all, unreadable, rootError } = await runtime.backups.listDetailed();
            const filterTargets = filter?.targets;
            const matched = filterTargets === undefined
                ? all
                : all.filter(manifest => filterTargets.some(target => sameTargetPath(manifest.sourcePath, target)));
            const backups = matched.slice(offset, offset + limit).map(manifest => ({
                backupId: manifest.id,
                targetPath: manifest.sourcePath,
                kind: manifest.kind,
                operation: manifest.operation,
                createdAt: manifest.createdAt,
                size: manifest.size,
                sha256: manifest.sha256,
            }));
            const nextOffset = offset + backups.length < matched.length ? offset + backups.length : null;
            const warnings = rootError !== undefined
                ? [`backup root is unreadable: ${rootError}`]
                : unreadable === 0
                    ? []
                    : [`${unreadable} backup folder(s) are unreadable and were skipped; inspect the backup directory manually if needed.`];
            return ok({
                backups,
                total: matched.length,
                totalStored: all.length,
                returned: backups.length,
                offset,
                nextOffset,
                hasMore: nextOffset !== null,
                ...filter === undefined ? {} : { filter },
            }, warnings);
        },
    });
}
//# sourceMappingURL=backups.js.map