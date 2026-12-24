import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipOf } from './helpers/zip.mts';

const { extractXlsxText } = await import('../dist/backend/modules/chat-hub/lib/documents.mjs');

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function xlsx(rows: string) {
  return zipOf({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Bảng giá" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet ${NS}><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData>${rows}</sheetData></worksheet>`,
  });
}

test('ô công thức dùng chung giữ giá trị đã tính', async () => {
  const text = await extractXlsxText(xlsx('<row r="1"><c r="A1"><f t="shared" si="0"/><v>150000</v></c><c r="B1"><v>2</v></c></row>'));
  assert.equal(text, '# Bảng giá\n150000 | 2');
});

test('ô ngày ra ngày, không ra số thứ tự; ô trống giữ đúng cột', async () => {
  const text = await extractXlsxText(xlsx('<row r="1"><c r="A1" s="1"><v>46023</v></c><c r="C1" t="inlineStr"><is><t>Áo thun</t></is></c></row>'));
  assert.equal(text, '# Bảng giá\n1/1/2026 |  | Áo thun');
});

test('tệp không phải xlsx thì báo lỗi', async () => {
  await assert.rejects(async () => { await extractXlsxText(Buffer.from('xin chao')); });
});
