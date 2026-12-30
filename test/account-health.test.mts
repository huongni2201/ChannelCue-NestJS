import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withTestDb } from './helpers/db.mts';

const dataDir = path.join(os.tmpdir(), `cc-health-test-${process.pid}`);
process.env.REVID_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const store = await import('../dist/backend/infrastructure/store.js');
const { lockAccount, unlockAccount, isAccountLocked, tickerStats, unregisterTicker } = await import(
  '../dist/backend/modules/social/queue/tasks.js'
);
const {
  classify,
  buildHealth,
  dueAccounts,
  checkHealth,
  healthTick,
  startHealth,
  healthSummary,
} = await import('../dist/backend/modules/social/accounts/health.js');

const now = Date.parse('2026-12-19T12:00:00Z');

test('classify', () => {
  assert.equal(classify({ ok: true }, undefined, now).status, 'ok');
  assert.equal(classify({ ok: true }, undefined, now).note, '');

  const cp = classify({ ok: false, url: 'https://www.facebook.com/checkpoint/123' }, undefined, now);
  assert.equal(cp.status, 'checkpoint');
  assert.equal(cp.note, 'Checkpoint — mở Facebook để xác minh');

  const exp = classify({ ok: false, url: 'https://www.facebook.com/login' }, undefined, now);
  assert.equal(exp.status, 'expired');
  assert.equal(exp.note, 'Hết phiên — đăng nhập lại');

  const err = classify(new Error('Timeout 30000ms exceeded'), undefined, now);
  assert.equal(err.status, 'error');
  assert.equal(err.note, 'Không kiểm được: Timeout 30000ms exceeded');

  const rest = classify({ ok: true }, new Date(now + 3600_000).toISOString(), now);
  assert.equal(rest.status, 'resting');
  assert.match(rest.note, /^Đang nghỉ tới .+ vì vừa bị chặn$/);

  assert.equal(classify({ ok: true }, new Date(now - 1).toISOString(), now).status, 'ok');
});

test('dueAccounts: chỉ facebook, chưa kiểm hoặc đã tới nextAt, tối đa 1', () => {
  const a = [
    { id: 'z', platform: 'zalo' },
    {
      id: 'a',
      platform: 'facebook',
      health: { status: 'ok' as const, note: '', checkedAt: '', nextAt: new Date(now + 1).toISOString() },
    },
    { id: 'b', platform: 'facebook' },
    { id: 'c', platform: 'facebook' },
  ];
  assert.deepEqual(dueAccounts(a, now), ['b']);

  const atExact = [
    {
      id: 'a',
      platform: 'facebook',
      health: { status: 'ok' as const, note: '', checkedAt: '', nextAt: new Date(now).toISOString() },
    },
  ];
  assert.deepEqual(dueAccounts(atExact, now), ['a']);
});

test('checkHealth: lỗi mạng hoặc timeout ghi error, không đổi thành expired, nextAt sau 6–7 giờ', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Page A' }];

    const h = await checkHealth('fb1', now, {
      checker: async () => {
        throw new Error('Timeout 30000ms exceeded');
      },
      rand: () => 0.5,
    });

    assert.equal(h.status, 'error');
    assert.equal(h.note, 'Không kiểm được: Timeout 30000ms exceeded');
    assert.equal(h.checkedAt, new Date(now).toISOString());
    assert.equal(h.nextAt, new Date(now + 6.5 * 3600_000).toISOString());
    assert.deepEqual(db.accounts[0].health, h);
    const { listAccounts } = await import('../dist/backend/modules/social/accounts/accounts.js');
    assert.deepEqual(listAccounts()[0].health, h);
    await checkHealth('fb1', now + 1000, { checker: async () => ({ ok: false, url: 'https://www.facebook.com/checkpoint/123' }) });
    assert.equal(listAccounts()[0].health?.status, 'checkpoint');
    assert.equal(await isAccountLocked('fb1'), false);
  } finally {
    await store.flushDb();
  }
}));

test('checkHealth: hồ sơ trình duyệt đang bận thì bỏ qua, không ghi error', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Page A' }];
    const checker = async () => {
      throw Object.assign(new Error('hồ sơ trình duyệt của tài khoản đang bận, thử lại sau'), { limit: true, skipped: true });
    };

    assert.equal(await healthTick(now, { checker }), 0);
    await assert.rejects(checkHealth('fb1', now, { checker }), { skipped: true });
    assert.equal(db.accounts[0].health, undefined);
    assert.equal(await isAccountLocked('fb1'), false);
  } finally {
    await store.flushDb();
  }
}));

test('checkHealth + healthTick: hết blockedUntil thì hết resting và kiểm lại bình thường', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    const blockedUntil = new Date(now + 1800_000).toISOString();
    db.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Page A', blockedUntil }];

    let calls = 0;
    const checker = async () => {
      calls++;
      return { ok: true, verdict: 'ok', url: 'https://www.facebook.com/me' };
    };

    // Trong thời gian nghỉ: ghi resting, không mở trình duyệt
    const resting = await checkHealth('fb1', now, { checker, rand: () => 0 });
    assert.equal(resting.status, 'resting');
    assert.equal(calls, 0);
    assert.equal(resting.nextAt, blockedUntil);

    // Vừa hết blockedUntil: đến hạn kiểm lại bình thường và chuyển sang ok
    const afterCooldown = now + 1800_000;
    const checked = await healthTick(afterCooldown, { checker, rand: () => 0 });
    assert.equal(checked, 1);
    assert.equal(calls, 1);
    assert.equal(db.accounts[0].health.status, 'ok');
    assert.equal(db.accounts[0].health.note, '');
    assert.equal(db.accounts[0].health.nextAt, new Date(afterCooldown + 6 * 3600_000).toISOString());
  } finally {
    await store.flushDb();
  }
}));

test('healthTick: bỏ qua tài khoản đang bị khóa và mỗi vòng kiểm tối đa 1 tài khoản', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [
      { id: 'fb1', platform: 'facebook', label: 'Page 1' },
      { id: 'fb2', platform: 'facebook', label: 'Page 2' },
      { id: 'fb3', platform: 'facebook', label: 'Page 3' },
    ];
    await lockAccount('fb1', { what: 'đăng bài' });

    const checkedIds: string[] = [];
    const checker = async (acc: { id: string }) => {
      checkedIds.push(acc.id);
      return { ok: true, verdict: 'ok', url: 'https://www.facebook.com/me' };
    };

    assert.equal(await healthTick(now, { checker, rand: () => 0 }), 1);
    assert.deepEqual(checkedIds, ['fb2']);
    assert.equal(db.accounts[0].health, undefined);
    assert.equal(db.accounts[1].health?.status, 'ok');
    assert.equal(db.accounts[2].health, undefined);

    // Nếu mọi tài khoản tới hạn đều bị khóa thì bỏ qua và trả 0
    await lockAccount('fb3', { what: 'bình luận' });
    assert.equal(await healthTick(now, { checker, rand: () => 0 }), 0);
    assert.deepEqual(checkedIds, ['fb2']);

    await unlockAccount('fb1');
    await unlockAccount('fb3');
  } finally {
    await store.flushDb();
  }
}));

test('healthTick: tài khoản bị xóa giữa vòng kiểm không ném lỗi và không ghi lại', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'fb_del', platform: 'facebook', label: 'Sắp xóa' }];

    const count = await healthTick(now, {
      checker: async () => {
        db.accounts = [];
        return { ok: false, verdict: 'expired', url: 'https://www.facebook.com/login' };
      },
      rand: () => 0,
    });

    assert.equal(count, 1);
    assert.deepEqual(db.accounts, []);
    assert.equal(await isAccountLocked('fb_del'), false);
  } finally {
    await store.flushDb();
  }
}));

test('healthSummary và startHealth', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    const h = {
      status: 'ok' as const,
      note: '',
      checkedAt: new Date(now).toISOString(),
      nextAt: new Date(now + 6 * 3600_000).toISOString(),
    };
    db.accounts = [
      { id: 'z1', platform: 'zalo', label: 'Zalo' },
      { id: 'fb1', platform: 'facebook', label: 'FB Một', health: h },
      { id: 'fb2', platform: 'facebook', label: 'FB Hai' },
    ];

    assert.deepEqual(healthSummary(), [
      { id: 'fb1', label: 'FB Một', health: h },
      { id: 'fb2', label: 'FB Hai', health: null },
    ]);

    startHealth();
    try {
      const row = tickerStats().rows.find((r) => r.name === 'health');
      assert.ok(row);
      assert.equal(row.everyMs, 10 * 60_000);
    } finally {
      unregisterTicker('health');
    }
  } finally {
    await store.flushDb();
  }
}));

test('checkHealth: kết quả thật cập nhật cả trạng thái ở màn Tài khoản, lỗi mạng và lúc nghỉ thì giữ nguyên', withTestDb(async () => {
  await store.initializeStore();
  try {
    const db = store.getDb();
    db.accounts = [{ id: 'fb1', platform: 'facebook', label: 'Page A', status: 'ok', statusText: 'cũ' }];

    await checkHealth('fb1', now, { checker: async () => { throw new Error('Timeout'); } });
    assert.equal(db.accounts[0].status, 'ok');

    await checkHealth('fb1', now, { checker: async () => ({ ok: false, url: 'https://www.facebook.com/login' }) });
    assert.equal(db.accounts[0].status, 'bad');
    assert.equal(db.accounts[0].statusText, 'Hết phiên — đăng nhập lại');

    db.accounts[0].blockedUntil = new Date(now + 1800_000).toISOString();
    await checkHealth('fb1', now, { checker: async () => ({ ok: true }) });
    assert.equal(db.accounts[0].status, 'bad');

    delete db.accounts[0].blockedUntil;
    await checkHealth('fb1', now, { checker: async () => ({ ok: true }) });
    assert.equal(db.accounts[0].status, 'ok');
  } finally {
    await store.flushDb();
  }
}));

test('buildHealth: kiểm tay thấy còn phiên thì xoá cảnh báo hết phiên cũ', () => {
  const h = buildHealth({ ok: true }, undefined, now, () => 0);
  assert.deepEqual(h, { status: 'ok', note: '', checkedAt: new Date(now).toISOString(), nextAt: new Date(now + 6 * 3600_000).toISOString() });
});
