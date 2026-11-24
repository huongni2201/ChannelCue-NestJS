import { type DynamicModule, type MiddlewareConsumer, Module, type NestModule, RequestMethod } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import type { AppServices } from "../../bootstrap.mjs";
import { AccessGuard } from "./access.guard.mjs";
import { ErrorsFilter } from "./errors.filter.mjs";
import { GatewayMiddleware } from "./gateway.middleware.mjs";
import { SERVICES } from "./support.mjs";
import { WebhooksController } from "../controllers/webhooks.controller.mjs";
import { WebWidgetController } from "../controllers/web-widget.controller.mjs";
import { StaticController } from "../controllers/static.controller.mjs";
import { AuthController } from "../controllers/auth.controller.mjs";
import { StatusController } from "../controllers/status.controller.mjs";
import { ErpController } from "../controllers/erp.controller.mjs";
import { PostChannelsController } from "../controllers/post-channels.controller.mjs";
import { SettingsController } from "../controllers/settings.controller.mjs";
import { SheetSyncController } from "../controllers/sheet-sync.controller.mjs";
import { ChannelsController } from "../controllers/channels.controller.mjs";
import { DocumentsController } from "../controllers/documents.controller.mjs";
import { InboxController } from "../controllers/inbox.controller.mjs";
import { StaffController } from "../controllers/staff.controller.mjs";
import { FallbackController } from "../controllers/fallback.controller.mjs";

@Module({})
export class AppModule implements NestModule {
  static register(svc: AppServices): DynamicModule {
    return {
      module: AppModule,
      // The fallback controller must stay last: it answers whatever the others did not.
      controllers: [WebhooksController, WebWidgetController, StaticController, AuthController, StatusController, ErpController,
        PostChannelsController, SheetSyncController, SettingsController, ChannelsController, DocumentsController, InboxController,
        StaffController, FallbackController],
      providers: [
        { provide: SERVICES, useValue: svc },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorsFilter },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes({ path: "{*path}", method: RequestMethod.ALL });
  }
}
