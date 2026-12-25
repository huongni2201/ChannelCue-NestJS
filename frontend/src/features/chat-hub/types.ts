// Shapes of the JSON the Kênh Chat server sends and receives.
// Type names are English; FIELD NAMES still mirror the backend JSON (Vietnamese) — see backend/modules/chat-hub/GLOSSARY.md.

export interface CustomerTag { id: string; name: string; color: string; keywords?: string /* auto-tag keywords */ }
export interface CannedReply { shortcut: string; text: string }
export interface DripRule { id: string; tagId: string; afterMinutes: number; text: string; active: boolean }
export interface BusinessProfile { name: string; industry: string; searchKeywords: string[]; competitors: string[]; products?: string; audience?: string; usp?: string; tone?: string; avoid?: string }
export interface Staff { id: string; name: string }
export interface AiStaffSetting { id: string; name: string; task: string; model: string }
export interface PostSchedule { enabled: boolean; autoApprove: boolean; days: number; perDay: number; hours: string; topic: string; model: string; channel: string[] }
export interface PostChannel { code: string; name: string; kind: string; prompt?: string }
export interface FacebookPage { id: string; name: string; token: string }

export interface BotConfig {
  enabled: boolean; apiKey: string; model: string; persona: string; maxOutputTokens: number;
  fallbackModel?: string; timeoutSeconds?: number; activeHours: string; afterHoursReply: string; onErrorReply: string;
  askOwnerWhenUnsure?: boolean; waitingReply?: string; ownerCode: string /* owner pairing code */;
  ownerChannel?: { channel?: string; name?: string };
  quickReplies?: { when: string; reply: string }[]; ignoreList?: unknown[];
  autoAssign?: boolean; botSilentWhenAssigned?: boolean;
  zalo: { replyInGroups: boolean; mentionName: string };
  zaloOA: { appId?: string; secretKey?: string; oaSecretKey?: string; refreshToken?: string; verifyContent?: string; verifyFileName?: string };
  facebook: { appSecret?: string; verifyToken: string; pages?: FacebookPage[] };
  telegram: { token: string; replyInGroups: boolean; mentionName: string };
  web?: { name?: string; color?: string; greeting?: string };
  woocommerce?: { secret?: string; url?: string; consumerKey?: string; consumerSecret?: string };
  drip?: DripRule[];
  autoSchedule?: PostSchedule;
  businessProfile?: BusinessProfile | null;
  businessProfileDraft?: Partial<BusinessProfile> | null;
}

export interface AppStatus {
  staff?: Staff[]; tags?: CustomerTag[]; templates?: CannedReply[]; unreadTotal: number;
  config: BotConfig & { staff?: Staff[]; tags?: CustomerTag[]; templates?: CannedReply[] };
  webhook: { origin?: string; error?: string; zaloOA: string; facebook: string; woocommerce: string };
  publishingChannels?: PostChannel[];
  oaError?: string; apiError?: string; failedMessages?: { count: number; error: string };
  woo?: { on: boolean; syncedAt: number; error: string; receivedAt: number; rejectedAt: number };
  webReceivedAt?: number;
  channels: Record<string, string> /* channel key -> status text */;
  qr?: string; qrByAccount?: Record<string, string>;
  documents: { name: string; chunks: number; chars: number }[];
}

export interface Conversation {
  key: string /* "channel:id" */; channel: string; contact_id: string; name?: string; kind?: string | null; unread_count: number; last_message: string; updated_at: number;
  human_takeover_until: number /* bot silent until (ms) */; assignee?: string | null /* staff id */; tags: string[] | string /* tag ids; JSON string when read raw from the DB */;
  resolved?: number | boolean; last_role?: string /* role of the last message */; humanActive?: boolean /* a person took over */;
}
export interface Message { id?: number; role: "customer" | "bot" | "staff" | "error" | "note"; text: string; sent_at: number; tokens?: number | null; source?: string | null }
export interface ConversationDetail { conversation?: Conversation; messages: Message[]; memory?: Record<string, string> }
export interface LearnedEntry { id: string; question: string; answer: string }
export interface LearningQueues { pending: LearnedEntry[]; missing: LearnedEntry[]; approved: LearnedEntry[] }
export type CrmStage = "new" | "qualified" | "proposal" | "won" | "lost";
export interface CustomerRow { stage?: CrmStage; crmNote?: string; key: string; channel: string; name?: string; memory: Record<string, string>; tags: string[]; updatedAt: number; hasConversation: boolean }
export interface CustomerList { total: number; customers: CustomerRow[]; counts?: Record<CrmStage, number> }
export interface StaffStats {
  people: { name: string; messages: number; conversations: number; avgReplySeconds: number | null }[];
  byStaff: Record<string, { conversations: number; resolved: number }>;
  tagCounts: Record<string, number>; unanswered: number;
}
export interface BotReport {
  conversations: number;
  botOnly: number;
  botOnlyRate: number;
  avgFirstReplySec: number | null;
  byStaff: { role: string; replies: number }[];
}
