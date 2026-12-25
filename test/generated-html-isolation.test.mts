import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';

// HTML sinh ra lúc chạy không được dùng chung origin với API quản trị.
const dir = mkdtempSync(path.join(tmpdir(), 'cc-lab-'));
process.env.REVID_DATA_DIR = dir;
const { serveGeneratedFile } = await import('../dist/backend/modules/social/http/static.js');

test('báo cáo HTML của lab được trả kèm CSP sandbox, tệp khác giữ nguyên header', async (t) => {
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'lab', 'lv_1', 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'report.html'), '<script>fetch("/chat-hub/api/status")</script>');
  writeFileSync(path.join(out, 'VIDEO.md'), '# x');
  const headersOf = async (name: string) => {
    let headers: Record<string, string> = {};
    const res = Object.assign(new Writable({ write: (_c, _e, done) => done() }), { writeHead: (_s: number, h: Record<string, string>) => { headers = h; } });
    const finished = new Promise((ok) => res.on('finish', ok));
    assert.equal(serveGeneratedFile(res as never, '/lab/lv_1/' + name), true);
    await finished;
    return headers;
  };
  assert.equal((await headersOf('report.html'))['content-security-policy'], 'sandbox');
  assert.equal((await headersOf('VIDEO.md'))['content-security-policy'], undefined);
});
