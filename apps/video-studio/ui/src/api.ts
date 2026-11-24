// Relative URLs only: the page works at "/" and behind the Dashboard at "/video-studio/" without any rewriting.
// The bridge adds the machine API key itself for pages it serves, so no key is handled here.
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.loi || `Lỗi ${response.status}`);
  return json as T;
}

/** The server answers with absolute paths such as "/files/x.mp4"; drop the slash so the browser resolves it under the current prefix. */
export const rel = (path: string) => path.replace(/^\//, "");

export interface Machine { coKhoa: boolean; nghienCuuTrucTiep?: boolean; thuMuc: string }
export interface Voice { id: number | string; ten: string; gioi?: string; vung?: string }
export interface Video { tieuDe?: string; anh?: string; nen?: string; kenh?: string; xem?: number | null; xemGio?: number | null; thich?: number; ngay?: string; giay?: number; link: string }
export interface Report { chu?: string; loi?: string }
export interface SearchResult { tong: number; ds: Video[]; noi?: number; truyVan?: string[]; loiNen?: string[]; baoCao?: Report | null }
export interface Job { trangThai: "cho" | "dang-chay" | "xong" | "loi" | "da-dung"; nhatKy: string[]; loi?: string }
export interface Attempt { luc: string; trangThai?: string; nhatKy: string[]; viec?: string[] }
export interface Schedule { lanChay?: Attempt[] }
export interface Results { ds: { tep: string; luc: number }[] }

export interface Frame { x: number; y: number; w: number; h: number }

export interface SearchForm {
  tuKhoa: string; khuVuc: string; doiThu: string; thuongHieu: string;
  huong: "top" | "trend" | "tai-lieu"; taiLieu: string; khung: number; doDai: string; nen: string[];
}

export const PLATFORM_NAMES: Record<string, string> = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram Reels", douyin: "Douyin", kuaishou: "Kuaishou", xiaohongshu: "Xiaohongshu (RedNote)" };
export const formatNumber = (n?: number) => new Intl.NumberFormat("vi-VN").format(n || 0);
export const formatMinutes = (seconds?: number) => (seconds == null ? "" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);

/** Request body of /search, same keys the bridge validates. Empty optional fields are left out. */
export function searchBody(form: SearchForm) {
  const body: Record<string, unknown> = { tuKhoa: form.tuKhoa.trim(), huong: form.huong, khung: form.khung, doDai: form.doDai, nen: form.nen };
  for (const key of ["khuVuc", "doiThu", "thuongHieu"] as const) if (form[key].trim()) body[key] = form[key].trim();
  if (form.huong === "tai-lieu" && form.taiLieu.trim()) body.taiLieu = form.taiLieu.trim();
  return body;
}
