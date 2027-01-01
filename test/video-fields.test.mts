// Dự án, video của Video Studio và video mẫu của Video Lab tách theo lĩnh vực.
import './helpers/env.mts';   // phải đứng đầu: thư mục dữ liệu được chốt khi nạp dist
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { withTestDb } from './helpers/db.mts';
import { startStudioApp } from './helpers/studio-app.mts';
import { fakeVieneu } from './helpers/vieneu.mts';
import { query } from '../dist/backend/infrastructure/db.js';
import { addField, currentFieldId, deleteField, runInField } from '../dist/backend/infrastructure/fields.js';
import { FIELD_PATHS } from '../dist/backend/infrastructure/field-request.js';
import { flushDb, getDb, initializeStore } from '../dist/backend/infrastructure/store.js';
import { enqueueEdit } from '../dist/backend/modules/video-studio/ai-edit.mjs';
import { deleteVideo, listVideos, recordOutput } from '../dist/backend/modules/video-studio/library.mjs';
import { OUTPUT_DIR, PRODUCTS_DIR, jobs } from '../dist/backend/modules/video-studio/service.mjs';
import { ensureProject, listJobs } from '../dist/backend/modules/video-studio/orchestration/repository.mjs';
import * as lab from '../dist/backend/modules/social/ai/lab.js';
import { jobQueue } from '../dist/backend/modules/social/ai/job-queue.js';
import '../dist/backend/modules/social/social/page-fields.js';

const OWN = { 'sec-fetch-site': 'same-origin' };
const newId = () => randomBytes(16).toString('hex');
const fresh = (fn: (base: string, fashion: string) => Promise<void>) => withTestDb(async () => {
  await initializeStore();
  const { id: fashion } = addField('Thời trang');
  const app = await startStudioApp();
  try { await fn(app.base, fashion); }
  finally { jobs.clear(); await app.close(); await flushDb(); }
});
const headers = (field?: string) => ({ ...OWN, ...(field ? { 'x-field-id': field } : {}) });
const get = async (url: string, field?: string) => (await fetch(url, { headers: headers(field) })).json() as Promise<any>;
const upload = async (base: string, project: string, field?: string) =>
  (await fetch(`${base}/create/assets/${project}/anh.png`, { method: 'POST', headers: headers(field), body: 'xxxx' })).status;
const projects = async (base: string, field?: string) => (await get(`${base}/create/projects`, field)).projects.map((p: { id: string }) => p.id) as string[];
const output = () => {
  const id = newId();
  fs.writeFileSync(path.join(OUTPUT_DIR, `${id}.mp4`), 'x');
  return { id, file: `/files/${id}.mp4` };
};
const files = async (field: string) => (await runInField(field, listVideos)).map((v: { file: string }) => v.file);

test('tải ảnh ở thời trang: dự án của thời trang, mở lại từ mặc định vẫn giữ', fresh(async (base, fashion) => {
  const made = newId();
  assert.equal(await upload(base, made, fashion), 200);
  assert.ok((await projects(base, fashion)).includes(made));
  assert.ok(!(await projects(base)).includes(made));
  assert.equal(await upload(base, made), 200);
  assert.ok((await projects(base, fashion)).includes(made));
  assert.ok(!(await projects(base)).includes(made));
}));

test('dự án và video cũ không có dòng DB là của mặc định, kể cả khi thời trang tải thêm vào', fresh(async (base, fashion) => {
  const old = newId();
  fs.mkdirSync(path.join(PRODUCTS_DIR, old), { recursive: true });
  fs.writeFileSync(path.join(PRODUCTS_DIR, old, 'cu.png'), 'x');
  const video = output();
  assert.ok((await projects(base)).includes(old));
  assert.ok(!(await projects(base, fashion)).includes(old));
  assert.ok((await files('default')).includes(video.file));
  assert.ok(!(await files(fashion)).includes(video.file));

  assert.equal(await upload(base, old, fashion), 200);
  assert.ok((await projects(base)).includes(old));
  assert.ok(!(await projects(base, fashion)).includes(old));
}));

test('video của thời trang chỉ hiện ở thời trang; còn dự án hay video thì không xoá được lĩnh vực', fresh(async (base, fashion) => {
  const video = output();
  await recordOutput(video.id, fashion);
  assert.ok((await files(fashion)).includes(video.file));
  assert.ok(!(await files('default')).includes(video.file));
  const results = async (field?: string) => (await get(`${base}/results`, field)).items.map((v: { file: string }) => v.file);
  assert.ok((await results(fashion)).includes(video.file));
  assert.ok(!(await results()).includes(video.file));

  await assert.rejects(() => deleteField(fashion), /video/);
  await deleteVideo(`${video.id}.mp4`);
  assert.equal(Number((await query<{ n: number }>('SELECT count(*) AS n FROM video_outputs')).rows[0].n), 0);

  const made = newId();
  assert.equal(await upload(base, made, fashion), 200);
  await assert.rejects(() => deleteField(fashion), /video/);
  assert.equal((await fetch(`${base}/create/projects/${made}`, { method: 'DELETE', headers: OWN })).status, 200);
  await deleteField(fashion);
}));

/** Cho hàng đợi dựng tới được bước `prepare`: chỉ cần bản VieNeu giả được coi là đã cài. */
const withVoice = async (fn: () => Promise<void>) => {
  const { VIENEU_RUST, VIENEU_HOME } = process.env;
  fakeVieneu(process.env.VIDEO_STUDIO_DATA!);
  try { await fn(); }
  finally {
    for (const [key, value] of Object.entries({ VIENEU_RUST, VIENEU_HOME })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
};

test('việc dựng giữ lĩnh vực của người bấm, kể cả khi phải chờ hàng', fresh(async (base, fashion) => withVoice(async () => {
  const seen: string[] = [];
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  const work = { prepare: async () => { await held; seen.push(currentFieldId()); throw new Error('dừng ở đây'); } };
  const [dress, tour] = [newId(), newId()];
  runInField(fashion, () => enqueueEdit(dress, async () => {}, { description: 'váy' }, work));
  enqueueEdit(tour, async () => {}, { description: 'tour' }, work);
  assert.equal(jobs.get(dress).fieldId, fashion);
  await assert.rejects(() => deleteField(fashion), /video/);   // việc chưa xong cũng giữ lĩnh vực
  release();
  while (jobs.get(tour).status !== 'error') await delay(5);
  assert.deepEqual(seen, [fashion, 'default']);
  const recent = async (field?: string) => (await get(`${base}/results`, field)).recentJobs.map((j: { id: string }) => j.id);
  assert.deepEqual(await recent(fashion), [dress]);
  assert.deepEqual(await recent(), [tour]);
  assert.deepEqual((await query('SELECT id, field_id FROM video_outputs')).rows.map((r: any) => [r.id, r.field_id]), [[dress, fashion]]);
})));

test('Video Lab theo lĩnh vực đang chọn', fresh(async (_base, fashion) => {
  for (const url of ['/api/lab/videos', '/api/lab/status']) assert.match(url, FIELD_PATHS);
  const saved = process.env.REA_VIDEO_BIN;
  process.env.REA_VIDEO_BIN = path.join(PRODUCTS_DIR, 'khong-co-rea');
  try {
    const dress = runInField(fashion, () => lab.addVideo({ dataUrl: 'data:video/mp4;base64,AAAA', name: 'váy.mp4' }));
    while (dress.status === 'running') await delay(5);
    assert.equal((getDb().lab.videos[0] as { fieldId?: string }).fieldId, fashion);
    assert.deepEqual(runInField(fashion, () => lab.listVideos()).map((v: { id: string }) => v.id), [dress.id]);
    assert.deepEqual(lab.listVideos(), []);
    assert.throws(() => lab.deleteVideo(dress.id), /không thấy/);
    await assert.rejects(() => deleteField(fashion), /video/);
    runInField(fashion, () => lab.deleteVideo(dress.id));
    await deleteField(fashion);
  } finally {
    if (saved === undefined) delete process.env.REA_VIDEO_BIN; else process.env.REA_VIDEO_BIN = saved;
  }
}));

test('việc phải chờ trong hàng đợi AI vẫn chạy trong lĩnh vực của người xếp', fresh(async (_base, fashion) => {
  const queued = jobQueue();
  let release = () => {};
  const first = runInField(fashion, () => queued(async () => { await new Promise<void>((done) => { release = done; }); return currentFieldId(); }));
  const second = queued(async () => currentFieldId());
  await delay(5);
  release();
  assert.deepEqual(await Promise.all([first, second]), [fashion, 'default']);
}));

test('danh sách việc AI video chỉ có của lĩnh vực đang chọn, phân trang theo đúng bên', fresh(async (_base, fashion) => {
  const job = async (name: string, project: string) => query("INSERT INTO video_jobs(id, project_id, request_key, fingerprint, provider, account_id, request, status, created_at, updated_at) VALUES($1, $2, $1, 'f', 'p', 'a', '{}', 'review', '', '')", [name, project]);
  const [dress, tour] = [newId(), newId()];
  await runInField(fashion, () => ensureProject(dress));
  await job('vay', dress);
  await ensureProject(tour);
  for (let i = 0; i < 20; i++) await job(`tour-${i}`, tour);
  const ids = async (field: string) => (await runInField(field, () => listJobs({}))).map((j: { id: string }) => j.id);
  assert.deepEqual(await ids(fashion), ['vay']);
  const main = await ids('default');
  assert.deepEqual([main.length, main.includes('vay')], [20, false]);
}));

test('việc AI video đã xếp mà chưa có tệp vẫn giữ lĩnh vực', fresh(async (_base, fashion) => {
  const project = newId();
  await query('INSERT INTO video_projects (id, field_id, topic, description, updated_at) VALUES ($1, $2, \'\', \'\', $3)', [project, fashion, new Date().toISOString()]);
  await query(`INSERT INTO video_jobs (id, project_id, request_key, fingerprint, provider, account_id, request, status, created_at, updated_at)
    VALUES ($1, $2, 'k', 'f', 'veo', 'a', '{}', 'queued', $3, $3)`, [newId(), project, new Date().toISOString()]);
  await assert.rejects(() => deleteField(fashion), /video/);
  await query(`UPDATE video_jobs SET status = 'failed'`);
  await deleteField(fashion);
}));
