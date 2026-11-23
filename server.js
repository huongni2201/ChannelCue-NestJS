import 'reflect-metadata';
import { All, Controller, Get, Header, Module, Query, Req, Res } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { initializeStore, flushDb } from './src/store.js';
import { closeStore, tailRuns } from './src/postgres.js';
import { boot, shutdown } from './src/boot.js';
import { handleRequest, cors, denyForwardedRequest, dashboardHealth, dashboardState } from './src/app.js';

// Use the raw request stream for media, signed webhooks and the embedded apps.
class DashboardController {
  dispatch(request, response) {
    return handleRequest(request, response);
  }
}
Controller()(DashboardController);
Req()(DashboardController.prototype, 'dispatch', 0);
Res()(DashboardController.prototype, 'dispatch', 1);
All('{*path}')(DashboardController.prototype, 'dispatch', Object.getOwnPropertyDescriptor(DashboardController.prototype, 'dispatch'));

class StatusController {
  health() { return dashboardHealth(); }
  state() { return dashboardState(); }
  runs(query) {
    const limit = Math.min(200, Number(query.limit) || 50);
    return tailRuns({ limit, accountId: query.accountId || undefined });
  }
}
Controller('api')(StatusController);
Query()(StatusController.prototype, 'runs', 0);
for (const method of ['health', 'state', 'runs']) {
  const descriptor = Object.getOwnPropertyDescriptor(StatusController.prototype, method);
  Get(method)(StatusController.prototype, method, descriptor);
  Header('Cache-Control', 'no-store')(StatusController.prototype, method, descriptor);
}

class AppModule {}
Module({ controllers: [StatusController, DashboardController] })(AppModule);

let app;
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  shutdown();
  try {
    if (app) await app.close();
    await flushDb();
    await closeStore();
    process.exit(0);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

try {
  if (process.versions.node.split('.')[0] !== '26') throw new Error('ChannelCue yêu cầu Node.js 26.x');
  await initializeStore();
  app = await NestFactory.create(AppModule, new ExpressAdapter(), { bodyParser: false });
  app.use((req, res, next) => {
    if (denyForwardedRequest(req, res)) return;
    cors(req, res);
    next();
  });
  await app.listen(Number(process.env.PORT || 8788), '127.0.0.1');
  boot();
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
} catch (err) {
  console.error('ChannelCue:', err.message);
  process.exit(1);
}
