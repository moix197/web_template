import { describe, it, expect } from 'vitest';
import { extractPdfText, extractTextFromPdf } from '../extractor';

function buildFixturePdf(text: string): Buffer {
    const stream = `BT /F1 24 Tf 20 50 Td (${text}) Tj ET`;
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    let body = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((obj, i) => {
        offsets.push(body.length);
        body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    });
    const xrefAt = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    return Buffer.from(body, 'latin1');
}

describe('extractor', () => {
    it('extracts text and page count from a fixture PDF', async () => {
        const result = await extractPdfText(buildFixturePdf('Hello PDF'));
        expect(result.text).toContain('Hello PDF');
        expect(result.numpages).toBe(1);
    });

    it('extractTextFromPdf returns just the text', async () => {
        const text = await extractTextFromPdf(buildFixturePdf('Hello PDF'));
        expect(text).toContain('Hello PDF');
    });

    it('wraps parse failures', async () => {
        await expect(extractPdfText(Buffer.from('not a pdf'))).rejects.toThrow(/Failed to parse PDF/);
    });
});
