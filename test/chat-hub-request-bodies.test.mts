import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startMainServer } from './helpers/main-server.mts';

// Body sai kiểu trả 400 có lời giải thích; mục không gửi thì giữ nguyên, không bị ghi rỗng.
test('API Kênh Chat: body sai kiểu bị từ chối, /api/config thiếu trường giữ cấu hình đang lưu', withTestDb(async (schema) => {
  const { base, close } = await startMainServer(schema, { persona: 'Xưng em', enabled: true, quickReplies: [{ when: 'giá', reply: 'Dạ' }], web: { name: 'Shop', color: '#112233', greeting: 'Chào' },
    zalo: { replyInGroups: true, mentionName: 'shop' } });
  const post = (path: string, body: string) => fetch(base + '/chat-hub' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const status = async () => {
    const c = (await (await fetch(base + '/chat-hub/api/status')).json()).config;
    return { enabled: c.enabled, model: c.model, persona: c.persona, quickReplies: c.quickReplies, zalo: c.zalo, web: c.web, tags: c.tags.map((t: { id: string; name: string }) => [t.id, t.name]), templates: c.templates };
  };
  try {
    const before = await status();
    for (const path of ['/api/config', '/api/tags-templates', '/api/staff', '/api/inbox/send', '/api/inbox/memory', '/api/inbox/takeover', '/api/inbox/tags', '/api/inbox/assign',
      '/api/learning/review', '/api/documents', '/api/documents/delete', '/api/bot-test', '/api/post-channels', '/api/erp/write', '/api/erp/sheet', '/api/erp/import-csv', '/api/erp/drive']) {
      for (const body of ['null', '[]', '{']) {
        const r = await post(path, body);
        assert.equal(r.status, 400, `${path} ${body}`);
        assert.equal(typeof (await r.json()).error, 'string', path);
      }
    }
    for (const body of ['{"quickReplies":{}}', '{"quickReplies":[null]}', '{"ignoreList":"a"}', '{"zalo":[]}', '{"persona":{}}', '{"facebook":{"pages":{}}}']) {
      assert.equal((await post('/api/config', body)).status, 400, body);
    }
    assert.equal((await post('/api/tags-templates', '{"tags":{}}')).status, 400);
    assert.equal((await post('/api/erp/write', '{"changes":[null]}')).status, 400);
    assert.deepEqual(await status(), before);

    assert.equal((await post('/api/config', '{"model":"m2","zalo":{"mentionName":"mới"}}')).status, 200);
    assert.deepEqual(await status(), { ...before, model: 'm2', zalo: { replyInGroups: true, mentionName: 'mới' } });

    assert.equal((await post('/api/tags-templates', '{}')).status, 200);
    assert.deepEqual(await status(), { ...before, model: 'm2', zalo: { replyInGroups: true, mentionName: 'mới' } });
  } finally {
    await close();
  }
}));
