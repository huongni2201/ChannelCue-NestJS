import { asError } from "../../../infrastructure/errors.js";
import { saveDb, log } from "../../../infrastructure/store.js";
import * as tasks from "../queue/tasks.js";
import { db, queueOnce } from "./marketing-shared.js";
import { runRadarNow } from "./marketing-radar.js";
import { runBump } from "./marketing-bumps.js";
export { groupApproval, checkApprovals, listApprovals } from "./marketing-approvals.js";
export { listRadars, saveRadar, deleteRadar, runRadarNow } from "./marketing-radar.js";
export { listLeads, updateLead, rewriteLead, sendLeadReply } from "./marketing-leads.js";
export { listBumps, saveBump, deleteBump, runBumpNow } from "./marketing-bumps.js";
export { startGroupSearch, startKeywordScan, listGroupScans, JOIN_DAILY, joinsToday, markGroup, joinGroups } from "./marketing-groups.js";

/* ───────────────────────────── scheduler ───────────────────────────── */

/** Mỗi giờ úp chạy một lần mỗi ngày, trong 20 phút sau giờ hẹn (qua được lần khởi động lại ngắn). */
export function runDueBumps(
  now = Date.now(),
  run = (b: Record<string, any>, slot: string) => { queueOnce(`bump:${b.id}`, () => runBump(b, slot), b.accountId); },
) {
  const day = new Date(now).toDateString();
  for (const b of db().bumps) {
    if (!b.active) continue;
    // lastSlot: dữ liệu cũ chỉ nhớ một giờ.
    const fired: string[] = (b.firedSlots || [b.lastSlot]).filter((k: unknown) => String(k || "").startsWith(`${day}|`));
    for (const slot of b.times) {
      const [h, m] = slot.split(":").map(Number);
      const due = new Date(now); due.setHours(h, m, 0, 0);
      const key = `${day}|${slot}`;
      if (now >= due.getTime() && now - due.getTime() < 20 * 60_000 && !fired.includes(key)) {
        b.firedSlots = [...fired, key];
        saveDb();
        run(b, slot);
        break;
      }
    }
  }
}

function tick() {
  const now = Date.now();
  const d = db();
  for (const r of d.radars) {
    if (!r.active) continue;
    if (!r.lastRunAt || now - Date.parse(r.lastRunAt) >= r.intervalMin * 60_000) runRadarNow(r.id);
  }
  runDueBumps(now);
  // Clear stale "running" scan jobs after a restart.
  for (const j of d.groupScans) if (j.status === "running" && now - Date.parse(j.at) > 2 * 3600_000) { j.status = "failed"; j.error = "bị gián đoạn"; }
}

/** Counts for nav badges. */
export function marketingBadges() {
  const d = db();
  return {
    leads: d.leads.filter((l: { status: string }) => l.status === "new").length,
    bump: d.bumps.filter((b: { active: boolean }) => b.active).length,
  };
}

export function startMarketing() {
  tasks.registerTicker("marketing", 15_000, () => {
    try { tick(); } catch (caught) { const err = asError(caught); log("error", `[marketing] tick: ${err.message}`); }
  });
}
