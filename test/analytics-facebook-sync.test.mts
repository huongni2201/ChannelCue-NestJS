import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { query } from '../dist/backend/infrastructure/db.js';
import { syncFacebook } from '../dist/backend/modules/social/analytics/facebook-sync.js';
import { getSummary } from '../dist/backend/modules/social/analytics/store.js';
import { withTestDb } from './helpers/db.mts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/facebook/${name}`, import.meta.url), 'utf8'));
const TOKEN = 'EAABsecrettoken123456';
const page = { id: 'p1', name: 'Shop A', token: TOKEN };
const NOW = new Date('2026-11-25T12:00:00Z');
type Call = { url: string; params: Record<string, string | number> };

/** Graph giả: tra theo đường dẫn và tên metric. `insights[metric]` là phản hồi riêng cho metric đó. */
function graph(over: { insights?: Record<string, unknown>; posts?: unknown; postViews?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  const all = fixture('insights.json').data as { name: string }[];
  const fetcher = async (url: string, params: Record<string, string | number>) => {
    calls.push({ url, params });
    if (/\/p1\/insights$/.test(url)) {
      const m = String(params.metric);
      const given = over.insights?.[m];
      if (given !== undefined) return { status: 200, data: given };
      return { status: 200, data: { data: all.filter((x) => x.name === m) } };
    }
    if (/\/p1\/posts$/.test(url) || url.includes('after=')) return { status: 200, data: over.posts ?? fixture('posts.json') };
    const post = /\/(\w+_\d+)\/insights$/.exec(url)?.[1];
    if (post) {
      const given = over.postViews?.[post];
      if (given !== undefined) return { status: 200, data: given };
      return { status: 200, data: { data: [{ name: 'post_media_view', period: 'lifetime', values: [{ value: post === '123_1' ? 500 : 5 }] }] } };
    }
    return { status: 404, data: {} };
  };
  return { fetcher, calls };
}
const err = (code: number, message: string) => ({ error: { code, message } });
const dailyCount = async () => Number((await query<{ n: string }>(`SELECT count(*) AS n FROM an_daily WHERE platform = 'facebook'`)).rows[0].n);

test('sync Facebook: lưu 7 metric theo ngày và 3 bài kèm lượt xem từng bài', withTestDb(async () => {
  const { fetcher } = graph();
  const r = await syncFacebook(page, { fetcher, now: NOW, firstRun: true });
  assert.ok(r.rows > 20);
  assert.deepEqual(r.warnings, []);
  const s = await getSummary('facebook', 'p1', 0);
  assert.equal(s.days.length, 3);
  assert.equal(s.days[0].views, 100);
  assert.equal(s.days[0].video_views, 30);
  assert.equal(s.posts.length, 3);
  assert.equal(s.posts.find((p) => p.id === '123_1')?.views, 500);
  assert.equal(s.lastImport?.ok, true);
}));

test('sync Facebook: cả 7 metric rỗng thì ném lỗi không retry và không lưu gì', withTestDb(async () => {
  const empty = Object.fromEntries(['page_media_view', 'page_total_media_view_unique', 'page_post_engagements', 'page_follows', 'page_daily_follows_unique', 'page_daily_unfollows_unique', 'page_video_views'].map((m) => [m, { data: [] }]));
  await assert.rejects(syncFacebook(page, { fetcher: graph({ insights: empty }).fetcher, now: NOW, firstRun: true }),
    (e: Error & { retryable?: boolean }) => /read_insights/.test(e.message) && e.retryable === false);
  assert.equal(await dailyCount(), 0);
}));

test('sync Facebook: một metric lỗi 100 thì 6 metric còn lại vẫn lưu, cảnh báo nêu metric lỗi', withTestDb(async () => {
  const { fetcher } = graph({ insights: { page_video_views: err(100, '(#100) The value must be a valid insights metric') } });
  const r = await syncFacebook(page, { fetcher, now: NOW, firstRun: true });
  assert.match(r.warnings.join('\n'), /page_video_views/);
  const s = await getSummary('facebook', 'p1', 0);
  assert.equal(s.days[0].video_views, undefined);
  assert.equal(s.days[0].views, 100);
}));

test('sync Facebook: lỗi token 190 không để lộ token và không retry', withTestDb(async () => {
  const { fetcher } = graph({ insights: { page_media_view: err(190, `Error validating access token: ${TOKEN} expired (https://graph.facebook.com/v27.0/p1/insights?access_token=${TOKEN})`) } });
  await assert.rejects(syncFacebook(page, { fetcher, now: NOW, firstRun: true }), (e: Error & { retryable?: boolean }) => {
    assert.ok(!e.message.includes(TOKEN), 'token lọt vào thông báo lỗi');
    return /Token Facebook hết hạn hoặc thiếu quyền/.test(e.message) && e.retryable === false;
  });
  assert.equal(await dailyCount(), 0);
}));

test('sync Facebook: lỗi tạm (giới hạn tốc độ) thì được retry và cũng không lộ token', withTestDb(async () => {
  const { fetcher } = graph({ insights: { page_media_view: err(4, `Rate limit ${TOKEN}`) } });
  await assert.rejects(syncFacebook(page, { fetcher, now: NOW, firstRun: true }), (e: Error & { retryable?: boolean }) => !e.message.includes(TOKEN) && e.retryable !== false);
}));

test('sync Facebook: lỗi mạng của axios có URL kèm token cũng bị che', withTestDb(async () => {
  const fetcher = async (url: string) => { throw new Error(`connect ETIMEDOUT ${url}?access_token=${TOKEN}`); };
  await assert.rejects(syncFacebook(page, { fetcher, now: NOW, firstRun: true }), (e: Error) => !e.message.includes(TOKEN) && /ETIMEDOUT/.test(e.message));
}));

test('sync Facebook: paging.next lặp lại cùng URL thì dừng, gọi /posts tối đa 2 lần', withTestDb(async () => {
  const next = 'https://graph.facebook.com/v27.0/p1/posts?after=abc';
  const posts = { ...fixture('posts.json'), paging: { next } };
  const { fetcher, calls } = graph({ posts });
  await syncFacebook(page, { fetcher, now: NOW, firstRun: true });
  assert.ok(calls.filter((c) => /\/posts$/.test(c.url) || c.url.includes('after=')).length <= 2);
}));

test('sync Facebook: cửa sổ ngày 89 ngày lần đầu, 14 ngày các lần sau', withTestDb(async () => {
  for (const [firstRun, days] of [[true, 89], [false, 14]] as const) {
    const { fetcher, calls } = graph();
    await syncFacebook(page, { fetcher, now: NOW, firstRun });
    const c = calls.find((x) => /\/p1\/insights$/.test(x.url))!;
    assert.equal(Number(c.params.until) - Number(c.params.since), days * 86400);
    assert.equal(Number(c.params.until), Math.floor(NOW.getTime() / 1000));
    assert.equal(c.params.period, 'day');
  }
}));

test('sync Facebook: lượt xem một bài lỗi thì bài đó là chưa đo, các bài khác vẫn có', withTestDb(async () => {
  const { fetcher } = graph({ postViews: { '123_1': err(100, 'không có metric') } });
  await syncFacebook(page, { fetcher, now: NOW, firstRun: true });
  const posts = (await getSummary('facebook', 'p1', 0)).posts;
  assert.equal(posts.find((p) => p.id === '123_1')?.views, null);
  assert.equal(posts.find((p) => p.id === '123_3')?.views, 5);
}));

test('sync Facebook: không truyền firstRun thì tự suy: chưa có dữ liệu là lần đầu (89 ngày), có rồi là 14 ngày', withTestDb(async () => {
  const first = graph();
  await syncFacebook(page, { fetcher: first.fetcher, now: NOW });
  const second = graph();
  await syncFacebook(page, { fetcher: second.fetcher, now: NOW });
  const span = (g: ReturnType<typeof graph>) => { const c = g.calls.find((x) => /\/p1\/insights$/.test(x.url))!; return (Number(c.params.until) - Number(c.params.since)) / 86400; };
  assert.deepEqual([span(first), span(second)], [89, 14]);
}));

test('sync Facebook: cả 7 metric lỗi 100 (Page id sai) thì lỗi nêu đúng thông báo của Graph, không đổ cho quyền read_insights', withTestDb(async () => {
  const bad = err(100, '(#100) Unsupported get request. Object with ID does not exist');
  const insights = Object.fromEntries(['page_media_view', 'page_total_media_view_unique', 'page_post_engagements', 'page_follows', 'page_daily_follows_unique', 'page_daily_unfollows_unique', 'page_video_views'].map((m) => [m, bad]));
  await assert.rejects(syncFacebook(page, { fetcher: graph({ insights }).fetcher, now: NOW, firstRun: true }),
    (e: Error & { retryable?: boolean }) => /Unsupported get request/.test(e.message) && e.retryable === false && !e.message.includes(TOKEN));
  assert.equal(await dailyCount(), 0);
}));

test('sync Facebook: theo paging.next thì không gắn thêm access_token (URL next đã có sẵn)', withTestDb(async () => {
  const posts = { ...fixture('posts.json'), paging: { next: 'https://graph.facebook.com/v27.0/p1/posts?after=abc&access_token=SOMETOKEN' } };
  const { fetcher, calls } = graph({ posts });
  await syncFacebook(page, { fetcher, now: NOW, firstRun: true });
  const follow = calls.find((c) => c.url.includes('after=abc'))!;
  assert.ok(follow, 'phải gọi trang kế tiếp');
  assert.ok(!('access_token' in follow.params), 'token bị gắn hai lần');
  const first = calls.find((c) => /\/p1\/posts$/.test(c.url))!;
  assert.equal(first.params.access_token, TOKEN, 'lần gọi đầu vẫn phải có token');
}));
