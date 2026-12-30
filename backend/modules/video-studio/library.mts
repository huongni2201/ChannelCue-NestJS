// Thư viện video: liệt kê và xoá theo yêu cầu của người dùng. Không có gì ở đây tự xoá.
// Bài ở Chờ duyệt giữ bản chép riêng trong media nên xoá ở đây không làm mất video của bài.
import fs from 'node:fs';
import path from 'node:path';
import { query, tx } from '../../infrastructure/db.js';
import { OUTPUT_DIR, PRODUCTS_DIR, jobs } from './service.mjs';
import { RM_RETRY } from './ai-edit.mjs';
import { ASSET_CONTENT_TYPES } from './create-helpers.mjs';
import { aiBusy } from './controllers/storyboard.controller.mjs';

const VIDEO_FILE = /^([0-9a-f]{32})\.mp4$/;
const PROJECT_ID = /^[0-9a-f]{32}$/;
/** Việc AI đã ngã ngũ; các trạng thái khác còn có thể trả video về dự án. */
const SETTLED = ['review', 'approved', 'failed', 'cancelled'];

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const isOpen = (job?: { status: string }) => job?.status === 'pending' || job?.status === 'running';

export const listVideos = () => fs.readdirSync(OUTPUT_DIR).filter((name) => VIDEO_FILE.test(name)).map((name) => {
  const { mtimeMs, size } = fs.statSync(path.join(OUTPUT_DIR, name));
  return { file: `/files/${name}`, timestamp: mtimeMs, size };
}).sort((a, b) => b.timestamp - a.timestamp);

export async function deleteVideo(name: string): Promise<void> {
  const id = VIDEO_FILE.exec(name)?.[1];
  if (!id || !fs.existsSync(path.join(OUTPUT_DIR, name))) throw fail(404, 'Không có video này');
  if (isOpen(jobs.get(id))) throw fail(409, 'Video này đang được dựng, hãy dừng việc trước');
  await fs.promises.rm(path.join(OUTPUT_DIR, name), RM_RETRY);
}

export async function listProjects() {
  const topics = new Map((await query<{ id: string; topic: string }>('SELECT id, topic FROM video_projects')).rows.map((r) => [r.id, r.topic]));
  return fs.readdirSync(PRODUCTS_DIR).filter((id) => PROJECT_ID.test(id)).map((id) => {
    const dir = path.join(PRODUCTS_DIR, id);
    const files = fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((f) => f.isFile());
    const stats = files.map((f) => fs.statSync(path.join(f.parentPath, f.name)));
    const cover = files.find((f) => f.parentPath === dir && !f.name.startsWith('.') && ASSET_CONTENT_TYPES[path.extname(f.name).toLowerCase()]?.startsWith('image/'));
    return {
      id,
      topic: topics.get(id) || '',
      files: files.length,
      size: stats.reduce((sum, s) => sum + s.size, 0),
      timestamp: Math.max(fs.statSync(dir).mtimeMs, ...stats.map((s) => s.mtimeMs)),
      cover: cover ? `/create/assets/${id}/${encodeURIComponent(cover.name)}` : '',
    };
  }).sort((a, b) => b.timestamp - a.timestamp);
}

export async function deleteProject(id: string): Promise<void> {
  const dir = path.join(PRODUCTS_DIR, id);
  if (!PROJECT_ID.test(id) || !fs.existsSync(dir)) throw fail(404, 'Không có dự án này');
  const { rows } = await query<{ status: string }>('SELECT DISTINCT status FROM video_jobs WHERE project_id = $1', [id]);
  const rendering = [...jobs].some(([jobId, job]) => isOpen(job) && (jobId === id || job.projectId === id));
  if (rendering || aiBusy(id) || rows.some((r) => !SETTLED.includes(r.status))) {
    throw fail(409, 'Dự án còn việc đang chạy hoặc chưa rõ kết quả, hãy xử lý xong rồi xoá');
  }
  // Tệp trước, dữ liệu sau: xoá tệp lỗi thì dự án vẫn còn trong danh sách để thử lại.
  await fs.promises.rm(dir, RM_RETRY);
  await tx(async (db) => {
    await db.query('DELETE FROM video_job_attempts WHERE job_id IN (SELECT id FROM video_jobs WHERE project_id = $1)', [id]);
    for (const table of ['video_jobs', 'video_assets']) await db.query(`DELETE FROM ${table} WHERE project_id = $1`, [id]);
    await db.query('DELETE FROM video_projects WHERE id = $1', [id]);
  });
}
