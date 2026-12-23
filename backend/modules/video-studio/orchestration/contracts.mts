import type { VideoCapability, VideoOperation, VideoOutput, VideoProviderId } from '../../../../shared/video-jobs.js';

export interface VideoTurn {
  jobId: string;
  operation: VideoOperation;
  accountId: string;
  prompt: string;
  /** Đường dẫn tệp theo đúng thứ tự người dùng chọn; video nguồn (nếu sửa) đứng đầu. */
  files: string[];
  output: VideoOutput;
}

export interface VideoTurnHooks {
  /** Gọi NGAY TRƯỚC thao tác gửi không thu hồi được. Ném lỗi nếu việc đã bị huỷ → không được gửi. */
  onSend(): Promise<void>;
  onSent(): Promise<void>;
  signal: AbortSignal;
}

export interface VideoProvider {
  id: VideoProviderId;
  capabilities(): VideoCapability[];
  /** Một lượt trọn vẹn trên đúng tài khoản: tải tệp lên, gửi một lần, chờ và lấy tệp mới của lượt đó. */
  run(turn: VideoTurn, hooks: VideoTurnHooks): Promise<{ buf: Buffer; type: string }>;
}

export interface OrchestrationOptions {
  providers: VideoProvider[];
  /** Khoảng chờ giữa hai lần thử lại lỗi trước khi gửi (nhân theo số lần). */
  retryDelayMs?: number;
}

export const reject = (code: string, message: string, status = 400) => Object.assign(new Error(message), { code, status });
