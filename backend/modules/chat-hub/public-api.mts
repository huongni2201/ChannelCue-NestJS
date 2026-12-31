// Cửa duy nhất để module khác hỏi dữ liệu của Kênh Chat. Chat Hub giữ vị trí và cấu trúc config.json; ngoài đây không ai được đọc tệp đó.
import fs from "node:fs";
import path from "node:path";
import { BRAND_FIELDS, normalizeBusinessProfile, parseProfileChange, type BusinessProfile } from "./domain/business-profile.mjs";
import { openSecret, type ConfigStore } from "./config.mjs";
import * as tourPrices from "./domain/tour-prices.mjs";
import { BACKEND_DIR, saveDb } from "../../infrastructure/store.js";
import { currentFieldId, fieldSettings } from "../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../shared/fields.js";

export type ConnectedFacebookPage = { id: string; name: string; token: string };

const configFile = () => path.join(process.env.CHAT_HUB_DATA || path.join(BACKEND_DIR, "modules", "chat-hub", "data"), "config.json");

/** Page đã nối trong Kênh Chat. File thiếu hoặc hỏng → rỗng. Token chỉ dùng ở máy chủ. */
export function listConnectedFacebookPages(file: string = configFile()): ConnectedFacebookPage[] {
  try {
    const pages = JSON.parse(fs.readFileSync(file, "utf8"))?.facebook?.pages;
    return (Array.isArray(pages) ? pages : [])
      .map((p) => ({ id: String(p?.id || ""), name: String(p?.name || p?.name || p?.id), token: openSecret(String(p?.token || "")) || "" }))
      .filter((p) => p.id && p.token);
  } catch {
    return [];
  }
}

let activeConfig: ConfigStore | undefined;
export function bindBusinessProfile(config: ConfigStore) { activeConfig = config; }
export function unbindBusinessProfile(config: ConfigStore) { if (activeConfig === config) activeConfig = undefined; }

export function migrateBusinessProfile(config: ConfigStore, legacy: unknown) {
  const current = config.get();
  if (current.businessProfileVersion === 1) return;
  const old = legacy && typeof legacy === "object" ? legacy as Record<string, unknown> : {};
  const profile = current.businessProfile === null ? null : normalizeBusinessProfile({
    ...old, ...current.businessProfile,
  });
  // Preserve the legacy record when it has no required name/industry yet; no silent deletion.
  const draft = Object.fromEntries(["name", "industry", ...BRAND_FIELDS].filter(key => typeof old[key] === "string").map(key => [key, String(old[key]).slice(0, key === "name" || key === "industry" ? 100 : 1500)]));
  config.patch({ businessProfile: profile, businessProfileDraft: profile || current.businessProfile === null ? null : draft, businessProfileVersion: 1 });
}

/** Bot, Kênh Chat và config.json chỉ thuộc lĩnh vực mặc định; lĩnh vực khác giữ hồ sơ trong bản ghi của nó. */
const otherField = () => currentFieldId() !== DEFAULT_FIELD_ID;

export function readProfileForm(): { businessProfile: BusinessProfile | null; businessProfileDraft: Record<string, string> | null } {
  if (otherField()) return { businessProfile: normalizeBusinessProfile(fieldSettings().profile), businessProfileDraft: null };
  const config = activeConfig?.get();
  return { businessProfile: normalizeBusinessProfile(config?.businessProfile), businessProfileDraft: (config?.businessProfileDraft ?? null) as Record<string, string> | null };
}

export function writeBusinessProfile(profile: BusinessProfile | null): void {
  if (otherField()) {
    fieldSettings().profile = profile;
    saveDb();
    return;
  }
  if (!activeConfig) throw new Error("Kênh Chat chưa sẵn sàng");
  activeConfig.patch({ businessProfile: profile, businessProfileDraft: null, businessProfileVersion: 1 });
}

/** undefined = Kênh Chat chưa sẵn sàng (chỉ ở mặc định). */
export function readBusinessProfile() {
  return otherField() || activeConfig ? readProfileForm().businessProfile : undefined;
}

/** Compatibility for the original Social brand form, including partial edits. */
export function updateBusinessBrand(input: unknown) {
  if (!otherField() && !activeConfig) throw new Error("Kênh Chat chưa sẵn sàng");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Hồ sơ không hợp lệ");
  const body = input as Record<string, unknown>;
  const { businessProfile: current, businessProfileDraft: draft } = readProfileForm();
  const next: Record<string, unknown> = { searchKeywords: [], competitors: [], ...draft, ...current };
  for (const key of ["name", "industry", ...BRAND_FIELDS]) if (key in body) next[key] = body[key];
  const profile = parseProfileChange(next);
  if (!profile) throw new Error("Cần tên, ngành và nội dung hợp lệ");
  writeBusinessProfile(profile);
  return profile;
}

let zaloStatus: (() => boolean) | undefined;
export function bindZaloPersonal(connected: () => boolean) {
  zaloStatus = connected;
  return () => { if (zaloStatus === connected) zaloStatus = undefined; };
}
/** Kênh Chat đang giữ phiên Zalo cá nhân → module khác không tự trả lời Zalo, tránh hai bot cùng nhắn. */
export const hasActiveZaloPersonal = (): boolean | null => zaloStatus ? zaloStatus() : null;   // null = chưa sẵn sàng

let originSource: (() => string) | undefined;
export function bindPublicOrigin(source: () => string) {
  originSource = source;
  return () => { if (originSource === source) originSource = undefined; };
}
/** Địa chỉ HTTPS mà Internet gọi vào app; rỗng khi chưa có. */
export const publicOrigin = (): string => originSource?.() ?? "";

export interface PostSheet {
  sync(rows: unknown): Promise<unknown>;
  chunk(file: unknown, offset: number, data: Buffer): unknown;
}
let activePostSheet: PostSheet | undefined;
/** Social cấp nghiệp vụ cho cửa nhận Sheet đăng bài. Trả hàm gỡ. */
export function bindPostSheet(handlers: PostSheet) {
  activePostSheet = handlers;
  return () => { if (activePostSheet === handlers) activePostSheet = undefined; };
}
export const postSheet = () => activePostSheet;

type KnowledgePassage = { source: string; text: string; strong?: boolean };
type KnowledgeSearch = (question: string) => Promise<KnowledgePassage[]>;

let activeSearch: KnowledgeSearch | undefined;
/** Kênh Chat cấp hàm tìm tài liệu cho module khác. Trả hàm gỡ. */
export function bindKnowledge(search: KnowledgeSearch) {
  activeSearch = search;
  return () => { if (activeSearch === search) activeSearch = undefined; };
}

/** null = Kênh Chat chưa sẵn sàng. Không gọi AI, không tốn phí. */
export async function searchKnowledge(question: string): Promise<KnowledgePassage[] | null> {
  return activeSearch ? activeSearch(question) : null;
}

type KnowledgeGap = { id: string; question: string };
let activeGaps: ((days: number) => Promise<KnowledgeGap[]>) | undefined;
/** Câu khách hỏi mà bot chưa có đáp án. Trả hàm gỡ. */
export function bindKnowledgeGaps(list: (days: number) => Promise<KnowledgeGap[]>) {
  activeGaps = list;
  return () => { if (activeGaps === list) activeGaps = undefined; };
}
export async function listKnowledgeGaps(days: number): Promise<KnowledgeGap[]> {
  return activeGaps ? activeGaps(days) : [];
}
let priceList: (() => string) | undefined;
/** Kênh Chat cấp bảng giá tour đang lưu trong Tài liệu. Trả hàm gỡ. */
export function bindTourPrices(read: () => string) {
  priceList = read;
  return () => { if (priceList === read) priceList = undefined; };
}

/** Khối chèn vào mọi lời nhờ AI viết bài đăng. Chưa nạp bảng giá thì rỗng. Cả bảng chứ không tìm vài đoạn: bài liệt kê tour không được sót. */
export function tourPriceBlock(now = new Date()): string {
  const table = otherField() ? "" : priceList?.().trim();
  if (!table) return "";
  return [
    `Bảng giá tour đang bán (hôm nay ${now.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}). Đây là nguồn duy nhất về tour:`,
    "- Bài bán tour: tên tour, giá, ngày khởi hành, số ngày đêm, phương tiện, dịch vụ gồm hay chưa gồm chỉ lấy đúng từ bảng. Bảng không ghi thì không viết: không tự thêm lịch trình, điểm tham quan, khách sạn, bữa ăn, ưu đãi. Chỉ mời ngày khởi hành từ hôm nay trở đi.",
    "- Bài xây kênh, lấy tương tác, không bán tour thì không cần dùng bảng; nếu vẫn nhắc giá hay ngày thì phải đúng bảng.",
    "--- Đầu bảng giá ---",
    table,
    "--- Hết bảng giá ---",
  ].join("\n");
}
/** Bài viết ghi giá hoặc ngày lệch bảng giá tour; "" = không thấy sai. */
export function tourPostProblem(post: string): string {
  const table = otherField() ? "" : priceList?.();
  if (!table) return "";
  const profile = Object.entries(readBusinessProfile() ?? {}).filter(([key]) => key !== "avoid").map(([, value]) => String(value)).join("\n");
  return tourPrices.tourPostProblem(post, table, profile);
}
export { foldText } from "./lib/text.mjs";
