import { type DynamicModule, Inject, Injectable, type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { AppLifecycle } from '../../infrastructure/lifecycle.js';
import { VideoCoreController } from './controllers/core.controller.mjs';
import { VideoAssetsController } from './controllers/assets.controller.mjs';
import { VideoScriptController } from './controllers/script.controller.mjs';
import { VideoStoryboardController } from './controllers/storyboard.controller.mjs';
import { VideoNotFoundController } from './controllers/not-found.controller.mjs';
import { VideoRequestsController } from './controllers/requests.controller.mjs';
import type { OrchestrationOptions } from './orchestration/contracts.mjs';
import { Orchestrator, setOrchestrator } from './orchestration/worker.mjs';
import { GatewayMiddleware } from './gateway.mjs';
import { state, stopRenders } from './service.mjs';
import { stopAllAiEdits } from './ai-edit.mjs';
import { stopVoiceWork } from './voices.mjs';
import { VideoVoicesController } from './controllers/voices.controller.mjs';
import { setWebChatBridge, type WebChatBridge } from './trend-research.mjs';

/** Cầu nối AI trình duyệt do AppModule cấp; Video Studio không tự import module AI của Social. */
const WEB_CHAT_BRIDGE = Symbol('WEB_CHAT_BRIDGE');
const ORCHESTRATION = Symbol('VIDEO_ORCHESTRATION');

@Injectable()
class VideoStudioRuntime {
  constructor(@Inject(WEB_CHAT_BRIDGE) bridge: WebChatBridge, @Inject(ORCHESTRATION) options: OrchestrationOptions | null, @Inject(AppLifecycle) lifecycle: AppLifecycle) {
    setWebChatBridge(bridge);
    const jobs = options && new Orchestrator(options);
    lifecycle.register('video-studio', {
      start: async () => { state.stopping = false; if (jobs) { await jobs.start(); setOrchestrator(jobs); } },
      // Tiến trình render đang chạy chết cùng ứng dụng, không mồ côi.
      stop: async () => {
        await Promise.all([stopRenders(), stopAllAiEdits(), stopVoiceWork()]);
        setOrchestrator(null);
        await jobs?.stop();
        setWebChatBridge(null);
      },
    });
  }
}

@Module({})
export class VideoStudioModule implements NestModule {
  static register(options: { webChat: WebChatBridge; orchestration?: OrchestrationOptions }): DynamicModule {
    return {
      module: VideoStudioModule,
      // VideoNotFoundController bắt mọi đường dẫn còn lại nên phải đứng cuối.
      controllers: [VideoCoreController, VideoAssetsController, VideoScriptController, VideoStoryboardController, VideoRequestsController, VideoVoicesController, VideoNotFoundController],
      providers: [{ provide: WEB_CHAT_BRIDGE, useValue: options.webChat }, { provide: ORCHESTRATION, useValue: options.orchestration ?? null }, VideoStudioRuntime],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(GatewayMiddleware).forRoutes({ path: 'video-studio/{*path}', method: RequestMethod.ALL });
  }
}
