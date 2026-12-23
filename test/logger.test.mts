import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createLogger, errorMeta, getLogLevel, redact, sanitizeUrl, setLogDir, setLogLevel, setLogSink, writeLog, type LogEntry } from "../dist/backend/infrastructure/logger.js";

test("logger filters by level and forwards to sink with redaction", () => {
  const prevLevel = getLogLevel();
  const captured: LogEntry[] = [];
  setLogSink((entry) => captured.push(entry));

  try {
    setLogLevel("info");
    const log = createLogger("test-scope");
    assert.equal(log.debug("should be skipped"), null);
    assert.equal(captured.length, 0);

    const entry = log.info("hello", { token: "secret-123", url: "https://example.com?access_token=abc&ok=1" });
    assert.ok(entry);
    assert.equal(entry.scope, "test-scope");
    assert.deepEqual(entry.meta, { token: "[ẩn]", url: "https://example.com?access_token=[ẩn]&ok=1" });
    assert.equal(captured.length, 1);

    setLogLevel("debug");
    const dbg = log.debug("now visible", { nested: { apiKey: "xyz" } });
    assert.ok(dbg);
    assert.deepEqual(dbg.meta, { nested: { apiKey: "[ẩn]" } });
  } finally {
    setLogSink(null);
    setLogLevel(prevLevel);
  }
});

test("sanitizeUrl and redact handle errors and sensitive keys", () => {
  assert.equal(sanitizeUrl("https://a.test/x?token=secret&foo=bar"), "https://a.test/x?token=[ẩn]&foo=bar");
  const meta = errorMeta(new Error("boom?api_key=123"), { op: "run" });
  const cleaned = redact(meta) as { error: string; op: string; stack?: string };
  assert.equal(cleaned.error, "boom?api_key=[ẩn]");
  assert.equal(cleaned.op, "run");
  assert.ok(cleaned.stack);
});

test("writeLog appends to log file when logDir is configured", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-log-test-"));
  const prevLevel = getLogLevel();
  try {
    setLogDir(dir);
    setLogLevel("debug");
    writeLog("info", "file-log-check", { ok: true }, "file-test");
    // Ghi tệp chạy nền: chờ tới khi thấy dòng log, tối đa 5 giây (không đoán thời gian cố định).
    const file = path.join(dir, "channelcue.log");
    const read = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    for (let i = 0; i < 500 && !read().includes("file-log-check"); i++) await new Promise((r) => setTimeout(r, 10));
    const content = read();
    assert.match(content, /\[INFO\] \[file-test\] file-log-check/);
  } finally {
    setLogDir(null);
    setLogLevel(prevLevel);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
