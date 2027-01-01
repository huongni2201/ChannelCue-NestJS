// Kiểu dữ liệu và luật thuần của hội đồng AI, dùng chung máy chủ và giao diện.

import { AGY_MODELS } from "./ai-video-provider.js";
import type { PostContent } from "./post-content.js";

/** Những điều chủ kênh tự xác nhận vì app không đọc được từ tài khoản. */
export interface Confirmations { codexNoCredit: boolean; claudeNoUsageCredits: boolean; agyNoCredits: boolean }

export const REVIEW_AIS = ["chatgpt", "agy", "claude"] as const;
export type ReviewAI = (typeof REVIEW_AIS)[number];
export const AI_LABELS: Record<ReviewAI, string> = { chatgpt: "ChatGPT", agy: "Gemini", claude: "Claude" };

export const ROLES = ["maker", "audience", "critic"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = { maker: "Chuyên viên nội dung", audience: "Chăm sóc khách hàng", critic: "Kiểm duyệt nội dung" };
/** Chủ kênh trong nhóm chat. */
export const OWNER_LABEL = "Giám đốc";
export type Seats = Record<Role, ReviewAI>;
export interface Seat { role: Role; ai: ReviewAI }
export const DEFAULT_SEATS: Seats = { maker: "chatgpt", audience: "agy", critic: "claude" };

export type Step = "plan" | "content";
export const STEP_LABELS: Record<Step, string> = { plan: "Kế hoạch", content: "Nội dung" };
export const DEFAULT_LIMIT = 12;
export const MAX_LIMIT = 60;
/** Số lần Chuyên viên nội dung tự sửa trong một lần chạy; hết mà còn ý chặn thì chủ kênh phân xử. */
export const MAX_FIXES = 2;

export interface PlanFields {
  title: string; angle: string; audience: string; goal: string;
  measure: string; message: string; materials: string; keep: string;
}
export const PLAN_LABELS: Record<keyof PlanFields, string> = {
  title: "Tiêu đề", angle: "Góc viết", audience: "Người xem", goal: "Mục tiêu (một)",
  measure: "Cách đo", message: "Thông điệp", materials: "Tư liệu có sẵn", keep: "Điều phải giữ",
};
export const PLAN_KEYS = Object.keys(PLAN_LABELS) as (keyof PlanFields)[];
const REQUIRED: (keyof PlanFields)[] = ["title", "audience", "goal", "measure", "message", "materials"];

export const missingPlanFields = (plan: PlanFields): string[] => REQUIRED.filter((key) => !String(plan[key] ?? "").trim());

export const planText = (plan: PlanFields): string =>
  PLAN_KEYS.filter((key) => plan[key]?.trim()).map((key) => `${PLAN_LABELS[key]}: ${plan[key].trim()}`).join("\n");

export type Level = "block" | "fix" | "note";
export const LEVEL_LABELS: Record<Level, string> = { block: "Chặn", fix: "Nên sửa", note: "Ghi chú" };
export interface Finding {
  id: string; level: Level; quote: string; reason: string; suggestion: string;
  /** Câu trích có thật trong bản đang xét. Không khớp thì không được dùng để tự sửa. */
  quoteOk: boolean;
}
export type Verdict = "accept" | "reject";
export interface Directive { id: string; text: string; at: string }
/** Chuyên viên nội dung nhận hay bác từng ý, kèm lý do. */
export interface Response { id: string; decision: "accept" | "reject"; reason: string }

/** `upgrade` và `compare`: viết bản hay hơn rồi chấm mù; dùng model của `revise` và `check`. */
export type TurnKind = "write" | "review" | "revise" | "check" | "upgrade" | "compare" | "ask" | "say";
/** Việc hội đồng gọi AI, chọn model riêng được. */
export const AI_TASKS = ["write", "review", "revise", "check", "ask"] as const satisfies TurnKind[];
export type AiTask = (typeof AI_TASKS)[number];
export const AI_TASK_LABELS: Record<AiTask, string> = {
  write: "Viết bài", review: "Góp ý", revise: "Sửa theo góp ý", check: "Kiểm lại bản sửa", ask: "Trả lời chủ kênh",
};
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** Codex và Claude CLI nhận mức suy nghĩ riêng: ghép vào id dạng `model:mức` để chọn một ô như Gemini. */
const withEfforts = (models: [id: string, label: string][]) =>
  models.flatMap(([id, label]) => EFFORTS.map((effort) => [`${id}:${effort}`, `${label} (${effort})`] as const));
/** Model chọn được cho từng AI. CLI đổi danh sách thì sửa ở đây. Ghế Gemini chỉ nhận model Gemini dù agy có cả Claude. */
export const REVIEW_MODELS: Record<ReviewAI, readonly (readonly [id: string, label: string])[]> = {
  chatgpt: withEfforts([
    ["gpt-6.3-astra", "GPT-6.3 Astra"], ["gpt-6.2-astra", "GPT-6.2 Astra"], ["gpt-6.2-sol", "GPT-6.2 Sol"],
    ["gpt-6.1-terra", "GPT-6.1 Terra"], ["gpt-6.1-sol", "GPT-6.1 Sol"], ["gpt-6-astra", "GPT-6 Astra"],
    ["gpt-6-sol", "GPT-6 Sol"], ["gpt-6-luna", "GPT-6 Luna"], ["gpt-5.6-luna", "GPT-5.6 Luna"],
  ]),
  agy: AGY_MODELS.filter(([id]) => id.startsWith("gemini-")),
  claude: withEfforts([["fable", "Claude Fable"], ["opus", "Claude Opus"], ["sonnet", "Claude Sonnet"], ["haiku", "Claude Haiku"]]),
};
export type ReviewModels = Partial<Record<AiTask, Partial<Record<ReviewAI, string>>>>;

/** Model chủ kênh chọn cho một việc của một AI; "" là dùng mặc định. */
export function reviewModel(models: unknown, task: AiTask, ai: ReviewAI): string {
  const saved = (models as ReviewModels | null | undefined)?.[task]?.[ai];
  return REVIEW_MODELS[ai].find(([id]) => id === saved)?.[0] ?? "";
}

export type TurnStatus = "running" | "done" | "error" | "interrupted" | "stale";

export interface ReviewTurn {
  id: string; step: Step; round: number; kind: TurnKind;
  author: "owner" | ReviewAI; role: Role | null;
  versionId: string | null; revision: number;
  status: TurnStatus; counted: boolean;
  prompt: string; reply: string; findings: Finding[]; responses: Response[];
  error: string; tokens: number; createdAt: string;
}

export interface ReviewVersion { id: string; step: Step; n: number; author: "owner" | ReviewAI; content: string; createdAt: string }

export interface StepState {
  /** `stale`: bước trước đã mở lại, cần chốt lại. */
  status: "open" | "locked" | "stale";
  versionId: string | null;
  seats: Seats;
  round: number;
  /** Đoạn Chuyên viên nội dung không được đổi. */
  protected: string[];
}

export interface ReviewSession {
  id: string;
  source: { kind: "idea"; ref: string };
  /** Ý tưởng lúc mở phiên, để báo khi bản gốc đã đổi; `sources` là nguồn dữ kiện của ý. */
  /** `fieldId`: lĩnh vực của ý; phiên của lĩnh vực mặc định không ghi. */
  snapshot: { title: string; angle: string; sources?: string[]; target?: string; fieldId?: string } & Partial<PostContent>;
  status: "open" | "done" | "cancelled";
  mode: "ask" | "auto";
  limit: number;
  step: Step;
  steps: Record<Step, StepState>;
  directives: Directive[];
  rulings: Record<string, Verdict>;
  /** AI đã báo hết hạn mức: không nhận lượt mới cho đến khi chủ kênh tự chạy lại. */
  exhausted: ReviewAI[];
  notice: string;
  postId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

/** Chữ của một phiên bản đúng như AI và chủ kênh đang đọc. */
export const versionText = (step: Step, content: string): string => step === "plan" ? planText(JSON.parse(content) as PlanFields) : content;

export type ReviewAction =
  | { type: "run" } | { type: "revise" }
  | { type: "say"; text: string }
  | { type: "ask"; ai: ReviewAI; also?: ReviewAI[]; text: string }
  | { type: "direct"; text?: string; withdraw?: string }
  | { type: "rule"; findingId: string; verdict: Verdict | null }
  | { type: "protect"; text: string }
  | { type: "edit"; content?: string; plan?: PlanFields }
  | { type: "paste"; turnId: string; text: string }
  | { type: "choose"; versionId: string }
  | { type: "lock"; step?: Step } | { type: "reopen"; step: Step }
  | { type: "mode"; mode: "ask" | "auto" }
  | { type: "seats"; role: Role; ai: ReviewAI }
  | { type: "limit"; limit: number }
  | { type: "stop" } | { type: "cancel" };

export interface ReviewView {
  session: ReviewSession;
  versions: ReviewVersion[];
  turns: ReviewTurn[];
  used: number;
  running: boolean;
  /** Ý tưởng gốc đã bị sửa sau khi mở phiên. */
  ideaChanged: boolean;
}
