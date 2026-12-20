import assert from "node:assert/strict";
import { test } from "node:test";
import { pollUntil } from "../frontend/src/shared/lib/poll-until.ts";

test("poll đọc tuần tự, thử lại khi lỗi tạm và dừng đúng kết quả", async () => {
  let calls = 0, active = 0;
  const result = await pollUntil({
    intervalMs: 1, timeoutMs: 1000,
    read: async () => {
      assert.equal(active++, 0);
      await Promise.resolve();
      active--;
      if (++calls === 1) throw new Error("temporary");
      return calls;
    },
    done: value => value === 3,
  });
  assert.equal(result, 3);
  assert.equal(calls, 3);
});

test("hủy bỏ phản hồi đang chờ và không báo kết quả từ lượt cũ", async () => {
  const controller = new AbortController();
  let completed = 0;
  const response = Promise.withResolvers<number>();
  const result = pollUntil({
    signal: controller.signal, intervalMs: 1, timeoutMs: 1000,
    read: () => response.promise,
    done: () => { completed++; return true; },
  });
  controller.abort();
  response.resolve(1);
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(completed, 0);
});
