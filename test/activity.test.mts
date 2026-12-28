import assert from "node:assert/strict";
import test from "node:test";
import { activityOf, listActivities, startActivity } from "../dist/backend/infrastructure/activity.js";
import { setLogSink, writeLog, type LogEntry } from "../dist/backend/infrastructure/logger.js";

test("activity reports the current step, tags log lines and disappears on end", () => {
  const lines: LogEntry[] = [];
  setLogSink((e) => lines.push(e));
  try {
    const run = startActivity("publish", { ref: "post_1", title: "«Bài»", total: 20 });
    run.step("Đang viết lại bằng AI", 7);
    const live = activityOf("post_1");
    assert.equal(live?.phase, "Đang viết lại bằng AI");
    assert.equal(live?.done, 7);
    assert.equal(live?.total, 20);
    assert.equal(listActivities().length, 1);
    assert.equal(lines.at(-1)?.message, "«Bài»: Đang viết lại bằng AI 7/20");
    assert.equal((lines.at(-1)?.meta as { ref: string; run: string }).ref, "post_1");
    assert.equal((lines.at(-1)?.meta as { run: string }).run, run.meta.run);
    run.end();
    assert.equal(activityOf("post_1"), undefined);
    assert.equal(listActivities().length, 0);
  } finally {
    setLogSink(null);
  }
});

test("quiet activity stays out of the log but failures are written", () => {
  const lines: LogEntry[] = [];
  setLogSink((e) => lines.push(e));
  try {
    const run = startActivity("inbox", { ref: "inbox:a", title: "Hộp thư A", total: 1, quiet: true });
    run.step("Đang đọc bình luận mới", 1);
    assert.equal(activityOf("inbox:a")?.phase, "Đang đọc bình luận mới");
    run.fail("hết phiên");
    run.end();
    assert.deepEqual(lines.map((l) => l.message), ["Hộp thư A: Đang đọc bình luận mới lỗi: hết phiên"]);
  } finally {
    setLogSink(null);
  }
});

test("repeated warn/error lines are written once per hour, with the repeat count after", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const lines: LogEntry[] = [];
  setLogSink((e) => lines.push(e));
  try {
    for (let i = 0; i < 3; i++) writeLog("error", "phiên hết hạn (gộp)");
    writeLog("error", "phiên hết hạn (gộp)", { error: "lỗi khác" });
    writeLog("info", "info lặp");
    writeLog("info", "info lặp");
    assert.equal(lines.length, 4);
    t.mock.timers.tick(3_600_001);
    writeLog("error", "phiên hết hạn (gộp)");
    assert.equal(lines.at(-1)?.message, "phiên hết hạn (gộp) (đã lặp 2 lần)");
  } finally {
    setLogSink(null);
  }
});

test("cùng lỗi ở hai việc khác nhau thì ghi cả hai", () => {
  assert.ok(writeLog("error", "lỗi chung hai bài", { ref: "post_a" }));
  assert.ok(writeLog("error", "lỗi chung hai bài", { ref: "post_b" }));
  assert.equal(writeLog("error", "lỗi chung hai bài", { ref: "post_b" }), null);
});
