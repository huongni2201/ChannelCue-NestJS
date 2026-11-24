// ChannelCue · Kênh Chat — chatbot cho Zalo cá nhân, Zalo OA, Fanpage, Telegram.
// Chạy cùng ChannelCue bằng npm start, hoặc riêng: npm start trong thư mục này. Trang quản trị ở cổng CONG (mặc định 8790).
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import { bootstrap } from "./bootstrap.mjs";
import { AppModule } from "./http/nest/app.module.mjs";

const svc = await bootstrap();
const { PORT, HOST, CONFIG_FILE } = svc;

// Handlers read the raw request stream themselves (signed webhooks, size limits), so Nest's body parser stays off.
const app = await NestFactory.create<NestExpressApplication>(AppModule.register(svc), new ExpressAdapter(), { bodyParser: false, logger: false });
app.disable("x-powered-by");
await app.init();

// The embedding process forwards requests to this plain http.Server (see src/embedded-apps.ts).
const server = app.getHttpServer();
export { server };
if (!process.env.REVID_GOP) server.listen(PORT, HOST, () => {
  console.log(`ChannelCue · Kênh Chat chạy ở cổng ${PORT}`);
  if (!process.env.MAT_KHAU) console.log(`Mật khẩu trang quản trị nằm trong ${CONFIG_FILE} (trường password).`);
});
