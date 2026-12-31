import { type ArgumentsHost, Catch, type ExceptionFilter, Inject, Injectable, type NestMiddleware, Req, Res } from '@nestjs/common';
import { createLogger, errorMeta } from '../../infrastructure/logger.js';
import { AppLifecycle } from '../../infrastructure/lifecycle.js';
import { respondNotReady } from '../../infrastructure/not-ready.js';
import { FIELD_HEADER } from '../../../shared/fields.js';
import { ALLOWED_ORIGINS, PORT, respond } from './service.mjs';

const httpLog = createLogger('video-studio:http');

const PREFIX = /^\/video-studio(?=[/?]|$)/;

/** What every route needs: the raw req/res plus what the gateway worked out (CORS headers, whether the page is our own). */
export interface VideoRequestContext { req: any; res: any; cors: Record<string, string>; fromOwnPage: boolean; u: URL }

/** Handlers answer on the raw response themselves; asking Nest for req/res switches off its own response handling. */
export function VideoRoute(): MethodDecorator {
  return (target, key, descriptor: PropertyDescriptor) => {
    const handler = descriptor.value;
    Req()(target, key as string, 0);
    Res()(target, key as string, 1);
    descriptor.value = function (req: import("node:http").IncomingMessage & { videoContext: Pick<VideoRequestContext, "cors" | "fromOwnPage"> }, res: import("node:http").ServerResponse) {
      const { cors, fromOwnPage } = req.videoContext;
      return handler.call(this, { req, res, cors, fromOwnPage, u: new URL((req.url || "/").replace(PREFIX, '') || '/', 'http://x') });
    };
  };
}

/** Host check (DNS rebinding) and local-only CORS for Video Studio. */
@Injectable()
export class GatewayMiddleware implements NestMiddleware {
  constructor(@Inject(AppLifecycle) private readonly lifecycle: AppLifecycle) {}

  use(req: import("node:http").IncomingMessage & { videoContext: Pick<VideoRequestContext, "cors" | "fromOwnPage"> }, res: import("node:http").ServerResponse, next: () => void) {
    const started = Date.now();
    const path = new URL(req.url || '/', 'http://x').pathname;
    res.on('finish', () => {
      const durationMs = Date.now() - started;
      const status = res.statusCode || 200;
      if (status >= 500) httpLog.error(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else if (status >= 400) httpLog.warn(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else if (req.method !== 'GET' || durationMs > 1000) httpLog.info(`${req.method} ${path} → ${status} (${durationMs}ms)`);
      else httpLog.debug(`${req.method} ${path} → ${status} (${durationMs}ms)`);
    });
    if (!this.lifecycle.isReady('video-studio')) return respondNotReady(req, res, 'video-studio');
    // Chống DNS rebinding: tên miền lạ trỏ về 127.0.0.1 vẫn mang Host lạ.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return respond(res, 403, { error: 'Host không được phép' }, {});
    const origin = req.headers.origin || '';
    const cors: Record<string, string> = ALLOWED_ORIGINS.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': `content-type, ${FIELD_HEADER}`, 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (origin && !cors['Access-Control-Allow-Origin']) return respond(res, 403, { error: 'Nguồn không được phép' }, {});
    const fromOwnPage = origin ? origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}` : req.headers['sec-fetch-site'] === 'same-origin';
    req.videoContext = { cors, fromOwnPage };
    next();
  }
}

@Catch()
export class ErrorsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();
    httpLog.error(`${req?.method || '?'} ${req?.url || '?'} lỗi không bắt được`, errorMeta(error));
    if (!res.headersSent) respond(res, 500, { error: 'Lỗi cầu nối' }, {});
  }
}
