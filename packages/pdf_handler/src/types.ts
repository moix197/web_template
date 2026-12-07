import type { ConfigLiteral, DataRecord } from '@moix197/helpers';

/**
 * Transform types for extracted values
 */
export type TransformType =
    | 'trim'
    | 'parseDate'
    | 'parseNumber'
    | 'uppercase'
    | 'lowercase'
    | 'slugify'
    | 'none';

/**
 * Extraction pattern for a single field
 */
export interface ExtractionPattern {
    /** Human-readable label for this field */
    label: string;

    /** Regex pattern to extract the value */
    pattern: RegExp | string;

    /** Target field path (e.g., "title" or "weddings.eventDate") */
    targetField: string;

    /** Optional: Related category for nested updates */
    relatedCategory?: string;

    /** Optional: Related field path within the category */
    relatedField?: string;

    /** Optional: Transform to apply to extracted value */
    transform?: TransformType;

    /** Optional: Default value if pattern doesn't match */
    defaultValue?: ConfigLiteral;

    /** Optional: Make this field required (throw error if not found) */
    required?: boolean;
}

/**
 * Result of a single pattern extraction
 */
export interface ExtractedValue {
    /** The pattern label */
    label: string;

    /** The extracted raw value (before transform) */
    rawValue: string | null;

    /** The transformed value (after transform) */
    /** A string, number, Date or the pattern's default value; null when nothing matched. */
    value: unknown;

    /** Target field path */
    targetField: string;

    /** Whether the pattern matched */
    matched: boolean;

    /** Optional: Related category */
    relatedCategory?: string;

    /** Optional: Related field */
    relatedField?: string;
}

/**
 * Complete extraction result
 */
export interface ExtractionResult {
    /** Extracted values for the main item */
    mainItem: DataRecord;

    /** Extracted values grouped by related category */
    relatedItems: Record<string, DataRecord>;

    /** Array of all extraction details */
    extractedValues: ExtractedValue[];

    /** Optional: Raw PDF text for debugging */
    rawText?: string;

    /** Any errors encountered during extraction */
    errors: string[];
}

/**
 * Options for PDF extraction
 */
export interface ExtractionOptions {
    /** Whether to include raw PDF text in result */
    includeRawText?: boolean;

    /** Whether to throw on required field missing */
    throwOnRequiredMissing?: boolean;

    /** Maximum text length to process (prevent memory issues) */
    maxTextLength?: number;
}

/**
 * PDF parse result (from pdf-parse-new)
 */
export interface PDFParseResult {
    text: string;
    numpages: number;
    numrender: number;
    /** Raw document info/metadata as returned by pdf-parse-new (untyped by the library). */
    info: unknown;
    metadata: unknown;
    version?: string;
}
