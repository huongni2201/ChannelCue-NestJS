import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb, voiSchema } from './helpers/db.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { expandSynonyms } = await import('../dist/backend/modules/chat-hub/domain/synonyms.mjs');

type Case = { group: string; q: string; expect: string };
const fixture = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/rag-cases.json'), 'utf8')) as { docs: Record<string, string>; cases: Case[] };

const withKb = (fn: (kb: InstanceType<typeof KnowledgeBase>) => Promise<void>) =>
  withTestDb(async (schema) => {
    await voiSchema(schema, async () => {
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
