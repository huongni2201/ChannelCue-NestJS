// Thư viện video: xem và xoá video đã xuất, dự án cũ.
import './helpers/env.mts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { withTestDb } from './helpers/db.mts';
import { startStudioApp } from './helpers/studio-app.mts';
import { query } from '../dist/backend/infrastructure/db.js';
import { OUTPUT_DIR, PRODUCTS_DIR, jobs } from '../dist/backend/modules/video-studio/service.mjs';
import { claimAi } from '../dist/backend/modules/video-studio/controllers/storyboard.controller.mjs';
import { ensureProject } from '../dist/backend/modules/video-studio/orchestration/repository.mjs';

const OWN = { 'sec-fetch-site': 'same-origin' };
const id = (c: string) => c.repeat(32);
const studio = (fn: (base: string) => Promise<void>) => withTestDb(async () => {
  const app = await startStudioApp();
  try { await fn(app.base); } finally { jobs.clear(); await app.close(); }
});
const del = async (url: string, headers: Record<string, string> = OWN) => (await fetch(url, { method: 'DELETE', headers })).status;
const project = (name: string, ...files: string[]) => {
  const dir = path.join(PRODUCTS_DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(dir, file), 'xxxx');
  return dir;
};

test('xoá video: chỉ từ trang của app, đúng tên, không đụng video đang dựng', studio(async (base) => {
  const file = (c: string) => path.join(OUTPUT_DIR, `${id(c)}.mp4`);
  for (const c of ['a', 'b']) fs.writeFileSync(file(c), 'x');
  jobs.set(id('b'), { status: 'running', logs: [] });
  const url = (c: string) => `${base}/files/${id(c)}.mp4`;

  assert.equal(await del(url('a'), {}), 403);
  assert.equal(await del(url('b')), 409);
  assert.equal(await del(`${base}/files/khac.mp4`), 404);
  assert.deepEqual([fs.existsSync(file('a')), fs.existsSync(file('b'))], [true, true]);

  assert.equal(await del(url('a')), 200);
  assert.equal(await del(url('a')), 404);
  assert.deepEqual([fs.existsSync(file('a')), fs.existsSync(file('b'))], [false, true]);
}));

test('kết quả trả đủ video, kể cả khi hơn 30', studio(async (base) => {
  const names = Array.from({ length: 35 }, (_, i) => `${i.toString(16).padStart(32, '0')}.mp4`);
  for (const name of names) fs.writeFileSync(path.join(OUTPUT_DIR, name), 'x');
  const { items } = await (await fetch(`${base}/results`, { headers: OWN })).json() as { items: { file: string; size: number }[] };
  const found = items.filter((i) => names.includes(path.basename(i.file)));
  assert.equal(found.length, 35);
  assert.equal(found[0].size, 1);
}));

test('danh sách dự án có dung lượng, chủ đề và ảnh bìa', studio(async (base) => {
  project(id('c'), 'a.png', 'b.mp4');
  await ensureProject(id('c'), 'Bình giữ nhiệt');
  const { projects } = await (await fetch(`${base}/create/projects`, { headers: OWN })).json() as { projects: any[] };
  const found = projects.find((p) => p.id === id('c'));
  assert.deepEqual([found.size, found.files, found.topic, found.cover], [8, 2, 'Bình giữ nhiệt', `/create/assets/${id('c')}/a.png`]);
}));

test('xoá dự án: bỏ thư mục và dữ liệu của đúng dự án đó', studio(async (base) => {
  const [gone, kept] = [project(id('d'), 'a.png'), project(id('e'), 'a.png')];
  for (const c of ['d', 'e']) {
    await ensureProject(id(c));
    await query("INSERT INTO video_jobs(id, project_id, request_key, fingerprint, provider, account_id, request, status, created_at, updated_at) VALUES($1, $2, 'k', 'f', 'p', 'a', '{}', 'approved', '', '')", [`job-${c}`, id(c)]);
    await query("INSERT INTO video_job_attempts(job_id, number, started_at) VALUES($1, 1, '')", [`job-${c}`]);
    await query("INSERT INTO video_assets(id, project_id, file_name, name, kind, size, origin, created_at) VALUES($1, $2, 'a.png', 'a', 'image', 1, 'upload', '')", [`asset-${c}`, id(c)]);
  }
  assert.equal(await del(`${base}/create/projects/${id('d')}`, {}), 403);
  assert.equal(await del(`${base}/create/projects/..%2f${id('d')}`), 404);
  assert.equal(fs.existsSync(gone), true);
  assert.equal(await del(`${base}/create/projects/${id('d')}`), 200);
  assert.deepEqual([fs.existsSync(gone), fs.existsSync(kept)], [false, true]);
  for (const table of ['video_projects', 'video_assets', 'video_jobs', 'video_job_attempts']) {
    assert.equal(Number((await query<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)).rows[0].n), 1, table);
  }
  assert.equal(await del(`${base}/create/projects/${id('d')}`), 404);
}));

test('dự án còn việc đang chạy hoặc chưa rõ kết quả thì không xoá', studio(async (base) => {
  const dir = project(id('f'), 'a.png');
  const url = `${base}/create/projects/${id('f')}`;
  jobs.set(id('1'), { status: 'pending', logs: [], projectId: id('f') });
  assert.equal(await del(url), 409);
  jobs.clear();
  // Dựng lại từ link: mã việc cũng là mã dự án.
  jobs.set(id('f'), { status: 'running', logs: [] });
  assert.equal(await del(url), 409);
  jobs.clear();
  const release = claimAi('scene-media', { projectId: id('f') })!;
  assert.equal(await del(url), 409);
  release();
  await ensureProject(id('f'));
  await query("INSERT INTO video_jobs(id, project_id, request_key, fingerprint, provider, account_id, request, status, created_at, updated_at) VALUES('j', $1, 'k', 'f', 'p', 'a', '{}', 'needs_check', '', '')", [id('f')]);
  assert.equal(await del(url), 409);
  assert.equal(fs.existsSync(dir), true);
}));
