import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAction } from "../dist/backend/modules/social/ai/agent.js";
import { checkSearchQuery } from "../dist/backend/modules/video-studio/service.mjs";
import { RESEARCH_DIRECTIONS } from "../shared/research.ts";

test("CC-012: server nhận mọi chế độ nghiên cứu mà trang gửi lên", () => {
  for (const direction of RESEARCH_DIRECTIONS) assert.equal(checkSearchQuery({ direction }), "");
});

test("CC-002: AI trả lời dạng đối tượng được đổi sang chuỗi trước khi lưu và hiển thị", () => {
  const act = parseAction('{"final":{"tong":2},"thought":["a","b"]}');
  assert.equal(typeof act.final, "string");
  assert.equal(typeof act.thought, "string");
  assert.match(act.final, /"tong": 2/);
  assert.equal(parseAction('{"final":"xong"}').final, "xong");
});
