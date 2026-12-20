import { All, Controller, UseFilters } from '@nestjs/common';
import path from 'node:path';
import { Dung, type DungContext, ErrorsFilter } from '../gateway.mjs';
import { respond } from '../service.mjs';

/** Video Studio — Mọi đường dẫn còn lại trả 404 (phải đăng ký cuối). */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoNotFoundController {
  @All("{*path}")
  @Dung()
  notFound(ctx: DungContext) { return respond(ctx.res, 404, { loi: 'Không có' }, ctx.cors); }
}
