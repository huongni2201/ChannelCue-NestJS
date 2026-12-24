// Hồ sơ doanh nghiệp: ngành, từ khoá và đối thủ dùng cho nghiên cứu thị trường và mục tiêu tự sinh. Lấy từ cấu hình `businessProfile`, không hardcode ngành.
export interface BusinessProfile {
  name: string;
  industry: string;
  searchKeywords: string[];
  competitors: string[];
  products?: string; audience?: string; usp?: string; tone?: string; avoid?: string;
}

export const BRAND_FIELDS = ["products", "audience", "usp", "tone", "avoid"] as const;
const MAX_ITEMS = 10;

export function parseProfileChange(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const data = input as Record<string, unknown>;
  if (data.remove === true && Object.keys(data).length === 1) return null;
  if ("remove" in data || typeof data.name !== "string" || typeof data.industry !== "string"
    || data.name.trim().length > 100 || data.industry.trim().length > 100) return undefined;
  for (const items of [data.searchKeywords, data.competitors]) {
    if (!Array.isArray(items) || items.length > MAX_ITEMS || items.some(item => typeof item !== "string" || !item.trim())) return undefined;
  }
  if (BRAND_FIELDS.some(key => key in data && (typeof data[key] !== "string" || data[key].length > 1500))) return undefined;
  return normalizeBusinessProfile(data) ?? undefined;
}

const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split("|") : []).map((s) => String(s).trim()).filter(Boolean).slice(0, MAX_ITEMS);

/** Thiếu tên hoặc ngành thì coi như chưa cấu hình (null): không gọi API thị trường, không sinh mục tiêu. */
export function normalizeBusinessProfile(v: unknown): BusinessProfile | null {
  if (!v || typeof v !== "object") return null;
  const raw = v as Record<string, unknown>;
  const name = String(raw.name ?? "").trim().slice(0, 100), industry = String(raw.industry ?? "").trim().slice(0, 100);
  if (!name || !industry) return null;
  const extras = Object.fromEntries(BRAND_FIELDS.filter(key => typeof raw[key] === "string" && raw[key].trim()).map(key => [key, String(raw[key]).trim().slice(0, 1500)]));
  return { name, industry, searchKeywords: list(raw.searchKeywords), competitors: list(raw.competitors), ...extras };
}
