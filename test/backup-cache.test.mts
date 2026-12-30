// Bản sao lưu bỏ cache Chrome tự tạo lại được, giữ mọi thứ khác của hồ sơ.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBackup, restoreBackup, verifyBackup, type BackupLayout } from '../dist/backend/backup.js';

test('sao lưu bỏ cache của hồ sơ Chrome, giữ cookie, dữ liệu trang và thư mục trùng tên ở chỗ khác', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-backup-cache-'));
  try {
    const layout: BackupLayout = { social: path.join(root, 'social'), chat: path.join(root, 'chat'), studio: path.join(root, 'studio'), database: path.join(root, 'social', 'db.sqlite') };
    const write = (file: string) => { const full = path.join(layout.social, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, 'x'); };
    const keep = ['profiles/pf_x/Local State', 'profiles/pf_x/Default/Network/Cookies', 'profiles/pf_x/Default/IndexedDB/site/Cache/1', 'profiles/Cache/Default/Preferences', 'media/Cache/a.png'];
    const drop = ['profiles/pf_x/Default/Cache/Cache_Data/f_1', 'profiles/pf_x/Default/Code Cache/js/1', 'profiles/pf_x/Default/GPUCache/data_0', 'profiles/pf_x/ShaderCache/data_0', 'profiles/pf_x/component_crx_cache/1'];
    [...keep, ...drop].forEach(write);
    const db = new DatabaseSync(layout.database);
    db.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY); INSERT INTO schema_migrations VALUES(1)');
    db.close();

    const archive = path.join(root, 'snapshot');
    await createBackup(layout, archive);
    const { files } = await verifyBackup(layout, archive);
    assert.deepEqual(files.map((f) => f.path).filter((f) => f !== 'state.sqlite').sort(), keep.map((f) => `social/${f}`).sort());
    for (const file of drop) assert.ok(fs.existsSync(path.join(layout.social, file)), `hồ sơ đang dùng còn nguyên: ${file}`);

    await restoreBackup(layout, archive);
    for (const file of keep) assert.ok(fs.existsSync(path.join(layout.social, file)), file);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
