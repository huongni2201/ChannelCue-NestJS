import { Controller, Get, Post, UseFilters } from '@nestjs/common';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { respond } from '../service.mjs';
import { readJsonBody } from '../create-helpers.mjs';
import { orchestrator, type Orchestrator } from '../orchestration/worker.mjs';
import { ensureProject } from '../orchestration/repository.mjs';

const PROJECT_ID = /^[0-9a-f]{32}$/;

/** Đường dẫn đã bỏ tiền tố, tách thành đoạn: /projects/<id>/requests → ['projects', id, 'requests']. */
const parts = (ctx: VideoRequestContext) => ctx.u.pathname.split('/').filter(Boolean);

async function handle(ctx: VideoRequestContext, fn: (jobs: Orchestrator, body: any) => Promise<unknown>, status = 200) {
  const { req, res, cors, fromOwnPage } = ctx;
  if (!orchestrator) return respond(res, 404, { error: 'Điều phối video AI chưa bật', code: 'disabled' }, cors);
  const write = req.method === 'POST';
  if (write && !fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để thao tác', code: 'forbidden' }, cors);
  try {
    return respond(res, status, await fn(orchestrator, write ? await readJsonBody(req) : {}), cors);
  } catch (e: any) {
    if (!e?.status) throw e;
    return respond(res, e.status, { error: e.message, code: e.code || 'bad_request' }, cors);
  }
}

/** Video Studio — Dự án, yêu cầu gửi AI, tiến trình và các bản video. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoRequestsController {
  @Get('providers')
  @VideoRoute()
  providers({ res, cors }: VideoRequestContext) {
    return respond(res, 200, { enabled: !!orchestrator, providers: orchestrator?.capabilities() ?? [] }, cors);
  }

  @Post('projects')
  @VideoRoute()
  createProject(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs, body) => {
      const id = String(body?.id || '');
      if (!PROJECT_ID.test(id)) throw Object.assign(new Error('Mã dự án không hợp lệ'), { status: 400 });
      await ensureProject(id, String(body.topic || '').slice(0, 300), String(body.description || '').slice(0, 2000));
      return jobs.project(id);
    });
  }

  @Get(['projects/:id', 'projects/:id/versions'])
  @VideoRoute()
  project(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs) => {
      const found = await jobs.project(parts(ctx)[1]);
      return parts(ctx)[2] === 'versions' ? { versions: found.assets.filter((a) => a.kind === 'video') } : found;
    });
  }

  @Post('projects/:id/requests')
  @VideoRoute()
  createRequest(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs, body) => {
      const id = parts(ctx)[1];
      if (!PROJECT_ID.test(id)) throw Object.assign(new Error('Mã dự án không hợp lệ'), { status: 400 });
      await ensureProject(id);
      return { job: await jobs.createRequest(id, body) };
    }, 202);
  }

  @Post('projects/:id/versions/:assetId/select')
  @VideoRoute()
  select(ctx: VideoRequestContext) {
    return handle(ctx, (jobs, body) => jobs.select(parts(ctx)[1], parts(ctx)[3], body || {}));
  }

  @Get('requests')
  @VideoRoute()
  list(ctx: VideoRequestContext) {
    const q = ctx.u.searchParams;
    return handle(ctx, async (jobs) => ({ jobs: await jobs.jobs({ projectId: q.get('projectId') || '', status: q.get('status') || '', page: Number(q.get('page')) || 1 }) }));
  }

  @Get('requests/:id')
  @VideoRoute()
  get(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs) => ({ job: await jobs.job(parts(ctx)[1]) }));
  }

  @Post('requests/:id/cancel')
  @VideoRoute()
  cancel(ctx: VideoRequestContext) {
    return handle(ctx, (jobs) => jobs.cancel(parts(ctx)[1]));
  }

  @Post('requests/:id/retry')
  @VideoRoute()
  retry(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs, body) => ({ job: await jobs.retry(parts(ctx)[1], body?.confirmResend === true) }), 202);
  }

  @Post('requests/:id/reconcile')
  @VideoRoute()
  reconcile(ctx: VideoRequestContext) {
    return handle(ctx, async (jobs, body) => ({ job: await jobs.reconcile(parts(ctx)[1], body || {}) }));
  }
}
