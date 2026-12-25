import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createBackup, restoreBackup, type BackupLayout } from '../dist/backend/backup.js';
import { initDb, closeDb } from '../dist/backend/infrastructure/db.js';

const backupUrl = pathToFileURL(path.resolve(import.meta.dirname, '../dist/backend/backup.js')).href;

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-interrupted-'));
  const layout: BackupLayout = { social: path.join(root, 'social'), chat: path.join(root, 'chat'), studio: path.join(root, 'studio'), database: path.join(root, 'social', 'db.sqlite') };
  fs.mkdirSync(path.join(layout.social, 'media'), { recursive: true });
  fs.writeFileSync(path.join(layout.social, 'media', 'a.txt'), 'image');
  const db = new DatabaseSync(layout.database);
  db.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY); INSERT INTO schema_migrations VALUES(1)");
  db.close();
  return { root, layout };
}

/** Chạy thao tác trong tiến trình con, dừng nó ở lần chép tệp đầu tiên rồi giết — như mất điện giữa chừng. */
async function killDuring(action: 'createBackup' | 'restoreBackup', layout: BackupLayout, archive: string) {
  const code = `
    import fs from 'node:fs';
    import { ${action} } from ${JSON.stringify(backupUrl)};
    fs.cpSync = () => { process.stdout.write('copying'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); };
    await ${action}(${JSON.stringify(layout)}, ${JSON.stringify(archive)});
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise((done) => child.once('exit', done));
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve());
    child.once('exit', () => reject(new Error('tiến trình con thoát trước khi tới bước chép')));
  });
  child.kill('SIGKILL');
  await exited;
}

test('giết tiến trình khi đang sao lưu: app vẫn mở được và sao lưu lại được', async () => {
  const { root, layout } = fixture();
  try {
    await killDuring('createBackup', layout, path.join(root, 'snapshot'));
    assert.equal(fs.existsSync(layout.database + '.maintenance'), true);
    await initDb({ file: layout.database });
    await closeDb();
    assert.equal(fs.existsSync(layout.database + '.maintenance'), false);
    await killDuring('createBackup', layout, path.join(root, 'snapshot-2'));
    await createBackup(layout, path.join(root, 'snapshot-3'));
  } finally { await closeDb(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('giết tiến trình khi đang khôi phục: vẫn chặn, kèm đường dẫn marker và cách phục hồi', async () => {
  const { root, layout } = fixture();
  try {
    const archive = path.join(root, 'snapshot');
    await createBackup(layout, archive);
    await killDuring('restoreBackup', layout, archive);
    const marker = layout.database + '.maintenance';
    await assert.rejects(initDb({ file: layout.database }), (e: Error) => e.message.includes(marker) && e.message.includes('.cc-before'));
    await assert.rejects(restoreBackup(layout, archive), /gián đoạn/);
    assert.equal(fs.existsSync(marker), true);
  } finally { await closeDb(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('marker đang thuộc tiến trình còn sống thì chặn; marker rỗng của bản cũ cũng chặn', async () => {
  const { root, layout } = fixture();
  try {
    const marker = layout.database + '.maintenance';
    fs.writeFileSync(marker, JSON.stringify({ action: 'create', pid: process.pid }));
    await assert.rejects(initDb({ file: layout.database }), /Đang sao lưu/);
    fs.writeFileSync(marker, '');
    await assert.rejects(initDb({ file: layout.database }), /gián đoạn/);
    assert.equal(fs.existsSync(marker), true);
  } finally { await closeDb(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('CSDL hiện tại bị hỏng vẫn khôi phục được; tệp hỏng được giữ lại, không còn WAL cũ', async () => {
  const { root, layout } = fixture();
  try {
    const archive = path.join(root, 'snapshot');
    await createBackup(layout, archive);
    fs.writeFileSync(layout.database, 'đây không phải SQLite '.repeat(200));
    fs.writeFileSync(layout.database + '-wal', 'wal cũ');
    const { previous } = await restoreBackup(layout, archive);
    assert.ok(previous.some((p) => p.startsWith(layout.database + '.cc-before-')));
    assert.equal(fs.existsSync(layout.database + '-wal'), false);
    const db = new DatabaseSync(layout.database);
    assert.equal(db.prepare('SELECT max(version) AS v FROM schema_migrations').get()?.v, 1);
    db.close();
    assert.equal(fs.existsSync(layout.database + '.maintenance'), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
