// Trợ lý AI đọc chữ do người lạ viết (nhóm, hộp thư, TikTok) thì từ đó bài đăng và tương tác phải chờ người duyệt.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withTestDb } from "./helpers/db.mts";
import { initializeStore, flushDb } from "../dist/backend/infrastructure/store.js";
import { TOOLS } from "../dist/backend/modules/social/ai/agent-tools.js";

test("công cụ mang chữ người lạ vào đều đánh dấu lượt chạy", withTestDb(async () => {
  await initializeStore();
  try {
    for (const name of ["draft_reply", "tiktok_profile", "tiktok_video", "tiktok_oembed"]) {
      const run: { readExternal?: boolean } = {};
      await assert.rejects(async () => TOOLS[name].run({}, run), name);   // thiếu tham số: dừng trước khi chạm mạng
      assert.equal(run.readExternal, true, name);
    }
  } finally { await flushDb(); }
}));
