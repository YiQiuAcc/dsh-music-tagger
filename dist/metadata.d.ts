import type { MetadataField } from './constants.js';
import type { FieldChange, TrackInfo } from './types.js';
export type MetadataValue = string | string[] | number | null;
/** Validate and normalize a model-supplied metadata patch object. */
export declare function normalizeMetadataInput(input: unknown): {
    fields: MetadataField[];
    values: Partial<Record<MetadataField, MetadataValue>>;
};
export declare function currentMetadataValue(info: TrackInfo, field: MetadataField): unknown;
/** Compute per-field diffs between current track metadata and a normalized patch. */
export declare function metadataChanges(info: TrackInfo, fields: readonly MetadataField[], values: Partial<Record<MetadataField, MetadataValue>>): FieldChange[];
/** Map a language name or ISO 639-1/2 code to an ID3 three-letter language code. */
export declare function languageCode(input: string | undefined, fallback?: string): string;
//# sourceMappingURL=metadata.d.ts.map