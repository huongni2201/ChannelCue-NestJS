import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb, withSchema } from './helpers/db.mts';

const { scoreCases } = await import('../dist/backend/modules/chat-hub/score-search.mjs');
const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { expandSynonyms } = await import('../dist/backend/modules/chat-hub/domain/synonyms.mjs');

type Case = { group: string; q: string; expect: string };
const fixture = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/rag-cases.json'), 'utf8')) as { docs: Record<string, string>; cases: Case[] };

const withKb = (fn: (kb: InstanceType<typeof KnowledgeBase>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await withSchema(schema, async () => {
      const db = await openDatabase();
      try { await fn(new KnowledgeBase(db)); } finally { await db.close(); }
    });
  });

async function misses(kb: InstanceType<typeof KnowledgeBase>, group: string) {
  for (const [name, text] of Object.entries(fixture.docs)) await kb.save(name, text);
  const out: string[] = [];
  for (const c of fixture.cases.filter((x) => x.group === group)) {
    const found = await kb.search(c.q);
    if (c.expect ? !found.some((p) => p.text.includes(c.expect)) : found.length) out.push(c.q);
  }
  return out;
}

test('tìm đúng khi khách dùng đúng chữ trong tài liệu', withKb(async (kb) => assert.deepEqual(await misses(kb, 'same'), [])));
test('tìm đúng khi khách nói khác chữ', withKb(async (kb) => assert.deepEqual(await misses(kb, 'paraphrase'), [])));
test('câu ngoài tài liệu trả rỗng', withKb(async (kb) => assert.deepEqual(await misses(kb, 'outside'), [])));
test('"có" không bị hiểu là "cỡ"', () => assert.deepEqual(expandSynonyms('có bán giày không'), []));
test('gõ không dấu vẫn mở rộng', () => assert.ok(expandSynonyms('phi ship bao nhieu').includes('giao hàng')));

test('tìm được theo tên tài liệu, đoạn trả về giữ nguyên nội dung', withKb(async (kb) => {
  await kb.save('chinh-sach-doi-tra', 'Trong 7 ngày, còn nguyên tem.');
  const found = await kb.search('đổi trả thế nào');
  assert.equal(found[0]?.text, 'Trong 7 ngày, còn nguyên tem.');
}));

test('cắt đoạn không làm rơi chữ: dòng nào cũng còn nguyên trong một đoạn', withKb(async (kb) => {
  // Dòng dài ngắn xen kẽ để chỗ cắt ở xuống dòng rơi vào nhiều vị trí khác nhau.
  const lines = Array.from({ length: 40 }, (_, i) => `Tour số ${i}: ${'hành trình '.repeat(8 + (i % 5) * 3)}giá ${1000 + i} nghìn`);
  await kb.save('bang-gia', lines.join('\n'));
  const chunks = (await kb.db.all('SELECT content FROM document_chunks')).map((r) => String(r.content));
  assert.deepEqual(lines.filter((line) => !chunks.some((c) => c.includes(line))), []);
}));

test('reindex tài liệu cũ: tìm được theo tên, chạy lại cho cùng kết quả', withTestDb(async (schema) => {
  await withSchema(schema, async () => {
    const db = await openDatabase();
    const kb = new KnowledgeBase(db);
    await kb.save('chinh-sach-doi-tra', 'Trong 7 ngày, còn nguyên tem.');
    await db.exec("UPDATE documents SET saved_at = 5");
    // Giả lập chỉ mục của bản cũ: chỉ có chữ trong đoạn, không có tên tài liệu.
    await db.exec("DELETE FROM document_chunks");
    await db.exec("INSERT INTO document_chunks(document_name, content, normalized) VALUES ('chinh-sach-doi-tra.txt', 'Trong 7 ngày, còn nguyên tem.', 'trong ngay nguyen tem')");
    assert.deepEqual(await kb.search('đổi trả thế nào'), []);
    assert.equal(await kb.reindex(), 1);
    assert.equal(await kb.reindex(), 1);
    assert.equal((await kb.search('đổi trả thế nào')).length, 1);
    assert.equal((await db.get('SELECT count(*) AS n FROM document_chunks')).n, 1);
    assert.equal((await db.get('SELECT saved_at FROM documents')).saved_at, 5);
    await db.close();
  });
}));

test('scoreCases đếm đúng, trả rỗng, tìm sai đoạn', withKb(async (kb) => {
  await kb.save('ship.txt', 'Giao hàng toàn quốc 2-3 ngày.');
  const result = await scoreCases((q) => kb.search(q), [
    '# chú thích',
    'giao hàng mấy ngày | 2-3 ngày',
    'lãi suất trả góp | 0%',
    'giao hàng toàn quốc | miễn phí',
    '',
  ]);
  assert.deepEqual(result, { passed: 1, total: 3, misses: [
    { question: 'lãi suất trả góp', kind: 'empty' },
    { question: 'giao hàng toàn quốc', kind: 'wrong' },
  ] });
}));

test('câu chỉ trùng từ chung chung không tính là có trong tài liệu', withKb(async (kb) => {
  await kb.save('khuyen-mai.txt', 'Tặng voucher cho khách hàng mua nhiều vào đầu tháng.');
  for (const q of ['cái này bao nhiêu', 'mình là khách quen đây', 'shop ở đâu vậy']) assert.deepEqual(await kb.search(q), [], q);
}));

test('khớp một từ là yếu, khớp hai từ hoặc cụm đồng nghĩa là mạnh', withKb(async (kb) => {
  await kb.save('bao-hanh.txt', 'Bảo hành đường may trong 30 ngày.');
  await kb.save('ship.txt', 'Giao hàng toàn quốc 2-3 ngày.');
  assert.equal((await kb.search('voucher khuyến mãi đường'))[0]?.strong, false);
  assert.equal((await kb.search('bảo hành đường may'))[0]?.strong, true);
  assert.equal((await kb.search('phí ship'))[0]?.strong, true);
}));

test('chia đoạn: cắt ở cuối câu không làm mất chữ phía sau', withKb(async (kb) => {
  // Chỗ cắt rơi ở nhiều vị trí khác nhau trong khoảng 420–700 ký tự.
  const words = Array.from({ length: 1500 }, (_, i) => `t${i}${i % 37 === 36 || i === 80 ? '.' : ''}`);
  await kb.save('dai.txt', words.join(' '));
  const chunks = (await kb.db.all('SELECT content FROM document_chunks ORDER BY id')).map((r) => String(r.content));
  const kept = new Set(chunks.join(' ').split(/[^a-z0-9]+/));
  assert.deepEqual(words.map((w) => w.replace('.', '')).filter((w) => !kept.has(w)), []);
}));
