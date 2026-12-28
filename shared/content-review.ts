// Kiểu dữ liệu và luật thuần của hội đồng AI, dùng chung máy chủ và giao diện.

/** Những điều chủ kênh tự xác nhận vì app không đọc được từ tài khoản. */
export interface Confirmations { codexNoCredit: boolean; claudeNoUsageCredits: boolean; agyNoCredits: boolean }

export const REVIEW_AIS = ["chatgpt", "agy", "claude"] as const;
export type ReviewAI = (typeof REVIEW_AIS)[number];
export const AI_LABELS: Record<ReviewAI, string> = { chatgpt: "ChatGPT", agy: "Gemini", claude: "Claude" };

export const ROLES = ["maker", "audience", "critic"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = { maker: "Người làm", audience: "Khán giả", critic: "Phản biện" };
export type Seats = Record<Role, ReviewAI>;
export interface Seat { role: Role; ai: ReviewAI }
export const DEFAULT_SEATS: Seats = { maker: "chatgpt", audience: "agy", critic: "claude" };

export type Step = "plan" | "content";
export const STEP_LABELS: Record<Step, string> = { plan: "Kế hoạch", content: "Nội dung" };
export const DEFAULT_LIMIT = 12;
export const MAX_LIMIT = 60;
/** Số lần Người làm tự sửa trong một lần chạy; hết mà còn ý chặn thì chủ kênh phân xử. */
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
/** Người làm nhận hay bác từng ý, kèm lý do. */
export interface Response { id: string; decision: "accept" | "reject"; reason: string }

export type TurnKind = "write" | "review" | "revise" | "check" | "ask" | "say";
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
  /** Đoạn Người làm không được đổi. */
  protected: string[];
}

export interface ReviewSession {
  id: string;
  source: { kind: "idea"; ref: string };
  /** Ý tưởng lúc mở phiên, để báo khi bản gốc đã đổi; `sources` là nguồn dữ kiện của ý. */
  snapshot: { title: string; angle: string; sources?: string[]; target?: string };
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
  | { type: "ask"; ai: ReviewAI; text: string }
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
