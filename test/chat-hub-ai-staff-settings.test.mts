import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

// Việc riêng và model của nhân viên AI: xem/sửa từ dashboard (/api/ai-staff); tắt lịch tự đăng.
const { StaffController } = await import('../dist/backend/modules/chat-hub/http/controllers/staff.controller.mjs');
const { PostChannelsController } = await import('../dist/backend/modules/chat-hub/http/controllers/post-channels.controller.mjs');
const { createPostChannels } = await import('../dist/backend/modules/chat-hub/domain/post-channels.mjs');

function request(method: string, raw: string) {
  const req = Object.assign(Readable.from([Buffer.from(raw)]), { method, url: '/api/ai-staff', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
  const out: { status: number; body: any } = { status: 0, body: null };
  const res = { writeHead(status: number) { out.status = status; }, end(b = '') { out.body = JSON.parse(String(b)); } };
  return { req: req as never, res: res as never, out };
}

function setup() {
  const records = new Map<string, Record<string, unknown>>([
    ['ai-inventory', { id: 'ai-inventory', name: 'AI Kho', position: 'Thủ kho (AI)', taskAI: 'Báo hàng sắp hết', aiModel: 'kimi-k3' }],
    ['ai-marketing', { id: 'ai-marketing', name: 'Mai', salary: 0 }],
    ['nv1', { id: 'nv1', name: 'Người thật' }],
  ]);
  const writes: any[] = [];
  const erp = {
    readOne: async (_db: string, _store: string, id: string) => records.get(id),
    writeMany: async (changes: any[]) => { writes.push(...changes); for (const c of changes) records.set(c.id, c.v); return 1; },
  };
  const controller = new StaffController({ erp } as never);
  const call = async (method: 'GET' | 'POST', body?: unknown) => {
    const { req, res, out } = request(method, typeof body === 'string' ? body : JSON.stringify(body ?? {}));
    await (method === 'GET' ? controller.getApiAiStaff(req, res) : controller.postApiAiStaff(req, res));
    return out;
  };
  return { call, records, writes };
}

test('ai-staff: liệt kê đủ nhân viên AI kèm việc riêng và model đang lưu', async () => {
  const { call } = setup();
  const { status, body } = await call('GET');
  assert.equal(status, 200);
  assert.equal(body.staff.length, 6);
  assert.deepEqual(body.staff[0], { id: 'ai-inventory', name: 'AI Kho', task: 'Báo hàng sắp hết', model: 'kimi-k3' });
  assert.deepEqual(body.staff.find((s: { id: string }) => s.id === 'ai-marketing'), { id: 'ai-marketing', name: 'Mai', task: '', model: '' });
});

test('ai-staff: lưu chỉ đổi việc riêng và model, cắt độ dài', async () => {
  const { call, records } = setup();
  assert.equal((await call('POST', { id: 'ai-marketing', task: '  ' + 'a'.repeat(3000), model: ' kimi-k3 ' })).status, 200);
  assert.deepEqual(records.get('ai-marketing'), { id: 'ai-marketing', name: 'Mai', salary: 0, taskAI: 'a'.repeat(2000), aiModel: 'kimi-k3' });
});

test('ai-staff: không sửa được người thật, mã lạ, hồ sơ chưa có, hay JSON hỏng', async () => {
  const { call, writes } = setup();
  for (const id of ['nv1', 'constructor', '', 'ai-accounting']) assert.equal((await call('POST', { id, task: 'x' })).status, 404, id);
  assert.equal((await call('POST', '{hỏng')).status, 400);
  assert.equal((await call('POST', 'null')).status, 404);
  assert.deepEqual(writes, []);
});

test('tắt lịch tự đăng từ thẻ giữ nguyên giờ, chủ đề, kênh và model đã đặt', async () => {
  const saved = { enabled: true, autoApprove: true, days: 14, perDay: 2, hours: '08:30', topic: 'mùa hè', model: 'kimi-k3', channel: ['fb:111'] };
  const cfg: Record<string, any> = { autoSchedule: saved };
  const patchConfig = (p: object) => Object.assign(cfg, p);
  const postChannels = createPostChannels({ getConfig: () => cfg, patchConfig, browserPool: {} });
  const controller = new PostChannelsController({ config: { get: () => cfg }, patchConfig, postChannels } as never);
  const { req, res, out } = request('POST', JSON.stringify({ autoSchedule: { ...saved, enabled: false } }));
  await controller.updatePublishingChannel(req, res);
  assert.equal(out.status, 200);
  assert.deepEqual(cfg.autoSchedule, { ...saved, enabled: false });
});
