import type { DataRecord } from '@moix197/helpers';
import type { ExtractionPattern, ExtractedValue, ExtractionResult, ExtractionOptions } from './types';
import { transformValue } from './transformers';
import { setNestedValue } from '@moix197/helpers';

/**
 * Apply extraction patterns to text
 * @param text - Extracted PDF text
 * @param patterns - Array of extraction patterns
 * @param options - Extraction options
 * @returns Structured extraction result
 */
export function applyExtractionPatterns(
    text: string,
    patterns: readonly ExtractionPattern[],
    options: ExtractionOptions = {}
): ExtractionResult {
    const extractedValues: ExtractedValue[] = [];
    const mainItem: DataRecord = {};
    const relatedItems: Record<string, DataRecord> = {};
    const errors: string[] = [];

    // Enforce max text length to prevent memory issues
    const maxLength = options.maxTextLength || 1_000_000; // 1MB default
    const processedText = text.length > maxLength ? text.substring(0, maxLength) : text;

    for (const pattern of patterns) {
        try {
            const result = extractValueWithPattern(processedText, pattern);
            extractedValues.push(result);

            // If pattern matched or has default value
            if (result.matched || result.value !== null) {
                // Determine if this is a related item or main item
                if (pattern.relatedCategory && pattern.relatedField) {
                    // Related item
                    if (!relatedItems[pattern.relatedCategory]) {
                        relatedItems[pattern.relatedCategory] = {};
                    }
                    // Use setNestedValue to handle dot notation properly
                    setNestedValue(relatedItems[pattern.relatedCategory], pattern.relatedField, result.value);
                } else {
                    // Main item - use setNestedValue to handle dot notation properly
                    setNestedValue(mainItem, pattern.targetField, result.value);
                }
            } else if (pattern.required) {
                const error = `Required field "${pattern.label}" not found in PDF`;
                errors.push(error);
                if (options.throwOnRequiredMissing) {
                    throw new Error(error);
                }
            }
        } catch (error) {
            const errorMsg = `Error extracting "${pattern.label}": ${error instanceof Error ? error.message : 'Unknown error'}`;
            errors.push(errorMsg);
            if (options.throwOnRequiredMissing && pattern.required) {
                throw new Error(errorMsg);
            }
        }
    }

    return {
        mainItem,
        relatedItems,
        extractedValues,
        rawText: options.includeRawText ? processedText : undefined,
        errors
    };
}

/**
 * Extract a single value using a pattern
 * @param text - PDF text
 * @param pattern - Extraction pattern
 * @returns Extracted value result
 */
function extractValueWithPattern(text: string, pattern: ExtractionPattern): ExtractedValue {
    // Convert string pattern to RegExp if needed
    const regex = typeof pattern.pattern === 'string'
        ? new RegExp(pattern.pattern, 'i')
        : pattern.pattern;

    const match = regex.exec(text);
    const rawValue = match?.[1]?.trim() || null;
    const matched = rawValue !== null;

    // Apply transform or use default
    let value: unknown = null;
    if (matched && rawValue) {
        value = transformValue(rawValue, pattern.transform || 'trim');
    } else if (pattern.defaultValue !== undefined) {
        value = pattern.defaultValue;
    }

    return {
        label: pattern.label,
        rawValue,
        value,
        targetField: pattern.targetField,
        matched,
        relatedCategory: pattern.relatedCategory,
        relatedField: pattern.relatedField
    };
}
