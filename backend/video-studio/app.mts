import { type ArgumentsHost, Catch, type ExceptionFilter, Injectable, type MiddlewareConsumer, Module, type NestMiddleware, type NestModule, Req, RequestMethod, Res } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { createLogger, errorMeta } from '../src/core/logger.js';
import { ALLOWED_ORIGINS, PORT, respond } from './service.mjs';
import { VideoController } from './controller.mjs';

const httpLog = createLogger('video-studio:http');

/** What every route needs: the raw req/res plus what the gateway worked out (CORS headers, whether the page is our own). */
export interface DungContext { req: any; res: any; cors: Record<string, string>; fromOwnPage: boolean; u: URL }

/** Handlers answer on the raw response themselves; asking Nest for req/res switches off its own response handling. */
export function Dung(): MethodDecorator {
  return (target, key, descriptor: PropertyDescriptor) => {
    const handler = descriptor.value;
    Req()(target, key as string, 0);
    Res()(target, key as string, 1);
    descriptor.value = function (req, res) {
      const { cors, fromOwnPage } = req.dung;
      return handler.call(this, { req, res, cors, fromOwnPage, u: new URL(req.url, 'http://x') });
    };
  };
}

/** Host check (DNS rebinding) and local-only CORS for Video Studio. */
@Injectable()
class GatewayMiddleware implements NestMiddleware {
  use(req, res, next) {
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
    // Chống DNS rebinding: tên miền lạ trỏ về 127.0.0.1 vẫn mang Host lạ.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return respond(res, 403, { loi: 'Host không được phép' }, {});
    const origin = req.headers.origin || '';
    const cors = ALLOWED_ORIGINS.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (origin && !cors['Access-Control-Allow-Origin']) return respond(res, 403, { loi: 'Nguồn không được phép' }, {});
    const fromOwnPage = origin ? origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}` : req.headers['sec-fetch-site'] === 'same-origin';
    req.dung = { cors, fromOwnPage };
    next();
  }
}

@Catch()
class ErrorsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();
    httpLog.error(`${req?.method || '?'} ${req?.url || '?'} lỗi không bắt được`, errorMeta(error));
    if (!res.headersSent) respond(res, 500, { loi: 'Lỗi cầu nối' }, {});
  }
}

@Module({ controllers: [VideoController], providers: [{ provide: APP_FILTER, useClass: ErrorsFilter }] })
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
