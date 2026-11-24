import { All, Controller, Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import { foldText } from "../../lib/text.mjs";
import { hashPassword } from "../../lib/password.mjs";
import { DEPARTMENTS } from "../../domain/permissions.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@Controller()
export class StaffController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/staff")
  @Access("owner-only")
  @RawHandler()
  async postApiStaff(ctx: RequestContext) {
    const { config, patchConfig, inbox, sessions } = this.svc;

    const m = JSON.parse((await ctx.readBody(4096)).toString() || "{}");
    const staffList = [...(config.get().staff || [])];
    const newPassword = () => crypto.randomBytes(7).toString("base64url");
    if (m.action === "add") {
      const name = String(m.name || "").trim().slice(0, 40);
      if (!name) return ctx.json(400, { loi: "Nhập tên nhân viên." });
      if (staffList.length >= 30) return ctx.json(400, { loi: "Tối đa 30 nhân viên." });
      const password = newPassword(), id = "nv" + crypto.randomBytes(4).toString("hex");
      const department = DEPARTMENTS[m.department] ? m.department : "";
      patchConfig({ staff: [...staffList, { id, name, department, passwordHash: hashPassword(password) }] });
      return ctx.json(200, { id, name, department, password });
    }
    const index = staffList.findIndex((x) => x.id === m.id);
    if (m.action === "auto-assign") { patchConfig({ autoAssign: !!m.enabled }); return ctx.json(200, {}); }
    if (m.action === "bot-silent") { patchConfig({ botSilentWhenAssigned: !!m.enabled }); return ctx.json(200, {}); }
    if (index < 0) return ctx.json(404, { loi: "Không có nhân viên này." });
    if (m.action === "department") {
      if (m.department && !DEPARTMENTS[m.department]) return ctx.json(400, { loi: "Bộ phận không hợp lệ." });
      staffList[index] = { ...staffList[index], department: m.department || "" }; patchConfig({ staff: staffList });
      return ctx.json(200, {});
    }
    if (m.action === "reset-password") {
      const password = newPassword(); staffList[index] = { ...staffList[index], passwordHash: hashPassword(password) }; patchConfig({ staff: staffList });
      sessions.destroyByStaff(m.id);   // đăng xuất máy cũ
      return ctx.json(200, { password });
    }
    if (m.action === "remove") {
      staffList.splice(index, 1); patchConfig({ staff: staffList });
      await inbox.db.exec("UPDATE conversations SET assignee = NULL WHERE assignee = $1", [m.id]);   // cuộc của người đó về "Chưa giao"
      return ctx.json(200, {});
    }
    return ctx.json(400, { loi: "Việc không hợp lệ." });
  }

  @All("api/customers")
  @Access("owner-only")
  @RawHandler()
  async anyApiCustomers(ctx: RequestContext) {
    const { config, patchConfig, inbox, sessions } = this.svc;

    const { res, url } = ctx;
    const query = foldText(url.searchParams.get("search") || "").trim(), filter = String(url.searchParams.get("tag") || ""), hasPhone = url.searchParams.get("withPhone") === "1";
    const customers = (await inbox.customers()).filter((k) => (!filter || k.tags.includes(filter)) && (!hasPhone || k.memory["SĐT"])
      && (!query || foldText([k.name, k.contactId, ...Object.values(k.memory)].join(" ")).includes(query)));
    if (url.searchParams.get("csv") !== "1") return ctx.json(200, { total: customers.length, customers: customers.slice(0, 500) });
    const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const tagName = (id) => config.get().tags.find((t) => t.id === id)?.name;
    const MAIN_FIELDS = ["Tên", "SĐT", "Email", "Địa chỉ"];
    const rows = customers.map((k) => [k.name, k.memory["SĐT"], k.memory["Email"], k.memory["Địa chỉ"],
      Object.entries(k.memory).filter(([x]) => !MAIN_FIELDS.includes(x)).map(([x, v]) => `${x}: ${v}`).join("; "),
      k.channel, k.contactId, k.tags.map(tagName).filter(Boolean).join("; "), (config.get().staff || []).find((x) => x.id === k.assignee)?.name || "",
      new Date(k.updatedAt).toLocaleString("vi-VN")].map(csvCell).join(","));
    const csv = "\ufeff" + ["Tên,SĐT,Email,Địa chỉ,Thông tin khác,Kênh,Mã trên kênh,Thẻ,Phụ trách,Nhắn lần cuối", ...rows].join("\r\n");
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="khach-hang-${new Date().toISOString().slice(0, 10)}.csv"` });
    return res.end(csv);
  }
}
