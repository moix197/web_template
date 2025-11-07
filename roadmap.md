# PDF Data Extraction Feature - Implementation Roadmap

## Overview

Implement a **pattern-matching PDF extraction system** with tenant-specific reusable templates to automatically fill form fields from uploaded PDF documents (contracts, invoices, etc.).

## Requirements Summary

- **Extraction Method**: Pattern matching (regex/keywords) - free, fast, reliable for structured PDFs
- **PDF Types**: Contracts with standard format per tenant (but different across tenants)
- **Reusability**: Save mapping templates per tenant/category
- **Trigger**: Button/modal in update form asking user if they want to extract data
- **Target**: Main item fields AND related item fields (e.g., project + wedding data)

## Architecture Design

### 1. Configuration System (Per Category/Tenant)

Add `pdfExtraction` config to category configs (e.g., `videography_projects.ts`):

```typescript
pdfExtraction: {
    enabled: true,
    documentField: "documentReferences.contract", // Which file field to extract from
    templateName: "wedding_contract", // Unique identifier for this template
    patterns: [
        // Extract to main item field
        {
            label: "Client Name",
            pattern: /Client Name:\s*([^\n]+)/i,
            targetField: "title",
            transform: "trim"
        },
        // Extract to related item field
        {
            label: "Event Date",
            pattern: /Event Date:\s*(\d{2}\/\d{2}\/\d{4})/,
            targetField: "weddings.eventDate",
            relatedCategory: "weddings",
            relatedField: "eventDate",
            transform: "parseDate"
        },
        {
            label: "Venue Name",
            pattern: /Venue:\s*([^\n]+)/i,
            targetField: "weddings.venue.name",
            relatedCategory: "weddings",
            relatedField: "venue.name",
            transform: "trim"
        },
        {
            label: "Venue Address",
            pattern: /Venue Address:\s*([^\n]+)/i,
            targetField: "weddings.venue.address",
            relatedCategory: "weddings",
            relatedField: "venue.address",
            transform: "trim"
        },
        {
            label: "Total Amount",
            pattern: /Total Amount:\s*\$?([\d,]+\.?\d*)/,
            targetField: "weddings.agreedPrice",
            relatedCategory: "weddings",
            relatedField: "agreedPrice",
            transform: "parseNumber"
        }
    ]
}
```

**Transform Options:**
- `trim` - Remove whitespace
- `parseDate` - Convert to Date object (support multiple formats)
- `parseNumber` - Convert to number (remove commas, currency symbols)
- `uppercase` / `lowercase`
- `slugify` - URL-safe version

### 2. Backend API

**Endpoint**: `/api/extract-pdf-data/route.ts`

**Flow:**
1. Receive request with `itemId`, `category`, `documentField`
2. Security: Verify user has access to parent item
3. Fetch config for category and get `pdfExtraction` settings
4. Retrieve PDF document from fileSystem using document URL
5. Parse PDF to text using `@moix197/pdf_handler` package (powered by `pdf-parse-new`)
6. Apply regex patterns from config
7. Return structured data: `{ extractedData: { fieldPath: value }, relatedData: { category: { fieldPath: value } } }`

**Request:**
```typescript
POST /api/extract-pdf-data
{
    itemId: "project_123",
    category: "video",
    documentField: "documentReferences.contract"
}
```

**Response:**
```typescript
{
    err: false,
    data: {
        mainItem: {
            title: "John & Jane Smith"
        },
        relatedItems: {
            weddings: {
                eventDate: "2025-06-15T00:00:00.000Z",
                "venue.name": "The Grand Ballroom",
                "venue.address": "123 Main St",
                agreedPrice: 5000
            }
        },
        rawText: "..." // Optional: for debugging
    }
}
```

### 3. Frontend Components

**PDFExtractionModal Component** (`packages/base-ui/src/components/PDFExtractionModal.tsx`):

Features:
- Display extraction results in table format
- Show: Label | Extracted Value | Target Field
- Allow inline editing of extracted values
- Preview which fields will be updated (main + related)
- "Apply" button to populate form fields
- "Cancel" button to discard

**Integration in Update Form:**
- Check if `config.pdfExtraction?.enabled`
- Check if `documentField` has a file uploaded
- Show "Extract from PDF" button near the document field
- onClick → open modal → call API → show results → apply to form

### 4. PDF Handler Package

**New package**: `packages/pdf_handler` (`@moix197/pdf_handler`)

Uses `pdf-parse-new` for PDF parsing with the following exports:

```typescript
export async function extractPdfText(buffer: Buffer): Promise<string>
export function applyExtractionPatterns(text: string, patterns: Pattern[]): ExtractedData
export function transformValue(value: string, transform: TransformType): any
export function validateExtractedData(data: any, validationRules: any): boolean
```

## Implementation Steps

### Phase 1: Foundation (Backend + PDF Handler Package)
1. Create `@moix197/pdf_handler` package:
   - Package structure with TypeScript configuration
   - Install `pdf-parse-new` dependency (done by user after phase completion)
   - Core functions: `extractPdfText()`, `applyExtractionPatterns()`, `transformValue()`
   - TypeScript types for extraction patterns and transforms
   - Export all utilities
2. Create `/api/extract-pdf-data/route.ts`:
   - Security checks (requireUserWithRole)
   - Fetch PDF from fileSystem
   - Parse PDF using `@moix197/pdf_handler`
   - Apply pattern matching
   - Return structured data
3. Add TypeScript types for PDF extraction config

### Phase 2: Configuration
4. Define `pdfExtraction` config in `videography_projects.ts`
   - Example patterns for wedding contracts
   - Map to both project and wedding fields
5. Update TypeScript types for config system
   - Add `PDFExtractionConfig` type
   - Add to category config type

### Phase 3: Frontend (UI Components)
6. Create `PDFExtractionModal.tsx` component
   - Display extraction results in table
   - Inline editing capabilities
   - Preview affected fields
   - Apply/Cancel actions
7. Integrate with `CreateForm.tsx` / update form
   - Detect `pdfExtraction` config
   - Show "Extract from PDF" button
   - Handle modal opening/closing
   - Apply extracted data to form state

### Phase 4: Related Items Support
8. Extend form update logic to handle related items
   - Apply extracted data to related category fields
   - Use existing hooks (beforeUpdate, afterUpdate)
   - Update related items via API

### Phase 5: Testing & Refinement
9. Test with sample PDFs:
   - Wedding contracts
   - Invoices
   - Varying formats
10. Add error handling:
    - PDF parsing failures
    - Pattern match failures
    - Invalid data transformations
11. Add user feedback:
    - Show which patterns matched/failed
    - Highlight confidence levels
    - Allow manual field mapping

## Technical Decisions

### Why pdf-parse-new?
- ✅ Lightweight (~500KB)
- ✅ Pure JavaScript (no external dependencies)
- ✅ Actively maintained fork of pdf-parse
- ✅ Built-in TypeScript support
- ✅ Works in Node.js (server-side)
- ✅ Better performance and bug fixes over original

### Why Pattern Matching over AI?
- ✅ Zero API costs
- ✅ Fast execution (<1 second)
- ✅ Predictable results
- ✅ Privacy (no data sent to 3rd parties)
- ✅ Works offline
- ❌ Requires structured PDFs (acceptable tradeoff)

### Configuration Design Principles
- **Tenant-specific**: Each tenant defines extraction patterns for their contract format
- **Reusable**: Patterns saved in config, work for all PDFs of same type
- **Flexible**: Support both simple (title) and nested (weddings.venue.name) fields
- **Type-safe**: Use existing validation system

## Example Use Cases

### Wedding Videography Contract
**PDF Content:**
```
CONTRACT AGREEMENT

Client Name: John & Jane Smith
Event Date: 06/15/2025
Event Type: Wedding
Venue: The Grand Ballroom
Venue Address: 123 Main Street, New York, NY 10001
Package: Premium Wedding Package
Total Amount: $5,000.00
Deposit Paid: $1,500.00
```

**Extraction Result:**
- `title` → "John & Jane Smith"
- `weddings.eventDate` → Date(2025-06-15)
- `weddings.venue.name` → "The Grand Ballroom"
- `weddings.venue.address` → "123 Main Street, New York, NY 10001"
- `weddings.agreedPrice` → 5000

**User Flow:**
1. User uploads contract to `documentReferences.contract`
2. Sees "Extract from Contract" button
3. Clicks button → modal opens with loading state
4. Backend parses PDF, applies patterns
5. Modal shows extracted data in editable table
6. User reviews, edits "Event Type: Wedding" to match their taxonomy
7. Clicks "Apply" → form fields populate
8. User saves → both project and wedding records updated

## Future Enhancements (Optional)

### Phase 6: Advanced Features (Future)
- **Template Library**: Share extraction templates across tenants
- **Pattern Wizard**: UI to help users create patterns without regex knowledge
- **AI Fallback**: Use AI for unstructured PDFs (opt-in, paid feature)
- **OCR Support**: Handle scanned PDFs (using tesseract.js)
- **Multi-page Support**: Extract from specific pages
- **Table Extraction**: Extract line items, schedules, pricing tables
- **Confidence Scores**: Show extraction confidence per field
- **Learning System**: Improve patterns based on user corrections

## Security Considerations

1. **Access Control**: Verify user can read parent item before extracting
2. **File Validation**: Ensure file is actually a PDF (check MIME type + magic bytes)
3. **Rate Limiting**: Prevent abuse of extraction API
4. **Input Sanitization**: Clean extracted text before applying to fields
5. **Validation**: Run extracted data through existing validation system
6. **Audit Trail**: Log extraction attempts and results

## Benefits

✅ **Tenant-specific**: Each tenant defines their own extraction patterns
✅ **Reusable**: Templates saved in config, work for all similar PDFs
✅ **Flexible**: Regex patterns handle variations in formatting
✅ **User control**: Preview + edit before applying
✅ **Free**: No API costs (pattern matching vs AI)
✅ **Config-driven**: Follows existing architecture patterns
✅ **Related items**: Can populate data across multiple categories
✅ **Type-safe**: Integrates with existing validation system
✅ **Privacy**: No data sent to external services

## Future Enhancement: Database-Backed Patterns

### Phase 6: Move Patterns to MongoDB (Future)

**Current Implementation:**
- Patterns defined in config files (code)
- Easy for developers to manage
- Version controlled with codebase
- Works well for standard industry templates

**Future Enhancement:**
Move extraction patterns to database for better scalability and tenant customization.

#### New Collection: `pdfExtractionPatterns`

```typescript
{
    _id: ObjectId,
    tenantId: ObjectId,
    category: "videography_projects",
    patterns: [
        {
            label: "Client Name",
            pattern: "/Client Name:\s*([^\n]+)/i",  // Stored as string
            targetField: "title",
            transform: "trim"
        }
        // ... more patterns
    ],
    createdAt: Date,
    updatedAt: Date,
    createdBy: ObjectId
}
```

#### Pattern Resolution (Smart Fallback)

```typescript
// Backend checks database first, falls back to config
const customPatterns = await getDataFromDb({
    category: "pdfExtractionPatterns",
    filters: { tenantId, category }
});

const patterns = customPatterns?.patterns || categoryConfig.pdfExtraction?.patterns || [];
```

#### Admin UI Features

1. **Pattern Builder Interface**
   - Upload sample PDF for testing
   - Visual regex tester (highlight matches in PDF preview)
   - Live pattern validation
   - Field mapping dropdown (select target fields from schema)

2. **Pattern Library**
   - Pre-built templates by industry
   - Clone patterns from other tenants (with permission)
   - Import/export pattern sets
   - Version history and rollback

3. **Testing & Validation**
   - Test against uploaded PDFs
   - Show extraction results before saving
   - Confidence scores per field
   - Warning when patterns don't match

#### Benefits

✅ **Tenant self-service** - Customize without code changes
✅ **Scalable** - Easy to add new clients with unique contracts
✅ **No deployments** - Pattern updates take effect immediately
✅ **Version controlled** - Database tracks pattern changes
✅ **Config fallback** - Industry defaults still work
✅ **Developer override** - Can still use config for special cases

#### Migration Path

1. **Phase 1 (Current):** Config-only patterns
2. **Phase 2:** Database collection + fallback logic
3. **Phase 3:** Admin UI for pattern editing
4. **Phase 4:** Pattern builder with visual testing
5. **Phase 5:** Pattern library and templates

**Estimated Effort**: 1-2 weeks for complete implementation

---

## Open Questions

1. ~~Should extraction patterns be editable via admin UI or config-only?~~ **Resolved**: Config now, database + UI later
2. How to handle extraction failures gracefully (partial matches)?
3. Should we store extraction history for auditing?
4. Do we need version control for extraction templates?
5. Should users be able to export/import extraction templates?

---

**Status**: Phase 1 & 2 Complete (Config-based implementation)
**Priority**: Medium
**Dependencies**: None (uses existing infrastructure)
**Estimated Effort**: ~~2-3 days~~ Completed
