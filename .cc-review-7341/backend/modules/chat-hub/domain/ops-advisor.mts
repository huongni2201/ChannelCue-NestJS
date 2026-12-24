import type { ChatHubConfig, Task } from "../types.mjs";
import path from "node:path";
import { asError } from "../../../infrastructure/errors.js";
// Công ty tự chạy: chủ vắng mặt, vẫn có việc mới, có người nhận, có người duyệt.
// Bật bằng TU_VAN_HANH=1. Trần: TU_VAN_HANH_GIO (giờ chạy) và TU_VAN_HANH_TRAN (tổng lượt gọi AI).
// Chỉ tự duyệt việc rủi ro thấp; việc dính tiền/khách/hợp đồng/lương vẫn chờ chủ.
import { AI_STAFF } from "./ai-staff.mjs";
import { seedDemoData } from "../../../demo/seed.mjs";
import { simulateSales } from "../../../demo/simulator.mjs";
import { DEMO_PROFILE } from "../../../demo/profile.mjs";
import { defaultDbFile } from "../../../infrastructure/db.js";
import { runMarketResearch } from "./market.mjs";
import { normalizeBusinessProfile, type BusinessProfile } from "./business-profile.mjs";

const HR_DB = "revidapi-nhansu", OPS_DB = "revidapi-vanhanh";
const RISKS = /tiền|chi phí|chi tiêu|thanh toán|chuyển khoản|lương|thưởng|phạt|hợp đồng|gửi khách|nhắn khách|gọi khách|giá bán|giảm giá|khuyến mãi|xoá|xóa|sa thải|tuyển|đặt hàng nhà cung cấp|mua /i;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

// Công ty mẫu: tiệm bánh nhỏ, 4 người thật + 6 AI (AI do ai-staff.mts tự thêm).
const SAMPLE_PEOPLE = [
  ["nv-chu", "NV01", "Trần Minh Châu", "Chủ tiệm", "Ban giám đốc"],
  ["nv-tho", "NV02", "Lê Thu Hà", "Thợ bánh chính", "Sản xuất"],
  ["nv-ban", "NV03", "Ngô Gia Bảo", "Bán hàng", "Bán hàng"],
  ["nv-giao", "NV04", "Đỗ Quang Huy", "Giao hàng", "Bán hàng"],
];
// Phòng nào xong việc thì nghỉ; chỉ Marketing và Bán hàng (tìm khách) được giao mục tiêu mới liên tục. Thiếu hồ sơ doanh nghiệp thì không sinh mục tiêu.
const goalsFor = (p: BusinessProfile | null) => p ? [
  ["ai-marketing", `Lên lịch nội dung Facebook/TikTok 7 ngày cho ${p.name} (${p.industry}): giá ghi rõ; dựa trên số bán 30 ngày và báo cáo thị trường mới nhất.`],
  ["ai-ban-hang", "Lập danh sách khách tiềm năng từ báo cáo thị trường mới nhất (bình luận hỏi giá/địa chỉ/ship), soạn câu trả lời mẫu cho từng người. Người thật gửi sau khi chủ duyệt."],
  ["ai-marketing", "So giá và mẫu sản phẩm của cửa hàng với đối thủ trong tài liệu thư mục Thị trường; đề xuất 3 combo/mẫu mới kèm giá vốn và giá đề xuất."],
  ["ai-ban-hang", "Rà khách cũ 60 ngày: ai lâu không mua, ai hay mua theo dịp; soạn kịch bản chăm sóc lại. Chỉ là bản nháp chờ chủ."],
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
  /** Chỉ chế độ demo (TU_VAN_HANH_DEMO=1, nên dùng DB riêng) mới được gieo và giả lập số liệu; chạy thật không đụng đơn/kho. */
  readonly demo: boolean;

  constructor({ erp, reportError, getConfig, demo }: Pick<OpsAdvisor, "erp" | "reportError" | "getConfig"> & { demo?: boolean }) {
    this.erp = erp;
    this.reportError = reportError;
    this.getConfig = getConfig;
    this.demo = demo ?? this.demoAllowed();
    this.startedAt = Date.now();
    this.maxHours = Number(process.env.TU_VAN_HANH_GIO) || 2;
    this.maxAiCalls = Number(process.env.TU_VAN_HANH_TRAN) || 150;
    this.goalRounds = {};
  }

  /** Cờ TU_VAN_HANH_DEMO=1 chỉ có hiệu lực khi file SQLite có "demo" trong tên (CHANNELCUE_DB=...demo.db): không bao giờ gieo dữ liệu giả vào DB chính. */
  private demoAllowed() {
    if (process.env.TU_VAN_HANH_DEMO !== "1") return false;
    if (/demo/i.test(path.basename(defaultDbFile()))) return true;
    this.reportError?.("tu-van-hanh", `Bỏ qua TU_VAN_HANH_DEMO: DB hiện tại (${path.basename(defaultDbFile())}) không phải DB demo. Đặt CHANNELCUE_DB tới file có chữ "demo" trong tên.`);
    return false;
  }

  /** Hồ sơ khai trong cấu hình; chế độ demo mới được dùng hồ sơ mẫu. */
  private profile() { return normalizeBusinessProfile(this.getConfig().businessProfile) ?? (this.demo ? DEMO_PROFILE : null); }

  async aiUsage() { return (await this.erp.readAll(OPS_DB, "congViec")).reduce((s, v) => s + (v.aiDung || 0), 0); }

  async init() {
    if (!this.demo) return;
    await seedDemoData(this.erp, this.reportError);
    if ((await this.erp.readAll(HR_DB, "nhanVien")).some((n) => n.id === "nv-chu")) return;
    await this.erp.writeMany(SAMPLE_PEOPLE.map(([id, ma, name, jobTitle, department]) => ({ db: HR_DB, kho: "nhanVien", id, v: {
      id, ma, ten: name, sdt: "", chucVu: jobTitle, phongBan: department, ngayVao: day(Date.now()), kieuLuong: "thang", luong: 0, phuCap: 0, baoHiem: 0, nghi: false, ghiChu: "Công ty mẫu tự chạy", tao: Date.now() } })), "tu-van-hanh");
    this.reportError?.("tu-van-hanh", "Đã dựng công ty mẫu: Tiệm bánh Mây");
  }

  /** Một nhịp: hết hạn/hết trần thì dừng; duyệt việc an toàn; giao việc trôi nổi; thiếu việc thì giao mục tiêu mới cho AI Điều hành. */
  async tick() {
    const hoursRunning = (Date.now() - this.startedAt) / 3600e3, aiCalls = await this.aiUsage();
    if (hoursRunning > this.maxHours || aiCalls >= this.maxAiCalls) {
      if (!this.stopped) { this.stopped = true; this.reportError?.("tu-van-hanh", `Dừng: chạy ${hoursRunning.toFixed(2)} giờ, ${aiCalls} lượt AI (trần ${this.maxHours} giờ / ${this.maxAiCalls} lượt)`); }
      return;
    }
    if (this.demo) await simulateSales(this.erp);
    const profile = this.profile(), GOALS = goalsFor(profile);
    // Báo cáo thị trường không bao giờ tự duyệt: chủ đọc rồi mới chia việc.
    if (!this.researching) {
      this.researching = runMarketResearch({ erp: this.erp, apiKey: this.getConfig().apiKey, profile, report: this.reportError, intervalMinutes: Number(process.env.THI_TRUONG_PHUT) || 60 })
        .catch((e) => this.reportError?.("thi-truong", e.message)).finally(() => { this.researching = null; });
    }
    const tasks = await this.erp.readAll(OPS_DB, "congViec"), updates: Task[] = [], timestamp = Date.now();
    const isAi = (id: string) => AI_STAFF.some((a) => a.id === id);
    for (const v of tasks) {
      if (v.tt === "cho-duyet" && isAi(v.nguoiId)) {
        // Xét tên việc, không xét bài báo cáo (báo cáo nào cũng nhắc tiền); việc đã sinh đơn đề nghị chi luôn chờ chủ.
        if (v.thiTruong || RISKS.test(v.ten) || /đơn duyệt|Không làm được|chưa đạt/.test(v.moTa || "")) continue;
        updates.push({ ...v, tt: "xong", xong: timestamp, moTa: `${v.moTa || ""}\n\n✓ Tự duyệt (rủi ro thấp) · ${new Date(timestamp).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` });
      } else if (v.tt === "can-lam" && !v.nguoiId && !RISKS.test(v.ten) && !/hết ngân sách/.test(v.moTa || "")) {
        updates.push({ ...v, nguoiId: "ai-dieu-hanh", moTa: `${v.moTa || ""}\n(Tự giao cho AI Điều hành chia lại)` });
      }
    }
    for (const [nguoiId] of GOALS) {
      if (tasks.some((v) => v.nguoiId === nguoiId && (v.tt === "can-lam" || v.tt === "dang-lam")) || updates.some((v) => v.nguoiId === nguoiId && v.tt === "can-lam")) continue;
      const assigneeGoals = GOALS.filter((m) => m[0] === nguoiId), round = (this.goalRounds[nguoiId] = (this.goalRounds[nguoiId] || 0) + 1);
      const goal = assigneeGoals[(round - 1) % assigneeGoals.length][1], id = `tvh-${nguoiId}-${timestamp.toString(36)}`;
      updates.push({ id, duAnId: "", ten: goal.split(":")[0].slice(0, 80), moTa: goal + "\n(Mục tiêu tự sinh: marketing và tìm khách là ưu tiên)", nguoiId,
        han: day(timestamp + 864e5), uuTien: "cao", tt: "can-lam", tao: timestamp, aiNganSach: 15 });
    }
    if (updates.length) await this.erp.writeMany(updates.map((v) => ({ db: OPS_DB, kho: "congViec", id: v.id, v })), "tu-van-hanh");
  }

  async run() {
    await this.init();
    await this.tick();
    return setInterval(async () => { try { await this.tick(); } catch (caught) { const e = asError(caught); this.reportError?.("tu-van-hanh", e.message); } }, 60e3);
  }
}
