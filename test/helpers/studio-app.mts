// Video Studio chạy trong tiến trình test (để test giả axios/AI bridge), gắn dưới /video-studio đúng như production
// nhưng không cần PostgreSQL: chỉ gồm InfrastructureModule + VideoStudioModule, không có Social và Chat Hub.
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { AppLifecycle, InfrastructureModule } from '../../dist/backend/infrastructure/lifecycle.js';
import { VideoStudioModule } from '../../dist/backend/modules/video-studio/video-studio.module.mjs';

const offStatus = () => ({ ready: false, provider: '', providerLabel: '', accountLabel: '', problem: 'test' });
export const offBridge = { ask: async () => { throw new Error('AI tắt'); }, status: offStatus };

export async function startStudioApp(webChat: any = offBridge, orchestration?: any) {
  class StudioTestApp {}
  Module({ imports: [InfrastructureModule, VideoStudioModule.register({ webChat, orchestration })] })(StudioTestApp);
  const app = await NestFactory.create<NestExpressApplication>(StudioTestApp, new ExpressAdapter(), { bodyParser: false, logger: false });
  await app.listen(0, '127.0.0.1');
  await app.get(AppLifecycle).startAll();
  const { port } = app.getHttpServer().address() as { port: number };
  return {
    base: `http://127.0.0.1:${port}/video-studio`,
    close: async () => { await app.get(AppLifecycle).stopAll(); await app.close(); },
  };
}
