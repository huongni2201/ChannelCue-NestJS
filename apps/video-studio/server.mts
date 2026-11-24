// Cầu nối chạy trên máy khách: trang Nghiên cứu (revidapi.com hoặc local) gọi vào đây để dựng video bằng bộ dựng trên máy.
// Chạy: npm start  → http://127.0.0.1:8791 . Chỉ nghe 127.0.0.1, khoá API đi theo từng yêu cầu, không ghi ra đĩa.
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
if (!process.env.REVID_GOP) server.listen(PORT, '127.0.0.1', () => console.log(`ChannelCue · Dựng video: http://127.0.0.1:${PORT}`));
