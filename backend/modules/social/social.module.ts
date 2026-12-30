import { All, Controller, Get, Header, Inject, Injectable, Module, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppLifecycle } from '../../infrastructure/lifecycle.js';
import { saveDbNow } from '../../infrastructure/store.js';
import { tailRuns } from '../../infrastructure/state-store.js';
import { boot, shutdown } from './queue/boot.js';
import { registerSocialPrompts } from './ai/prompt-owners.js';
import { handleRequest, dashboardHealth, dashboardPoll, dashboardState, appStatus } from './app.js';

@Controller('api')
class StatusController {
  constructor(@Inject(AppLifecycle) private readonly lifecycle: AppLifecycle) {}

  @Get('health')
  @Header('Cache-Control', 'no-store')
  async health(@Res({ passthrough: true }) response: Response) {
    const health = await dashboardHealth(this.lifecycle.status());
    if (!health.ok) response.status(503);
    return health;
  }

  @Get('alerts/status')
  @Header('Cache-Control', 'no-store')
  alertsStatus() { return { apps: appStatus(this.lifecycle.status()) }; }

  @Get('state')
  @Header('Cache-Control', 'no-store')
  state(@Query("compact") compact?: string, @Query("version") version?: string) {
    if (compact === "1" && typeof version === "string") return dashboardPoll(version);
    return dashboardState(compact === "1");
  }

  @Get('runs')
  @Header('Cache-Control', 'no-store')
  runs(@Query() query: { limit?: string; accountId?: string }) {
    const limit = Math.min(200, Number(query.limit) || 50);
    return tailRuns({ limit, accountId: query.accountId || undefined });
  }
}

/**
 * Router Social hiện tại (API, media, webhook ký, dashboard tĩnh) giữ nguyên, đọc thẳng request thô.
 * Đây là controller bắt mọi đường dẫn còn lại nên SocialModule phải được import SAU các module khác trong AppModule.
 */
@Controller()
class DashboardController {
  @All('{*path}')
  dispatch(@Req() request: Request, @Res() response: Response) {
    return handleRequest(request, response);
  }
}

/** Vòng lặp nền của Social (đăng bài, chiến dịch, hộp thư, agent, job): khởi động sau khi mở cổng, dừng đầu tiên khi tắt. */
@Injectable()
class SocialRuntime {
  constructor(@Inject(AppLifecycle) lifecycle: AppLifecycle) {
    let unbindPrompts = () => {};
    lifecycle.register('social', {
      start: async () => { await boot(); unbindPrompts = registerSocialPrompts(); },
      stop: async () => { unbindPrompts(); shutdown(); await saveDbNow(); },
    }, { critical: true });
  }
}

@Module({ controllers: [StatusController, DashboardController], providers: [SocialRuntime] })
export class SocialModule {}
