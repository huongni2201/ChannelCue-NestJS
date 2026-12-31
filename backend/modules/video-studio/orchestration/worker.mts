// Máy trạng thái của việc tạo video:
// queued → preparing → submitting → waiting → checking → review → approved (nhánh phụ: blocked, needs_check, failed, cancelled).
// Một tiến trình duy nhất giữ DB (khoá EXCLUSIVE) nên không cần hạn giữ việc; `owner` chặn lượt cũ ghi đè sau khi huỷ/gửi lại.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VIDEO_ASPECTS } from '../../../../shared/video-jobs.js';
import type { VideoJob, VideoJobStatus, VideoOutput } from '../../../../shared/video-jobs.js';
import { query, tx } from '../../../infrastructure/db.js';
import { createLogger, errorMeta } from '../../../infrastructure/logger.js';
import { startActivity } from '../../../infrastructure/activity.js';
import { reject, type OrchestrationOptions, type VideoProvider } from './contracts.mjs';
import * as repo from './repository.mjs';
import { findResultFile, outputWarnings, probeVideo, projectDir, removeResultFiles, saveResultFile } from './results.mjs';

const log = createLogger('video-studio:jobs');
const ACTIVE: VideoJobStatus[] = ['preparing', 'submitting', 'waiting', 'checking'];
const MAX_AUTO_RETRIES = 2;

/** Lỗi lưu vào DB và hiện cho người dùng: bỏ URL (có thể mang chữ ký). */
const clean = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/https?:\/\/\S+/g, '[liên kết]').slice(0, 300);

function errorCode(e: unknown) {
  const code = (e as { code?: unknown })?.code;
  if (code === 'bad_file') return code;
  const text = String((e as Error)?.message || e);
  if (/trả lời bằng chữ/i.test(text)) return 'no_video';
  if (/chưa đăng nhập|cookie hết hạn|logged.?out/i.test(text)) return 'logged_out';
  if (/đạt giới hạn|rate limit|too many requests|hết lượt/i.test(text)) return 'quota';
  return 'error';
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : '');

/** Chốt yêu cầu từ dữ liệu chưa tin cậy; thứ tự khoá cố định để dấu vân tay ổn định. */
function parseRequest(raw: unknown) {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const output = (b.output && typeof b.output === 'object' ? b.output : {}) as Record<string, unknown>;
  const refs = b.referenceAssetIds ?? [];
  const requestKey = str(b.requestKey, 80);
  const prompt = str(b.prompt, 8000);
  const durationSec = Number(output.durationSec);
  if (!requestKey || !prompt || (b.operation !== 'generate' && b.operation !== 'edit')
    || !Array.isArray(refs) || refs.length > 20 || !refs.every((x) => typeof x === 'string')
    || !(VIDEO_ASPECTS as readonly string[]).includes(String(output.aspectRatio)) || !['with', 'none', 'preserve'].includes(String(output.audio))
    || !(durationSec >= 1 && durationSec <= 600)) {
    throw reject('bad_request', 'Yêu cầu thiếu hoặc sai thông tin');
  }
  return {
    requestKey,
    provider: str(b.provider, 40),
    accountId: str(b.accountId, 80),
    request: {
      operation: b.operation as 'generate' | 'edit',
      sourceAssetId: str(b.sourceAssetId, 64),
      referenceAssetIds: refs as string[],
      prompt,
      output: { aspectRatio: output.aspectRatio, durationSec, audio: output.audio } as VideoOutput,
    },
  };
}

export class Orchestrator {
  private readonly providers: Map<string, VideoProvider>;
  private readonly running = new Map<string, { key: string; abort: AbortController; done: Promise<void> }>();
  private readonly retryDelayMs: number;
  private ticking: Promise<void> = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private stopped = true;

  constructor(options: OrchestrationOptions) {
    this.providers = new Map(options.providers.map((p) => [p.id, p]));
    this.retryDelayMs = options.retryDelayMs ?? 30_000;
  }

  async start() {
    await this.recover();
    this.stopped = false;
    this.timer = setInterval(() => this.kick(), Math.min(1000, this.retryDelayMs || 1000));
    this.timer.unref();
    this.kick();
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.ticking;
    for (const r of this.running.values()) r.abort.abort();
    await Promise.allSettled([...this.running.values()].map((r) => r.done));
  }

  capabilities() {
    return [...this.providers.values()].flatMap((p) => p.capabilities());
  }

  /** Việc dở dang từ lần chạy trước: chỉ việc chắc chắn chưa gửi mới tự chạy lại. */
  private async recover() {
    for (const job of await repo.jobsIn(ACTIVE)) {
      // Chỉ lượt đã tới bước kiểm tra mới có thể đã ghi tệp của chính nó.
      const fileName = job.status === 'checking' ? findResultFile(job.project_id, job.id) : undefined;
      if (fileName) await this.publish(job, fileName, [job.status]);
      else if (job.status === 'preparing') await repo.moveJob(job.id, ['preparing'], 'queued');
      else await repo.moveJob(job.id, [job.status], 'needs_check', { error_code: 'interrupted', error: 'Ứng dụng đã tắt khi đang chạy. Kiểm tra bên nhà cung cấp trước khi gửi lại.' });
    }
  }

  private kick() {
    this.ticking = this.ticking.then(() => this.tick()).catch((e) => { log.error('Không nhận được việc video', errorMeta(e)); });
  }

  /** Mỗi tài khoản một việc một lúc; tài khoản khác nhau chạy song song. */
  private async tick() {
    if (this.stopped) return;
    const due = await query<{ id: string; provider: string; account_id: string }>(
      "SELECT id, provider, account_id FROM video_jobs WHERE status = 'queued' AND run_after <= $1 ORDER BY rowid", [Date.now()]);
    for (const row of due.rows) {
      const key = `${row.provider}:${row.account_id}`;
      if (this.running.has(row.id) || [...this.running.values()].some((r) => r.key === key)) continue;
      const owner = repo.newId();
      if (!(await repo.moveJob(row.id, ['queued'], 'preparing', { owner, error: '', error_code: '' }))) continue;
      const job = await repo.getJob(row.id);
      const abort = new AbortController();
      const entry = { key, abort, done: Promise.resolve() };
      this.running.set(row.id, entry);
      entry.done = this.runJob(job, abort.signal)
        .catch((e) => { log.error(`Việc video ${job.id} lỗi ngoài dự kiến`, errorMeta(e)); })
        .finally(() => { this.running.delete(row.id); this.kick(); });
    }
  }

  private async runJob(job: repo.JobRow, signal: AbortSignal) {
    const number = job.attempts + 1;
    const mark = (col: 'send_started_at' | 'sent_at' | 'error', value: string) =>
      query(`UPDATE video_job_attempts SET ${col} = $1 WHERE job_id = $2 AND number = $3`, [value, job.id, number]);
    await query('INSERT INTO video_job_attempts(job_id, number, started_at) VALUES($1, $2, $3)', [job.id, number, repo.now()]);
    let sendStarted = false;
    const activity = startActivity('video-studio:jobs', { ref: job.id, title: `Video AI (${job.provider})`, total: 4 });
    const aborted = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Error('đã dừng')), { once: true }));
    try {
      const provider = this.providers.get(job.provider);
      if (!provider) throw new Error(`Không còn bộ kết nối ${job.provider}`);
      removeResultFiles(job.project_id, job.id);
      activity.step('Đang chuẩn bị tư liệu', 1);
      const { operation, sourceAssetId, referenceAssetIds, prompt, output } = repo.toJob(job);
      const files: string[] = [];
      for (const id of [sourceAssetId, ...referenceAssetIds].filter(Boolean)) {
        const asset = await repo.getAsset(job.project_id, id);
        const file = asset && repo.assetPath(asset);
        if (!file || !fs.existsSync(file)) throw new Error('Tư liệu của yêu cầu không còn');
        files.push(file);
      }
      const turn = { jobId: job.id, operation, accountId: job.account_id, prompt, files, output };
      const media = await Promise.race([provider.run(turn, {
        signal,
        onSend: async () => {
          if (signal.aborted || !(await repo.moveJob(job.id, ['preparing'], 'submitting', {}, job.owner))) throw new Error('Việc đã dừng, không gửi');
          sendStarted = true;
          activity.step('Đang gửi yêu cầu cho AI', 2);
          await mark('send_started_at', repo.now());
        },
        onSent: async () => {
          activity.step('Đang chờ AI tạo video', 3);
          await repo.moveJob(job.id, ['submitting'], 'waiting', {}, job.owner);
          await mark('sent_at', repo.now());
        },
      }), aborted]);
      if (!(await repo.moveJob(job.id, ['preparing', 'submitting', 'waiting'], 'checking', {}, job.owner))) return;
      activity.step('Đang kiểm tra và lưu tệp', 4);
      const saved = await this.store(job, media);
      await this.publish(job, saved.fileName, ['checking'], saved.info);
    } catch (e) {
      // Huỷ hoặc tắt app: trạng thái do bên huỷ/lần khởi động sau quyết định.
      if (signal.aborted) return;
      activity.fail(clean(e));
      await mark('error', clean(e));
      await this.settleFailure(job, e, sendStarted);
    } finally {
      activity.end();
    }
  }

  /** Nhà cung cấp đã trả tệp: lỗi ghi đĩa chỉ thử ghi lại, không gửi lại. */
  private async store(job: repo.JobRow, media: { buf: Buffer; type: string }) {
    for (let i = 0; ; i++) {
      try { return await saveResultFile(job.project_id, job.id, media); }
      catch (e) { if (i >= 2 || (e as { code?: string }).code === 'bad_file') throw e; }
    }
  }

  private async publish(job: repo.JobRow, fileName: string, from: VideoJobStatus[], known?: Awaited<ReturnType<typeof probeVideo>>) {
    const request = repo.toJob(job);
    const info = known ?? await probeVideo(path.join(projectDir(job.project_id), fileName));
    await tx(async () => {
      if (!(await repo.moveJob(job.id, from, 'review', { error: '', error_code: '' }))) return;
      const assetId = await repo.addAsset({
        projectId: job.project_id, fileName, name: fileName, kind: 'video', origin: 'result', jobId: job.id, parentId: request.sourceAssetId,
        warnings: outputWarnings(info, request.output),
      });
      await query('UPDATE video_jobs SET result_asset_id = $1 WHERE id = $2', [assetId, job.id]);
    });
  }

  private async settleFailure(job: repo.JobRow, e: unknown, sendStarted: boolean) {
    const code = errorCode(e);
    const set = { error_code: code, error: clean(e) };
    const from: VideoJobStatus[] = ['preparing', 'submitting', 'waiting', 'checking'];
    log.warn(`Việc video ${job.id} lỗi`, { code, sendStarted });
    if (code === 'bad_file' || code === 'no_video') return repo.moveJob(job.id, from, 'failed', set, job.owner);
    // Đã (có thể đã) gửi mà không rõ kết quả: không bao giờ tự gửi lại.
    if (sendStarted) return repo.moveJob(job.id, from, 'needs_check', set, job.owner);
    if (code === 'logged_out' || code === 'quota') return repo.moveJob(job.id, from, 'blocked', set, job.owner);
    if (job.tries >= MAX_AUTO_RETRIES) return repo.moveJob(job.id, from, 'failed', set, job.owner);
    return repo.moveJob(job.id, from, 'queued', { ...set, tries: job.tries + 1, run_after: Date.now() + this.retryDelayMs * (job.tries + 1) }, job.owner);
  }

  /* ---------------- thao tác từ giao diện ---------------- */

  async addUpload(projectId: string, fileName: string, name: string, kind: 'image' | 'video' | 'audio') {
    await repo.ensureProject(projectId);
    return repo.addAsset({ projectId, fileName, name, kind, origin: 'upload' });
  }

  async createRequest(projectId: string, raw: unknown) {
    const input = parseRequest(raw);
    const fingerprint = createHash('sha256').update(JSON.stringify([input.provider, input.accountId, input.request])).digest('hex');
    const id = await tx(async () => {
      const before = await repo.getJobByKey(projectId, input.requestKey);
      if (before) {
        if (before.fingerprint !== fingerprint) throw reject('key_reused', 'Khoá yêu cầu đã dùng cho nội dung khác', 409);
        return before.id;
      }
      await this.validate(projectId, input);
      const jobId = repo.newId();
      const at = repo.now();
      await query(
        `INSERT INTO video_jobs(id, project_id, request_key, fingerprint, provider, account_id, request, status, created_at, updated_at)
         VALUES($1, $2, $3, $4, $5, $6, $7, 'queued', $8, $8)`,
        [jobId, projectId, input.requestKey, fingerprint, input.provider, input.accountId, input.request, at],
      );
      return jobId;
    });
    this.kick();
    return this.job(id);
  }

  private async validate(projectId: string, { provider, accountId, request }: ReturnType<typeof parseRequest>) {
    const cap = this.providers.get(provider)?.capabilities().find((c) => c.accountId === accountId);
    if (!cap) throw reject('unsupported_account', 'Tài khoản này không tạo video được');
    if (cap.state !== 'ready' && cap.state !== 'unverified') throw reject('account_not_ready', 'Tài khoản chưa sẵn sàng');
    if (!cap.operations.includes(request.operation)) throw reject('unsupported_operation', 'Đích đã chọn chưa hỗ trợ thao tác này');
    const ids = [request.sourceAssetId, ...request.referenceAssetIds].filter(Boolean);
    if (new Set(ids).size !== ids.length) throw reject('duplicate_asset', 'Một tư liệu được chọn hai lần');
    if (ids.length > cap.maxFiles) throw reject('too_many_files', `Đích đã chọn nhận tối đa ${cap.maxFiles} tệp mỗi lượt`);
    if (request.operation === 'edit' ? !request.sourceAssetId : !!request.sourceAssetId) throw reject('bad_request', 'Chỉ thao tác chỉnh sửa mới có video nguồn, và bắt buộc phải có');
    if (request.operation === 'generate' && provider === 'muse' && !request.referenceAssetIds.length) throw reject('missing_image', 'Muse cần ít nhất một ảnh gốc');
    for (const assetId of ids) {
      const asset = await repo.getAsset(projectId, assetId);
      if (!asset) throw reject('unknown_asset', 'Tư liệu không thuộc dự án này');
      if (asset.kind !== (assetId === request.sourceAssetId ? 'video' : 'image')) throw reject('unsupported_file', 'Video nguồn phải là video, tư liệu kèm phải là ảnh');
    }
  }

  private async withResult(row: repo.JobRow): Promise<VideoJob> {
    const asset = row.result_asset_id ? await repo.getAsset(row.project_id, row.result_asset_id) : undefined;
    return { ...repo.toJob(row), result: asset && repo.toAsset(asset) };
  }

  async job(id: string) {
    const row = await repo.getJob(id);
    if (!row) throw reject('not_found', 'Không có việc này', 404);
    return this.withResult(row);
  }

  async jobs(filter: { projectId?: string; status?: string; page?: number }) {
    return Promise.all((await repo.listJobs(filter)).map((row) => this.withResult(row)));
  }

  async project(id: string) {
    const row = await repo.getProject(id);
    if (!row) throw reject('not_found', 'Không có dự án này', 404);
    return { project: repo.toProject(row), assets: (await repo.listAssets(id)).map(repo.toAsset), jobs: await this.jobs({ projectId: id }) };
  }

  async cancel(id: string) {
    const before = await this.job(id);
    const notSent = ['queued', 'preparing', 'blocked'].includes(before.status);
    if (!(await repo.moveJob(id, ['queued', 'blocked', 'needs_check', ...ACTIVE], 'cancelled'))) throw reject('bad_state', 'Việc này không còn dừng được', 409);
    this.running.get(id)?.abort.abort();
    // Chưa bộ kết nối nào dừng được từ xa: sau khi đã gửi chỉ có thể ngừng theo dõi.
    return { job: await this.job(id), remote: notSent ? 'not_sent' : 'unknown' };
  }

  async retry(id: string, confirmResend: boolean) {
    const job = await this.job(id);
    const sent = (await query("SELECT 1 FROM video_job_attempts WHERE job_id = $1 AND send_started_at <> '' LIMIT 1", [id])).rows.length > 0;
    // `abandoned`: đã bỏ khi đối chiếu nhưng vẫn không rõ lượt đó có tạo video hay không.
    if (sent && (job.status === 'needs_check' || job.status === 'cancelled' || job.errorCode === 'abandoned') && !confirmResend) {
      throw reject('confirm_resend', 'Lượt trước có thể đã gửi. Gửi lại có thể bị tính lượt hai lần.', 409);
    }
    if (!(await repo.moveJob(id, ['failed', 'blocked', 'cancelled', 'needs_check'], 'queued', { tries: 0, run_after: 0, owner: '' }))) {
      throw reject('bad_state', 'Việc này không thử lại được', 409);
    }
    this.kick();
    return this.job(id);
  }

  /** Người dùng tự xử lý việc không rõ kết quả: nhập tệp đã lấy thủ công, hoặc bỏ. */
  async reconcile(id: string, body: { assetId?: unknown; abandon?: unknown }) {
    const job = await this.job(id);
    if (job.status !== 'needs_check') throw reject('bad_state', 'Việc này không cần đối chiếu', 409);
    if (body.abandon === true) {
      await repo.moveJob(id, ['needs_check'], 'failed', { error_code: 'abandoned', error: 'Đã bỏ sau khi đối chiếu' });
      return this.job(id);
    }
    const asset = typeof body.assetId === 'string' ? await repo.getAsset(job.projectId, body.assetId) : undefined;
    if (!asset || asset.kind !== 'video' || asset.origin !== 'upload' || asset.job_id) throw reject('unknown_asset', 'Chọn một video vừa tải lên trong dự án này');
    const info = await probeVideo(repo.assetPath(asset));
    if (!info) throw reject('bad_file', 'Tệp hỏng hoặc không có hình');
    await tx(async () => {
      if (!(await repo.moveJob(id, ['needs_check'], 'review', { result_asset_id: asset.id, error: '', error_code: '' }))) return;
      // Trong lúc FFprobe chạy, việc khác có thể đã nhận video này: nhận có điều kiện, hụt thì hủy cả giao dịch.
      const claimed = await query("UPDATE video_assets SET origin = 'manual', job_id = $1, parent_id = $2, warnings = $3 WHERE id = $4 AND job_id = ''",
        [id, job.sourceAssetId, outputWarnings(info, job.output), asset.id]);
      if (!claimed.rowCount) throw reject('asset_taken', 'Video này vừa được việc khác nhận', 409);
    });
    return this.job(id);
  }

  async select(projectId: string, assetId: string, body: { draftVersion?: unknown; reason?: unknown }) {
    await tx(async () => {
      const project = await repo.getProject(projectId);
      const asset = await repo.getAsset(projectId, assetId);
      if (!project || !asset || asset.kind !== 'video') throw reject('not_found', 'Không có bản video này', 404);
      if (body.draftVersion !== Number(project.draft_version)) throw reject('stale_draft', 'Dự án đã đổi ở nơi khác, tải lại rồi chọn', 409);
      const reason = str(body.reason, 500);
      if (!reason && repo.toAsset(asset).warnings.length) throw reject('reason_required', 'Bản này có cảnh báo, ghi lý do chấp nhận');
      await query('UPDATE video_projects SET selected_asset_id = $1, select_reason = $2, draft_version = draft_version + 1, updated_at = $3 WHERE id = $4',
        [assetId, reason, repo.now(), projectId]);
      if (asset.job_id) await repo.moveJob(asset.job_id, ['review'], 'approved');
    });
    return this.project(projectId);
  }
}

/** Đặt khi module chạy có bật điều phối; `null` = tính năng tắt. */
export let orchestrator: Orchestrator | null = null;
export function setOrchestrator(next: Orchestrator | null) { orchestrator = next; }
