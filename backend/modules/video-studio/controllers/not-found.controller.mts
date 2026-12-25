import { All, Controller, UseFilters } from '@nestjs/common';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { respond } from '../service.mjs';

/** Video Studio — Mọi đường dẫn còn lại trả 404 (phải đăng ký cuối). */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoNotFoundController {
  @All("{*path}")
  @VideoRoute()
  notFound(ctx: VideoRequestContext) { return respond(ctx.res, 404, { error: 'Không có' }, ctx.cors); }
}
