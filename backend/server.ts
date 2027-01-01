import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { initializeStore, saveDbNow } from './infrastructure/store.js';
import { closeStore } from './infrastructure/state-store.js';
import { initDb, closeDb } from './infrastructure/db.js';
import { runMigrations } from './infrastructure/migrate.js';
import { cors, denyForwardedRequest } from './modules/social/app.js';
import { fieldMiddleware } from './infrastructure/field-request.js';
import { createLogger, errorMeta } from './infrastructure/logger.js';
import { PORT } from './infrastructure/runtime.js';
import { AppLifecycle } from './infrastructure/lifecycle.js';
import { AppModule } from './app.module.js';

const log = createLogger('server');

// App desktop giết tiến trình sau 15s: kết nối còn treo bị cắt sau CUT, module treo thì lưu rồi thoát sau LIMIT.
const CUT_CONNECTIONS_MS = 3000;
const CLOSE_LIMIT_MS = 12_000;

let app: NestExpressApplication | undefined;
let closing = false;

async function close(signal = 'shutdown') {
  if (closing) return;
  closing = true;
  log.info(`Đang tắt máy chủ (${signal})…`);
  setTimeout(() => {
    log.error('Tắt máy chủ quá hạn');
    void saveDbNow().finally(() => process.exit(1));
  }, CLOSE_LIMIT_MS).unref();
  try {
    if (app) {
      await app.get(AppLifecycle).stopAll();
      const server = app.getHttpServer();
      const cut = setTimeout(() => server.closeAllConnections(), CUT_CONNECTIONS_MS);
      await app.close();
      clearTimeout(cut);
    }
    await saveDbNow();
    await closeStore();
    await closeDb();
    log.info('Máy chủ đã tắt sạch');
    process.exit(0);
  } catch (err) {
    log.error('Lỗi khi tắt máy chủ', errorMeta(err));
    process.exit(1);
  }
}

// Sau lỗi không ai bắt, trạng thái có thể đã hỏng: lưu rồi thoát để app desktop / trình giám sát bật lại.
process.on('uncaughtException', (err) => {
  log.error('uncaughtException', errorMeta(err));
  if (closing) return;
  closing = true;
  setTimeout(() => process.exit(1), 5000);   // lưu bị treo thì vẫn thoát
  void saveDbNow().catch((e) => log.error('Không lưu được trước khi thoát', errorMeta(e))).finally(() => process.exit(1));
});
process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection', errorMeta(reason));
});

try {
  if (process.versions.node.split('.')[0] !== '26') throw new Error('ChannelCue yêu cầu Node.js 26.x');
  log.info('Khởi động ChannelCue…', { node: process.versions.node, pid: process.pid, port: PORT });
  await initDb();
  const applied = await runMigrations();
  if (applied.length) log.info(`Đã chạy ${applied.length} migration`, { applied });
  await initializeStore();
  app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), { bodyParser: false, logger: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (denyForwardedRequest(req, res)) return;
    cors(req, res);
    next();
  });
  app.use(fieldMiddleware);
  await app.listen(PORT, '127.0.0.1');
  log.info(`HTTP server sẵn sàng tại http://127.0.0.1:${PORT}`);
  process.once('SIGTERM', () => void close('SIGTERM'));
  process.once('SIGINT', () => void close('SIGINT'));
  process.on('message', message => { if (message === 'channelcue:shutdown') void close('desktop'); });
  // Social khởi động trước (lỗi thì dừng cả ứng dụng); Chat Hub và Video Studio lỗi chỉ hiện ở /api/health.
  await app.get(AppLifecycle).startAll();
} catch (err) {
  log.error('Khởi động thất bại', errorMeta(err));
  // App desktop đưa lý do này vào hộp thoại lỗi, kèm nút khôi phục.
  if (process.send) process.send({ startupError: err instanceof Error ? err.message : String(err) }, () => process.exit(1));
  else process.exit(1);
}
