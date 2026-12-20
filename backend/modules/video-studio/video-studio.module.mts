import { type DynamicModule, Inject, Injectable, type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { AppLifecycle } from '../../infrastructure/lifecycle.js';
import { VideoCoreController } from './controllers/core.controller.mjs';
import { VideoAssetsController } from './controllers/assets.controller.mjs';
import { VideoScriptController } from './controllers/script.controller.mjs';
import { VideoStoryboardController } from './controllers/storyboard.controller.mjs';
import { VideoRenderController } from './controllers/render.controller.mjs';
import { VideoNotFoundController } from './controllers/not-found.controller.mjs';
import { GatewayMiddleware } from './gateway.mjs';
import { processes } from './service.mjs';
import { setWebChatBridge, type WebChatBridge } from './trend-research.mjs';

/** Cầu nối AI trình duyệt do AppModule cấp; Video Studio không tự import module AI của Social. */
export const WEB_CHAT_BRIDGE = Symbol('WEB_CHAT_BRIDGE');

@Injectable()
class VideoStudioRuntime {
  constructor(@Inject(WEB_CHAT_BRIDGE) bridge: WebChatBridge, @Inject(AppLifecycle) lifecycle: AppLifecycle) {
    setWebChatBridge(bridge);
    lifecycle.register('video-studio', {
      start: () => {},
      // Tiến trình render đang chạy chết cùng ứng dụng, không mồ côi.
      stop: () => { for (const child of processes.values()) child.kill('SIGTERM'); setWebChatBridge(null); },
    });
  }
}

@Module({})
export class VideoStudioModule implements NestModule {
  static register(options: { webChat: WebChatBridge }): DynamicModule {
    return {
      module: VideoStudioModule,
      // VideoNotFoundController bắt mọi đường dẫn còn lại nên phải đứng cuối.
      controllers: [VideoCoreController, VideoAssetsController, VideoScriptController, VideoStoryboardController, VideoRenderController, VideoNotFoundController],
      providers: [{ provide: WEB_CHAT_BRIDGE, useValue: options.webChat }, VideoStudioRuntime],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes({ path: 'video-studio/{*path}', method: RequestMethod.ALL });
  }
}
