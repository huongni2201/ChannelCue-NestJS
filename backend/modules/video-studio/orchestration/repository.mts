// Đọc/ghi các bảng video_*. Trạng thái của hàng đợi nằm hết ở đây, không giữ trong bộ nhớ.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_FIELD_ID } from '../../../../shared/fields.js';
import type { VideoAsset, VideoJob, VideoJobStatus, VideoProject } from '../../../../shared/video-jobs.js';
import { query } from '../../../infrastructure/db.js';
import { currentFieldId } from '../../../infrastructure/fields.js';
import { projectDir } from './results.mjs';

export const newId = () => randomBytes(16).toString('hex');
export const now = () => new Date().toISOString();

export interface JobRow {
  id: string; project_id: string; request_key: string; fingerprint: string; provider: string; account_id: string; request: string;
  status: VideoJobStatus; error_code: string; error: string; result_asset_id: string; tries: number; owner: string;
  created_at: string; updated_at: string; attempts: number;
}
interface AssetRow {
  id: string; project_id: string; file_name: string; name: string; kind: VideoAsset['kind']; size: number; warnings: string;
  origin: VideoAsset['origin']; parent_id: string; job_id: string;
}
interface ProjectRow { id: string; topic: string; description: string; selected_asset_id: string; draft_version: number; updated_at: string }

const JOBS = 'SELECT j.*, (SELECT count(*) FROM video_job_attempts a WHERE a.job_id = j.id) AS attempts FROM video_jobs j';

export const toJob = (r: JobRow): VideoJob => ({
  ...(JSON.parse(r.request) as Pick<VideoJob, 'operation' | 'sourceAssetId' | 'referenceAssetIds' | 'prompt' | 'output'>),
  id: r.id, projectId: r.project_id, status: r.status, errorCode: r.error_code, error: r.error,
  provider: r.provider as VideoJob['provider'], accountId: r.account_id, resultAssetId: r.result_asset_id,
  attempts: Number(r.attempts), createdAt: r.created_at, updatedAt: r.updated_at,
});

export const toAsset = (r: AssetRow): VideoAsset => ({
  id: r.id, name: r.name, kind: r.kind, size: Number(r.size), origin: r.origin, parentId: r.parent_id, jobId: r.job_id,
  warnings: JSON.parse(r.warnings), url: `/create/assets/${r.project_id}/${encodeURIComponent(r.file_name)}`,
});

export const toProject = (r: ProjectRow): VideoProject => ({
  id: r.id, topic: r.topic, description: r.description, selectedAssetId: r.selected_asset_id,
  draftVersion: Number(r.draft_version), updatedAt: r.updated_at,
});

export async function ensureProject(id: string, topic = '', description = '') {
  const dir = projectDir(id);
  // Thư mục đã có tệp mà chưa có dòng là dự án cũ của mặc định: lĩnh vực đang chạy không được nhận.
  const field = fs.existsSync(dir) && fs.readdirSync(dir).length ? DEFAULT_FIELD_ID : currentFieldId();
  await query(
    `INSERT INTO video_projects(id, topic, description, updated_at, field_id) VALUES($1, $2, $3, $4, $5)
     ON CONFLICT(id) DO UPDATE SET topic = CASE WHEN $2 = '' THEN topic ELSE $2 END,
       description = CASE WHEN $3 = '' THEN description ELSE $3 END`,
    [id, topic, description, now(), field],
  );
}

/** Gọi trước khi tạo thư mục dự án. Không có dòng là của mặc định, nên chỉ lĩnh vực khác mới cần ghi. */
export async function claimProject(id: string) {
  if (currentFieldId() !== DEFAULT_FIELD_ID) await ensureProject(id);
}

export async function recordOutput(id: string, fieldId: string) {
  await query('INSERT INTO video_outputs(id, field_id) VALUES($1, $2) ON CONFLICT(id) DO UPDATE SET field_id = $2', [id, fieldId]);
}

export const getProject = async (id: string) => (await query<ProjectRow>('SELECT * FROM video_projects WHERE id = $1', [id])).rows[0];
export const listAssets = async (projectId: string) =>
  (await query<AssetRow>('SELECT * FROM video_assets WHERE project_id = $1 ORDER BY rowid', [projectId])).rows;
export const getAsset = async (projectId: string, id: string) =>
  (await query<AssetRow>('SELECT * FROM video_assets WHERE project_id = $1 AND id = $2', [projectId, id])).rows[0];
export const assetPath = (a: AssetRow) => path.join(projectDir(a.project_id), a.file_name);

export async function addAsset(a: { projectId: string; fileName: string; name: string; kind: VideoAsset['kind']; origin: VideoAsset['origin']; parentId?: string; jobId?: string; warnings?: string[] }) {
  const id = newId();
  await query(
    `INSERT INTO video_assets(id, project_id, file_name, name, kind, size, warnings, origin, parent_id, job_id, created_at)
     VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, a.projectId, a.fileName, a.name, a.kind, fs.statSync(path.join(projectDir(a.projectId), a.fileName)).size,
      a.warnings ?? [], a.origin, a.parentId ?? '', a.jobId ?? '', now()],
  );
  return id;
}

export const getJob = async (id: string) => (await query<JobRow>(`${JOBS} WHERE j.id = $1`, [id])).rows[0];
export const getJobByKey = async (projectId: string, key: string) =>
  (await query<JobRow>(`${JOBS} WHERE j.project_id = $1 AND j.request_key = $2`, [projectId, key])).rows[0];

export async function listJobs(filter: { projectId?: string; status?: string; page?: number }) {
  const where: string[] = [];
  const params: unknown[] = [];
  // Lọc trong SQL vì danh sách chia trang.
  where.push(`(SELECT p.field_id FROM video_projects p WHERE p.id = j.project_id) = $${params.push(currentFieldId())}`);
  if (filter.projectId) where.push(`j.project_id = $${params.push(filter.projectId)}`);
  if (filter.status) where.push(`j.status = $${params.push(filter.status)}`);
  const offset = (Math.max(1, Math.floor(filter.page || 1)) - 1) * 20;
  return (await query<JobRow>(`${JOBS} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY j.rowid DESC LIMIT 20 OFFSET $${params.push(offset)}`, params)).rows;
}

export const jobsIn = async (statuses: VideoJobStatus[]) =>
  (await query<JobRow>(`${JOBS} WHERE j.status IN (${statuses.map((_, i) => `$${i + 1}`).join(',')}) ORDER BY j.rowid`, statuses)).rows;

/** Chuyển trạng thái có điều kiện: chỉ ghi khi việc còn đúng chủ lượt và đúng trạng thái. Trả `false` nếu đã bị người khác đổi. */
export async function moveJob(id: string, from: VideoJobStatus[], to: VideoJobStatus, set: Record<string, string | number> = {}, owner?: string) {
  const params: unknown[] = [to, now(), id];
  const cols = Object.entries(set).map(([k, v]) => `, ${k} = $${params.push(v)}`).join('');
  const mine = owner === undefined ? '' : ` AND owner = $${params.push(owner)}`;
  const list = from.map((s) => `$${params.push(s)}`).join(',');
  const res = await query(`UPDATE video_jobs SET status = $1, updated_at = $2${cols} WHERE id = $3${mine} AND status IN (${list})`, params);
  return res.rowCount > 0;
}
