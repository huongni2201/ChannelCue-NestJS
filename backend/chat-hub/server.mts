// ChannelCue · Kênh Chat — chatbot cho Zalo cá nhân, Zalo OA, Fanpage, Telegram.
// Chạy trong cùng tiến trình với ChannelCue (npm start); backend/src/embedded-apps.ts chuyển request /chat-hub/... vào đây.
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import { bootstrap } from "./bootstrap.mjs";
import { AppModule } from "./http/nest/app.module.mjs";

const svc = await bootstrap();

// Handlers read the raw request stream themselves (signed webhooks, size limits), so Nest's body parser stays off.
const app = await NestFactory.create<NestExpressApplication>(AppModule.register(svc), new ExpressAdapter(), { bodyParser: false, logger: false });
app.disable("x-powered-by");
await app.init();

// The embedding process forwards requests to this plain http.Server (see src/embedded-apps.ts).
export const server = app.getHttpServer();
