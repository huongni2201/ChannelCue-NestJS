import { asError } from "../../../infrastructure/errors.js";
import { foldText } from "../lib/text.mjs";
// Báo cáo sáng / tối gửi chủ qua kênh đã nối (ownerChannel). Ghép từ dữ liệu sẵn có, không gọi AI nên không tốn credit.
const HR_DB = "revidapi-hr", OPS_DB = "revidapi-operations";
const day = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const formatDayMonth = (d: string) => d.split("-").reverse().slice(0, 2).join("/");

export async function buildReport(erp: import("./erp.mjs").Erp, period: "morning" | "evening", timestamp = Date.now()) {
  const today = day(timestamp), tomorrow = day(timestamp + 864e5), startOfDay = new Date(today + "T00:00:00").getTime();
  const staffNames = new Map((await erp.readAll(HR_DB, "staff")).map((n) => [n.id, n.name]));
  const name = (id: string) => staffNames.get(id) || "chưa giao";
  const tasks = await erp.readAll(OPS_DB, "tasks"), openTasks = tasks.filter((v) => v.status !== "completed");
  const overdue = openTasks.filter((v) => v.deadline && v.deadline < today), dueToday = openTasks.filter((v) => v.deadline === today), dueTomorrow = openTasks.filter((v) => v.deadline === tomorrow);
  const awaitingApproval = tasks.filter((v) => v.status === "awaiting-approval"), unassigned = openTasks.filter((v) => !v.assigneeId && v.parentTaskId);
  const pendingOrders = (await erp.readAll(OPS_DB, "approvalRequests")).filter((d) => d.status === "pending");
  const meetings = (await erp.readAll(OPS_DB, "meetings")).filter((h) => h.date === (period === "morning" ? today : tomorrow)).sort((a, b) => (a.hours || "").localeCompare(b.hours || ""));
  const doneToday = tasks.filter((v) => v.status === "completed" && (v.completed || 0) >= startOfDay);
  const list = (a: Record<string, any>[], n = 5) => a.slice(0, n).map((v) => `• ${v.name} — ${name(v.assigneeId)}${v.deadline ? " (hạn " + formatDayMonth(v.deadline) + ")" : ""}`).join("\n") + (a.length > n ? `\n• …và ${a.length - n} việc nữa` : "");
  const parts = [period === "morning" ? `☀️ Báo cáo sáng ${formatDayMonth(today)}` : `🌙 Tổng kết ngày ${formatDayMonth(today)}`];
  if (period === "evening") parts.push(`Hôm nay xong ${doneToday.length} việc.` + (doneToday.length ? "\n" + list(doneToday) : ""));
  if (overdue.length) parts.push(`⚠ ${overdue.length} việc quá hạn:\n${list(overdue)}`);
  const upcoming = period === "morning" ? dueToday : dueTomorrow;
  if (upcoming.length) parts.push(`${period === "morning" ? "Hạn hôm nay" : "Hạn ngày mai"} (${upcoming.length}):\n${list(upcoming)}`);
  if (meetings.length) parts.push(`${period === "morning" ? "Họp hôm nay" : "Họp ngày mai"}:\n` + meetings.map((h) => `• ${h.hours || ""} ${h.name}`).join("\n"));
  const needsAttention = [awaitingApproval.length && `${awaitingApproval.length} việc chờ anh/chị duyệt`, pendingOrders.length && `${pendingOrders.length} đơn chờ duyệt`, unassigned.length && `${unassigned.length} đề xuất của AI chưa có người nhận`].filter(Boolean);
  if (needsAttention.length) parts.push("Cần anh/chị xử lý: " + needsAttention.join(", ") + ".");
  if (parts.length === 1) parts.push("Không có việc tồn, không có hạn gấp.");
  return parts.join("\n\n");
}

// Mỗi phút xem giờ máy; tới giờ thì gửi, mỗi buổi chỉ một lần một ngày. Giờ đổi bằng MORNING_REPORT_TIME / EVENING_REPORT_TIME ("07:30", "21:00", "tat").
export function scheduleOwnerReport({ erp, getConfig, sendVia, reportError, remindedStore }: {
  erp: import("./erp.mjs").Erp;
  getConfig: () => Record<string, any>;
  sendVia: (channel: string, id: string, text: string, kind?: string) => Promise<unknown>;
  reportError: (channel: string, error: string) => void;
  remindedStore: ReturnType<typeof import("./reminded.mjs").openReminded>;
}) {
  const hour: Record<string, string> = { morning: process.env.MORNING_REPORT_TIME || "07:30", evening: process.env.EVENING_REPORT_TIME || "21:00" };
  const sentKeys = new Set<string>();
  // Bộ nhớ đệm các việc đã nhắc: nạp từ DB ở lượt đầu, ghi thêm khóa mới sau mỗi lượt.
  const remindedOwner = new Set<string>(), remindedStaff = new Set<string>(), savedKeys = { text: new Set<string>(), nv: new Set<string>() };
  let loaded = false;
  const persistReminders = async () => {
    for (const [kind, keys] of [["text", remindedOwner], ["nv", remindedStaff]] as const) {
      for (const k of keys) if (!savedKeys[kind].has(k)) { await remindedStore.add(kind, k); savedKeys[kind].add(k); }
    }
  };
  const tick = async () => {
    if (!loaded) {
      for (const [kind, keys] of [["text", remindedOwner], ["nv", remindedStaff]] as const) for (const k of await remindedStore.all(kind)) { keys.add(k); savedKeys[kind].add(k); }
      loaded = true;
    }
    const d = new Date(), nowTime = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    for (const period of ["morning", "evening"] as const) {
      const key = period + day();
      if (hour[period] !== nowTime || sentKeys.has(key)) continue;
      const ownerChannel = getConfig().ownerChannel;
      if (!ownerChannel?.channel) continue;
      sentKeys.add(key);
      try { await sendVia(ownerChannel.channel, ownerChannel.contactId, await buildReport(erp, period)); } catch (caught) { const e = asError(caught); reportError("bao-cao", "Không gửi được báo cáo " + period + ": " + e.message); }
    }
    // Nhắc hạn: từ giờ DEADLINE_REMINDER_TIME (mặc định 09:00) trở đi, việc nào hạn ngày mai mà chưa nhắc thì gom gửi.
    const ownerChannel = getConfig().ownerChannel, reminderHour = process.env.DEADLINE_REMINDER_TIME || "09:00";
    if (ownerChannel?.channel && reminderHour !== "tat" && nowTime >= reminderHour) {
      const message = await remindDueSoon(erp, Date.now(), remindedOwner);
      if (message) try { await sendVia(ownerChannel.channel, ownerChannel.contactId, message); } catch (caught) { const e = asError(caught); reportError("bao-cao", "Không gửi được nhắc hạn: " + e.message); }
    }
    // Nhân viên đã nối kênh (#toi <mã NV>) nhận nhắc riêng việc của mình.
    if (reminderHour !== "tat" && nowTime >= reminderHour) for (const [staffId, k] of Object.entries<{channel: string; contactId: string}>(getConfig().staffChannels || {})) {
      const message = await remindDueSoon(erp, Date.now(), remindedStaff, staffId);
      if (message) try { await sendVia(k.channel, k.contactId, message + "\n\nXong gõ: #xong <mã>"); } catch (caught) { const e = asError(caught); reportError("bao-cao", "Không gửi được nhắc cho nhân viên: " + e.message); }
    }
    await persistReminders();
  };
  setInterval(() => tick().catch(e => reportError("bao-cao", e.message)), 20e3).unref();
}

// Chủ giao việc ngay trong chat: "#viec Tên việc @Lan 30/10", "#xong 3f2a", "#ds". Trả câu trả lời, hoặc null nếu không phải lệnh.
const shortId = (id: string) => String(id).slice(-4);
export async function parseTaskCommand(erp: import("./erp.mjs").Erp, text: string, timestamp = Date.now(), onlyStaffId: string | null = null) {
  const t = text.trim(), m = /^#(viec|việc|xong|ds)\b\s*([\s\S]*)$/i.exec(t);
  if (!m) return null;
  const command = foldText(m[1]), rest = m[2].trim();
  const staffList = await erp.readAll(HR_DB, "staff"), name = (id: string) => staffList.find((n) => n.id === id)?.name || "chưa giao";
  const openTasks = (await erp.readAll(OPS_DB, "tasks")).filter((v) => v.status !== "completed" && (!onlyStaffId || v.assigneeId === onlyStaffId));
  if (onlyStaffId && command === "viec") return "Chỉ chủ mới giao việc qua chat. Anh/chị dùng #ds và #xong <mã>.";
  if (command === "ds") {
    if (!openTasks.length) return "Không có việc nào đang mở.";
    const sorted = [...openTasks].sort((a, b) => (a.deadline || "9").localeCompare(b.deadline || "9"));
    return `Việc đang mở (${openTasks.length}):\n` + sorted.slice(0, 15).map((v) => `• [${shortId(v.id)}] ${v.name} — ${name(v.assigneeId)}${v.deadline ? " (hạn " + formatDayMonth(v.deadline) + ")" : ""}`).join("\n")
      + (openTasks.length > 15 ? `\n…và ${openTasks.length - 15} việc nữa` : "") + "\n\nXong việc nào gõ: #xong <mã>";
  }
  if (command === "xong") {
    const query = openTasks.filter((v) => rest && shortId(v.id) === rest.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(-4));
    if (query.length !== 1) return query.length ? `Mã ${rest} trùng ${query.length} việc, gõ #ds để xem lại.` : `Không thấy việc đang mở mã "${rest}". Gõ #ds để xem mã.`;
    const v = query[0];
    await erp.writeMany([{ db: OPS_DB, store: "tasks", id: v.id, v: { ...v, status: "completed", completed: timestamp } }], "kenh-chat");
    return { answer: `Đã đánh dấu xong: ${v.name}.`, task: v };
  }
  // #viec
  let taskName = rest, dueDate = "", person: {id: string; name: string} | null = null;
  const h = /\s(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s*$/.exec(" " + taskName);
  if (h) {
    const year = h[3] || String(new Date(timestamp).getFullYear());
    dueDate = `${year}-${h[2].padStart(2, "0")}-${h[1].padStart(2, "0")}`;
    if (!h[3] && dueDate < day(timestamp)) dueDate = `${+year + 1}${dueDate.slice(4)}`;
    taskName = (" " + taskName).slice(0, h.index).trim();
  }
  const a = /@(\S+(?:\s\S+){0,3})/.exec(taskName);
  if (a) {
    const words = a[1].split(" ");
    for (const candidate of words.map((_, i) => words.slice(0, words.length - i).join(" "))) {
      const k = foldText(candidate), matches = staffList.filter((n) => foldText(n.name) === k || foldText(n.name).split(" ").pop() === k || foldText(n.name).endsWith(" " + k) || foldText(n.name.replace(/^AI\s+/, "")) === k);
      if (matches.length === 1) { person = matches[0]; taskName = taskName.replace("@" + candidate, "").replace(/\s+/g, " ").trim(); break; }
      if (matches.length > 1) return `Có ${matches.length} người tên "${candidate}": ${matches.map((n) => n.name).join(", ")}. Gõ rõ hơn, ví dụ @${matches[0].name}.`;
    }
    if (!person) return `Không thấy nhân viên "${a[1]}". Việc chưa được tạo.`;
  }
  if (!taskName) return "Gõ đúng dạng: #viec Tên việc @tên người 30/10 (người và hạn có thể bỏ).";
  const id = "chat-cv-" + timestamp.toString(36) + Math.random().toString(36).slice(2, 5);
  await erp.writeMany([{ db: OPS_DB, store: "tasks", id, v: { id, projectId: "", name: taskName, description: "Chủ giao qua chat", assigneeId: person?.id || "", deadline: dueDate, priority: "medium", status: "todo", createdAt: timestamp } }], "kenh-chat");
  return { task: { id, name: taskName, deadline: dueDate, assigneeId: person?.id || "" }, answer: `Đã tạo việc [${shortId(id)}]: ${taskName}` + (person ? ` — giao ${person.name}` : " — chưa giao ai") + (dueDate ? `, hạn ${formatDayMonth(dueDate)}` : "") + "." };
}

// Nhắc việc còn ~24 giờ tới hạn (hạn = cuối ngày ghi trong "han"). Mỗi việc nhắc một lần; gom chung một tin.
export async function remindDueSoon(erp: import("./erp.mjs").Erp, timestamp = Date.now(), remindedOwner = new Set<string>(), onlyStaffId: string | null = null) {
  const tomorrow = day(timestamp + 864e5);
  const staffList = new Map((await erp.readAll(HR_DB, "staff")).map((n) => [n.id, n.name]));
  const needsAttention = (await erp.readAll(OPS_DB, "tasks")).filter((v) => v.status !== "completed" && v.deadline === tomorrow && !remindedOwner.has(v.id + v.deadline) && (!onlyStaffId || v.assigneeId === onlyStaffId));
  if (!needsAttention.length) return null;
  needsAttention.forEach((v) => remindedOwner.add(v.id + v.deadline));
  return `⏰ ${needsAttention.length} việc tới hạn ngày mai (${formatDayMonth(tomorrow)}):\n` + needsAttention.slice(0, 10).map((v) => `• [${shortId(v.id)}] ${v.name} — ${staffList.get(v.assigneeId) || "chưa giao"}`).join("\n")
    + (needsAttention.length > 10 ? `\n…và ${needsAttention.length - 10} việc nữa` : "");
}
