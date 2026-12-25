import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const { openDatabase } = await import('../dist/backend/modules/chat-hub/database.mjs');
const { KnowledgeBase } = await import('../dist/backend/modules/chat-hub/domain/knowledge-base.mjs');
const { RagEngine, fuse, keepStrong, ragFromEnv } = await import('../dist/backend/modules/chat-hub/domain/hybrid-search.mjs');
const { meanPool, readManifest } = await import('../dist/backend/modules/chat-hub/domain/rag-onnx.mjs');
const { runMigrations } = await import('../dist/backend/infrastructure/migrate.js');
const { query } = await import('../dist/backend/infrastructure/db.js');

const FAKE = path.join(import.meta.dirname, 'fixtures/fake-rag-model.mjs');
type Kb = InstanceType<typeof KnowledgeBase>;
type Engine = InstanceType<typeof RagEngine>;
type Ctx = { dir: string; kb: Kb; db: Awaited<ReturnType<typeof openDatabase>>; start: (opt?: Record<string, unknown>, mode?: 'hybrid' | 'shadow') => Promise<Engine> };

const withRag = (fn: (ctx: Ctx) => Promise<void>) => withTestDb(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-rag-'));
  const db = await openDatabase();
  const kb = new KnowledgeBase(db);
  const engines: Engine[] = [];
  const start = async (opt: Record<string, unknown> = {}, mode: 'hybrid' | 'shadow' = 'hybrid') => {
    writeFileSync(path.join(dir, 'fake.json'), JSON.stringify(opt));
    const rag = new RagEngine(db, { dir, mode, adapter: FAKE, timeoutMs: 1000 });
    engines.push(rag);
    kb.rag = rag;
    await rag.start();
    return rag;
  };
  try { await fn({ dir, kb, db, start }); } finally {
    for (const e of engines) await e.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const count = async (db: Ctx['db'], sql: string) => (await db.get(sql)).n as number;
const VECTORS = 'SELECT count(*) AS n FROM chunk_embeddings';

test('migration trên DB cũ: giữ tài liệu, backfill được', async () => {
  const old = mkdtempSync(path.join(tmpdir(), 'cc-rag-mig-'));
  const all = path.resolve(import.meta.dirname, '../backend/migrations');
  cpSync(all, old, { recursive: true, filter: (src) => !path.basename(src).startsWith('008') });
  try {
    await withTestDb(async () => {
      await runMigrations(old);
      await query("INSERT INTO documents(name,content,saved_at) VALUES('a.txt','Giao hàng 2 ngày',1)");
      await query("INSERT INTO document_chunks(document_name,content,normalized) VALUES('a.txt','Giao hàng 2 ngày','giao hang ngay')");
      assert.deepEqual(await runMigrations(), ['008-chunk-embeddings.sql']);
      assert.equal((await query('SELECT count(*) AS n FROM documents')).rows[0].n, 1);
      assert.equal((await query('SELECT generation FROM rag_state')).rows[0].generation, 0);
    }, { migrate: false })();
  } finally { rmSync(old, { recursive: true, force: true }); }
});

test('lưu, lưu trùng tên, xoá đều tăng thế hệ; vector đi theo đoạn', withRag(async ({ kb, db, start }) => {
  const rag = await start();
  const generation = async () => (await db.get('SELECT generation FROM rag_state')).generation as number;
  await kb.save('ship', 'Giao hàng 2 ngày.');
  const first = await generation();
  await kb.save('ship', 'Giao hàng 3 ngày.');
  assert.ok((await generation()) > first);
  await rag.sync();
  assert.equal(await count(db, VECTORS), 1);
  assert.equal((await db.get('SELECT active_model AS m FROM rag_state')).m, 'fake-1');
  await kb.remove('ship.txt');
  await rag.sync();
  assert.equal(await count(db, VECTORS), 0);
  assert.deepEqual(await kb.search('gửi tới nơi mất bao lâu'), []);
}));

test('khác chữ vẫn tìm ra, nhưng chỉ là bằng chứng yếu', withRag(async ({ kb, start }) => {
  await start();
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  await kb.rag!.sync();
  const found = await kb.search('không ưng thì sao');
  assert.equal(found[0]?.text, 'Hoàn tiền trong 7 ngày.');
  assert.equal(found[0]?.strong, false);
}));

test('khớp từ khoá giữ strong; câu không có đáp án trả rỗng', withRag(async ({ kb, start }) => {
  await start();
  await kb.save('bao-hanh', 'Bảo hành đường may trong 30 ngày.');
  await kb.rag!.sync();
  assert.equal((await kb.search('bảo hành đường may'))[0]?.strong, true);
  assert.deepEqual(await kb.search('lãi suất trả góp ngân hàng'.replace('trả ', '')), []);
}));

test('sửa tài liệu chưa đồng bộ xong thì dùng FTS', withRag(async ({ kb, start }) => {
  const rag = await start({ passageDelayMs: 300 });
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  assert.deepEqual(await kb.search('không ưng thì sao'), []);
  await rag.sync();
  assert.equal((await kb.search('không ưng thì sao')).length, 1);
}));

test('xoá khi đang nhúng: bỏ kết quả muộn, không còn vector mồ côi', withRag(async ({ dir, kb, db, start }) => {
  const rag = await start({ passageDelayMs: 200 });
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  const syncing = rag.sync();
  await embedding(dir);
  await kb.remove('quy-dinh.txt');
  await syncing;
  await rag.sync();
  assert.equal(await count(db, VECTORS), 0);
  assert.deepEqual(await kb.search('không ưng thì sao'), []);
}));

test('khởi động lại chỉ nhúng phần còn thiếu; đổi model giữ vector cũ', withRag(async ({ kb, db, start }) => {
  const rag = await start();
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  await rag.sync();
  await db.exec('UPDATE chunk_embeddings SET created_at = 1');
  await rag.close();

  await kb.save('ship', 'Giao hàng 2 ngày.');
  const again = await start();
  assert.equal(await count(db, VECTORS), 2);
  assert.equal(await count(db, `${VECTORS} WHERE created_at = 1`), 1);
  await again.close();

  await start({ key: 'fake-2' });
  assert.equal(await count(db, VECTORS), 4);
  assert.equal((await db.get('SELECT active_model AS m FROM rag_state')).m, 'fake-2');
}));

test('đoạn cho vector NaN bị cách ly, đoạn khác vẫn nhúng được', withRag(async ({ kb, db, start }) => {
  const rag = await start();
  await kb.save('a', 'HỎNG-NAN');
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  await rag.sync();
  assert.equal(await count(db, VECTORS), 1);
  assert.equal((await kb.search('không ưng thì sao')).length, 1);
}));

test('sai số chiều: không ghi gì, vẫn tìm bằng FTS', withRag(async ({ kb, db, start }) => {
  const rag = await start({ fail: 'dim' });
  await kb.save('ship', 'Giao hàng 2 ngày.');
  await rag.sync();
  assert.equal(await count(db, VECTORS), 0);
  assert.equal((await kb.search('giao hàng'))[0]?.strong, true);
}));

test('quá giờ, chưa có ngưỡng, thiếu model: đều về FTS', withRag(async ({ kb, start }) => {
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  for (const opt of [{ queryDelayMs: 1500 }, { thresholds: {} }]) {
    const rag = await start(opt);
    assert.equal((await kb.search('hoàn tiền'))[0]?.text, 'Hoàn tiền trong 7 ngày.');
    assert.deepEqual(await kb.search('không ưng thì sao'), []);
    await rag.close();
  }
  const broken = new RagEngine(kb.db, { dir: 'khong-co-thu-muc', mode: 'hybrid', adapter: FAKE });
  kb.rag = broken;
  await broken.start();
  assert.equal((await kb.search('hoàn tiền')).length, 1);
  await broken.close();
}));

test('rerank sắp lại và loại; rerank lỗi thì giữ hybrid', withRag(async ({ kb, start }) => {
  await kb.save('a', 'Hoàn tiền thường.');
  await kb.save('b', 'Hoàn tiền ƯU TIÊN.');
  await kb.save('c', 'Hoàn tiền LOẠI.');
  const rag = await start({ rerank: true, thresholds: { cosine: 0.5, rerank: 0 } });
  assert.deepEqual((await kb.search('hoàn tiền')).map((p) => p.source), ['b.txt', 'a.txt']);
  await rag.close();
  await start({ rerank: 'fail', thresholds: { cosine: 0.5, rerank: 0 } });
  assert.equal((await kb.search('không ưng thì sao')).length, 3);
}));

test('shadow trả đúng kết quả FTS', withRag(async ({ kb, start }) => {
  await kb.save('quy-dinh', 'Hoàn tiền trong 7 ngày.');
  await start({}, 'shadow');
  assert.deepEqual(await kb.search('không ưng thì sao'), []);
}));

test('version đổi theo chế độ, model và thế hệ kho', withRag(async ({ kb, start }) => {
  const fts = await kb.version();
  await start();
  const hybrid = await kb.version();
  assert.notEqual(hybrid, fts);
  await kb.save('a', 'Giao hàng.');
  assert.notEqual(await kb.version(), hybrid);
}));

test('fuse: RRF, mã đúng đứng đầu, mã mâu thuẫn bị loại, trùng nội dung bỏ bớt', () => {
  const m = (id: number, content: string, strong = true) => ({ id, source: 's.txt', content, strong });
  assert.deepEqual(fuse('giá', [m(1, 'x'), m(2, 'y')], [m(2, 'y', false), m(3, 'z', false)]).map((r) => [r.id, r.strong]), [[2, true], [1, true], [3, false]]);
  assert.deepEqual(fuse('áo AO-123 giá', [m(1, 'mã AO124 100k'), m(2, 'freeship'), m(3, 'mã ao 123'), m(4, 'mã AO123 90k')], []).map((r) => r.id), [4, 2, 3]);
  assert.deepEqual(fuse('x', [m(2, 'giống'), m(1, 'giống ')], []).map((r) => r.id), [2]);
});

test('RAG_MODE mặc định FTS; thiếu thư mục model thì không bật', withRag(async ({ db }) => {
  assert.equal(ragFromEnv(db, {}), undefined);
  assert.equal(ragFromEnv(db, { RAG_MODE: 'hybrid' }), undefined);
  const rag = ragFromEnv(db, { RAG_MODE: 'shadow', RAG_MODEL_DIR: 'x' });
  assert.equal(rag?.mode, 'shadow');
}));

const calls = (dir: string) => existsSync(path.join(dir, 'calls.log')) ? readFileSync(path.join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean) : [];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Chờ worker thật sự bắt đầu một lượt nhúng, không đoán bằng thời gian cố định. */
const embedding = async (dir: string) => { while (!existsSync(path.join(dir, 'started.log'))) await wait(5); };

test('đóng khi đang nhúng: chờ lượt đang chạy xong rồi mới thoát worker', withRag(async ({ dir, kb, start }) => {
  const rag = await start({ passageDelayMs: 300 });
  await kb.save('a', 'Giao hàng.');
  await embedding(dir);
  await rag.close();
  assert.deepEqual(calls(dir), ['passage']);
}));

test('câu hỏi quá hạn khi còn xếp hàng thì worker bỏ qua', withRag(async ({ dir, kb, db }) => {
  writeFileSync(path.join(dir, 'fake.json'), JSON.stringify({ queryDelayMs: 300 }));
  const rag = new RagEngine(db, { dir, mode: 'hybrid', adapter: FAKE, timeoutMs: 100 });
  kb.rag = rag;
  try {
    await rag.start();
    await Promise.all(['giao', 'hàng', 'đổi'].map((q) => kb.search(q)));
    await kb.save('moc', 'Mốc.'); // worker xử lý tuần tự: nhúng xong đoạn này tức là các câu hỏi xếp trước đã qua lượt
    await rag.sync();
    assert.equal(calls(dir).filter((c) => c === 'query').length, 1);
  } finally { await rag.close(); }
}));

test('mã hàng: chữ thường gặp dính số không bị coi là mã, tên tệp không gây loại', () => {
  const m = (id: number, content: string, source = 's.txt') => ({ id, source, content, strong: true });
  assert.equal(fuse('giá250k còn không', [m(1, 'Áo 250k', 'bang-gia-2024.txt')], []).length, 1);
  assert.equal(fuse('có size40 không', [m(1, 'size38 size39 size42')], []).length, 1);
  assert.equal(fuse('ship30k về Q10 được không', [m(1, 'Q12 ship 30k')], []).length, 1);
  assert.equal(fuse('mã AO123', [m(1, 'mã AO123', 'lo-ao999.txt'), m(2, 'mã AO124')], []).length, 1);
});

test('đoạn khớp từ khoá mạnh không bị đoạn yếu đẩy khỏi top 3', () => {
  const list = [false, false, false, true].map((strong, id) => ({ id, source: 's', content: String(id), strong }));
  assert.deepEqual(keepStrong(list).slice(0, 3).map((m) => m.id), [0, 1, 3]);
  assert.deepEqual(keepStrong(list.slice(0, 3)).map((m) => m.id), [0, 1, 2]);
});

test('manifest: đúng checksum mới nạp, thoát thư mục bị chặn', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-man-'));
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  const files = { 'm.onnx': 'M', 't.json': '{}', 'c.json': '{}' };
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  const embedding = { model: 'm.onnx', tokenizer: 't.json', tokenizerConfig: 'c.json', dimensions: 4 };
  const manifest = { license: 'MIT', embedding, files: Object.fromEntries(Object.entries(files).map(([n, t]) => [n, sha(t)])) };
  const write = (m: unknown) => writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
  try {
    write(manifest);
    const { key } = await readManifest(dir);
    write({ ...manifest, embedding: { ...embedding, queryPrefix: 'query: ' } });
    assert.notEqual((await readManifest(dir)).key, key);
    // Đổi riêng reranker không phải lý do nhúng lại cả kho.
    writeFileSync(path.join(dir, 'r.onnx'), 'R');
    write({ ...manifest, reranker: { model: 'r.onnx', tokenizer: 't.json', tokenizerConfig: 'c.json' }, files: { ...manifest.files, 'r.onnx': sha('R') } });
    assert.equal((await readManifest(dir)).key, key);
    write({ ...manifest, license: '' });
    await assert.rejects(readManifest(dir), /license/);
    write({ ...manifest, embedding: { ...embedding, model: '../m.onnx' } });
    await assert.rejects(readManifest(dir), /m\.onnx/);
    write(manifest);
    writeFileSync(path.join(dir, 'm.onnx'), 'đã sửa');
    await assert.rejects(readManifest(dir), /checksum/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('meanPool bỏ token đệm', () => {
  assert.deepEqual([...meanPool(new Float32Array([1, 1, 3, 3, 9, 9]), [1, 1, 0], 2)], [2, 2]);
});

test('tập đánh giá: đủ câu, đủ câu không đáp án, đáp án chỉ nằm ở một tài liệu', () => {
  const data = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/rag-eval.json'), 'utf8')) as { docs: Record<string, string>; intents: { id: string; split: string; expect: string; questions: [string, string][] }[] };
  const all = data.intents.flatMap((i) => i.questions);
  assert.ok(all.length >= 150, `${all.length} câu`);
  assert.ok(all.filter(([group]) => group === 'noanswer').length >= 30);
  assert.equal(new Set(all.map(([, q]) => q)).size, all.length);
  assert.equal(new Set(data.intents.map((i) => i.id)).size, data.intents.length);
  for (const i of data.intents) {
    assert.ok(i.split === 'tune' || i.split === 'eval');
    if (i.expect) assert.equal(Object.values(data.docs).filter((d) => d.includes(i.expect)).length, 1, i.id);
  }
});

test('câu không dấu: model chấm kém nên chỉ tin từ khoá, vẫn lọc mã hàng', withRag(async ({ kb, start }) => {
  await start({ rerank: true, thresholds: { cosine: 0.5, rerank: 0 } });
  await kb.save('bao-hanh', 'Bảo hành đường may 30 ngày. LOẠI');
  await kb.save('price', 'Mã AO-123 giá 200k.');
  await kb.rag!.sync();
  // Model giả chấm đoạn LOẠI dưới ngưỡng: câu có dấu bị lọc, câu không dấu thì không qua model.
  assert.deepEqual(await kb.search('bảo hành đường may'), []);
  assert.equal((await kb.search('bao hanh duong may'))[0]?.strong, true);
  assert.deepEqual(await kb.search('gia AO999'), []);
}));
