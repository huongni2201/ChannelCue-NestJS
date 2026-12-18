import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseCount,
  findOutliers,
  remakePrompt,
} from "../dist/backend/modules/social/social/competitors.js";

test("parseCount: đọc đúng 1,2K, 3,4 Tr, 1.234, 12, rỗng, 2 N và chuỗi cảm xúc", () => {
  assert.deepEqual(
    ["1,2K", "3,4 Tr", "1.234", "12", "", "2 N"].map(parseCount),
    [1200, 3400000, 1234, 12, null, 2000],
  );
  assert.equal(parseCount("1.234.567"), 1234567);
  assert.equal(parseCount("1.5M"), 1500000);
  assert.equal(parseCount("Tất cả cảm xúc: 2,5K"), 2500);
  assert.equal(parseCount("không có số"), null);
});

test("findOutliers: ≥ 3× trung vị, cần ≥ 5 bài lịch sử, bỏ bài không có số", () => {
  const h = [10, 12, 8, 11, 9].map((r, i) => ({ url: `h${i}`, text: "", reactions: r, seenAt: "" }));
  const latest = [
    { url: "x", text: "", reactions: 40, seenAt: "" },
    { url: "y", text: "", reactions: 25, seenAt: "" },
    { url: "z", text: "", reactions: null, seenAt: "" },
  ];
  assert.deepEqual(findOutliers(h, latest).map((p) => p.url), ["x"]);
  assert.deepEqual(findOutliers(h.slice(0, 4), latest), []);
});

test("findOutliers: đúng ngưỡng 3× và chỉ lấy tối đa 20 bài gần nhất", () => {
  const recent20 = Array.from({ length: 20 }, (_, i) => ({ url: `r${i}`, text: "", reactions: 10, seenAt: "" }));
  const olderHuge = Array.from({ length: 20 }, (_, i) => ({ url: `o${i}`, text: "", reactions: 10000, seenAt: "" }));
  const latest = [
    { url: "edge", text: "", reactions: 30, seenAt: "" },
    { url: "below", text: "", reactions: 29, seenAt: "" },
  ];
  assert.deepEqual(findOutliers([...recent20, ...olderHuge], latest).map((p) => p.url), ["edge"]);
});

test("remakePrompt có câu cấm chép", () => {
  const s = remakePrompt({ url: "u", text: "abc", reactions: 1, seenAt: "" });
  assert.ok(s.includes("Chỉ lấy ý tưởng, viết hoàn toàn bằng lời mới, không chép câu nào."));
  assert.ok(s.includes("abc"));
});
