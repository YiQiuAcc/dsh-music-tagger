import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ErrorCodes } from './constants.js';
import { MusicError } from './errors.js';
export async function ensureDirectory(path) {
    await mkdir(path, { recursive: true });
}
function temporarySibling(path) {
    return join(dirname(path), `.${randomBytes(8).toString('hex')}.music-tagger.tmp`);
}
/** Write bytes or UTF-8 text via a same-directory temporary file, fsync, and rename. */
export async function writeFileAtomic(path, data, options = {}) {
    const temporary = temporarySibling(path);
    let handle;
    try {
        handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, options.mode ?? 0o644);
        await handle.writeFile(data);
        await handle.sync();
        await handle.close();
        handle = undefined;
        await rename(temporary, path);
    }
    catch (error) {
        await handle?.close().catch(() => { });
        await rm(temporary, { force: true }).catch(() => { });
        throw new MusicError(ErrorCodes.WRITE_FAILED, `atomic write failed for ${path}`, { cause: error, details: { path } });
    }
}
/** Copy a file via a same-directory temporary file, fsync, and rename. */
export async function copyFileAtomic(source, target) {
    const temporary = temporarySibling(target);
    try {
        await copyFile(source, temporary);
        const sourceInfo = await stat(source);
        const handle = await open(temporary, 'r+');
        try {
            await handle.sync().catch(() => { });
        }
        finally {
            await handle.close();
        }
        await rename(temporary, target);
        await utimes(target, sourceInfo.atime, sourceInfo.mtime).catch(() => { });
    }
    catch (error) {
        await rm(temporary, { force: true }).catch(() => { });
        throw new MusicError(ErrorCodes.WRITE_FAILED, `atomic copy failed for ${target}`, { cause: error, details: { target } });
    }
}
export async function readUtf8(path, maxBytes = 1024 * 1024) {
    const info = await stat(path);
    if (info.size > maxBytes) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `text file is larger than ${maxBytes} bytes`, {
            details: { path, size: info.size },
        });
    }
    return await readFile(path, 'utf8');
}
export async function readBytesLimited(path, maxBytes) {
    const info = await stat(path);
    if (info.size > maxBytes) {
        throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `file is larger than ${maxBytes} bytes`, {
            details: { path, size: info.size },
        });
    }
    return await readFile(path);
}
/** Buffer an async byte stream into memory up to `maxBytes`. */
export async function readStreamLimited(stream, maxBytes) {
    const chunks = [];
    let total = 0;
    for await (const chunk of stream) {
        total += chunk.byteLength;
        if (total > maxBytes) {
            throw new MusicError(ErrorCodes.INVALID_ARGUMENT, `response exceeds the ${maxBytes}-byte limit`, {
                details: { maxBytes },
            });
        }
        chunks.push(chunk);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}
export async function exists(path) {
    try {
        await stat(path);
        return true;
    }
    catch {
        return false;
    }
}
export async function writeJson(path, value) {
    await ensureDirectory(dirname(path));
    await writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}
//# sourceMappingURL=fs-utils.js.map