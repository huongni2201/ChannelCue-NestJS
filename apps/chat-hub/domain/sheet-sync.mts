// Ánh xạ bài ở "Lịch đăng bài" ↔ dòng Google Sheet (mỗi tab một nền tảng). Hàm thuần: không đọc/ghi DB.
export const FOLDER = "Lịch đăng bài";
/** Id do n8n tự gán cho dòng mới trước khi làm việc chậm (tải video...): gửi lại cùng id thì cập nhật chính bài đó, không sinh bài thứ hai. */
export const CLIENT_ID = /^sheet-[a-z0-9]{8,40}$/;
/** Tên tab trên Sheet = nền tảng. Kênh trình duyệt khác (youtube, fbcn) không có tab nên không đồng bộ. */
export const PLATFORMS = ["tiktok", "facebook", "instagram", "threads", "telegram", "wordpress"];
export type SheetRow = { id?: string; kenh: string; luc: string; noiDung: string; mediaR2: string; trangThai: string; ketQua?: string; updatedAt: string };
export type Doc = { id: string; thuMuc: string; ten: string; sua: number; noiDung: string };   // bản ghi taiLieu
export type Channel = { ma: string; ten: string; loai: string };

const EDITABLE = ["nhap", "duyet", "huy"], VN = 7 * 3600e3, MAX_TEXT = 5000, MAX_MEDIA = 10;
const pad = (n: number) => String(n).padStart(2, "0");
const list = (s: string) => String(s || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** "dd/mm/yyyy hh:mm" giờ Việt Nam (UTC+7) → ms; null nếu sai. */
export function parseVnTime(s: string): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(s || "").trim());
  if (!m) return null;
  const [d, mo, y, h, mi] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi) - VN, back = new Date(ms + VN);
  return back.getUTCDate() === d && back.getUTCMonth() === mo - 1 && h < 24 && mi < 60 ? ms : null;   // chặn 32/13, 25:00
}
export function formatVnTime(ms: number): string {
  const d = new Date(ms + VN);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const parse = (doc: Doc) => JSON.parse(doc.noiDung);

/** Một bài → một dòng cho mỗi nền tảng mà bài có kênh. */
export function docToRows(doc: Doc, channels: Channel[]): { platform: string; row: SheetRow }[] {
  const b = parse(doc), results = b.ketQua || {}, byPlatform = new Map<string, Channel[]>();
  for (const ma of b.kenh || []) {
    const ch = channels.find((c) => c.ma === ma);
    if (ch) byPlatform.set(ch.loai, [...(byPlatform.get(ch.loai) || []), ch]);
  }
  return [...byPlatform].map(([platform, group]) => {
    const rs = group.map((c) => results[c.ma]);
    const trangThai = b.tt === "huy" ? "huy" : rs.some((v) => v?.loi) ? "loi" : rs.some((v) => v?.cho) ? "cho"
      : rs.every((v) => v?.id) ? "da-dang" : EDITABLE.includes(b.tt) ? b.tt : "nhap";
    const first = rs.find((v) => v?.loi || v?.link);
    return { platform, row: { id: doc.id, kenh: group.map((c) => c.ten).join(", "), luc: formatVnTime(b.luc), noiDung: b.banRieng?.[group[0].ma]?.trim() || b.noiDung || "",
      mediaR2: (b.mediaRieng?.[group[0].ma] ?? b.media ?? []).join(", "), trangThai, ketQua: first?.loi || first?.link || "", updatedAt: new Date(doc.sua).toISOString() } };
  });
}

/** Áp một dòng Sheet lên bài (null = bài mới). Bản sửa sau thắng; kênh đã đăng chỉ nhận "huy". */
export function applyRow(doc: Doc | null, platform: string, row: SheetRow, channels: Channel[], mediaBase: string, newId: () => string):
  { doc: Doc; changed: boolean } | { loi: string } {
  const status = String(row.trangThai || "").trim();
  // Dòng của bài đã có thường mang lại trạng thái do backend ghi (da-dang/cho/loi): coi như "không đổi trạng thái".
  const requested = EDITABLE.includes(status) ? status : doc && ["da-dang", "cho", "loi"].includes(status) ? null : undefined;
  if (requested === undefined) return { loi: "Trạng thái chỉ được: nhap, duyet, huy" };
  const updatedAt = Date.parse(row.updatedAt);
  if (!Number.isFinite(updatedAt)) return { loi: "Sai updatedAt: " + row.updatedAt };
  const names = list(row.kenh);
  if (!names.length) return { loi: "Thiếu kênh" };
  const mas: string[] = [];
  for (const name of names) {
    const ch = channels.find((c) => c.loai === platform && c.ten.trim().toLowerCase() === name.toLowerCase());
    if (!ch) return { loi: "Kênh không tồn tại: " + name };
    mas.push(ch.ma);
  }
  const luc = parseVnTime(row.luc);
  if (luc === null) return { loi: "Sai giờ (dd/mm/yyyy hh:mm): " + row.luc };
  const media = list(row.mediaR2);
  if (media.length > MAX_MEDIA) return { loi: "Tối đa " + MAX_MEDIA + " link media" };
  if (media.length && (!mediaBase || media.some((u) => !u.startsWith(mediaBase)))) return { loi: "Link media phải nằm trên " + (mediaBase || "(chưa cấu hình mediaBase)") };
  const text = String(row.noiDung || "").trim();
  if (text.length > MAX_TEXT) return { loi: "Nội dung dài quá " + MAX_TEXT + " ký tự" };

  if (!doc) {
    const b = { luc, noiDung: text, banRieng: Object.fromEntries(mas.map((m) => [m, text])), kenh: mas, media, mediaRieng: Object.fromEntries(mas.map((m) => [m, media])), tt: requested || "nhap", tao: updatedAt };
    return { doc: { id: newId(), thuMuc: FOLDER, ten: text.split("\n")[0].slice(0, 60), sua: updatedAt, noiDung: JSON.stringify(b) }, changed: true };
  }
  if (doc.sua >= updatedAt) return { doc, changed: false };   // bản backend mới hơn (hoặc chính là bản vừa ghi) thắng

  const b = parse(doc), before = JSON.stringify(b), mine = new Set(channels.filter((c) => c.loai === platform).map((c) => c.ma));
  const posted = (b.kenh || []).some((m: string) => mine.has(m) && b.ketQua?.[m]?.id);
  if (posted) { if (requested === "huy") b.tt = "huy"; }   // đã đăng: không sửa nội dung/giờ/media để khỏi đăng lại
  else {
    const others = (b.kenh || []).filter((m: string) => !mine.has(m));
    b.banRieng = { ...Object.fromEntries(Object.entries(b.banRieng || {}).filter(([m]) => !mine.has(m))), ...Object.fromEntries(mas.map((m) => [m, text])) };
    // Media theo từng nền tảng (như banRieng): xoá/đổi ở tab Facebook không đụng video của TikTok.
    b.mediaRieng = { ...Object.fromEntries(Object.entries(b.mediaRieng || {}).filter(([m]) => !mine.has(m))), ...Object.fromEntries(mas.map((m) => [m, media])) };
    if (!others.length) { b.noiDung = text; b.media = media; }
    b.kenh = [...others, ...mas]; b.luc = luc;
    if (requested) b.tt = requested;
  }
  const after = JSON.stringify(b);
  if (after === before) return { doc, changed: false };
  return { doc: { ...doc, ten: String(b.noiDung || text).split("\n")[0].slice(0, 60), sua: updatedAt, noiDung: after }, changed: true };
}
