# Phase 1: PDF Handler Package - Detailed Implementation Plan

## Overview

Create a new package `@moix197/pdf_handler` in the turborepo that handles PDF text extraction and pattern matching using `pdf-parse-new`.

## Package Structure

```
packages/pdf_handler/
├── src/
│   ├── index.ts                    # Main exports
│   ├── types.ts                    # TypeScript types and interfaces
│   ├── extractor.ts                # PDF text extraction
│   ├── patterns.ts                 # Pattern matching logic
│   ├── transformers.ts             # Value transformation functions
│   └── validators.ts               # Data validation
├── package.json
├── tsconfig.json
└── README.md
```

## Step-by-Step Implementation

### 1. Package Setup

**File: `packages/pdf_handler/package.json`**

```json
{
    "name": "@moix197/pdf_handler",
    "type": "module",
    "version": "0.0.1",
    "description": "PDF text extraction and pattern matching for data-driven forms",
    "main": "src/index.ts",
    "scripts": {
        "test": "echo \"Error: no test specified\" && exit 1"
    },
    "author": "",
    "publishConfig": {
        "registry": "https://npm.pkg.github.com/"
    },
    "repository": {
        "type": "git",
        "url": "https://github.com/moix197/web_template.git"
    },
    "dependencies": {
        "pdf-parse-new": "^1.2.1"
    },
    "devDependencies": {
        "@types/node": "^20.0.0"
    }
}
```

**File: `packages/pdf_handler/tsconfig.json`**

```json
{
    "extends": "../../tsconfig.json",
    "compilerOptions": {
        "outDir": "./dist",
        "rootDir": "./src",
        "declaration": true,
        "declarationMap": true,
        "module": "ESNext",
        "moduleResolution": "node",
        "esModuleInterop": true,
        "skipLibCheck": true
    },
    "include": ["src/**/*"],
    "exclude": ["node_modules", "dist"]
}
```

### 2. TypeScript Types

**File: `packages/pdf_handler/src/types.ts`**

```typescript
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
    defaultValue?: any;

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
    value: any;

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
    mainItem: Record<string, any>;

    /** Extracted values grouped by related category */
    relatedItems: Record<string, Record<string, any>>;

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
    info: any;
    metadata: any;
    version: string;
}
```

### 3. PDF Text Extractor

**File: `packages/pdf_handler/src/extractor.ts`**

```typescript
import pdf from 'pdf-parse-new';
import type { PDFParseResult } from './types';

/**
 * Extract text from PDF buffer
 * @param buffer - PDF file buffer
 * @returns Promise with extracted text and metadata
 */
export async function extractPdfText(buffer: Buffer): Promise<PDFParseResult> {
    try {
        const data = await pdf(buffer);
        return data;
    } catch (error) {
        throw new Error(`Failed to parse PDF: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
}

/**
 * Extract text from PDF buffer (simple version, just text)
 * @param buffer - PDF file buffer
 * @returns Promise with extracted text
 */
export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
    const result = await extractPdfText(buffer);
    return result.text;
}
```

### 4. Pattern Matching

**File: `packages/pdf_handler/src/patterns.ts`**

```typescript
import type { ExtractionPattern, ExtractedValue, ExtractionResult, ExtractionOptions } from './types';
import { transformValue } from './transformers';

/**
 * Apply extraction patterns to text
 * @param text - Extracted PDF text
 * @param patterns - Array of extraction patterns
 * @param options - Extraction options
 * @returns Structured extraction result
 */
export function applyExtractionPatterns(
    text: string,
    patterns: ExtractionPattern[],
    options: ExtractionOptions = {}
): ExtractionResult {
    const extractedValues: ExtractedValue[] = [];
    const mainItem: Record<string, any> = {};
    const relatedItems: Record<string, Record<string, any>> = {};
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
                    relatedItems[pattern.relatedCategory][pattern.relatedField] = result.value;
                } else {
                    // Main item
                    mainItem[pattern.targetField] = result.value;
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
    let value: any = null;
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
```

### 5. Value Transformers

**File: `packages/pdf_handler/src/transformers.ts`**

```typescript
import type { TransformType } from './types';

/**
 * Transform an extracted value based on type
 * @param value - Raw extracted value
 * @param transform - Transform type to apply
 * @returns Transformed value
 */
export function transformValue(value: string, transform: TransformType): any {
    if (!value) return null;

    switch (transform) {
        case 'trim':
            return value.trim();

        case 'parseDate':
            return parseDate(value);

        case 'parseNumber':
            return parseNumber(value);

        case 'uppercase':
            return value.toUpperCase();

        case 'lowercase':
            return value.toLowerCase();

        case 'slugify':
            return slugify(value);

        case 'none':
        default:
            return value;
    }
}

/**
 * Parse date string to Date object
 * Supports multiple formats: MM/DD/YYYY, DD-MM-YYYY, YYYY-MM-DD, etc.
 */
function parseDate(dateStr: string): Date | null {
    // Try standard Date parsing first
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
        return date;
    }

    // Try common formats
    const formats = [
        /(\d{2})\/(\d{2})\/(\d{4})/, // MM/DD/YYYY or DD/MM/YYYY
        /(\d{4})-(\d{2})-(\d{2})/, // YYYY-MM-DD
        /(\d{2})-(\d{2})-(\d{4})/, // DD-MM-YYYY or MM-DD-YYYY
    ];

    for (const format of formats) {
        const match = dateStr.match(format);
        if (match) {
            // Try to determine date format context
            const [, a, b, c] = match;

            // If year is first (YYYY-MM-DD)
            if (c.length === 2 || parseInt(a) > 31) {
                const parsed = new Date(`${a}-${b}-${c}`);
                if (!isNaN(parsed.getTime())) return parsed;
            }

            // Try MM/DD/YYYY
            const parsed1 = new Date(`${c}-${a}-${b}`);
            if (!isNaN(parsed1.getTime())) return parsed1;

            // Try DD/MM/YYYY
            const parsed2 = new Date(`${c}-${b}-${a}`);
            if (!isNaN(parsed2.getTime())) return parsed2;
        }
    }

    return null;
}

/**
 * Parse number string to number
 * Handles currency symbols, commas, etc.
 */
function parseNumber(numStr: string): number | null {
    // Remove currency symbols and commas
    const cleaned = numStr.replace(/[$,£€¥]/g, '').trim();
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
}

/**
 * Convert string to URL-safe slug
 */
function slugify(str: string): string {
    return str
        .toLowerCase()
        .trim()
        .replace(/[^\w\s-]/g, '') // Remove non-word chars
        .replace(/[\s_-]+/g, '-') // Replace spaces/underscores with single dash
        .replace(/^-+|-+$/g, ''); // Remove leading/trailing dashes
}
```

### 6. Validators

**File: `packages/pdf_handler/src/validators.ts`**

```typescript
import type { ExtractionResult } from './types';

/**
 * Validate extracted data against rules
 * @param result - Extraction result
 * @param validationRules - Optional validation rules (can be extended later)
 * @returns Whether data is valid
 */
export function validateExtractedData(
    result: ExtractionResult,
    validationRules?: any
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
```

### 7. Main Exports

**File: `packages/pdf_handler/src/index.ts`**

```typescript
// Export all types
export type {
    TransformType,
    ExtractionPattern,
    ExtractedValue,
    ExtractionResult,
    ExtractionOptions,
    PDFParseResult
} from './types';

// Export extractor functions
export {
    extractPdfText,
    extractTextFromPdf
} from './extractor';

// Export pattern matching
export {
    applyExtractionPatterns
} from './patterns';

// Export transformers
export {
    transformValue
} from './transformers';

// Export validators
export {
    validateExtractedData,
    isValidPdfBuffer
} from './validators';
```

### 8. README

**File: `packages/pdf_handler/README.md`**

```markdown
# @moix197/pdf_handler

PDF text extraction and pattern matching for data-driven forms.

## Installation

```bash
npm install @moix197/pdf_handler
```

## Usage

### Basic PDF Text Extraction

```typescript
import { extractTextFromPdf } from '@moix197/pdf_handler';

const pdfBuffer = fs.readFileSync('document.pdf');
const text = await extractTextFromPdf(pdfBuffer);
console.log(text);
```

### Pattern-Based Data Extraction

```typescript
import { extractTextFromPdf, applyExtractionPatterns } from '@moix197/pdf_handler';
import type { ExtractionPattern } from '@moix197/pdf_handler';

const patterns: ExtractionPattern[] = [
    {
        label: 'Client Name',
        pattern: /Client Name:\s*([^\n]+)/i,
        targetField: 'title',
        transform: 'trim'
    },
    {
        label: 'Event Date',
        pattern: /Event Date:\s*(\d{2}\/\d{2}\/\d{4})/,
        targetField: 'eventDate',
        transform: 'parseDate',
        required: true
    },
    {
        label: 'Total Amount',
        pattern: /Total Amount:\s*\$?([\d,]+\.?\d*)/,
        targetField: 'totalPrice',
        transform: 'parseNumber'
    }
];

const pdfBuffer = fs.readFileSync('contract.pdf');
const text = await extractTextFromPdf(pdfBuffer);
const result = applyExtractionPatterns(text, patterns, {
    includeRawText: false,
    throwOnRequiredMissing: true
});

console.log('Main item data:', result.mainItem);
console.log('Related items:', result.relatedItems);
console.log('Extraction details:', result.extractedValues);
```

## API Reference

See [types.ts](./src/types.ts) for complete API documentation.

## Dependencies

- `pdf-parse-new` - Modern, actively maintained PDF parsing library
```

## Testing Strategy

After package setup and before creating the API endpoint, you should:

1. **Manual testing in Node.js REPL or test script:**
   ```typescript
   // test.ts
   import fs from 'fs';
   import { extractTextFromPdf, applyExtractionPatterns } from '@moix197/pdf_handler';

   const buffer = fs.readFileSync('./test-contract.pdf');
   const text = await extractTextFromPdf(buffer);
   console.log('Extracted text:', text);

   const patterns = [/* your patterns */];
   const result = applyExtractionPatterns(text, patterns);
   console.log('Result:', result);
   ```

2. **Verify each transformer works:**
   - Date parsing with various formats
   - Number parsing with currency symbols
   - Slugify with special characters

3. **Test with real PDF documents:**
   - Simple one-page contract
   - Multi-page document
   - Document with images/scanned content

## Next Steps (Not in Phase 1)

After completing Phase 1:

1. **Phase 2**: Add `pdfExtraction` config to category configs
2. **Phase 3**: Create API endpoint `/api/extract-pdf-data/route.ts`
3. **Phase 4**: Create frontend `PDFExtractionModal.tsx` component
4. **Phase 5**: Integration with forms and testing

## Dependencies to Install (User Action Required)

After completing Phase 1 implementation, run:

```bash
cd packages/pdf_handler
npm install
```

This will install:
- `pdf-parse-new@^1.2.1`
- `@types/node@^20.0.0`

Then rebuild the workspace:

```bash
npm install # from root to link the package
```

## Success Criteria

Phase 1 is complete when:

- ✅ Package structure is set up with all files
- ✅ TypeScript types are defined
- ✅ Core functions are implemented
- ✅ Package exports are configured
- ✅ README documentation is written
- ✅ Ready for `npm install` by user
