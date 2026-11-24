import { type ArgumentsHost, Catch, type ExceptionFilter, Injectable, type MiddlewareConsumer, Module, type NestMiddleware, type NestModule, Req, RequestMethod, Res } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ALLOWED_ORIGINS, PORT, machineKey, respond } from './service.mjs';
import { VideoController } from './controller.mjs';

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

/** Host check (DNS rebinding), CORS, and the machine key for pages served by this bridge itself. */
@Injectable()
class GatewayMiddleware implements NestMiddleware {
  use(req, res, next) {
    // Chống DNS rebinding: tên miền lạ trỏ về 127.0.0.1 vẫn mang Host lạ.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return respond(res, 403, { loi: 'Host không được phép' }, {});
    const origin = req.headers.origin || '';
    const cors = ALLOWED_ORIGINS.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type,x-api-key', 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (origin && !cors['Access-Control-Allow-Origin']) return respond(res, 403, { loi: 'Nguồn không được phép' }, {});
    // Trang local do chính cầu nối phục vụ thì dùng khoá đã lưu trên máy; trang khác (kể cả revidapi.com) phải tự gửi khoá.
    const fromOwnPage = origin ? origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}` : req.headers['sec-fetch-site'] === 'same-origin';
    if (!req.headers['x-api-key'] && fromOwnPage) { const k = machineKey(); if (k) req.headers['x-api-key'] = k; }
    req.dung = { cors, fromOwnPage };
    next();
  }
}

@Catch()
class ErrorsFilter implements ExceptionFilter {
  catch(_error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (!res.headersSent) respond(res, 500, { loi: 'Lỗi cầu nối' }, {});
  }
}

@Module({ controllers: [VideoController], providers: [{ provide: APP_FILTER, useClass: ErrorsFilter }] })
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
