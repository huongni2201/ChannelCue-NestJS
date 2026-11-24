import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.KHONG_DUONG_HAM = '1';   // không spawn cloudflared khi test
const { normalizeDomain, CustomDomainSetup } = await import('../apps/kenh-chat/dist/tunnel/custom-domain.mjs');

test('normalizeDomain chuẩn hoá và từ chối tên sai', () => {
  assert.equal(normalizeDomain('https://Shop.Example.com/x'), 'shop.example.com');
  assert.equal(normalizeDomain('   '), '');
  assert.equal(normalizeDomain('not a domain'), null);
  assert.equal(normalizeDomain('a'.repeat(254) + '.com'), null);
});

function makeSetup(initialDomain: string) {
  const patches: Record<string, unknown>[] = [];
  const config = { get: () => ({ customDomain: initialDomain }), patch: (p: Record<string, unknown>) => { patches.push(p); } };
  const state = { origin: initialDomain ? 'https://' + initialDomain : '' };
  const setup = new CustomDomainSetup({ config, state, appDir: '/nonexistent', dataDir: '/nonexistent', port: 8790, currentHost: '0.0.0.0', wantedHost: () => '0.0.0.0' });
  return { setup, patches, state };
}

test('run("") bỏ tên miền: ghi cấu hình, xoá origin, job báo xong', async () => {
  const { setup, patches, state } = makeSetup('a.com');
  await setup.run('');
  assert.deepEqual(patches, [{ customDomain: '' }]);
  assert.equal(state.origin, '');
  assert.equal(setup.job.running, false);
  assert.equal(setup.job.ok, true);
  assert.match(setup.job.message, /Đã bỏ tên miền/);
});

test('run(tên miền chưa trỏ tới bot) báo lỗi kèm hướng dẫn, không đổi cấu hình', async () => {
  const { setup, patches } = makeSetup('');
  await setup.run('khong-ton-tai.invalid');
  assert.equal(setup.job.ok, false);
  assert.match(setup.job.message, /chưa tới được bot này/);
  assert.deepEqual(patches, []);
  assert.ok(setup.verificationCode.length >= 16);
});
