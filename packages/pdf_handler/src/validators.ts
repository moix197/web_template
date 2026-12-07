import type { ExtractionResult } from './types';

/**
 * Validate extracted data against rules
 * @param result - Extraction result
 * @param validationRules - Optional validation rules (can be extended later)
 * @returns Whether data is valid
 */
export function validateExtractedData(
    result: ExtractionResult,
    validationRules?: unknown
): boolean {
    // Basic validation: check if we have any extracted data
    const hasMainData = Object.keys(result.mainItem).length > 0;
    const hasRelatedData = Object.keys(result.relatedItems).length > 0;

    // Check for critical errors
    const hasCriticalErrors = result.errors.some(err =>
        err.toLowerCase().includes('required')
    );

    return (hasMainData || hasRelatedData) && !hasCriticalErrors;
}

/**
 * Validate that a buffer is a valid PDF
 * Checks PDF magic bytes (header)
 */
export function isValidPdfBuffer(buffer: Buffer): boolean {
    // PDF files start with "%PDF-" (magic bytes)
    if (buffer.length < 5) return false;

    const header = buffer.toString('ascii', 0, 5);
    return header === '%PDF-';
}
