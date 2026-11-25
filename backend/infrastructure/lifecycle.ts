import { Global, Injectable, Module } from '@nestjs/common';
import { createLogger, errorMeta } from './logger.js';

const log = createLogger('lifecycle');

/** Mỗi module nghiệp vụ có nền chạy riêng (kênh chat, timer, tiến trình render…) đăng ký start/stop ở đây. */
export interface ManagedModule {
  start(): Promise<void> | void;
  stop?(): Promise<void> | void;
}

/** critical: lõi của ứng dụng (Social) — start lỗi thì startAll ném lỗi để server dừng, và nó không hiện trong /api/health `apps`. */
type Entry = ManagedModule & { name: string; ok: boolean; critical: boolean; error?: string };

/**
 * Đầu mối khởi động/tắt chung. server.ts gọi startAll() sau khi mở cổng và stopAll() khi tắt;
 * module lỗi chỉ bị đánh dấu ok:false (hiện ở /api/health), không kéo sập cả ứng dụng.
 */
@Injectable()
export class AppLifecycle {
  private readonly entries = new Map<string, Entry>();

  register(name: string, mod: ManagedModule, options: { critical?: boolean } = {}) {
    this.entries.set(name, { name, ok: false, critical: !!options.critical, ...mod });
  }

  private async startOne(entry: Entry) {
    try {
      await entry.start();
      entry.ok = true;
      entry.error = undefined;
      log.info(`Module ${entry.name} sẵn sàng`);
    } catch (error) {
      entry.ok = false;
      entry.error = String((error as Error)?.message || error);
      log.error(`Module ${entry.name} khởi động lỗi`, errorMeta(error));
      if (entry.critical) throw error;
    }
  }

  /** Lõi chạy trước; các module còn lại khởi động song song, không chặn nhau. */
  async startAll() {
    const all = [...this.entries.values()];
    for (const entry of all.filter((e) => e.critical)) await this.startOne(entry);
    await Promise.all(all.filter((e) => !e.critical).map((e) => this.startOne(e)));
  }

  /** Module nghiệp vụ tắt trước, lõi tắt sau; một module lỗi không chặn các module còn lại. */
  async stopAll() {
    const all = [...this.entries.values()];
    for (const entry of [...all.filter((e) => !e.critical), ...all.filter((e) => e.critical)]) {
      try {
        await entry.stop?.();
      } catch (error) {
        log.error(`Module ${entry.name} tắt lỗi`, errorMeta(error));
      }
      entry.ok = false;
    }
  }

  isReady(name: string) {
    return this.entries.get(name)?.ok === true;
  }

  status() {
    return Object.fromEntries([...this.entries.values()].filter((e) => !e.critical).map((e) => [e.name, { ok: e.ok }]));
  }
}

@Global()
@Module({ providers: [AppLifecycle], exports: [AppLifecycle] })
export class InfrastructureModule {}
