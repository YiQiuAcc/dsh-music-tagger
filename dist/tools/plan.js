import { applyPlan, applyMetadata, embedCover, embedLyrics, rollbackChanges, } from '../apply.js';
import { ErrorCodes, LYRICS_LAYOUTS, LYRICS_OUTPUTS, PROVIDER_NAMES } from '../constants.js';
import { MusicError } from '../errors.js';
import { previewChanges } from '../planner.js';
import { cwdFor } from '../runtime.js';
import { LYRICS_LINES_SCHEMA, arraySchema, booleanSchema, defineMusicTool, objectSchema, ok, renderEnvelope, stringSchema, } from './common.js';
function nullableString(description) {
    return {
        oneOf: [
            { type: 'string', description },
            { type: 'null', description: 'Clear this field.' },
        ],
    };
}
function nullableInteger(description) {
    return {
        oneOf: [
            { type: 'integer', description },
            { type: 'null', description: 'Clear this field.' },
        ],
    };
}
function nullableStrings(description) {
    return {
        oneOf: [
            { type: 'array', description, items: { type: 'string' } },
            { type: 'null', description: 'Clear this field.' },
        ],
    };
}
const METADATA_SCHEMA = objectSchema({
    title: nullableString('Title.'),
    artist: nullableString('Artist.'),
    artists: nullableStrings('All artists.'),
    album: nullableString('Album.'),
    albumartist: nullableString('Album artist.'),
    albumartists: nullableStrings('All album artists.'),
    date: nullableString('Release date as YYYY, YYYY-MM, or YYYY-MM-DD.'),
    year: nullableInteger('Release year; cannot be combined with date.'),
    trackNo: nullableInteger('Track number.'),
    trackTotal: nullableInteger('Total tracks.'),
    diskNo: nullableInteger('Disc number.'),
    diskTotal: nullableInteger('Total discs.'),
    genre: nullableStrings('Genres.'),
    composer: nullableString('Composer.'),
    comment: nullableString('Comment.'),
    copyright: nullableString('Copyright.'),
    label: nullableString('Label.'),
    isrc: nullableString('ISRC.'),
    bpm: nullableInteger('Beats per minute.'),
}, [], 'Fields to update. Omit a field to leave it unchanged; pass null to clear it.');
const LYRICS_SCHEMA = objectSchema({
    lines: LYRICS_LINES_SCHEMA,
    output: stringSchema('Write target: embedded tags, sidecar .lrc, or both. Defaults to both.', { enumValues: LYRICS_OUTPUTS }),
    layout: stringSchema('Line layout: original, translation, bilingual, or merged. Defaults to original.', { enumValues: LYRICS_LAYOUTS }),
    language: stringSchema('Three-letter or common language code for embedded lyrics (e.g. "zho" or "zh").'),
    descriptor: stringSchema('Lyrics descriptor stored in embedded tags.'),
}, ['lines']);
const COVER_SCHEMA = objectSchema({
    source: objectSchema({
        provider: stringSchema('Cover provider.', { enumValues: PROVIDER_NAMES.cover }),
        releaseId: stringSchema('Provider-specific release id.'),
    }, ['provider', 'releaseId']),
    path: stringSchema('Local PNG/JPEG/WebP image path. Provide either source or path.'),
}, [], 'Selected cover source or local image.');
const ROLLBACK_SCHEMA = objectSchema({
    backupId: stringSchema('Backup id from music_list_backups or a prior write/rollback result.'),
}, ['backupId']);
const CHANGE_SCHEMA = objectSchema({
    file: stringSchema('Target audio file. Each file may appear only once per preview.'),
    metadata: METADATA_SCHEMA,
    lyrics: LYRICS_SCHEMA,
    cover: COVER_SCHEMA,
    rollback: ROLLBACK_SCHEMA,
}, ['file']);
function summarizePlan(plan) {
    return {
        plan_id: plan.id,
        created_at: plan.createdAt,
        expires_at: plan.expiresAt,
        actions: plan.actions.map(action => ({
            action_id: action.id,
            file: action.displayPath,
            status: action.status,
            appliedOperations: action.appliedOperations,
            backup_required: action.targets.length > 0,
            targets: action.targets.map(target => ({
                path: target.path,
                role: target.role,
                base: {
                    exists: target.base.exists,
                    size: target.base.size,
                    sha256: target.base.sha256,
                },
            })),
            warnings: action.warnings,
            operations: {
                ...action.operations.metadata === undefined ? {} : {
                    metadata: {
                        supported: action.operations.metadata.supported,
                        reason: action.operations.metadata.reason,
                        noop: action.operations.metadata.noop,
                        fields: action.operations.metadata.fields,
                        remainingFields: action.operations.metadata.fields.filter(field => !(action.appliedMetadataFields ?? []).includes(field)),
                        changes: action.operations.metadata.changes,
                    },
                },
                ...action.operations.lyrics === undefined ? {} : {
                    lyrics: {
                        supported: action.operations.lyrics.supported,
                        reason: action.operations.lyrics.reason,
                        noop: action.operations.lyrics.noop,
                        output: action.operations.lyrics.output,
                        layout: action.operations.lyrics.layout,
                        language: action.operations.lyrics.language,
                        lrcPath: action.operations.lyrics.lrcPath,
                        lineCount: action.operations.lyrics.lines.length,
                        lines: action.operations.lyrics.lines,
                        changes: action.operations.lyrics.changes,
                    },
                },
                ...action.operations.cover === undefined ? {} : {
                    cover: {
                        supported: action.operations.cover.supported,
                        reason: action.operations.cover.reason,
                        noop: action.operations.cover.noop,
                        path: action.operations.cover.cover.path,
                        mediaType: action.operations.cover.cover.mediaType,
                        width: action.operations.cover.cover.width,
                        height: action.operations.cover.cover.height,
                        bytes: action.operations.cover.cover.bytes,
                        sha256: action.operations.cover.cover.sha256,
                        source: action.operations.cover.cover.source,
                        isMock: action.operations.cover.cover.isMock,
                        changes: action.operations.cover.changes,
                    },
                },
                ...action.operations.rollback === undefined ? {} : {
                    rollback: {
                        supported: action.operations.rollback.supported,
                        noop: action.operations.rollback.noop,
                        backupId: action.operations.rollback.backupId,
                        sourcePath: action.operations.rollback.sourcePath,
                        targetPath: action.operations.rollback.targetPath,
                        kind: action.operations.rollback.kind,
                        changes: action.operations.rollback.changes,
                    },
                },
            },
        })),
    };
}
function compactText(raw) {
    return raw.length > 240 ? `${raw.slice(0, 240)}… (${raw.length} chars)` : raw;
}
function changeSummary(before, after) {
    const left = JSON.stringify(before) ?? 'undefined';
    const right = JSON.stringify(after) ?? 'undefined';
    if (left.length <= 240 && right.length <= 240)
        return [left, right];
    let difference = 0;
    while (difference < left.length && difference < right.length && left[difference] === right[difference])
        difference += 1;
    if (left.length > 240 && right.length > 240 && difference >= 240) {
        const start = Math.max(0, difference - 80);
        const end = start + 240;
        return [
            `…${left.slice(start, Math.min(left.length, end))}… (${left.length} chars, differs at ${difference})`,
            `…${right.slice(start, Math.min(right.length, end))}… (${right.length} chars, differs at ${difference})`,
        ];
    }
    return [compactText(left), compactText(right)];
}
function renderPlan(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const actions = Array.isArray(data.actions) ? data.actions : [];
    const unsupported = actions.filter(action => {
        const operations = action.operations;
        return Object.values(operations ?? {}).some(operation => operation.supported === false);
    }).length;
    const lines = [
        `PLAN ${String(data.plan_id ?? '')} (expires ${String(data.expires_at ?? '')})`,
        `Preview only — no audio or lyrics file has been modified. ${actions.length} action(s)${unsupported > 0 ? `, ${unsupported} with unsupported operations` : ''}.`,
    ];
    for (const action of actions) {
        lines.push(`Action ${String(action.action_id ?? '')}: ${String(action.file ?? '')}`);
        const operations = action.operations;
        const metadata = operations?.metadata;
        if (metadata !== undefined) {
            lines.push(`  metadata: ${metadata.supported === true ? metadata.noop === true ? 'no change' : 'will update' : `UNSUPPORTED — ${String(metadata.reason)}`}`);
            for (const change of Array.isArray(metadata.changes) ? metadata.changes : []) {
                const [before, after] = changeSummary(change.before, change.after);
                lines.push(`    - ${String(change.field)}: ${before} → ${after}`);
            }
        }
        const lyrics = operations?.lyrics;
        if (lyrics !== undefined) {
            const lyricLines = Array.isArray(lyrics.lines) ? lyrics.lines : [];
            lines.push(`  lyrics: ${lyrics.supported === true ? lyrics.noop === true ? 'no change' : `will write ${String(lyrics.output)} (${String(lyrics.layout)}, ${String(lyrics.lineCount ?? lyricLines.length)} lines)` : `UNSUPPORTED — ${String(lyrics.reason)}`}`);
            lines.push(`    sidecar: ${String(lyrics.lrcPath)}`);
            const previewLimit = actions.length <= 2 ? 12 : actions.length <= 5 ? 8 : 4;
            for (const line of lyricLines.slice(0, previewLimit)) {
                lines.push(`    ${typeof line.timestampMs === 'number' ? `[${line.timestampMs}ms] ` : ''}${String(line.text)}${typeof line.translation === 'string' ? ` → ${line.translation}` : ''}`);
            }
            if (lyricLines.length > previewLimit) {
                lines.push(`    … ${lyricLines.length - previewLimit} more of ${lyricLines.length} planned lines`);
            }
        }
        const cover = operations?.cover;
        if (cover !== undefined) {
            lines.push(`  cover: ${cover.supported === true ? cover.noop === true ? 'no change' : `will embed ${String(cover.mediaType)} ${String(cover.width)}x${String(cover.height)}` : `UNSUPPORTED — ${String(cover.reason)}`}`);
            lines.push(`    cache: ${String(cover.path)}`);
        }
        const rollback = operations?.rollback;
        if (rollback !== undefined) {
            lines.push(`  rollback: ${rollback.noop === true ? 'no change' : `will restore ${String(rollback.kind)} from ${String(rollback.backupId)}`}`);
            lines.push(`    target: ${String(rollback.targetPath)}`);
        }
        for (const warning of Array.isArray(action.warnings) ? action.warnings : [])
            lines.push(`  ! ${warning}`);
    }
    for (const warning of value.warnings)
        lines.push(`! ${warning}`);
    return [{ type: 'text', text: lines.join('\n') }];
}
function renderApply(value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const backups = Array.isArray(data.backups) ? data.backups : [];
    const lines = [
        `${data.noop === true ? 'No change needed' : 'Applied'}: ${String(data.operation ?? '')} on ${String(data.file ?? '')}`,
        `Plan ${String(data.planId ?? '')} / action ${String(data.actionId ?? '')}; action status: ${String(data.status ?? '')}`,
    ];
    for (const backup of backups)
        lines.push(`backup ${String(backup.backupId)} (${String(backup.kind)}) for ${String(backup.targetPath)}`);
    lines.push(`verification: ${JSON.stringify(data.verification)}`);
    for (const warning of value.warnings)
        lines.push(`! ${warning}`);
    return [{ type: 'text', text: lines.join('\n') }];
}
function renderApplyPlan(_args, value) {
    if (!value.ok)
        return renderEnvelope(value);
    const data = value.data ?? {};
    const actions = Array.isArray(data.actions) ? data.actions : [];
    const counts = (data.counts ?? {});
    const scope = (data.scope ?? {});
    const count = (key) => Number(counts[key] ?? 0);
    const actionScope = scope.actionIds === 'all' || scope.actionIds === undefined
        ? 'all actions'
        : `${Array.isArray(scope.actionIds) ? scope.actionIds.length : 0} selected action(s)`;
    const operationScope = scope.operations === 'all' || scope.operations === undefined
        ? 'all operations'
        : Array.isArray(scope.operations) ? scope.operations.join(', ') : String(scope.operations);
    const lines = [
        `Plan ${String(data.planId ?? '')}: ${String(data.status ?? 'unknown')}`,
        `Scope: ${actionScope}; operations: ${operationScope}.`,
        `This call: ${count('appliedOperations')} operation(s) applied, ${count('noopOperations')} no-op, ${count('failedActions')} failed action(s), ${count('skippedOperations')} skipped operation(s).`,
        `Plan state: ${count('planPendingActions')} pending action(s), ${count('planFailedActions')} failed action(s), ${count('planUnsupportedOperations')} unsupported operation(s).`,
    ];
    const failures = actions.flatMap(action => (Array.isArray(action.failed) ? action.failed : []).map(failure => ({
        actionId: String(action.actionId ?? ''),
        file: String(action.file ?? ''),
        failure,
    })));
    if (failures.length > 0) {
        lines.push('Failures:');
        for (const { actionId, file, failure } of failures) {
            const backupIds = Array.isArray(failure.backupIds) ? failure.backupIds : [];
            const details = failure.details !== null && typeof failure.details === 'object' && Object.keys(failure.details).length > 0
                ? ` details=${JSON.stringify(failure.details)}`
                : '';
            lines.push(`- ${actionId} (${file}) ${String(failure.operation ?? 'action')}: [${String(failure.code)}] ${String(failure.message)}${details}${backupIds.length > 0 ? ` | backups: ${backupIds.join(', ')}` : ''}`);
        }
    }
    for (const action of actions) {
        const applied = Array.isArray(action.applied) ? action.applied : [];
        const skipped = Array.isArray(action.skipped) ? action.skipped : [];
        if (applied.length > 0) {
            const parts = applied.map(entry => {
                const backupIds = Array.isArray(entry.backupIds) ? entry.backupIds : [];
                return `${String(entry.operation)}${entry.noop === true ? ' (no change)' : ''}${backupIds.length > 0 ? ` (${backupIds.length} backup)` : ''}`;
            });
            lines.push(`Applied ${String(action.actionId)}: ${String(action.file)} — ${parts.join('; ')}`);
        }
        if (skipped.length > 0 && applied.length === 0 && (Array.isArray(action.failed) ? action.failed.length : 0) === 0) {
            lines.push(`Skipped ${String(action.actionId)}: ${String(action.file)} — ${skipped.map(entry => `${String(entry.operation ?? 'action')}: ${String(entry.reason)}`).join('; ')}`);
        }
        else if (skipped.length > 0) {
            lines.push(`  skipped: ${skipped.map(entry => `${String(entry.operation ?? 'action')}: ${String(entry.reason)}`).join('; ')}`);
        }
    }
    const warnings = Array.isArray(data.warnings) ? data.warnings : value.warnings;
    for (const warning of [...new Set(warnings)])
        lines.push(`! ${warning}`);
    if (data.status === 'completed') {
        lines.push('All planned operations are complete; no further apply calls are needed.');
    }
    else {
        if (count('planFailedActions') > 0) {
            lines.push('Next: failed actions need a new preview after re-reading the file; do not retry them on this plan.');
        }
        if (count('planUnsupportedOperations') > 0) {
            lines.push('Next: unsupported operations were not written; create a new preview with a supported format or output.');
        }
        if (count('planPendingActions') > 0) {
            if (count('planFailedActions') === 0 && count('planUnsupportedOperations') === 0) {
                lines.push('Next: pending actions are outside this call scope or not yet approved; apply them only after the user approves the remaining preview.');
            }
            else {
                lines.push('Next: other pending actions remain; handle them with a separate approved apply or a new preview.');
            }
        }
    }
    if (count('appliedOperations') > 0) {
        lines.push('Backups: use music_list_backups to find backup ids before previewing a rollback.');
    }
    return [{ type: 'text', text: lines.join('\n') }];
}
function applyTool(options) {
    return defineMusicTool({
        name: options.name,
        description: options.description,
        fallbackCode: options.fallbackCode,
        parameters: objectSchema({
            plan_id: stringSchema('Plan id from music_preview_changes.'),
            action_id: stringSchema('Action id from that plan.'),
            confirm: booleanSchema('Must be true only after explicit user approval of this preview.'),
            ...options.operation === 'metadata' ? {
                fields: arraySchema(stringSchema('Metadata field to apply.'), 'Optional subset of fields from the planned metadata change.'),
            } : {},
        }, ['plan_id', 'action_id', 'confirm']),
        render: (_args, value) => renderApply(value),
        async execute(args, exec) {
            const result = await options.run({
                planId: args.plan_id,
                actionId: args.action_id,
                confirm: args.confirm,
                signal: exec.signal,
                ...args.fields === undefined ? {} : { fields: args.fields },
            });
            const status = result.status === 'applied' && result.warnings.length === 0 ? 'success' : 'partial';
            return ok({ ...result }, result.warnings, status);
        },
    });
}
export function previewChangesTool(runtime) {
    return defineMusicTool({
        name: 'music_preview_changes',
        description: 'Create an expiring change plan for metadata, lyrics, cover art, or rollback from current file bytes. Writes only the cover cache; never modifies audio or `.lrc` files. After the user approves this exact preview, call music_apply_plan once to execute it, or use the per-operation tools for finer control.',
        fallbackCode: ErrorCodes.INVALID_ARGUMENT,
        parameters: objectSchema({
            changes: arraySchema(CHANGE_SCHEMA, 'One entry per file; combine metadata, lyrics, and cover for the same file into one entry.'),
        }, ['changes']),
        render: renderPlan,
        async execute(args, exec) {
            if (!Array.isArray(args.changes))
                throw new MusicError(ErrorCodes.INVALID_ARGUMENT, 'changes must be an array');
            const cwd = await cwdFor(runtime, exec);
            const plan = await previewChanges(args.changes, {
                config: runtime.config,
                plans: runtime.plans,
                backups: runtime.backups,
                providers: runtime.providers,
            }, { cwd, signal: exec.signal });
            const unsupported = plan.actions.some(action => Object.values(action.operations).some(operation => operation?.supported === false));
            const hasWarnings = plan.warnings.length > 0 || plan.actions.some(action => action.warnings.length > 0);
            return ok({ ...summarizePlan(plan), note: 'Preview only: no audio or lyrics file has been modified.' }, plan.warnings, unsupported || hasWarnings ? 'partial' : 'success');
        },
    });
}
export function applyPlanTool(runtime) {
    return defineMusicTool({
        name: 'music_apply_plan',
        description: 'Apply planned operations in one call after the user explicitly approves this preview (`confirm: true`). Defaults to all pending operations in the plan; narrow with action_ids or operations. Each action is independent, no-op items finish without writing, and a failed action is reported while other actions continue. Results separate this call\'s counts from whole-plan state and give next steps.',
        fallbackCode: ErrorCodes.WRITE_FAILED,
        parameters: objectSchema({
            plan_id: stringSchema('Plan id from music_preview_changes.'),
            confirm: booleanSchema('Must be true only after explicit user approval of this preview.'),
            action_ids: arraySchema(stringSchema('Action id from that plan.'), 'Optional subset of actions to process. Defaults to every pending action.'),
            operations: arraySchema(stringSchema('Operation kind to apply.', { enumValues: ['metadata', 'lyrics', 'cover', 'rollback'] }), 'Optional subset of operations to apply. Defaults to every pending supported operation.'),
        }, ['plan_id', 'confirm']),
        render: (_args, value) => renderApplyPlan(_args, value),
        async execute(args, exec) {
            const result = await applyPlan({ config: runtime.config, plans: runtime.plans, backups: runtime.backups }, {
                planId: args.plan_id,
                confirm: args.confirm,
                ...args.action_ids === undefined ? {} : { actionIds: args.action_ids },
                ...args.operations === undefined ? {} : { operations: args.operations },
                signal: exec.signal,
            });
            const status = result.status === 'completed' && result.warnings.length === 0 ? 'success' : 'partial';
            return ok({ ...result }, result.warnings, status);
        },
    });
}
export function applyMetadataTool(runtime) {
    return applyTool({
        name: 'music_apply_metadata',
        description: 'Apply planned metadata fields from a previewed action after explicit user confirmation (`confirm: true`). Pass `fields` to apply only a subset; the remaining fields stay pending in the plan. Backs up the target, writes atomically, and re-reads tags to verify.',
        operation: 'metadata',
        fallbackCode: ErrorCodes.WRITE_FAILED,
        run: input => applyMetadata({ config: runtime.config, plans: runtime.plans, backups: runtime.backups }, input),
    });
}
export function embedLyricsTool(runtime) {
    return applyTool({
        name: 'music_embed_lyrics',
        description: 'Write planned lyrics to embedded tags, sidecar `.lrc`, or both after explicit user confirmation (`confirm: true`). Backs up targets, writes atomically, and re-parses to verify. Prefer music_apply_plan when the whole preview was approved.',
        operation: 'lyrics',
        fallbackCode: ErrorCodes.WRITE_FAILED,
        run: input => embedLyrics({ config: runtime.config, plans: runtime.plans, backups: runtime.backups }, input),
    });
}
export function embedCoverTool(runtime) {
    return applyTool({
        name: 'music_embed_cover',
        description: 'Embed the cached cover from a previewed action after explicit user confirmation (`confirm: true`). Verifies cache digest before writing and stored picture digest afterward. Prefer music_apply_plan when the whole preview was approved.',
        operation: 'cover',
        fallbackCode: ErrorCodes.WRITE_FAILED,
        run: input => embedCover({ config: runtime.config, plans: runtime.plans, backups: runtime.backups }, input),
    });
}
export function rollbackTool(runtime) {
    return applyTool({
        name: 'music_rollback_changes',
        description: 'Restore a target file from a previewed rollback action after explicit user confirmation (`confirm: true`). Verifies manifest, target identity, and payload digest, and creates a pre-rollback backup. Find backup ids with music_list_backups.',
        operation: 'rollback',
        fallbackCode: ErrorCodes.ROLLBACK_FAILED,
        run: input => rollbackChanges({ config: runtime.config, plans: runtime.plans, backups: runtime.backups }, input),
    });
}
//# sourceMappingURL=plan.js.map