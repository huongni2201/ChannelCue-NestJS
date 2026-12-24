import assert from 'node:assert/strict';
import { test } from 'node:test';

const { extractPdfText } = await import('../dist/backend/modules/chat-hub/lib/documents.mjs');

/** PDF một trang tối thiểu, tự tính bảng xref. */
function tinyPdf(text: string) {
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
}

test('đọc được chữ trong PDF', async () => {
  assert.match(await extractPdfText(tinyPdf('Bang gia 2026')), /Bang gia 2026/);
});

test('tệp không phải PDF thì báo lỗi', async () => {
  await assert.rejects(extractPdfText(Buffer.from('xin chao')));
});
