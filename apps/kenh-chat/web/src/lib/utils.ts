import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...a: ClassValue[]) => twMerge(clsx(a));

export const gioNgan = (t: number) => {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
};

export const phut = (g: number | null) =>
  g == null ? "—" : g < 60 ? g + " giây" : g < 3600 ? Math.round(g / 60) + " phút" : (g / 3600).toFixed(1) + " giờ";

export const laHamTam = (goc: string) => /trycloudflare\.com/.test(goc);

export const luuLocal = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };
export const docLocal = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

// Zalo OA chỉ cho lấy tên khách khi OA có gói dịch vụ → chưa có tên thì hiện "Khách …1234".
export const tenCuoc = (c: { ten?: string; ma: string }) => c.ten || "Khách …" + String(c.ma).slice(-4);

export const KENH: Record<string, [string, string, string]> = {
  zalo: ["Zalo", "var(--zalo)", "Z"], zalo2: ["Zalo 2", "var(--zalo)", "Z2"], zalo3: ["Zalo 3", "var(--zalo)", "Z3"],
  "zalo-oa": ["Zalo OA", "var(--oa)", "OA"], fb: ["Fanpage", "var(--fb)", "f"], telegram: ["Telegram", "var(--tg)", "T"], web: ["Website", "var(--web)", "W"],
};
export const TEN_KENH: Record<string, string> = {
  zalo: "Zalo", zalo2: "Zalo 2", zalo3: "Zalo 3", zalooa: "Zalo OA", oa: "Zalo OA", fb: "Fanpage", facebook: "Fanpage", telegram: "Telegram", web: "Website",
};
