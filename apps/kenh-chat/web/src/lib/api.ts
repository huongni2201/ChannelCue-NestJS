let hetHan: () => void = () => {};
export const khiHetHan = (f: () => void) => { hetHan = f; };

export async function goi<T = any>(duong: string, than?: unknown): Promise<T> {
  const r = await fetch(duong, than === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(than) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && duong !== "/api/dang-nhap") { hetHan(); throw new Error("Phiên đăng nhập hết hạn."); }
  if (!r.ok) throw new Error(j.loi || "Lỗi " + r.status);
  return j as T;
}

// Tệp PDF/Word/Excel gửi thô, tên tệp nằm trên URL.
export async function guiTep(duong: string, ten: string, tep: File) {
  const r = await fetch(`${duong}?ten=${encodeURIComponent(ten)}`, { method: "POST", body: tep });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(ten + ": " + (j.loi || r.status));
}
