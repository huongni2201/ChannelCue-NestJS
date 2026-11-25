// Dựng video chạy trong cùng tiến trình với ChannelCue (npm start); backend/src/embedded-apps.ts chuyển request /video-studio/... vào đây.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.mjs';

// Handlers read the raw request stream themselves (uploads, size limits), so Nest's body parser stays off.
const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), { bodyParser: false, logger: false });
app.disable('x-powered-by');
await app.init();

// The embedding process forwards requests to this plain http.Server (see src/embedded-apps.ts).
export const server = app.getHttpServer();
export { setWebChatBridge } from './trend-research.mjs';
