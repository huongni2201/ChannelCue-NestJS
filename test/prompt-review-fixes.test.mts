// Prompt chào hàng và bài Facebook: có luật chung, hồ sơ shop, và câu có dữ kiện lạ bị loại.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const store = await import('../dist/backend/infrastructure/store.js');
const { NO_INVENT_RULE } = await import('../dist/backend/infrastructure/business-profile-text.js');
const { favoritePosts, FACEBOOK_POST_RULES } = await import('../dist/backend/modules/social/social/facebook-post-rules.js');
const { outreachPrompt } = await import('../dist/backend/modules/social/social/outreach-drafting.js');
const { adaptPrompt } = await import('../dist/backend/modules/social/social/post-adapt.js');

test('bài mẫu chỉ lấy bài chủ đánh dấu đăng lại và đã đăng', withTestDb(async () => {
  await store.initializeStore();
  assert.equal(favoritePosts(), '');
  store.getDb().posts = [
    { id: '1', status: 'published', evergreen: true, content: 'Bài hay' }, { id: '2', status: 'published', content: 'Bài thường' },
    { id: '3', status: 'draft', evergreen: true, content: 'Bản nháp' }, { id: '4', status: 'published', evergreen: true, recycledFrom: '1', content: 'Bản đăng lại' },
  ];
  const text = favoritePosts();
  assert.match(text, /Bài hay/);
  assert.doesNotMatch(text, /Bài thường|Bản nháp|Bản đăng lại/);
}));

test('luật không bịa có trong bài Facebook, chào hàng và bài nhiều kênh', withTestDb(async () => {
  await store.initializeStore();
  assert.ok(FACEBOOK_POST_RULES.includes(NO_INVENT_RULE));
  assert.ok(adaptPrompt('Ý >>> tưởng', ['reels']).includes(NO_INVENT_RULE));
  assert.equal(adaptPrompt('Ý >>> tưởng', ['reels']).match(/>>>/g)?.length, 1);
  assert.ok(outreachPrompt({ id: 'l', text: 'cần mua áo', author: 'An' } as never, {} as never).messages[0].content.includes(NO_INVENT_RULE));
}));
