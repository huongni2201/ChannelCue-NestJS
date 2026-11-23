import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const app = path.resolve(import.meta.dirname, '../apps/kenh-chat');

// Thư mục con có mã nguồn: bộ cài phải chép chúng, nếu không bản cài mới thiếu file.
const sourceDirs = readdirSync(app, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !['node_modules', 'dist', 'data'].includes(e.name))
  .map((e) => e.name);

test('có thư mục con mã nguồn để kiểm', () => {
  assert.ok(sourceDirs.length >= 5, sourceDirs.join(','));
});

for (const script of ['cai-dat.sh', 'cai-dat-mac.sh', 'cai-dat-windows.ps1']) {
  test(`${script} chép mọi thư mục con mã nguồn`, () => {
    const text = readFileSync(path.join(app, script), 'utf8');
    for (const dir of sourceDirs) assert.ok(text.includes(dir), `${script} thiếu thư mục ${dir}`);
  });
}
