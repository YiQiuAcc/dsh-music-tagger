import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
export async function sha256File(path) {
    const hash = createHash('sha256');
    await new Promise((resolve, reject) => {
        const stream = createReadStream(path);
        stream.on('error', reject);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', resolve);
    });
    return hash.digest('hex');
}
export function sha256Buffer(data) {
    return createHash('sha256').update(data).digest('hex');
}
export async function fingerprint(path) {
    try {
        const info = await stat(path);
        return {
            exists: true,
            size: info.size,
            mtimeMs: info.mtimeMs,
            sha256: await sha256File(path),
            ino: typeof info.ino === 'number' ? info.ino : 0,
            dev: typeof info.dev === 'number' ? info.dev : 0,
        };
    }
    catch (error) {
        if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT') {
            return { exists: false, size: 0, mtimeMs: 0, sha256: '', ino: 0, dev: 0 };
        }
        throw error;
    }
}
export function sameFingerprint(left, right) {
    if (left.exists !== right.exists)
        return false;
    if (!left.exists)
        return true;
    return left.size === right.size && left.sha256 === right.sha256;
}
/** Summary payload included in `PLAN_STATE_MISMATCH` details. */
export function fingerprintSummary(value) {
    return value.exists
        ? { exists: true, size: value.size, mtimeMs: value.mtimeMs, sha256: value.sha256 }
        : { exists: false };
}
//# sourceMappingURL=hash.js.map