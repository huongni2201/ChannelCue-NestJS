import { Module } from '@nestjs/common';
import { InfrastructureModule } from './infrastructure/lifecycle.js';
import { ChatHubModule } from './modules/chat-hub/chat-hub.module.mjs';
import { VideoStudioModule } from './modules/video-studio/video-studio.module.mjs';
import { SocialModule } from './modules/social/social.module.js';
import { AiInspectorModule } from './modules/ai-inspector/ai-inspector.module.js';
import { ContentReviewModule } from './modules/content-review/content-review.module.js';
import { askWebChat, canEditVideo, canWatchVideo, editWebVideo, watchWebVideo, makeWebMedia, webChatStatus, webMediaStatus, webVideoStatus } from './modules/social/ai/webchat/run.js';
import { makeVideoOnAccount, videoAccounts } from './modules/social/ai/webchat/video.js';
import type { VideoProvider } from './modules/video-studio/orchestration/contracts.mjs';
import { WEB_PROVIDERS } from '../shared/ai-video-provider.js';

// Chỉ công bố tài khoản của lựa chọn hiện tại. Giữ mọi driver để hoàn tất các việc đã nhận.
const videoProviders = WEB_PROVIDERS.map((id): VideoProvider => ({
  id,
  capabilities: () => videoAccounts(id).map((a) => ({
    provider: id, accountId: a.id, label: a.label, state: a.usable ? 'unverified' : 'logged_out', operations: ['generate'], maxFiles: 4,
  })),
  run: (turn, hooks) => makeVideoOnAccount(turn, hooks, id),
}));

/**
 * Nối dependency giữa các module. Thứ tự import quan trọng: SocialModule giữ route bắt mọi đường dẫn còn lại
 * (API Social, dashboard SPA, 404) nên phải đứng cuối để không che route của Chat Hub và Video Studio.
 */
@Module({
  imports: [
    InfrastructureModule,
    // Đứng trước để nạp cài đặt thu thập trước khi các module gọi AI khởi động.
    AiInspectorModule,
    ChatHubModule,
    ContentReviewModule,
    VideoStudioModule.register({
      webChat: { ask: askWebChat, status: webChatStatus, makeMedia: makeWebMedia, mediaStatus: webMediaStatus, videoStatus: webVideoStatus, canEditVideo, editVideo: editWebVideo, canWatchVideo, watchVideo: watchWebVideo },
      orchestration: process.env.VIDEO_ORCHESTRATION === '1' ? { providers: videoProviders } : undefined,
    }),
    SocialModule,
  ],
})
export class AppModule {}
