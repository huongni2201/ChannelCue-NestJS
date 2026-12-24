import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('lỗi không ai bắt → máy chủ thoát mã 1 thay vì chạy tiếp với trạng thái hỏng', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-crash-'));
  const preload = path.join(dir, 'boom.mjs');
  // Ném lỗi sau khi server.js đã gắn bộ bắt lỗi của nó.
  writeFileSync(preload, `const t = setInterval(() => { if (!process.listenerCount('uncaughtException')) return; clearInterval(t); setTimeout(() => { throw new Error('boom'); }, 1500); }, 20);\n`);
  const port = await new Promise<number>((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => done(port)); }); });
  const env: Record<string, string | undefined> = { ...process.env, PORT: String(port), REVID_DATA_DIR: dir, KENH_DATA: path.join(dir, 'chat'), VIDEO_STUDIO_DATA: path.join(dir, 'video'), CHANNELCUE_DB: path.join(dir, 'c.db'), KHONG_DUONG_HAM: '1' };
  for (const key of ['GEMINI_API_KEY', 'REVIDAPI_KEY', 'BUFFER_API_KEY', 'TU_VAN_HANH', 'TU_VAN_HANH_DEMO']) delete env[key];
  const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, path.resolve(import.meta.dirname, '../dist/backend/server.js')], { env, stdio: 'ignore' });
  const exited = new Promise<number | null>((done) => child.once('exit', done));
  let timer: NodeJS.Timeout | undefined;
  try {
    const code = await Promise.race([exited, new Promise<string>((done) => { timer = setTimeout(() => done('vẫn chạy'), 30_000); })]);
    assert.equal(code, 1);
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    await exited;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
