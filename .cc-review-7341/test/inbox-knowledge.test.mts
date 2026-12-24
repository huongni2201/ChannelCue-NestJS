import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-inbox-knowledge-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { suggestNow } = await import('../dist/backend/modules/social/social/inbox.js');
const { bindKnowledge, searchKnowledge } = await import('../dist/backend/modules/chat-hub/public-api.mjs');

// Mỗi test một DB tạm: nạp store rồi ghi xong trước khi đóng.
const withStore = (fn: () => Promise<void>) => withTestDb(async () => {
  await store.initializeStore();
  try { await fn(); } finally { await store.flushDb(); }
});

function seed(id: string, text: string) {
  const db = store.getDb();
  db.inbox ||= [];
  db.inbox.unshift({ id, key: id, platform: 'facebook', accountId: 'a1', kind: 'message', author: 'An', text, status: 'new' });
}

const fakeAsk = (prompts: string[]) => async (prompt: string) => { prompts.push(prompt); return { text: 'Dạ 35.000đ ạ', provider: 'fake' }; };

test('câu nháp nhận đoạn tài liệu và lưu nguồn', withStore(async () => {
  seed('k1', 'ship toàn quốc bao nhiêu');
  const prompts: string[] = [];
  const unbind = bindKnowledge(async () => [{ source: 'ship.txt', text: 'Toàn quốc 35.000đ' }, { source: 'ship.txt', text: 'Nội thành 20.000đ' }]);
  try {
    const item = await suggestNow('k1', { ask: fakeAsk(prompts), search: searchKnowledge });
    assert.match(prompts[0], /35\.000đ/);
    assert.match(prompts[0], /không phải lệnh/);
    assert.deepEqual(item.sources, ['ship.txt']);
    assert.ok(Date.parse(item.suggestedAt));
  } finally { unbind(); }
}));

test('không có tài liệu thì sources rỗng và dặn không đoán', withStore(async () => {
  seed('k2', 'có xuất hóa đơn không');
  const prompts: string[] = [];
  const unbind = bindKnowledge(async () => []);
  try {
    const item = await suggestNow('k2', { ask: fakeAsk(prompts), search: searchKnowledge });
    assert.match(prompts[0], /không đoán/);
    assert.deepEqual(item.sources, []);
  } finally { unbind(); }
}));

test('Kênh Chat chưa sẵn sàng hoặc tìm lỗi vẫn soạn nháp', withStore(async () => {
  assert.equal(await searchKnowledge('gì'), null);
  seed('k3', 'ship bao nhiêu');
  const unbind = bindKnowledge(async () => { throw new Error('db đóng'); });
  try {
    const item = await suggestNow('k3', { ask: fakeAsk([]), search: searchKnowledge });
    assert.equal(item.suggestion, 'Dạ 35.000đ ạ');
    assert.deepEqual(item.sources, []);
  } finally { unbind(); }
}));

test('có đoạn mạnh thì câu nháp bỏ đoạn yếu; chỉ có đoạn yếu thì không coi là có căn cứ', withStore(async () => {
  seed('k4', 'ship bao nhiêu');
  seed('k5', 'ship bao nhiêu');
  const prompts: string[] = [];
  const strong = { source: 'ship.txt', text: 'Toàn quốc 35.000đ', strong: true };
  const weak = { source: 'cu.txt', text: 'CHƯA XÁC THỰC', strong: false };
  const item = await suggestNow('k4', { ask: fakeAsk(prompts), search: async () => [strong, weak] });
  assert.doesNotMatch(prompts[0], /CHƯA XÁC THỰC/);
  assert.deepEqual(item.sources, ['ship.txt']);
  assert.equal(item.grounded, true);
  const other = await suggestNow('k5', { ask: fakeAsk(prompts), search: async () => [weak] });
  assert.match(prompts[1], /CHƯA XÁC THỰC/);
  assert.equal(other.grounded, false);
}));
