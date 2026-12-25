import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertHasData, parsePageInsights, parsePosts, PAGE_METRICS } from '../dist/backend/modules/social/analytics/facebook-parse.js';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/facebook/${name}`, import.meta.url), 'utf8'));

test('PAGE_METRICS chỉ gồm 7 metric hợp lệ, không có metric đã gỡ', () => {
  assert.deepEqual(Object.keys(PAGE_METRICS).sort(), [
    'page_daily_follows_unique', 'page_daily_unfollows_unique', 'page_follows', 'page_media_view', 'page_post_engagements', 'page_total_media_view_unique', 'page_video_views']);
  assert.ok(!Object.keys(PAGE_METRICS).some((m) => /page_impressions|page_fans|page_fan_adds|page_engaged_users|page_consumptions/.test(m)));
});

test('parsePageInsights đổi đủ 7 tên metric; ngày = end_time trừ 1 ngày', () => {
  const { daily, warnings } = parsePageInsights(read('insights.json'));
  assert.deepEqual(warnings, []);
  assert.equal(daily.length, 21);
  const at = (day: string, metric: string) => daily.find((d) => d.day === day && d.metric === metric)?.value;
  assert.equal(at('2026-11-22', 'views'), 100);
  assert.equal(at('2026-11-24', 'views'), 150);
  assert.equal(at('2026-11-23', 'reach'), 120);
  assert.equal(at('2026-11-23', 'engagements'), 20);
  assert.equal(at('2026-11-24', 'followers'), 1012);
  assert.equal(at('2026-11-23', 'follows_new'), 12);
  assert.equal(at('2026-11-22', 'follows_lost'), 1);
  assert.equal(at('2026-11-22', 'video_views'), 30);
});

test('parsePageInsights bỏ metric lạ vào warnings', () => {
  const r = read('insights.json');
  r.data.push({ name: 'page_fans', period: 'day', values: [{ value: 5, end_time: '2026-11-25T08:00:00+0000' }] });
  const { daily, warnings } = parsePageInsights(r);
  assert.equal(daily.length, 21);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /page_fans/);
});

test('parsePageInsights: một metric bị lỗi 100 thì 6 metric còn lại vẫn có, cảnh báo nêu tên metric lỗi', () => {
  const r = read('insights.json');
  r.data = r.data.filter((m: { name: string }) => m.name !== 'page_video_views');
  const { daily, warnings } = parsePageInsights(r, { page_video_views: '(#100) The value must be a valid insights metric' });
  assert.equal(daily.length, 18);
  assert.ok(!daily.some((d) => d.metric === 'video_views'));
  assert.match(warnings.join('\n'), /Metric page_video_views: \(#100\)/);
});

test('parsePageInsights bỏ qua giá trị không phải số hoặc end_time hỏng', () => {
  const { daily } = parsePageInsights({ data: [{ name: 'page_media_view', values: [{ value: { a: 1 }, end_time: '2026-11-25T08:00:00+0000' }, { value: 3, end_time: 'hỏng' }, { value: 7, end_time: '2026-11-25T08:00:00+0000' }] }] });
  assert.deepEqual(daily, [{ day: '2026-11-24', metric: 'views', value: 7 }]);
});

test('parsePosts: reaction, bình luận, chia sẻ, lượt xem; thiếu trường thì mặc định', () => {
  const posts = parsePosts(read('posts.json'), '2026-11-25', { '123_1': 500 });
  assert.equal(posts.length, 3);
  assert.deepEqual(posts[0], { id: '123_1', title: 'Bài A: mẫu áo mới', url: 'https://www.facebook.com/123/posts/1', postedOn: '2026-11-20', takenOn: '2026-11-25', views: 500, likes: 10, comments: 2, shares: 3 });
  assert.equal(posts[1].title, '', 'bài không có message');
  assert.equal(posts[1].shares, 0, 'bài không có shares');
  assert.equal(posts[1].views, -1, 'bài không đo được là chưa đo, không phải 0');
  assert.equal(posts[2].title.length, 200, 'tiêu đề cắt 200 ký tự');
});

test('assertHasData: rỗng ném lỗi không retry; có dữ liệu thì qua', () => {
  assert.throws(() => assertHasData([]), (e: Error & { retryable?: boolean }) => /read_insights/.test(e.message) && /100 lượt thích/.test(e.message) && e.retryable === false);
  assert.doesNotThrow(() => assertHasData([{ day: '2026-11-24', metric: 'views', value: 1 }]));
});
