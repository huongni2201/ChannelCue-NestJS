// Khách quét từ bình luận: mỗi người một lead, có link hồ sơ để nhắn được.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

process.env.REVID_DATA_DIR = path.join(os.tmpdir(), `cc-lead-identity-${process.pid}`);
const store = await import('../dist/backend/infrastructure/store.js');
const leads = await import('../dist/backend/modules/social/social/leads.js');
const outreach = await import('../dist/backend/modules/social/social/outreach.js');
const dbTest = (fn: () => Promise<void>) => withTestDb(async () => { try { await fn(); } finally { await store.flushDb(); } });

const POST = 'https://www.facebook.com/groups/g/posts/1';
const comment = (author: string, phone: string, authorUrl = '') => ({ author, authorUrl, text: `ib ${phone}`, postUrl: POST, phones: [phone], inComments: true, accountId: 'fb1' });

async function setup() {
  await store.initializeStore();
  const d = store.getDb();
  d.leads = [];
  d.leadScans = [];
  return d;
}

test('ba người bình luận cùng một bài thành ba lead, quét lại không nhân đôi', dbTest(async () => {
  const d = await setup();
  const batch = [comment('An', '0901111111'), comment('Bình', '0902222222'), comment('Chi', '0903333333')];
  leads.ingestLeads({ leads: batch });
  leads.ingestLeads({ leads: batch });
  assert.deepEqual(d.leads.map((l: any) => [l.author, l.phones]).sort(), [['An', ['0901111111']], ['Bình', ['0902222222']], ['Chi', ['0903333333']]]);
}));

test('bài quét lần hai vẫn gộp vào lead của bài, không gộp vào người bình luận', dbTest(async () => {
  const d = await setup();
  leads.ingestLeads({ leads: [comment('An', '0901111111')] });
  leads.ingestLeads({ leads: [{ author: 'Chủ bài', text: 'bán máy 0904444444', postUrl: POST, phones: ['0904444444'] }] });
  leads.ingestLeads({ leads: [{ author: '', text: 'bán máy 0905555555', postUrl: POST, phones: ['0905555555'] }] });
  assert.deepEqual(d.leads.map((l: any) => [l.author, l.phones]).sort(), [['An', ['0901111111']], ['Chủ bài', ['0904444444', '0905555555']]]);
}));

test('link hồ sơ trong nhóm đổi sang link nhắn tin được', dbTest(async () => {
  const d = await setup();
  leads.ingestLeads({ leads: [
    comment('An', '0901111111', 'https://www.facebook.com/groups/123/user/100004/?__cft__[0]=abc&__tn__=R'),
    comment('Bình', '0902222222', 'https://www.facebook.com/binh.tran?comment_id=55&__tn__=R'),
    comment('Chi', '0903333333', 'https://www.facebook.com/profile.php?id=100007&comment_id=66'),
  ] });
  const url = Object.fromEntries(d.leads.map((l: any) => [l.author, l.authorUrl]));
  assert.deepEqual(url, {
    An: 'https://www.facebook.com/profile.php?id=100004',
    Bình: 'https://www.facebook.com/binh.tran',
    Chi: 'https://www.facebook.com/profile.php?id=100007',
  });
  assert.deepEqual(outreach.dmTarget({ profileUrl: url.An }), { userId: '100004', threadId: '100004' });
}));
