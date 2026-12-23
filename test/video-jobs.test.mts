// Hàng đợi việc tạo video qua AI: HTTP thật, SQLite tạm, ffprobe thật; chỉ nhà cung cấp là giả.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-video-jobs-'));
process.env.VIDEO_STUDIO_DATA = tmp;
const { startStudioApp, offBridge } = await import('./helpers/studio-app.mts');
const { query } = await import('../dist/backend/infrastructure/db.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
function clip(name: string, size: string, { audio = true } = {}) {
  const file = path.join(tmp, name);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=10:duration=2`,
    ...(audio ? ['-f', 'lavfi', '-i', 'sine=duration=2', '-shortest'] : []), '-pix_fmt', 'yuv420p', file]);
  return fs.readFileSync(file);
}
const PORTRAIT = clip('portrait.mp4', '90x160');
const WIDE_SILENT = clip('wide.mp4', '160x90', { audio: false });
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de', 'hex');
const OWN = { 'sec-fetch-site': 'same-origin' };

type Hooks = { onSend(): Promise<void>; onSent(): Promise<void>; signal: AbortSignal };
const reply = (buf = PORTRAIT) => async (_req: any, hooks: Hooks) => { await hooks.onSend(); await hooks.onSent(); return { buf, type: 'video/mp4' }; };
const never = async (_req: any, hooks: Hooks) => { await hooks.onSend(); await hooks.onSent(); return new Promise<never>(() => {}); };

function fakeProvider() {
  const p = {
    id: 'muse' as const,
    calls: [] as any[],
    impl: reply() as (req: any, hooks: Hooks) => Promise<{ buf: Buffer; type: string }>,
    capabilities: () => ['acc-1', 'acc-2'].map((accountId) => ({ provider: 'muse' as const, accountId, label: accountId, state: 'ready' as const, operations: ['generate' as const], maxFiles: 2 })),
    run(req: any, hooks: Hooks) { p.calls.push(req); return p.impl(req, hooks); },
  };
  return p;
}

async function studio(provider = fakeProvider()) {
  const app = await startStudioApp(offBridge, { providers: [provider], retryDelayMs: 0 });
  const req = async (method: string, url: string, body?: unknown, headers: Record<string, string> = OWN) => {
    const res = await fetch(app.base + url, { method, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() as any };
  };
  const project = (n = 1) => String(n).repeat(32);
  const upload = async (projectId = project(), name = 'sp.png', bytes = PNG) => {
    const res = await fetch(`${app.base}/create/assets/${projectId}/${name}`, { method: 'POST', headers: OWN, body: new Uint8Array(bytes) });
    return (await res.json() as any).assetId as string;
  };
  const body = (assetId: string, extra: Record<string, unknown> = {}) => ({
    requestKey: 'k1', operation: 'generate', provider: 'muse', accountId: 'acc-1', referenceAssetIds: [assetId],
    prompt: 'Xoay sản phẩm', output: { aspectRatio: '9:16', durationSec: 2, audio: 'with' }, ...extra,
  });
  const submit = async (extra: Record<string, unknown> = {}, projectId = project()) => {
    const assetId = await upload(projectId);
    return req('POST', `/projects/${projectId}/requests`, body(assetId, extra));
  };
  const job = async (id: string) => (await req('GET', `/requests/${id}`)).body.job;
  const until = async (id: string, ...statuses: string[]) => {
    // Lần ffprobe đầu (nguội) trên Windows có thể mất vài chục giây.
    for (let i = 0; i < 2000; i++) {
      const j = await job(id);
      if (statuses.includes(j.status)) return j;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`việc không tới ${statuses}: ${JSON.stringify(await job(id))}`);
  };
  return { ...app, provider, req, project, upload, body, submit, job, until };
}

const scenario = (name: string, fn: (s: Awaited<ReturnType<typeof studio>>) => Promise<void>) =>
  test(name, withTestDb(async () => {
    const s = await studio();
    try { await fn(s); } finally { await s.close(); fs.rmSync(path.join(tmp, 'products'), { recursive: true, force: true }); fs.mkdirSync(path.join(tmp, 'products')); }
  }));

scenario('gửi hai lần cùng khoá chỉ gọi nhà cung cấp một lần, kết quả giữ nguyên byte', async (s) => {
  const assetId = await s.upload();
  const url = `/projects/${s.project()}/requests`;
  const [a, b] = await Promise.all([s.req('POST', url, s.body(assetId)), s.req('POST', url, s.body(assetId))]);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  assert.equal(a.body.job.id, b.body.job.id);
  const done = await s.until(a.body.job.id, 'review');
  assert.equal(s.provider.calls.length, 1);
  assert.equal(s.provider.calls[0].files.length, 1);
  const project = (await s.req('GET', `/projects/${s.project()}`)).body;
  const result = project.assets.find((x: any) => x.id === done.resultAssetId);
  assert.deepEqual(result.warnings, []);
  const file = Buffer.from(await (await fetch(s.base + result.url, { headers: OWN })).arrayBuffer());
  assert.ok(file.equals(PORTRAIT));
  const listed = (await s.req('GET', '/requests')).body.jobs[0];
  assert.equal(listed.result?.url, result.url);
  const changed = await s.req('POST', url, s.body(assetId, { prompt: 'khác' }));
  assert.equal(changed.status, 409);
  assert.equal(changed.body.code, 'key_reused');
});

scenario('từ chối trước khi gửi: thiếu ảnh, tư liệu dự án khác, quá số tệp, tài khoản lạ, sửa không hỗ trợ', async (s) => {
  const mine = await s.upload();
  const other = await s.upload(s.project(2));
  const url = `/projects/${s.project()}/requests`;
  for (const [extra, code] of [
    [{ referenceAssetIds: [] }, 'missing_image'],
    [{ referenceAssetIds: [other] }, 'unknown_asset'],
    [{ referenceAssetIds: [mine, mine] }, 'duplicate_asset'],
    [{ referenceAssetIds: [mine, await s.upload(), await s.upload()] }, 'too_many_files'],
    [{ accountId: 'ai-do' }, 'unsupported_account'],
    [{ operation: 'edit' }, 'unsupported_operation'],
    [{ prompt: '  ' }, 'bad_request'],
  ] as const) {
    const res = await s.req('POST', url, s.body(mine, extra));
    assert.equal(res.status, 400, code);
    assert.equal(res.body.code, code);
  }
  assert.equal((await s.req('POST', url, s.body(mine), {})).status, 403);
  assert.equal(s.provider.calls.length, 0);
});

scenario('lỗi trước khi gửi được thử lại tối đa hai lần; hết phiên đăng nhập thì chờ người xử lý', async (s) => {
  s.provider.impl = async () => { throw new Error('mạng chập chờn'); };
  const failed = await s.until((await s.submit()).body.job.id, 'failed');
  assert.equal(failed.attempts, 3);
  assert.equal(s.provider.calls.length, 3);
  s.provider.impl = async () => { throw new Error('chưa đăng nhập Muse (cookie hết hạn)'); };
  const blocked = await s.until((await s.submit({ requestKey: 'k2' })).body.job.id, 'blocked');
  assert.equal(blocked.errorCode, 'logged_out');
  assert.equal(s.provider.calls.length, 4);
  s.provider.impl = reply();
  assert.equal((await s.req('POST', `/requests/${blocked.id}/retry`, {})).status, 202);
  await s.until(blocked.id, 'review');
});

scenario('mất kết nối sau khi gửi thì cần đối chiếu và không tự gửi lại', async (s) => {
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); throw new Error('Target closed https://muse.ai/v.mp4?sig=bi-mat'); };
  const stuck = await s.until((await s.submit()).body.job.id, 'needs_check');
  assert.ok(!stuck.error.includes('bi-mat'));
  const refused = await s.req('POST', `/requests/${stuck.id}/retry`, {});
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'confirm_resend');
  assert.equal(s.provider.calls.length, 1);
  s.provider.impl = reply();
  assert.equal((await s.req('POST', `/requests/${stuck.id}/retry`, { confirmResend: true })).status, 202);
  await s.until(stuck.id, 'review');
  assert.equal(s.provider.calls.length, 2);
});

scenario('trả lời bằng chữ hoặc tệp không có hình thì báo lỗi, không báo thành công', async (s) => {
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); await hooks.onSent(); throw new Error('Muse không tạo video mà trả lời bằng chữ: "xin lỗi"'); };
  assert.equal((await s.until((await s.submit()).body.job.id, 'failed')).errorCode, 'no_video');
  s.provider.impl = reply(Buffer.from('<html>không phải video</html>'.repeat(40)));
  const bad = await s.until((await s.submit({ requestKey: 'k2' })).body.job.id, 'failed');
  assert.equal(bad.errorCode, 'bad_file');
  assert.equal(bad.resultAssetId, '');
});

scenario('lệch tỉ lệ và thiếu tiếng được cảnh báo; chọn bản cần lý do và đúng phiên bản bản nháp', async (s) => {
  s.provider.impl = reply(WIDE_SILENT);
  const done = await s.until((await s.submit()).body.job.id, 'review');
  const before = (await s.req('GET', `/projects/${s.project()}`)).body;
  assert.equal(before.assets.find((x: any) => x.id === done.resultAssetId).warnings.length, 2);
  assert.equal(before.project.selectedAssetId, '');
  const url = `/projects/${s.project()}/versions/${done.resultAssetId}/select`;
  assert.equal((await s.req('POST', url, { draftVersion: before.project.draftVersion })).body.code, 'reason_required');
  assert.equal((await s.req('POST', url, { draftVersion: before.project.draftVersion + 1, reason: 'được' })).body.code, 'stale_draft');
  assert.equal((await s.req('POST', url, { draftVersion: before.project.draftVersion, reason: 'được' })).status, 200);
  const after_ = (await s.req('GET', `/projects/${s.project()}`)).body;
  assert.equal(after_.project.selectedAssetId, done.resultAssetId);
  assert.equal((await s.job(done.id)).status, 'approved');
});

scenario('huỷ khi đang chờ: kết quả về muộn không đổi trạng thái', async (s) => {
  let release = () => {};
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); await hooks.onSent(); await new Promise<void>((r) => { release = r; }); return { buf: PORTRAIT, type: 'video/mp4' }; };
  const id = (await s.submit()).body.job.id;
  await s.until(id, 'waiting');
  const cancelled = await s.req('POST', `/requests/${id}/cancel`, {});
  assert.equal(cancelled.body.job.status, 'cancelled');
  assert.equal(cancelled.body.remote, 'unknown');
  release();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await s.job(id)).status, 'cancelled');
  assert.equal((await s.req('GET', `/projects/${s.project()}`)).body.assets.filter((a: any) => a.origin === 'result').length, 0);
});

scenario('cùng tài khoản chạy lần lượt, tài khoản khác chạy song song', async (s) => {
  s.provider.impl = never;
  const first = (await s.submit()).body.job.id;
  const second = (await s.submit({ requestKey: 'k2' })).body.job.id;
  const third = (await s.submit({ requestKey: 'k3', accountId: 'acc-2' })).body.job.id;
  await s.until(first, 'waiting');
  await s.until(third, 'waiting');
  assert.equal((await s.job(second)).status, 'queued');
  assert.equal(s.provider.calls.length, 2);
  await s.req('POST', `/requests/${first}/cancel`, {});
  await s.until(second, 'waiting');
});

test('tắt ứng dụng khi đang chờ rồi mở lại: không gửi trùng, việc chưa gửi vẫn chạy, tệp đã lưu được nhận lại', withTestDb(async () => {
  const first = await studio();
  let sent: string, waiting: string;
  try {
    first.provider.impl = never;
    sent = (await first.submit()).body.job.id;
    waiting = (await first.submit({ requestKey: 'k2' })).body.job.id;
    await first.until(sent, 'waiting');
  } finally { await first.close(); }

  const second = await studio();
  let early: string;
  try {
    assert.equal((await second.job(sent)).status, 'needs_check');
    await second.until(waiting, 'review');
    assert.equal(second.provider.calls.length, 1);
    // Dừng giữa lúc đã đổi tên tệp nhưng chưa ghi DB: lần mở sau nhận tệp đó, không gửi lại.
    const dir = path.join(tmp, 'products', second.project());
    fs.writeFileSync(path.join(dir, `ai-${sent}.mp4`), PORTRAIT);
    await query("UPDATE video_jobs SET status='checking' WHERE id=$1", [sent]);
    // Chưa tới bước kiểm tra tệp thì tệp cùng tên là của lượt cũ, không được nhận.
    second.provider.impl = never;
    early = (await second.submit({ requestKey: 'k3', accountId: 'acc-2' })).body.job.id;
    await second.until(early, 'waiting');
    fs.writeFileSync(path.join(dir, `ai-${early}.mp4`), PORTRAIT);
  } finally { await second.close(); }

  const third = await studio();
  try {
    assert.equal((await third.until(sent, 'review')).status, 'review');
    assert.equal((await third.job(early)).status, 'needs_check');
    assert.equal(third.provider.calls.length, 0);
  } finally { await third.close(); }
}));

scenario('tự nhập tệp để đối chiếu việc cần kiểm tra, ghi nguồn nhập thủ công', async (s) => {
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); throw new Error('mất mạng'); };
  const stuck = await s.until((await s.submit()).body.job.id, 'needs_check');
  const manual = await s.upload(s.project(), 'tu-tai.mp4', PORTRAIT);
  const done = await s.req('POST', `/requests/${stuck.id}/reconcile`, { assetId: manual });
  assert.equal(done.body.job.status, 'review');
  const asset = (await s.req('GET', `/projects/${s.project()}`)).body.assets.find((a: any) => a.id === manual);
  assert.equal(asset.origin, 'manual');
  assert.equal(s.provider.calls.length, 1);
});

scenario('bỏ việc đã gửi rồi gửi lại vẫn phải xác nhận', async (s) => {
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); throw new Error('mất mạng'); };
  const stuck = await s.until((await s.submit()).body.job.id, 'needs_check');
  await s.req('POST', `/requests/${stuck.id}/reconcile`, { abandon: true });
  const refused = await s.req('POST', `/requests/${stuck.id}/retry`, {});
  assert.equal(refused.body.code, 'confirm_resend');
  assert.equal(s.provider.calls.length, 1);
});

scenario('không chạy được ffprobe thì giữ tệp kèm cảnh báo, không báo tệp hỏng', async (s) => {
  const node = process.execPath;
  // ffprobe chạy qua process.execPath: trỏ sai để giả lỗi khởi chạy, không phải lỗi tệp.
  s.provider.impl = async (r, hooks) => { const media = await reply()(r, hooks); process.execPath = path.join(tmp, 'khong-co-node'); return media; };
  try {
    const done = await s.until((await s.submit()).body.job.id, 'review', 'failed');
    assert.equal(done.status, 'review');
    assert.deepEqual(done.result.warnings, ['Không đọc được thông số video']);
  } finally { process.execPath = node; }
});

scenario('tệp video mang kiểu chung chung vẫn được nhận theo nội dung', async (s) => {
  s.provider.impl = async (r, hooks) => ({ ...await reply()(r, hooks), type: 'application/octet-stream' });
  const done = await s.until((await s.submit()).body.job.id, 'review', 'failed');
  assert.equal(done.status, 'review');
  assert.match(done.result.name, /\.mp4$/);
});

scenario('gửi lại thì xoá tệp dở của lượt trước', async (s) => {
  s.provider.impl = never;
  const id = (await s.submit()).body.job.id;
  await s.until(id, 'waiting');
  await s.req('POST', `/requests/${id}/cancel`, {});
  const stale = path.join(tmp, 'products', s.project(), `ai-${id}.mp4`);
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, PORTRAIT);
  await s.req('POST', `/requests/${id}/retry`, { confirmResend: true });
  await s.until(id, 'waiting');
  assert.equal(fs.existsSync(stale), false);
});

scenario('mất tệp ảnh trên đĩa thì không gửi', async (s) => {
  s.provider.impl = never;
  const first = (await s.submit()).body.job.id;
  await s.until(first, 'waiting');
  const assetId = await s.upload(s.project(), 'se-mat.png');
  const second = (await s.req('POST', `/projects/${s.project()}/requests`, s.body(assetId, { requestKey: 'k2' }))).body.job.id;
  const dir = path.join(tmp, 'products', s.project());
  fs.rmSync(path.join(dir, fs.readdirSync(dir).find((name) => name.endsWith('se-mat.png'))!));
  await s.req('POST', `/requests/${first}/cancel`, {});
  await s.until(second, 'failed', 'waiting');
  assert.equal((await s.job(second)).status, 'failed');
  assert.equal(s.provider.calls.length, 1);
});

test('lời gửi AI nêu tỉ lệ, thời lượng và tiếng, giữ nguyên mô tả', async () => {
  const shared = await import('../dist/shared/video-jobs.js') as any;
  const text = shared.videoRequestText('Xoay sản phẩm', { aspectRatio: '16:9', durationSec: 15, audio: 'none' });
  assert.ok(text.startsWith('Xoay sản phẩm\n'));
  assert.match(text, /video.*15 giây.*16:9.*không có tiếng/);
});

test('không bật điều phối thì /providers báo tắt và không nhận yêu cầu', async () => {
  const app = await startStudioApp();
  try {
    const providers = await (await fetch(`${app.base}/providers`, { headers: OWN })).json() as any;
    assert.deepEqual(providers, { enabled: false, providers: [] });
    assert.equal((await fetch(`${app.base}/projects/${'1'.repeat(32)}`, { headers: OWN })).status, 404);
  } finally { await app.close(); }
});

scenario('hai việc cùng chọn một video để đối chiếu thì chỉ một việc nhận được', async (s) => {
  s.provider.impl = async (_r, hooks) => { await hooks.onSend(); throw new Error('mất mạng'); };
  const first = await s.until((await s.submit()).body.job.id, 'needs_check');
  const second = await s.until((await s.submit({ requestKey: 'k2', accountId: 'acc-2' })).body.job.id, 'needs_check');
  const manual = await s.upload(s.project(), 'tu-tai.mp4', PORTRAIT);
  const results = await Promise.all([first, second].map((j) => s.req('POST', `/requests/${j.id}/reconcile`, { assetId: manual })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const statuses = [(await s.job(first.id)).status, (await s.job(second.id)).status].sort();
  assert.deepEqual(statuses, ['needs_check', 'review']);
});
