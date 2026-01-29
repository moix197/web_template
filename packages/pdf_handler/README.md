# @moix197/pdf_handler

PDF text extraction and pattern matching for data-driven forms.

## Installation

This package is part of the monorepo. After creating the package, install dependencies:

```bash
cd packages/pdf_handler
npm install
```

## Dependencies

- `pdf-parse-new` - Modern, actively maintained PDF parsing library
- `@moix197/helpers` - Internal package with utility functions (slugify, parseDate, parseNumber)

## Usage

### Basic PDF Text Extraction

```typescript
import { extractTextFromPdf } from '@moix197/pdf_handler';
import fs from 'fs';

const pdfBuffer = fs.readFileSync('document.pdf');
const text = await extractTextFromPdf(pdfBuffer);
console.log(text);
```

### Pattern-Based Data Extraction

```typescript
import { extractTextFromPdf, applyExtractionPatterns } from '@moix197/pdf_handler';
import type { ExtractionPattern } from '@moix197/pdf_handler';
import fs from 'fs';

// Define extraction patterns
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
    },
    {
        label: 'Venue Name',
        pattern: /Venue:\s*([^\n]+)/i,
        targetField: 'venue.name',
        relatedCategory: 'weddings',
        relatedField: 'venue.name',
        transform: 'trim'
    }
];

// Extract and parse
const pdfBuffer = fs.readFileSync('contract.pdf');
const text = await extractTextFromPdf(pdfBuffer);
const result = applyExtractionPatterns(text, patterns, {
    includeRawText: false,
    throwOnRequiredMissing: true
});

console.log('Main item data:', result.mainItem);
// { title: 'John & Jane Smith', eventDate: Date(...), totalPrice: 5000 }

console.log('Related items:', result.relatedItems);
// { weddings: { 'venue.name': 'The Grand Ballroom' } }

console.log('Extraction details:', result.extractedValues);
// Array of ExtractedValue objects with matched/unmatched status
```

### Validate PDF Buffer

```typescript
import { isValidPdfBuffer } from '@moix197/pdf_handler';
import fs from 'fs';

const buffer = fs.readFileSync('document.pdf');
if (!isValidPdfBuffer(buffer)) {
    throw new Error('Invalid PDF file');
}
```

## API Reference

### Types

#### `ExtractionPattern`
Defines a pattern for extracting a single field from PDF text.

```typescript
interface ExtractionPattern {
    label: string;                    // Human-readable label
    pattern: RegExp | string;         // Regex pattern (captures group 1)
    targetField: string;              // Field path (e.g., "title" or "venue.name")
    relatedCategory?: string;         // Optional: Related category for nested updates
    relatedField?: string;            // Optional: Related field path
    transform?: TransformType;        // Optional: Transform to apply
    defaultValue?: any;               // Optional: Default if not found
    required?: boolean;               // Optional: Throw error if not found
}
```

#### `TransformType`
Available value transformations:

- `'trim'` - Remove whitespace
- `'parseDate'` - Convert to Date object (supports MM/DD/YYYY, YYYY-MM-DD, etc.)
- `'parseNumber'` - Convert to number (removes $, commas)
- `'uppercase'` - Convert to uppercase
- `'lowercase'` - Convert to lowercase
- `'slugify'` - Convert to URL-safe slug
- `'none'` - No transformation

#### `ExtractionResult`
Complete extraction result with main item, related items, and extraction details.

```typescript
interface ExtractionResult {
    mainItem: Record<string, any>;                      // Main item data
    relatedItems: Record<string, Record<string, any>>;  // Related items by category
    extractedValues: ExtractedValue[];                  // Detailed extraction results
    rawText?: string;                                   // Optional: Raw PDF text
    errors: string[];                                   // Extraction errors
}
```

### Functions

#### `extractTextFromPdf(buffer: Buffer): Promise<string>`
Extract raw text from PDF buffer.

#### `extractPdfText(buffer: Buffer): Promise<PDFParseResult>`
Extract text with metadata (page count, version, etc.).

#### `applyExtractionPatterns(text: string, patterns: ExtractionPattern[], options?: ExtractionOptions): ExtractionResult`
Apply regex patterns to extract structured data.

Options:
- `includeRawText?: boolean` - Include raw PDF text in result
- `throwOnRequiredMissing?: boolean` - Throw error if required field missing
- `maxTextLength?: number` - Max text length (default: 1MB)

#### `transformValue(value: string, transform: TransformType): any`
Transform an extracted value.

#### `validateExtractedData(result: ExtractionResult, rules?: any): boolean`
Validate that extraction was successful.

#### `isValidPdfBuffer(buffer: Buffer): boolean`
Check if buffer contains a valid PDF (checks magic bytes).

## Example: Wedding Contract Extraction

```typescript
// PDF Content:
// CONTRACT AGREEMENT
// Client Name: John & Jane Smith
// Event Date: 06/15/2025
// Venue: The Grand Ballroom
// Total Amount: $5,000.00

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
        relatedCategory: 'weddings',
        relatedField: 'eventDate',
        transform: 'parseDate',
        required: true
    },
    {
        label: 'Venue',
        pattern: /Venue:\s*([^\n]+)/i,
        targetField: 'venue',
        relatedCategory: 'weddings',
        relatedField: 'venue.name',
        transform: 'trim'
    },
    {
        label: 'Total Amount',
        pattern: /Total Amount:\s*\$?([\d,]+\.?\d*)/,
        targetField: 'totalPrice',
        relatedCategory: 'weddings',
        relatedField: 'agreedPrice',
        transform: 'parseNumber'
    }
];

const text = await extractTextFromPdf(contractBuffer);
const result = applyExtractionPatterns(text, patterns);

// Result:
// {
//   mainItem: { title: 'John & Jane Smith', eventDate: Date(2025-06-15) },
//   relatedItems: {
//     weddings: {
//       eventDate: Date(2025-06-15),
//       'venue.name': 'The Grand Ballroom',
//       agreedPrice: 5000
//     }
//   },
//   extractedValues: [...],
//   errors: []
// }
```

## Testing

Test the package manually with a sample PDF:

```typescript
// test.ts
import fs from 'fs';
import { extractTextFromPdf, applyExtractionPatterns } from '@moix197/pdf_handler';

async function test() {
    const buffer = fs.readFileSync('./test-contract.pdf');
    const text = await extractTextFromPdf(buffer);
    console.log('Extracted text:', text);

    const patterns = [
        { label: 'Name', pattern: /Name:\s*([^\n]+)/, targetField: 'name', transform: 'trim' }
    ];
    const result = applyExtractionPatterns(text, patterns);
    console.log('Result:', result);
}

test();
```

## Architecture

This package is designed to:
- Parse PDF documents to extract raw text
- Apply regex patterns to extract structured data
- Transform extracted values (dates, numbers, slugs)
- Support both main item fields and related item fields
- Provide detailed extraction results with error handling

Used by the broader system's PDF extraction feature to automatically populate form fields from uploaded PDF documents.

## Next Steps

After Phase 1 completion:
1. Create API endpoint `/api/extract-pdf-data/route.ts`
2. Add `pdfExtraction` config to category configs
3. Create frontend `PDFExtractionModal.tsx` component
4. Integrate with forms
