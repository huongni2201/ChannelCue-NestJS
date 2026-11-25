// Cầu nối Video Studio chạy cục bộ trên máy (http://127.0.0.1:8791).
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.mjs';
import { PORT } from './service.mjs';

// Handlers read the raw request stream themselves (uploads, size limits), so Nest's body parser stays off.
const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), { bodyParser: false, logger: false });
app.disable('x-powered-by');
await app.init();

// The embedding process forwards requests to this plain http.Server (see src/embedded-apps.ts).
export const server = app.getHttpServer();
export { setWebChatBridge } from './trend-research.mjs';
if (!process.env.REVID_GOP) server.listen(PORT, '127.0.0.1', () => console.log(`ChannelCue · Dựng video: http://127.0.0.1:${PORT}`));
