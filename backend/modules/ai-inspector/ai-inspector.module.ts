import { Inject, Injectable, Module } from '@nestjs/common';
import { AppLifecycle } from '../../infrastructure/lifecycle.js';
import { startAiTrace, stopAiTrace } from '../../infrastructure/ai-trace/index.js';
import { AiInspectorController } from './ai-inspector.controller.js';
import { Phase3Controller } from './phase3.controller.js';

@Injectable()
class AiInspectorRuntime {
  constructor(@Inject(AppLifecycle) lifecycle: AppLifecycle) {
    // `critical` để chạy tuần tự TRƯỚC các module gọi AI và không xuất hiện trong /api/health `apps`.
    // start/stop không bao giờ ném lỗi nên không thể làm server dừng.
    lifecycle.register('ai-inspector', { start: startAiTrace, stop: stopAiTrace }, { critical: true });
  }
}

@Module({ controllers: [AiInspectorController, Phase3Controller], providers: [AiInspectorRuntime] })
export class AiInspectorModule {}
