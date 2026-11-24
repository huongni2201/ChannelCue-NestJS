// Shapes of the JSON the Kênh Chat server sends and receives.
// Type names are English; FIELD NAMES still mirror the backend JSON (Vietnamese) — see apps/kenh-chat/GLOSSARY.md.

export interface CustomerTag { id: string; name: string; color: string; keywords?: string /* auto-tag keywords */ }
export interface CannedReply { shortcut: string; text: string }
export interface Staff { id: string; name: string }
/** Who is logged in. `vai` is the session shape shared with the company dashboard: "chu" = shop owner, "nv" = staff member. */
export interface Viewer { vai: "chu" | "nv"; ten?: string; id?: string }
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
  woocommerce?: { secret?: string };
}

export interface CustomDomain { name?: string; canAutoInstall?: boolean; port?: number; running?: boolean }
export interface DomainCheck { ok?: boolean; domain?: string; message?: string; log?: string; running?: boolean }

export interface AppStatus {
  staff?: Staff[]; tags?: CustomerTag[]; templates?: CannedReply[]; viewer?: Viewer; unreadTotal: number;
  config: BotConfig & { staff?: Staff[]; tags?: CustomerTag[]; templates?: CannedReply[] };
  webhook: { origin?: string; error?: string; zaloOA: string; facebook: string; woocommerce: string };
  oaError?: string; apiError?: string;
  channels: Record<string, string> /* channel key -> status text */;
  qr?: string; qrByAccount?: Record<string, string>;
  documents: { name: string; chunks: number; chars: number }[];
  staffUrls?: string[];
  customDomain?: CustomDomain;
}

export interface Conversation {
  key: string /* "channel:id" */; channel: string; contact_id: string; name?: string; kind?: string | null; unread_count: number; last_message: string; updated_at: number;
  human_takeover_until: number /* bot silent until (ms) */; assignee?: string | null /* staff id */; tags: string[] | string /* tag ids; JSON string when read raw from the DB */;
  resolved?: number | boolean; last_role?: string /* role of the last message */; humanActive?: boolean /* a person took over */;
}
export interface Message { id?: number; role: "khach" | "bot" | "nhan_vien" | "loi" | "ghi_chu"; text: string; sent_at: number; tokens?: number | null; source?: string | null }
export interface ConversationDetail { conversation?: Conversation; messages: Message[]; memory?: Record<string, string> }
export interface LearnedEntry { id: string; question: string; answer: string }
export interface LearningQueues { cho: LearnedEntry[]; thieu: LearnedEntry[]; duyet: LearnedEntry[] }
export interface CustomerRow { key: string; channel: string; name?: string; memory: Record<string, string>; tags: string[]; updatedAt: number; hasConversation: boolean }
export interface CustomerList { total: number; customers: CustomerRow[] }
export interface StaffStats {
  people: { name: string; messages: number; conversations: number; avgReplySeconds: number | null }[];
  byStaff: Record<string, { conversations: number; resolved: number }>;
  tagCounts: Record<string, number>; unanswered: number;
}
export interface StaffCredential { name: string; password: string }
