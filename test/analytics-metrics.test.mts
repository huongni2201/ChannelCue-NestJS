import assert from 'node:assert/strict';
import { test } from 'node:test';

// File thuần của giao diện, Node chạy thẳng .ts (không import gì khác).
const { sum, periodChange, lastDays, engagementRate, niceMax, heatmapGrid, shortDay } = await import('../frontend/src/features/analytics/metrics.ts');

test('bảng và biểu đồ dùng cùng ngày/tháng, giữ ngày gốc khi có múi giờ', () => {
  assert.equal(shortDay('2026-01-09'), '9/1');
  assert.equal(shortDay('2026-12-31T23:30:00-05:00'), '31/12');
});

const days = [
  { day: '2026-11-01', views: 10, likes: 1 },
  { day: '2026-11-02', views: 20 },
  { day: '2026-11-03', views: 30, likes: 2 },
  { day: '2026-11-04', views: 50, likes: 4 },
];

test('sum bỏ qua ô thiếu', () => {
  assert.equal(sum(days, 'views'), 110);
  assert.equal(sum(days, 'likes'), 7);
  assert.equal(sum(days, 'followers'), 0);
});

test('periodChange so size ngày cuối với size ngày liền trước', () => {
  assert.deepEqual(periodChange(days, 'views', 2), { current: 80, previous: 30, pct: 167 });
  assert.deepEqual(periodChange(days, 'views', 1), { current: 50, previous: 30, pct: 67 });
});

test('periodChange: kỳ trước bằng 0 thì pct là null', () => {
  assert.deepEqual(periodChange(days.slice(2), 'views', 1), { current: 50, previous: 30, pct: 67 });
  assert.deepEqual(periodChange(days, 'followers', 2), { current: 0, previous: 0, pct: null });
  assert.equal(periodChange([{ day: '2026-11-01', views: 0 }, { day: '2026-11-02', views: 5 }], 'views', 1).pct, null);
});

test('engagementRate = (tim + bình luận + chia sẻ) / view, 0 khi chưa có view', () => {
  assert.equal(engagementRate({ views: 200, likes: 10, comments: 5, shares: 5 }), 0.1);
  assert.equal(engagementRate({ views: 0, likes: 3, comments: 0, shares: 0 }), 0);
});

test('niceMax làm tròn lên 1, 2, 5 × 10^n', () => {
  assert.equal(niceMax(0), 1);
  assert.equal(niceMax(5), 5);
  assert.equal(niceMax(137), 200);
  assert.equal(niceMax(201), 500);
  assert.equal(niceMax(501), 1000);
  assert.equal(niceMax(0.3), 0.5);
});

test('heatmapGrid: hàng = ngày cũ → mới, 24 cột, giờ thiếu là 0', () => {
  const g = heatmapGrid([
    { day: '2026-11-19', hour: 3, value: 4 },
    { day: '2026-11-18', hour: 0, value: 2 },
    { day: '2026-11-18', hour: 23, value: 7 },
  ]);
  assert.deepEqual(g.days, ['2026-11-18', '2026-11-19']);
  assert.ok(g.cells.every((row) => row.length === 24));
  assert.equal(g.cells[0][0], 2);
  assert.equal(g.cells[0][23], 7);
  assert.equal(g.cells[1][3], 4);
  assert.equal(g.cells[1][0], 0);
  assert.equal(g.max, 7);
  assert.deepEqual(heatmapGrid([]), { days: [], cells: [], max: 0 });
});

test('periodChange tính theo ngày lịch, không theo số dòng, khi dữ liệu có khoảng trống', () => {
  const gap = [{ day: '2026-11-01', views: 10 }, { day: '2026-11-10', views: 50 }];
  assert.deepEqual(periodChange(gap, 'views', 2), { current: 50, previous: 0, pct: null });
});

test('lastDays lấy các dòng trong size ngày lịch cuối cùng', () => {
  const rows = [{ day: '2026-11-01' }, { day: '2026-11-05' }, { day: '2026-11-09' }, { day: '2026-11-10' }];
  assert.deepEqual(lastDays(rows, 2).map((d) => d.day), ['2026-11-09', '2026-11-10']);
  assert.deepEqual(lastDays(rows, 7).map((d) => d.day), ['2026-11-05', '2026-11-09', '2026-11-10']);
  assert.deepEqual(lastDays([], 7), []);
});
