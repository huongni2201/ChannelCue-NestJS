import crypto from "node:crypto";
import { foldText } from "../../lib/text.mjs";
import { hashPassword } from "../../lib/password.mjs";
import { DEPARTMENTS } from "../../domain/permissions.mjs";
import type { Router } from "../router.mjs";
import type { AppServices } from "../../bootstrap.mjs";

export function registerStaffRoutes(router: Router, svc: Pick<AppServices, "config" | "patchConfig" | "inbox" | "sessions">) {
  const { config, patchConfig, inbox, sessions } = svc;
  router.add("POST", "/api/nhan-vien", "owner-only", async (ctx) => {
    const m = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const list = [...(config.get().nhanVien || [])];
    const mkMoi = () => crypto.randomBytes(7).toString("base64url");
    if (m.viec === "them") {
      const name = String(m.ten || "").trim().slice(0, 40);
      if (!name) return ctx.json(400, { loi: "Nhập tên nhân viên." });
      if (list.length >= 30) return ctx.json(400, { loi: "Tối đa 30 nhân viên." });
      const mk = mkMoi(), id = "nv" + crypto.randomBytes(4).toString("hex");
      const boPhan = DEPARTMENTS[m.boPhan] ? m.boPhan : "";
      patchConfig({ nhanVien: [...list, { id, ten: name, boPhan, mk: hashPassword(mk) }] });
      return ctx.json(200, { id, ten: name, boPhan, matKhau: mk });
    }
    const i = list.findIndex((x) => x.id === m.id);
    if (m.viec === "chia") { patchConfig({ chiaTuDong: !!m.bat }); return ctx.json(200, {}); }
    if (m.viec === "bot-im") { patchConfig({ botImKhiGiao: !!m.bat }); return ctx.json(200, {}); }
    if (i < 0) return ctx.json(404, { loi: "Không có nhân viên này." });
    if (m.viec === "bo-phan") {
      if (m.boPhan && !DEPARTMENTS[m.boPhan]) return ctx.json(400, { loi: "Bộ phận không hợp lệ." });
      list[i] = { ...list[i], boPhan: m.boPhan || "" }; patchConfig({ nhanVien: list });
      return ctx.json(200, {});
    }
    if (m.viec === "doi-mk") {
      const mk = mkMoi(); list[i] = { ...list[i], mk: hashPassword(mk) }; patchConfig({ nhanVien: list });
      sessions.destroyByStaff(m.id);   // đăng xuất máy cũ
      return ctx.json(200, { matKhau: mk });
    }
    if (m.viec === "xoa") {
      list.splice(i, 1); patchConfig({ nhanVien: list });
      await inbox.db.exec("UPDATE cuoc SET giao = NULL WHERE giao = $1", [m.id]);   // cuộc của người đó về "Chưa giao"
      return ctx.json(200, {});
    }
    return ctx.json(400, { loi: "Việc không hợp lệ." });
  });
  router.add("*", "/api/khach-hang", "owner-only", async (ctx) => {
    const { res, url } = ctx;
    const query = foldText(url.searchParams.get("tim") || "").trim(), filter = String(url.searchParams.get("the") || ""), hasPhone = url.searchParams.get("sdt") === "1";
    const list = (await inbox.customers()).filter((k) => (!filter || k.the.includes(filter)) && (!hasPhone || k.nho["SĐT"])
      && (!query || foldText([k.ten, k.ma, ...Object.values(k.nho)].join(" ")).includes(query)));
    if (url.searchParams.get("csv") !== "1") return ctx.json(200, { tong: list.length, ds: list.slice(0, 500) });
    const o = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const tagName = (id) => config.get().the.find((t) => t.id === id)?.ten;
    const CHINH = ["Tên", "SĐT", "Email", "Địa chỉ"];
    const dong = list.map((k) => [k.ten, k.nho["SĐT"], k.nho["Email"], k.nho["Địa chỉ"],
      Object.entries(k.nho).filter(([x]) => !CHINH.includes(x)).map(([x, v]) => `${x}: ${v}`).join("; "),
      k.kenh, k.ma, k.the.map(tagName).filter(Boolean).join("; "), (config.get().nhanVien || []).find((x) => x.id === k.giao)?.ten || "",
      new Date(k.luc).toLocaleString("vi-VN")].map(o).join(","));
    const csv = "\ufeff" + ["Tên,SĐT,Email,Địa chỉ,Thông tin khác,Kênh,Mã trên kênh,Thẻ,Phụ trách,Nhắn lần cuối", ...dong].join("\r\n");
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="khach-hang-${new Date().toISOString().slice(0, 10)}.csv"` });
    return res.end(csv);
  });
}
