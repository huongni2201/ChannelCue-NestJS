import type { ManualPost } from "@shared/post-content";
import type { Account } from "@/dashboard/types";

export type PostKind = "post" | "comment";
export type PostFormat = "status" | "background" | "link" | "photo" | "video" | "reel" | "story";
export type TargetType = "profile" | "page" | "group" | "instagram";
export type Platform = "facebook" | "instagram" | "tiktok" | "youtube";
/** Facebook has four separate flows: post onto a Page, onto your profile, into groups, or comment on a post. */
export type FbScope = "page" | "profile" | "group" | "comment";
// Only Facebook has a publisher so far (src/social/publisher.ts); the other forms are compose-only for now.
export const PLATFORMS: [Platform, string, "facebook" | "instagram" | "tiktok" | "youtube"][] = [["facebook", "Facebook", "facebook"], ["instagram", "Instagram", "instagram"], ["tiktok", "TikTok", "tiktok"], ["youtube", "YouTube", "youtube"]];
export const SCOPES: [FbScope, string][] = [["page", "Trang"], ["profile", "Trang cá nhân"], ["group", "Nhóm"], ["comment", "Bình luận"]];
/** Which destination types each flow may hold (comments are made as a profile or a Page). */
export const SCOPE_TYPES: Record<FbScope, TargetType[]> = { page: ["page"], profile: ["profile"], group: ["group"], comment: ["profile", "page"] };
/** Reels and Stories cannot be posted into a group. */
export const GROUP_BLOCKED_FORMATS: PostFormat[] = ["reel", "story"];

export interface Media { name: string; type: string; dataUrl: string; url?: string }
/** Tệp lớn nằm trên đĩa máy chủ (url); tệp chọn trong app còn ở dạng base64. */
export const mediaSrc = (m: Media) => m.url || m.dataUrl;
/** `actAs`: ID Page dùng để đăng vào nhóm; bỏ trống = trang cá nhân. */
export interface Target { accountId: string; type: TargetType; targetId: string; targetName: string; picture: string; actAs?: string }
interface FirstComment { text: string; delaySec: number }
interface PostResult { status?: string; at?: string; error?: string; shot?: string; firstComment?: { status?: string; at?: string; error?: string } }
export interface Post {
  id: string; kind: PostKind; aiRewrite?: boolean; format: PostFormat; link: string; background: number; content: string; media: Media[]; postUrl: string;
  firstComment?: FirstComment | null;
  scheduledAt?: string | null; status: string; targets: Record<string, any>[]; results?: Record<string, PostResult>;
  makingImages?: boolean; canAddImages?: boolean; imageError?: string;
  manual?: ManualPost[];
  /** Bài của lĩnh vực mặc định không ghi trường này. */
  fieldId?: string;
}

export const STATUS_LABEL: Record<string, string> = { draft: "Nháp", review: "Chờ duyệt", scheduled: "Đã hẹn", publishing: "Đang đăng", published: "Đã đăng", partial: "Đăng một phần", failed: "Lỗi" };
export const RESULT_LABEL: Record<string, string> = { ok: "Đã đăng", pending: "Chờ duyệt", failed: "Lỗi", running: "Đang đăng", skipped: "Tạm hoãn (chạm hạn mức)" };
export const TYPE_LABEL: Record<TargetType, string> = { profile: "Trang cá nhân", page: "Trang", group: "Nhóm", instagram: "Instagram" };
export const FORMATS: [PostFormat, string][] = [["status", "Chỉ chữ"], ["background", "Chữ nền màu"], ["link", "Chữ + link xem trước"], ["photo", "Chữ + ảnh"], ["video", "Chữ + video"], ["reel", "Reel"], ["story", "Story"]];
// 8 nền màu đúng thứ tự trong hộp soạn bài Facebook ("phông nền 1" … "phông nền 8").
export const BACKGROUNDS: [name: string, css: string][] = [
  ["Tím thẫm", "#5b2bd1"], ["Đỏ đậm", "#c4161c"], ["Đen sẫm", "#1c1e21"], ["Đỏ – xanh", "linear-gradient(135deg,#f5515f,#3b8bff)"],
  ["Tím – đỏ tươi", "linear-gradient(135deg,#8e2de2,#ff2e8a)"], ["Vàng – cam – hồng", "linear-gradient(135deg,#fbd72b,#f9484a)"],
  ["Xám đen", "linear-gradient(135deg,#434343,#000)"], ["Xanh sẫm", "linear-gradient(135deg,#0f2b5b,#1e5fa8)"],
];
export const MAX_BACKGROUND_CHARS = 130;

export const targetKey = (t: Pick<Target, "accountId" | "type" | "targetId">) => `${t.accountId}:${t.type}:${t.targetId}`;
/** Old posts stored groups as {groupId, groupName}; bring any stored target to the current shape. */
export function normTarget(t: Record<string, any>): Target {
  const type: TargetType = t.type || (t.groupId ? "group" : "profile");
  return { accountId: t.accountId, type, targetId: String(t.targetId || t.groupId || ""), targetName: t.targetName || t.groupName || "", picture: t.picture || "", ...(t.actAs ? { actAs: String(t.actAs) } : {}) };
}
export const targetName = (t: Target, accounts: Account[]) => t.targetName || (() => { const a = accounts.find((x) => x.id === t.accountId); return a ? a.profileName || a.label : "?"; })();

export const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const startOfWeek = (d: Date) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const hhmm = (d: Date) => d.toTimeString().slice(0, 5);
export const toLocalInput = (d: Date | string) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
