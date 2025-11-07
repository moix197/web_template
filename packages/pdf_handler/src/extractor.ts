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
