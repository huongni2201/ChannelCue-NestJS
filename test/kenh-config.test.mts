import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const { ConfigStore, publicConfig, keepIfMasked, migrateLegacyConfig } = await import('../apps/kenh-chat/dist/config.mjs');

const tempFile = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kenh-config-'));
  return { dir, file: path.join(dir, 'cau-hinh.json') };
};

test('ConfigStore sinh bí mật còn thiếu, ghi chmod 0600 và giữ ổn định ở lần nạp sau', () => {
  const { dir, file } = tempFile();
  try {
    const first = new ConfigStore(file, {}).get();
    for (const key of ['password', 'sheetSecret', 'ownerCode']) assert.ok(first[key], key);
    assert.ok(first.woocommerce.secret);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    const second = new ConfigStore(file, {}).get();
    assert.equal(second.password, first.password);
    assert.equal(second.ownerCode, first.ownerCode);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ConfigStore áp biến môi trường MAT_KHAU, REVIDAPI_KEY, WEBHOOK_GOC', () => {
  const { dir, file } = tempFile();
  try {
    const cfg = new ConfigStore(file, { MAT_KHAU: 'abc', REVIDAPI_KEY: 'k1', WEBHOOK_GOC: 'https://bot.example.com/x' }).get();
    assert.equal(cfg.password, 'abc');
    assert.equal(cfg.apiKey, 'k1');
    assert.equal(cfg.customDomain, 'bot.example.com');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('patch ghi atomic, đọc lại được và không để file .tmp', () => {
  const { dir, file } = tempFile();
  try {
    const store = new ConfigStore(file, {});
    store.patch({ customDomain: 'a.com' });
    assert.equal(store.get().customDomain, 'a.com');
    assert.equal(new ConfigStore(file, {}).get().customDomain, 'a.com');
    assert.equal(existsSync(file + '.tmp'), false);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).customDomain, 'a.com');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('publicConfig che bí mật, bỏ password và dangBai', () => {
  const view = publicConfig({
    apiKey: 'abcdefgh', password: 'x', dangBai: { telegram: [{ token: 'secret' }] },
    telegram: { token: '123456789' }, zaloOA: { accessToken: 'tok12345' },
    facebook: { appSecret: 'sec98765', pages: [{ id: '1', token: 'pagetoken' }] }, staff: [{ id: 'n', name: 'A', department: 'x', passwordHash: 'hash' }],
  });
  assert.equal(view.password, undefined);
  assert.equal(view.dangBai, undefined);
  assert.equal(view.apiKey, '••••efgh');
  assert.equal(view.telegram.token, '••••6789');
  assert.equal(view.zaloOA.accessToken, '••••2345');
  assert.equal(view.facebook.appSecret, '••••8765');
  assert.equal(view.facebook.pages[0].token, '••••oken');
  assert.deepEqual(view.staff, [{ id: 'n', name: 'A', department: 'x' }]);
});

test('keepIfMasked giữ giá trị cũ khi ô còn nguyên ••••xxxx', () => {
  assert.equal(keepIfMasked('••••1234', 'goc'), 'goc');
  assert.equal(keepIfMasked('moi', 'goc'), 'moi');
  assert.equal(keepIfMasked(undefined, 'goc'), undefined);
});

const LEGACY = {
  bat: false, coSo: 'https://api.test', khoa: 'k', modelDuPhong: 'm2', hanGiay: 20, toiDaRa: 500, vaiTro: 'p', gio: '08:00-22:00', ngoaiGio: 'ngoai', khiLoi: 'loi',
  hoiNhanh: [{ khi: 'a|b', tra: 'x' }], the: [{ id: 't1', ten: 'VIP', mau: '#fff', tu: 'si' }], mau: [{ tat: 'chao', chu: 'xin chào' }],
  chuyenChu: true, cauCho: 'cho', botImKhiGiao: true, boQua: ['k1'], zalo: { traLoiNhom: true, tenGoi: 'na' }, telegram: { token: 't', traLoiNhom: true, tenGoi: 'b' },
  zaloOA: { appId: '1', xacThucNoiDung: 'meta', xacThucTen: 'f.html', lamMoiLuc: 5 }, facebook: { maXacMinh: 'v', appSecret: 's', trang: [{ id: '9', ten: 'P', token: 'tk', ig: 'i' }] },
  web: { ten: 'W', mau: '#000', chao: 'hi' }, woocommerce: { biMat: 'w' }, sheetBiMat: 'sh', matKhau: 'pw', maChu: 'CHU-1', tenMien: 'a.com',
  nhanVien: [{ id: 'n1', ten: 'An', boPhan: 'kho', mk: 'hash' }], baoChu: { kenh: 'zalo', ma: '1', ten: 'Chủ', luc: 7 }, nvKenh: { n1: { kenh: 'tg', ma: '2', luc: 8 } },
  chiaTuDong: true, driveThuMuc: '/d', dangBai: { telegram: [{ id: 'x', ten: 'T' }] },
};

test('migrateLegacyConfig đổi đủ khóa cũ sang tiếng Anh, giữ nguyên dangBai, chạy lại không đổi gì', () => {
  const { config: c, changed } = migrateLegacyConfig(JSON.parse(JSON.stringify(LEGACY)));
  assert.equal(changed, true);
  assert.deepEqual(c, {
    enabled: false, apiBaseUrl: 'https://api.test', apiKey: 'k', fallbackModel: 'm2', timeoutSeconds: 20, maxOutputTokens: 500, persona: 'p', activeHours: '08:00-22:00',
    afterHoursReply: 'ngoai', onErrorReply: 'loi', quickReplies: [{ when: 'a|b', reply: 'x' }], tags: [{ id: 't1', name: 'VIP', color: '#fff', keywords: 'si' }],
    templates: [{ shortcut: 'chao', text: 'xin chào' }], askOwnerWhenUnsure: true, waitingReply: 'cho', botSilentWhenAssigned: true, ignoreList: ['k1'],
    zalo: { replyInGroups: true, mentionName: 'na' }, telegram: { token: 't', replyInGroups: true, mentionName: 'b' },
    zaloOA: { appId: '1', verifyContent: 'meta', verifyFileName: 'f.html', refreshedAt: 5 },
    facebook: { verifyToken: 'v', appSecret: 's', pages: [{ id: '9', name: 'P', token: 'tk', ig: 'i' }] },
    web: { name: 'W', color: '#000', greeting: 'hi' }, woocommerce: { secret: 'w' }, sheetSecret: 'sh', password: 'pw', ownerCode: 'CHU-1', customDomain: 'a.com',
    staff: [{ id: 'n1', name: 'An', department: 'kho', passwordHash: 'hash' }], ownerChannel: { channel: 'zalo', contactId: '1', name: 'Chủ', linkedAt: 7 },
    staffChannels: { n1: { channel: 'tg', contactId: '2', linkedAt: 8 } }, autoAssign: true, driveFolder: '/d', dangBai: { telegram: [{ id: 'x', ten: 'T' }] },
  });
  assert.equal(migrateLegacyConfig(c).changed, false);
});

test('ConfigStore nạp file khóa cũ: đổi khóa, ghi lại và để lại một bản .bak-vi', () => {
  const { dir, file } = tempFile();
  try {
    writeFileSync(file, JSON.stringify(LEGACY));
    const cfg = new ConfigStore(file, {}).get();
    assert.equal(cfg.password, 'pw');
    assert.equal(cfg.staff[0].name, 'An');
    const written = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(written.matKhau, undefined);
    assert.equal(written.password, 'pw');
    assert.deepEqual(JSON.parse(readFileSync(file + '.bak-vi', 'utf8')), LEGACY);   // bản gốc còn nguyên
    new ConfigStore(file, {});                                                       // nạp lần hai không ghi đè bản gốc
    assert.deepEqual(JSON.parse(readFileSync(file + '.bak-vi', 'utf8')), LEGACY);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
