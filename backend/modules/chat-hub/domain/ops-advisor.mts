import type { ChatHubConfig, Task } from "../types.mjs";
import { asError } from "../../../infrastructure/errors.js";
// Công ty tự chạy: chủ vắng mặt, vẫn có việc mới, có người nhận, có người duyệt.
// Bật bằng AUTO_OPERATIONS=1. Trần: AUTO_OPERATIONS_HOUR (giờ chạy) và AUTO_OPERATIONS_LIMIT (tổng lượt gọi AI).
// Chỉ tự duyệt việc rủi ro thấp; việc dính tiền/khách/hợp đồng/lương vẫn chờ chủ.
import { AI_STAFF } from "./ai-staff.mjs";
import { runMarketResearch } from "./market.mjs";
import { normalizeBusinessProfile, type BusinessProfile } from "./business-profile.mjs";

const OPS_DB = "revidapi-operations";
const RISKS = /tiền|chi phí|chi tiêu|thanh toán|chuyển khoản|lương|thưởng|phạt|hợp đồng|gửi khách|nhắn khách|gọi khách|giá bán|giảm giá|khuyến mãi|xoá|xóa|sa thải|tuyển|đặt hàng nhà cung cấp|mua /i;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

// Phòng nào xong việc thì nghỉ; chỉ Marketing và Bán hàng (tìm khách) được giao mục tiêu mới liên tục. Thiếu hồ sơ doanh nghiệp thì không sinh mục tiêu.
const goalsFor = (p: BusinessProfile | null) => p ? [
  ["ai-marketing", `Lên lịch nội dung Facebook/TikTok 7 ngày cho ${p.name} (${p.industry}): giá ghi rõ; dựa trên số bán 30 ngày và báo cáo thị trường mới nhất.`],
  ["ai-sales", "Lập danh sách khách tiềm năng từ báo cáo thị trường mới nhất (bình luận hỏi giá/địa chỉ/ship), soạn câu trả lời mẫu cho từng người. Người thật gửi sau khi chủ duyệt."],
  ["ai-marketing", "So giá và mẫu sản phẩm của cửa hàng với đối thủ trong tài liệu thư mục Thị trường; đề xuất 3 combo/mẫu mới kèm giá vốn và giá đề xuất."],
  ["ai-sales", "Rà khách cũ 60 ngày: ai lâu không mua, ai hay mua theo dịp; soạn kịch bản chăm sóc lại. Chỉ là bản nháp chờ chủ."],
] : [];

export class OpsAdvisor {
  readonly erp: import("./erp.mjs").Erp;
  readonly reportError: (channel: string, error: string) => void;
  startedAt: number;
  maxHours: number;
  maxAiCalls: number;
  goalRounds: Record<string, number>;
  stopped?: boolean;
  researching?: Promise<unknown> | null;

  readonly getConfig: () => ChatHubConfig;

  constructor({ erp, reportError, getConfig }: Pick<OpsAdvisor, "erp" | "reportError" | "getConfig">) {
    this.erp = erp;
    this.reportError = reportError;
    this.getConfig = getConfig;
    this.startedAt = Date.now();
    this.maxHours = Number(process.env.AUTO_OPERATIONS_HOUR) || 2;
    this.maxAiCalls = Number(process.env.AUTO_OPERATIONS_LIMIT) || 150;
    this.goalRounds = {};
  }

  async aiUsage() { return (await this.erp.readAll(OPS_DB, "tasks")).reduce((s, v) => s + (v.aiCallsUsed || 0), 0); }

  /** Một nhịp: hết hạn/hết trần thì dừng; duyệt việc an toàn; giao việc trôi nổi; thiếu việc thì giao mục tiêu mới cho AI Điều hành. */
  async tick() {
    const hoursRunning = (Date.now() - this.startedAt) / 3600e3, aiCalls = await this.aiUsage();
    if (hoursRunning > this.maxHours || aiCalls >= this.maxAiCalls) {
      if (!this.stopped) { this.stopped = true; this.reportError?.("auto-operations", `Dừng: chạy ${hoursRunning.toFixed(2)} giờ, ${aiCalls} lượt AI (trần ${this.maxHours} giờ / ${this.maxAiCalls} lượt)`); }
      return;
    }
    const profile = normalizeBusinessProfile(this.getConfig().businessProfile), GOALS = goalsFor(profile);
    // Báo cáo thị trường không bao giờ tự duyệt: chủ đọc rồi mới chia việc.
    if (!this.researching) {
      this.researching = runMarketResearch({ erp: this.erp, apiKey: this.getConfig().apiKey, profile, report: this.reportError, intervalMinutes: Number(process.env.MARKET_INTERVAL_MINUTES) || 60 })
        .catch((e) => this.reportError?.("thi-truong", e.message)).finally(() => { this.researching = null; });
    }
    const tasks = await this.erp.readAll(OPS_DB, "tasks"), updates: Task[] = [], timestamp = Date.now();
    const isAi = (id: string) => AI_STAFF.some((a) => a.id === id);
    for (const v of tasks) {
      if (v.status === "awaiting-approval" && isAi(v.assigneeId)) {
        // Xét tên việc, không xét bài báo cáo (báo cáo nào cũng nhắc tiền); việc đã sinh đơn đề nghị chi luôn chờ chủ.
        if (v.marketResearch || RISKS.test(v.name) || /đơn duyệt|Không làm được|chưa đạt/.test(v.description || "")) continue;
        updates.push({ ...v, status: "completed", completed: timestamp, description: `${v.description || ""}\n\n✓ Tự duyệt (rủi ro thấp) · ${new Date(timestamp).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` });
      } else if (v.status === "todo" && !v.assigneeId && !RISKS.test(v.name) && !/hết ngân sách/.test(v.description || "")) {
        updates.push({ ...v, assigneeId: "ai-operations", description: `${v.description || ""}\n(Tự giao cho AI Điều hành chia lại)` });
      }
    }
    for (const [assigneeId] of GOALS) {
      if (tasks.some((v) => v.assigneeId === assigneeId && (v.status === "todo" || v.status === "in-progress")) || updates.some((v) => v.assigneeId === assigneeId && v.status === "todo")) continue;
      const assigneeGoals = GOALS.filter((m) => m[0] === assigneeId), round = (this.goalRounds[assigneeId] = (this.goalRounds[assigneeId] || 0) + 1);
      const goal = assigneeGoals[(round - 1) % assigneeGoals.length][1], id = `tvh-${assigneeId}-${timestamp.toString(36)}`;
      updates.push({ id, projectId: "", name: goal.split(":")[0].slice(0, 80), description: goal + "\n(Mục tiêu tự sinh: marketing và tìm khách là ưu tiên)", assigneeId,
        deadline: day(timestamp + 864e5), priority: "high", status: "todo", createdAt: timestamp, aiBudget: 15 });
    }
    if (updates.length) await this.erp.writeMany(updates.map((v) => ({ db: OPS_DB, store: "tasks", id: v.id, v })), "auto-operations");
  }

  async run() {
    await this.tick();
    return setInterval(async () => { try { await this.tick(); } catch (caught) { const e = asError(caught); this.reportError?.("auto-operations", e.message); } }, 60e3);
  }
}
