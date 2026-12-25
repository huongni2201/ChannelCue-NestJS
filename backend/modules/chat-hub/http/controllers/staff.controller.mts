import { noFormula } from "../../../../infrastructure/util.js";
import { All, Get, Inject, Post } from "@nestjs/common";
import crypto from "node:crypto";
import { CRM_STAGES, isCrmStage, parseCrmChange } from "../../domain/crm.mjs";
import { foldText } from "../../lib/text.mjs";
import { AI_STAFF, HR_DB } from "../../domain/ai-staff.mjs";
import { DEPARTMENTS } from "../../domain/permissions.mjs";
import type { AppServices } from "../../bootstrap.mjs";
import { ChatHubController, Access, RawHandler, SERVICES } from "../nest/support.mjs";
import type { RequestContext } from "../context.mjs";

@ChatHubController()
export class StaffController {
  constructor(@Inject(SERVICES) private readonly svc: AppServices) {}

  @Post("api/staff")
  @Access("public")
  @RawHandler()
  async postApiStaff(ctx: RequestContext) {
    const { config, patchConfig, inbox } = this.svc;

    const m = await ctx.readJson(4096);
    const staffList = [...(config.get().staff || [])];
    if (m.action === "add") {
      const name = String(m.name || "").trim().slice(0, 40);
      if (!name) return ctx.json(400, { error: "Nhập tên nhân viên." });
      if (staffList.length >= 30) return ctx.json(400, { error: "Tối đa 30 nhân viên." });
      const id = "nv" + crypto.randomBytes(4).toString("hex");
      const department = DEPARTMENTS[String(m.department)] ? String(m.department) : "";
      patchConfig({ staff: [...staffList, { id, name, department }] });
      return ctx.json(200, { id, name, department });
    }
    const index = staffList.findIndex((x) => x.id === m.id);
    if (m.action === "auto-assign") { patchConfig({ autoAssign: !!m.enabled }); return ctx.json(200, {}); }
    if (m.action === "bot-silent") { patchConfig({ botSilentWhenAssigned: !!m.enabled }); return ctx.json(200, {}); }
    if (index < 0) return ctx.json(404, { error: "Không có nhân viên này." });
    if (m.action === "department") {
      if (m.department && !DEPARTMENTS[String(m.department)]) return ctx.json(400, { error: "Bộ phận không hợp lệ." });
      staffList[index] = { ...staffList[index], department: m.department || "" }; patchConfig({ staff: staffList });
      return ctx.json(200, {});
    }
    if (m.action === "remove") {
      staffList.splice(index, 1); patchConfig({ staff: staffList });
      await inbox.db.exec("UPDATE conversations SET assignee = NULL WHERE assignee = $1", [m.id]);   // cuộc của người đó về "Chưa giao"
      return ctx.json(200, {});
    }
    return ctx.json(400, { error: "Việc không hợp lệ." });
  }

  /** Việc riêng và model chủ đặt cho nhân viên AI (lưu trong hồ sơ Nhân sự của họ). */
  @Get("api/ai-staff")
  @Access("public")
  @RawHandler()
  async getApiAiStaff(ctx: RequestContext) {
    const staff = await Promise.all(AI_STAFF.map(async (ai) => {
      const own = await this.svc.erp.readOne(HR_DB, "staff", ai.id);
      return { id: ai.id, name: String(own?.name || ai.name), task: String(own?.taskAI || ""), model: String(own?.aiModel || "") };
    }));
    return ctx.json(200, { staff });
  }

  @Post("api/ai-staff")
  @Access("public")
  @RawHandler()
  async postApiAiStaff(ctx: RequestContext) {
    let input: unknown;
    try { input = JSON.parse((await ctx.readBody(2e4)).toString()); }
    catch { return ctx.json(400, { error: "Dữ liệu không hợp lệ." }); }
    const m = (input ?? {}) as { id?: unknown; task?: unknown; model?: unknown };
    const ai = AI_STAFF.find((a) => a.id === m.id);
    const own = ai && await this.svc.erp.readOne(HR_DB, "staff", ai.id);
    if (!ai || !own) return ctx.json(404, { error: "Không có nhân viên AI này." });
    const v = { ...own, taskAI: String(m.task || "").trim().slice(0, 2000), aiModel: String(m.model || "").trim().slice(0, 100) };
    await this.svc.erp.writeMany([{ db: HR_DB, store: "staff", id: ai.id, v }], "dashboard");
    return ctx.json(200, {});
  }

  @Post("api/customers/crm")
  @Access("public")
  @RawHandler()
  async updateCrm(ctx: RequestContext) {
    let input: unknown;
    try { input = JSON.parse((await ctx.readBody(10000)).toString()); }
    catch { return ctx.json(400, { error: "Dữ liệu CRM không hợp lệ." }); }
    const change = parseCrmChange(input);
    if (!change) return ctx.json(400, { error: "Giai đoạn hoặc ghi chú không hợp lệ." });
    const { inbox } = this.svc;
    if (!(await inbox.customers()).some(customer => customer.key === change.key)) return ctx.json(404, { error: "Không tìm thấy khách." });
    await inbox.db.exec(`INSERT INTO crm_customer (customer_key, stage, note, updated_at) VALUES ($1, $2, $3, $4)
      ON CONFLICT(customer_key) DO UPDATE SET stage = excluded.stage, note = excluded.note, updated_at = excluded.updated_at`,
      [change.key, change.stage, change.note, Date.now()]);
    return ctx.json(200, { ok: true });
  }

  @All("api/customers")
  @Access("public")
  @RawHandler()
  async anyApiCustomers(ctx: RequestContext) {
    const { config, inbox } = this.svc;

    const { res, url } = ctx;
    const query = foldText(url.searchParams.get("search") || "").trim(), filter = String(url.searchParams.get("tag") || ""), hasPhone = url.searchParams.get("withPhone") === "1";
    const customers = (await inbox.customers()).filter((k) => (!filter || k.tags.includes(filter)) && (!hasPhone || k.memory["SĐT"])
      && (!query || foldText([k.name, k.contactId, ...Object.values(k.memory)].join(" ")).includes(query)));
    const requestedStage = url.searchParams.get("stage");
    if (requestedStage && !isCrmStage(requestedStage)) return ctx.json(400, { error: "Giai đoạn không hợp lệ." });
    const counts = Object.fromEntries(CRM_STAGES.map(stage => [stage, customers.filter(customer => customer.stage === stage).length]));
    const selected = requestedStage ? customers.filter(customer => customer.stage === requestedStage) : customers;
    if (url.searchParams.get("csv") !== "1") return ctx.json(200, { total: selected.length, customers: selected.slice(0, 500), counts });
    const csvCell = (v: Record<string, any>) => { const s = noFormula(String(v ?? "")); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const tagName = (id: string) => config.get().tags.find((t: { id: string }) => t.id === id)?.name;
    const MAIN_FIELDS = ["Tên", "SĐT", "Email", "Địa chỉ"];
    const rows = selected.map((k) => [k.name, k.memory["SĐT"], k.memory["Email"], k.memory["Địa chỉ"],
      Object.entries(k.memory).filter(([x]) => !MAIN_FIELDS.includes(x)).map(([x, v]) => `${x}: ${v}`).join("; "),
      k.channel, k.contactId, k.tags.map(tagName).filter(Boolean).join("; "), (config.get().staff || []).find((x: { id: string }) => x.id === k.assignee)?.name || "",
      new Date(k.updatedAt).toLocaleString("vi-VN"), k.stage, k.crmNote].map(csvCell).join(","));
    const csv = "\ufeff" + ["Tên,SĐT,Email,Địa chỉ,Thông tin khác,Kênh,Mã trên kênh,Thẻ,Phụ trách,Nhắn lần cuối,Giai đoạn,Ghi chú CRM", ...rows].join("\r\n");
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"` });
    return res.end(csv);
  }
}
