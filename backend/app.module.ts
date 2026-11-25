import { Module } from '@nestjs/common';
import { InfrastructureModule } from './infrastructure/lifecycle.js';
import { ChatHubModule } from './modules/chat-hub/chat-hub.module.mjs';
import { VideoStudioModule } from './modules/video-studio/video-studio.module.mjs';
import { SocialModule } from './modules/social/social.module.js';
import { askWebChat, makeWebMedia, webChatStatus, webMediaStatus, webVideoStatus } from './modules/social/ai/webchat/run.js';

/**
 * Nối dependency giữa các module. Thứ tự import quan trọng: SocialModule giữ route bắt mọi đường dẫn còn lại
 * (API Social, dashboard SPA, 404) nên phải đứng cuối để không che route của Chat Hub và Video Studio.
 */
@Module({
  imports: [
    InfrastructureModule,
    ChatHubModule,
    VideoStudioModule.register({
      webChat: { ask: askWebChat, status: webChatStatus, makeMedia: makeWebMedia, mediaStatus: webMediaStatus, videoStatus: webVideoStatus },
    }),
    SocialModule,
  ],
})
export class AppModule {}
