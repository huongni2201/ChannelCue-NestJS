// Kịch bản video đọc bảng giá tour như bài viết: chỉ lĩnh vực mặc định, và chỉ khi đã nạp bảng.
import './helpers/env.mts';   // phải đứng đầu: thư mục dữ liệu được chốt khi nạp dist
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startStudioApp } from './helpers/studio-app.mts';
import { addField, runInField } from '../dist/backend/infrastructure/fields.js';
import { flushDb, initializeStore } from '../dist/backend/infrastructure/store.js';
import { PRODUCTS_DIR } from '../dist/backend/modules/video-studio/service.mjs';

const { ConfigStore } = await import('../dist/backend/modules/chat-hub/config.mjs');
const { bindBusinessProfile, bindTourPrices, unbindBusinessProfile, updateBusinessBrand } = await import('../dist/backend/modules/chat-hub/public-api.mjs');

const profile = (name: string) => ({ name, industry: 'bán lẻ', searchKeywords: [], competitors: [] });
const projectId = 'a'.repeat(32);

test('create/script: bảng giá đứng sau hồ sơ shop, chỉ ở du lịch và khi đã nạp bảng', withTestDb(async () => {
  await initializeStore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-script-prices-'));
  const config = new ConfigStore(path.join(dir, 'config.json'), {});
  config.patch({ businessProfile: profile('Biển Xanh'), businessProfileDraft: null, businessProfileVersion: 1 });
  bindBusinessProfile(config);
  const { id: fashion } = addField('Thời trang');
  runInField(fashion, () => updateBusinessBrand(profile('Mặc Đẹp')));
  fs.mkdirSync(path.join(PRODUCTS_DIR, projectId), { recursive: true });
  fs.writeFileSync(path.join(PRODUCTS_DIR, projectId, 'a.png'), 'x');

  let asked = '';
  const ready = () => ({ ready: true, provider: 'gemini', providerLabel: 'Gemini', accountLabel: '', problem: '' });
  const app = await startStudioApp({
    status: ready, mediaStatus: ready, videoStatus: ready,
    ask: async (prompt: string) => { asked = prompt; return { text: JSON.stringify({ hook: 'h', body: 'b', cta: 'c' }), provider: 'gemini' }; },
  });
  const promptFor = async (createType: string, field?: string) => {
    asked = '';
    const res = await fetch(`${app.base}/create/script`, {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...(field ? { 'x-field-id': field } : {}) },
      body: JSON.stringify({ createType, topic: 'Hà Giang', projectId, referenceFileNames: ['a.png'] }),
    });
    assert.equal(res.status, 200, await res.text());
    return asked;
  };
  let unbindPrices = () => {};
  try {
    const bare = await promptFor('standard');
    assert.ok(!bare.includes('Bảng giá tour'), 'chưa nạp bảng: prompt như cũ');
    unbindPrices = bindTourPrices(() => 'Hà Giang: 3N2Đ, giá 3.990.000đ/khách');
    for (const createType of ['product', 'long', 'standard']) {
      const travel = await promptFor(createType);
      assert.ok(travel.indexOf('Hồ sơ shop') >= 0, createType);
      assert.ok(travel.indexOf('Hồ sơ shop') < travel.indexOf('Bảng giá tour đang bán'), createType);
      assert.ok(travel.includes('3.990.000'), createType);
      const dress = await promptFor(createType, fashion);
      assert.ok(dress.includes('Mặc Đẹp'), createType);
      assert.ok(!dress.includes('Bảng giá tour'), createType);
    }
  } finally {
    unbindPrices();
    await app.close();
    unbindBusinessProfile(config);
    await flushDb();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));
