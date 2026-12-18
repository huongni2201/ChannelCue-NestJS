import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { query } from "../dist/backend/infrastructure/db.js";
import {
  DEFAULT_HOURS,
  bestHours,
  bestTime,
  nextSlot,
} from "../dist/backend/modules/social/analytics/best-time.js";

test("bestHours: cộng theo giờ qua các ngày, lấy top 3, trả tăng dần", () => {
  const a = [
    { hour: 20, value: 50 },
    { hour: 20, value: 60 },
    { hour: 8, value: 90 },
    { hour: 12, value: 70 },
    { hour: 3, value: 1 },
  ];
  assert.deepEqual(bestHours(a), [8, 12, 20]);
});

test("bestHours: rỗng → DEFAULT_HOURS", () => {
  assert.deepEqual(bestHours([]), DEFAULT_HOURS);
});

test("nextSlot: cách now dưới 15 phút thì sang giờ kế; hết giờ trong ngày thì sang ngày sau", () => {
  assert.equal(nextSlot([11, 19], new Date("2026-12-19T10:50:00")).getHours(), 19);
  const d = nextSlot([11], new Date("2026-12-19T22:00:00"));
  assert.deepEqual([d.getDate(), d.getHours(), d.getMinutes()], [20, 11, 0]);
});

test("bestTime: tài khoản chưa có số liệu analytics → trả giờ mặc định, không lỗi", withTestDb(async () => {
  const res = await bestTime("facebook", "no-such-account");
  assert.deepEqual(res, { hours: DEFAULT_HOURS, source: "default" });
}));

test("bestTime: có số liệu hoạt động → trả top 3 giờ và source=data", withTestDb(async () => {
  await query(
    `INSERT INTO an_breakdown(platform, account, taken_on, kind, key, value) VALUES
      ('facebook', 'page1', '2026-12-18', 'active_hour', '2026-12-17 09', '80'),
      ('facebook', 'page1', '2026-12-18', 'active_hour', '2026-12-17 18', '120'),
      ('facebook', 'page1', '2026-12-18', 'active_hour', '2026-12-18 18', '90'),
      ('facebook', 'page1', '2026-12-18', 'active_hour', '2026-12-18 22', '100'),
      ('facebook', 'page1', '2026-12-18', 'active_hour', '2026-12-18 03', '5')`,
  );
  const res = await bestTime("facebook", "page1");
  assert.deepEqual(res, { hours: [9, 18, 22], source: "data" });
}));
