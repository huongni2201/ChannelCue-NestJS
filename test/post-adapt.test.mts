import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PLATFORM_RULES,
  adaptPrompt,
  parseAdaptReply,
} from "../dist/backend/modules/social/social/post-adapt.js";

test("parseAdaptReply: đọc JSON trong rào code", () => {
  const r = parseAdaptReply(
    'Đây:\n```json\n{"facebook":"A","tiktok":"B #a #b #c #d"}\n```',
    ["facebook", "tiktok"],
  );
  assert.deepEqual(r, { facebook: "A", tiktok: "B #a #b #c #d" });
});

test("parseAdaptReply: đọc JSON thuần hoặc rào code không ghi ngôn ngữ", () => {
  const r1 = parseAdaptReply('Trả về:\n```\n{"reels":"Tiêu đề! Mô tả."}\n```', ["reels"]);
  assert.deepEqual(r1, { reels: "Tiêu đề! Mô tả." });

  const r2 = parseAdaptReply('Đây là kết quả: {"youtube":"Tiêu đề hay\\nMô tả ngắn."} xong.', ["youtube"]);
  assert.deepEqual(r2, { youtube: "Tiêu đề hay\nMô tả ngắn." });
});

test("parseAdaptReply: thiếu nền tảng → lỗi nêu tên", () => {
  assert.throws(() => parseAdaptReply('{"facebook":"A"}', ["facebook", "tiktok"]), /tiktok/);
});

test("parseAdaptReply: thiếu JSON hoặc JSON hỏng → ném lỗi rõ ràng", () => {
  assert.throws(() => parseAdaptReply("Không có JSON ở đây", ["facebook"]), /JSON/i);
  assert.throws(() => parseAdaptReply('{"facebook":""}', ["facebook"]), /facebook/);
});

test("adaptPrompt: có ý tưởng và đúng luật của nền tảng được chọn", () => {
  const s = adaptPrompt("Mẹo giữ da không bóng dầu", ["tiktok"]);
  assert.ok(
    s.includes("Mẹo giữ da") &&
      s.includes(PLATFORM_RULES.tiktok) &&
      !s.includes(PLATFORM_RULES.facebook),
  );
});
