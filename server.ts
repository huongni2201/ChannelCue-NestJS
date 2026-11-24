import 'reflect-metadata';
import { All, Controller, Get, Header, Module, Query, Req, Res } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { initializeStore, saveDbNow } from './src/core/store.js';
import { closeStore, tailRuns } from './src/core/postgres.js';
import { initDb, closeDb } from './src/core/db.js';
import { runMigrations } from './src/core/migrate.js';
import { boot, shutdown } from './src/queue/boot.js';
import { loadAll } from './src/embedded-apps.js';
import { handleRequest, cors, denyForwardedRequest, dashboardHealth, dashboardState } from './src/app.js';

// Use the raw request stream for media, signed webhooks and the embedded apps.
@Controller()
class DashboardController {
  @All('{*path}')
  dispatch(@Req() request: Request, @Res() response: Response) {
    return handleRequest(request, response);
  }
}

@Controller('api')
class StatusController {
  @Get('health')
  @Header('Cache-Control', 'no-store')
  async health(@Res({ passthrough: true }) response: Response) {
    const health = await dashboardHealth();
    if (!health.ok) response.status(503);
    return health;
  }

  @Get('state')
  @Header('Cache-Control', 'no-store')
  state() {
    return dashboardState();
  }

  @Get('runs')
  @Header('Cache-Control', 'no-store')
  runs(@Query() query: { limit?: string; accountId?: string }) {
    const limit = Math.min(200, Number(query.limit) || 50);
    return tailRuns({ limit, accountId: query.accountId || undefined });
  }
}

@Module({ controllers: [StatusController, DashboardController] })
class AppModule {}

let app: NestExpressApplication | undefined;
let closing = false;

async function close() {
  if (closing) return;
  closing = true;
  shutdown();
  try {
    if (app) await app.close();
    await saveDbNow();
    await closeStore();
    await closeDb();
    process.exit(0);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

try {
  if (process.versions.node.split('.')[0] !== '26') throw new Error('ChannelCue yêu cầu Node.js 26.x');
  await initDb();
  await runMigrations();
  await initializeStore();
  app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), { bodyParser: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (denyForwardedRequest(req, res)) return;
    cors(req, res);
    next();
  });
  await app.listen(Number(process.env.PORT || 8788), '127.0.0.1');
  await boot();
  void loadAll();
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
} catch (err) {
  console.error('ChannelCue:', err instanceof Error ? err.message : err);
  process.exit(1);
}
