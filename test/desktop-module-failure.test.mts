import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ConfigStore } from '../dist/backend/modules/chat-hub/config.mjs';
import { startShell, waitFor } from './helpers/desktop-shell.mts';

const tempConfig = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-config-'));
  return { dir, file: path.join(dir, 'cau-hinh.json') };
};

test('Chat Hub lỗi cấu hình: app desktop vẫn mở, health báo module lỗi, tệp gốc còn nguyên', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-shell-'));
  const file = path.join(dataDir, 'chat-hub', 'cau-hinh.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"persona": "cắt giữa chừ');
  const shell = await startShell({ dataDir });
  try {
    await waitFor(() => shell.windows.length, 'mở cửa sổ', 20_000);
    const status = await waitFor(async () => { const s = await shell.health(); return s?.apps?.['video-studio']?.ok && s; }, 'các module khởi động xong');
    assert.equal(status.apps?.['chat-hub'].ok, false);
    assert.equal(fs.readFileSync(file, 'utf8'), '{"persona": "cắt giữa chừ');
    assert.deepEqual(shell.errors, []);
  } finally { await shell.close(); }
});

test('cau-hinh.json hỏng nhưng còn bản tốt gần nhất: dùng bản đó và giữ lại tệp hỏng', () => {
  const { dir, file } = tempConfig();
  try {
    const store = new ConfigStore(file, {});
    store.patch({ persona: 'bản một' });
    store.patch({ persona: 'bản hai' });
    fs.writeFileSync(file, '\0\0\0\0');
    const recovered = new ConfigStore(file, {});
    assert.equal(recovered.get().persona, 'bản một');
    assert.equal(fs.readFileSync(file + '.hong', 'utf8'), '\0\0\0\0');
    assert.equal(new ConfigStore(file, {}).get().persona, 'bản một');
    assert.equal(JSON.parse(fs.readFileSync(file + '.bak', 'utf8')).persona, 'bản một');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('cau-hinh.json hỏng và không có bản tốt: báo rõ, không ghi đè', () => {
  const { dir, file } = tempConfig();
  try {
    fs.writeFileSync(file, '{hỏng');
    assert.throws(() => new ConfigStore(file, {}), /cau-hinh\.json bị hỏng/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{hỏng');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
