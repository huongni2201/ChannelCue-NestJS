import { Inject, Injectable, type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { AppLifecycle } from "../../infrastructure/lifecycle.js";
import { bootstrap, type AppServices } from "./bootstrap.mjs";
import { GatewayMiddleware } from "./http/nest/gateway.middleware.mjs";
import { SERVICES } from "./http/nest/support.mjs";
import { WebhooksController } from "./http/controllers/webhooks.controller.mjs";
import { WebWidgetController } from "./http/controllers/web-widget.controller.mjs";
import { StaticController } from "./http/controllers/static.controller.mjs";
import { BoardController } from "./http/controllers/board.controller.mjs";
import { StatusController } from "./http/controllers/status.controller.mjs";
import { ErpController } from "./http/controllers/erp.controller.mjs";
import { PostChannelsController } from "./http/controllers/post-channels.controller.mjs";
import { SettingsController } from "./http/controllers/settings.controller.mjs";
import { SheetSyncController } from "./http/controllers/sheet-sync.controller.mjs";
import { ChannelsController } from "./http/controllers/channels.controller.mjs";
import { DocumentsController } from "./http/controllers/documents.controller.mjs";
import { InboxController } from "./http/controllers/inbox.controller.mjs";
import { StaffController } from "./http/controllers/staff.controller.mjs";
import { ReportsController } from "./http/controllers/reports.controller.mjs";
import { FallbackController, PublicFallbackController } from "./http/controllers/fallback.controller.mjs";

// Fallback phải đứng cuối: nó trả lời mọi thứ các controller trên không nhận.
const CONTROLLERS = [WebhooksController, WebWidgetController, StaticController, BoardController, StatusController, ErpController,
  PostChannelsController, SheetSyncController, SettingsController, ChannelsController, DocumentsController, InboxController,
  StaffController, ReportsController, FallbackController, PublicFallbackController];

/**
 * Dịch vụ của Kênh Chat (kết nối DB, kênh chat, scheduler, tunnel) dựng khi AppLifecycle.startAll() chạy, sau khi cổng đã mở.
 * Controller chỉ đọc đối tượng này trong handler nên nhận được dịch vụ ngay khi chúng có.
 */
@Injectable()
class ChatHubRuntime {
  constructor(@Inject(SERVICES) services: AppServices, @Inject(AppLifecycle) lifecycle: AppLifecycle) {
    let stop: (() => Promise<void>) | undefined;
    lifecycle.register("chat-hub", {
      start: async () => {
        const started = await bootstrap();
        stop = started.stop;
        Object.assign(services, started);
      },
      stop: () => stop?.(),
    });
  }
}

@Module({
  controllers: CONTROLLERS,
  providers: [{ provide: SERVICES, useValue: {} }, ChatHubRuntime],
})
export class ChatHubModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes(...CONTROLLERS);
  }
}
