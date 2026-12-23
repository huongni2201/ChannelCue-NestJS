import { Module } from '@nestjs/common';
import { InfrastructureModule } from './infrastructure/lifecycle.js';
import { ChatHubModule } from './modules/chat-hub/chat-hub.module.mjs';
import { VideoStudioModule } from './modules/video-studio/video-studio.module.mjs';
import { SocialModule } from './modules/social/social.module.js';
import { askWebChat, makeWebMedia, webChatStatus, webMediaStatus, webVideoStatus } from './modules/social/ai/webchat/run.js';
import { makeVideoOnAccount, videoAccounts } from './modules/social/ai/webchat/video.js';
import type { VideoProvider } from './modules/video-studio/orchestration/contracts.mjs';

/** Muse chưa có biên bản thử thật (ca M1) nên luôn báo `unverified` và chỉ chạy khi bật cờ. */
const museVideo: VideoProvider = {
  id: 'muse',
  capabilities: () => videoAccounts('muse').map((a) => ({
    provider: 'muse', accountId: a.id, label: a.label, state: a.usable ? 'unverified' : 'logged_out', operations: ['generate'], maxFiles: 4,
  })),
  run: (turn, hooks) => makeVideoOnAccount(turn, hooks),
};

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
      orchestration: process.env.VIDEO_ORCHESTRATION === '1' ? { providers: [museVideo] } : undefined,
    }),
    SocialModule,
  ],
})
export class AppModule {}
