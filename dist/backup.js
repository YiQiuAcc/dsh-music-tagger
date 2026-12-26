import { lstat, readdir, readFile, rm, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { ErrorCodes } from './constants.js';
import { MusicError } from './errors.js';
import { copyFileAtomic, ensureDirectory, exists, writeJson, } from './fs-utils.js';
import { fingerprint, sha256File } from './hash.js';
import { uniqueId } from './utils.js';
const BACKUP_ID = /^b-[a-z0-9-]+$/;
function backupError(message, cause, details) {
    return new MusicError(ErrorCodes.BACKUP_FAILED, message, { cause, details });
}
function comparable(path) {
    return process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
}
export function sameTargetPath(left, right) {
    return comparable(left) === comparable(right);
}
function validateManifest(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('backup manifest is not an object');
    }
    const record = value;
    for (const key of ['id', 'kind', 'sourcePath', 'originalName', 'createdAt', 'operation', 'planId', 'actionId']) {
        if (typeof record[key] !== 'string')
            throw new Error(`backup manifest is missing ${key}`);
    }
    if (record.kind !== 'file' && record.kind !== 'absent') {
        throw new Error('backup manifest has invalid kind');
    }
    if (record.kind === 'file') {
        const payload = record.payloadRelativePath;
        if (typeof payload !== 'string' || payload.length === 0 || basename(payload) !== payload || payload === '.' || payload === '..') {
            throw new Error('backup manifest has invalid payloadRelativePath');
        }
        if (typeof record.sha256 !== 'string' || record.sha256.length === 0) {
            throw new Error('backup manifest is missing sha256');
        }
        if (record.size !== null && (typeof record.size !== 'number' || !Number.isFinite(record.size))) {
            throw new Error('backup manifest has invalid size');
        }
    }
    return value;
}
/** Per-operation backup store with manifest and SHA-256 verification. */
export class BackupStore {
    root;
    constructor(root) {
        this.root = root;
    }
    directory(id) {
        if (!BACKUP_ID.test(id))
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `invalid backup id: ${id}`);
        return join(this.root, id);
    }
    /**
     * Back up an existing file or record an `absent` tombstone when the target did
     * not exist prior to the operation (for example a newly created `.lrc` sidecar).
     */
    async create(targetPath, meta) {
        const id = uniqueId('b-');
        const directory = join(this.root, id);
        const resolvedTarget = resolve(targetPath);
        try {
            const sourceInfo = await lstat(resolvedTarget).catch(() => undefined);
            const kind = sourceInfo?.isFile() === true ? 'file' : 'absent';
            const originalName = basename(resolvedTarget);
            const payloadRelativePath = kind === 'file' ? `payload${extname(originalName) || '.bin'}` : null;
            const manifest = {
                id,
                kind,
                sourcePath: resolvedTarget,
                originalName,
                createdAt: new Date().toISOString(),
                size: kind === 'file' ? sourceInfo.size : null,
                sha256: kind === 'file' ? await sha256File(resolvedTarget) : null,
                mtimeMs: kind === 'file' ? sourceInfo.mtimeMs : null,
                operation: meta.operation,
                planId: meta.planId,
                actionId: meta.actionId,
                payloadRelativePath,
            };
            await ensureDirectory(directory);
            if (kind === 'file') {
                const payloadPath = join(directory, payloadRelativePath);
                await copyFileAtomic(resolvedTarget, payloadPath);
                const copied = await fingerprint(payloadPath);
                if (!copied.exists || copied.sha256 !== manifest.sha256) {
                    throw new Error('backup verification failed after copy');
                }
            }
            await writeJson(join(directory, 'manifest.json'), manifest);
            return { backupId: id, targetPath: resolvedTarget, kind, operation: meta.operation, manifest };
        }
        catch (error) {
            await rm(directory, { recursive: true, force: true }).catch(() => { });
            throw backupError(`could not back up ${targetPath}`, error, { targetPath });
        }
    }
    async manifest(id) {
        const path = join(this.directory(id), 'manifest.json');
        try {
            return validateManifest(JSON.parse(await readFile(path, 'utf8')));
        }
        catch (error) {
            throw new MusicError(ErrorCodes.ROLLBACK_FAILED, `backup ${id} is missing or unreadable`, {
                cause: error,
                details: { backupId: id },
            });
        }
    }
    /** Verify backup manifest, target identity, payload existence, size, and SHA-256. */
    async verify(id, targetPath) {
        const manifest = await this.manifest(id);
        if (!sameTargetPath(manifest.sourcePath, targetPath)) {
            throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'backup belongs to a different target file', {
                details: { backupId: id, backupSource: manifest.sourcePath, targetPath },
            });
        }
        if (manifest.kind === 'file') {
            const payloadPath = join(this.directory(id), manifest.payloadRelativePath);
            if (!await exists(payloadPath)) {
                throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'backup payload is missing', { details: { backupId: id } });
            }
            const info = await stat(payloadPath);
            if (manifest.size !== null && info.size !== manifest.size) {
                throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'backup payload size does not match its manifest', {
                    details: { backupId: id, expected: manifest.size, actual: info.size },
                });
            }
            const digest = await sha256File(payloadPath);
            if (digest !== manifest.sha256) {
                throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'backup payload digest does not match its manifest', {
                    details: { backupId: id },
                });
            }
        }
        return manifest;
    }
    /** Restore a verified backup onto its original `targetPath`. */
    async restore(id, targetPath) {
        const manifest = await this.verify(id, targetPath);
        if (manifest.kind === 'absent') {
            await rm(targetPath, { force: true });
            return manifest;
        }
        const payloadPath = join(this.directory(id), manifest.payloadRelativePath);
        try {
            await copyFileAtomic(payloadPath, targetPath);
        }
        catch (error) {
            throw new MusicError(ErrorCodes.ROLLBACK_FAILED, `could not restore ${targetPath}`, {
                cause: error,
                details: { backupId: id, targetPath },
            });
        }
        const restored = await fingerprint(targetPath);
        if (!restored.exists || restored.sha256 !== manifest.sha256) {
            throw new MusicError(ErrorCodes.ROLLBACK_FAILED, 'restored file does not match the backup digest', {
                details: { backupId: id, targetPath },
            });
        }
        return manifest;
    }
    /** List valid backup manifests newest first and count unreadable backup folders. */
    async listDetailed() {
        let entries;
        try {
            entries = await readdir(this.root);
        }
        catch (error) {
            const code = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
            if (code === 'ENOENT')
                return { manifests: [], unreadable: 0 };
            return {
                manifests: [],
                unreadable: 0,
                rootError: error instanceof Error ? error.message : String(error),
            };
        }
        const manifests = [];
        let unreadable = 0;
        for (const entry of entries) {
            if (!BACKUP_ID.test(entry))
                continue;
            try {
                manifests.push(await this.manifest(entry));
            }
            catch {
                unreadable += 1;
            }
        }
        manifests.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
        return { manifests, unreadable };
    }
    /** List valid backup manifests newest first; unreadable entries are skipped. */
    async list() {
        return (await this.listDetailed()).manifests;
    }
    /**
     * Prune expired or excess backups while keeping IDs referenced by active plans.
     * Failed deletions are skipped so pruning never fails a completed write.
     */
    async prune(options) {
        const now = options.now ?? Date.now();
        const cutoff = now - options.retentionDays * 24 * 60 * 60 * 1000;
        const keep = options.keepIds ?? new Set();
        const manifests = await this.list();
        let removed = 0;
        let retained = 0;
        for (const manifest of manifests) {
            if (keep.has(manifest.id)) {
                retained += 1;
                continue;
            }
            const created = Date.parse(manifest.createdAt);
            const expired = Number.isFinite(created) && created < cutoff;
            const excess = retained >= options.maxBackups;
            if (expired || excess) {
                try {
                    await rm(this.directory(manifest.id), { recursive: true, force: true });
                    removed += 1;
                }
                catch {
                    retained += 1;
                }
            }
            else {
                retained += 1;
            }
        }
        return removed;
    }
}
//# sourceMappingURL=backup.js.map