import { asError } from "../../../infrastructure/errors.js";
import { saveDb, log } from "../../../infrastructure/store.js";
import * as tasks from "../queue/tasks.js";
import { db, queueOnce } from "./marketing-shared.js";
import { tickRotations } from "./marketing-rotations.js";
import { runRadarNow } from "./marketing-radar.js";
import { runBump } from "./marketing-bumps.js";
export { groupApproval, checkApprovals, listApprovals } from "./marketing-approvals.js";
export { listRotations, saveRotation, deleteRotation, controlRotation } from "./marketing-rotations.js";
export { listRadars, saveRadar, deleteRadar, runRadarNow } from "./marketing-radar.js";
export { listLeads, updateLead, rewriteLead, sendLeadReply } from "./marketing-leads.js";
export { listBumps, saveBump, deleteBump, runBumpNow } from "./marketing-bumps.js";
export { startGroupSearch, startKeywordScan, listGroupScans, JOIN_DAILY, joinsToday, markGroup, joinGroups } from "./marketing-groups.js";

/* ───────────────────────────── scheduler ───────────────────────────── */

function hhmm(d = new Date()) { return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

function tick() {
  const now = Date.now();
  const d = db();
  tickRotations(now);
  for (const r of d.radars) {
    if (!r.active) continue;
    if (!r.lastRunAt || now - Date.parse(r.lastRunAt) >= r.intervalMin * 60_000) runRadarNow(r.id);
  }
  const t = hhmm();
  const day = new Date().toDateString();
  for (const b of d.bumps) {
    if (!b.active) continue;
    // Fire each slot once per day, within 20 minutes after its time (survives short restarts).
    for (const slot of b.times) {
      const [h, m] = slot.split(":").map(Number);
      const due = new Date(); due.setHours(h, m, 0, 0);
      const key = `${day}|${slot}`;
      if (now >= due.getTime() && now - due.getTime() < 20 * 60_000 && b.lastSlot !== key && t >= slot) {
        b.lastSlot = key;
        saveDb();
        queueOnce(`bump:${b.id}`, () => runBump(b, slot), b.accountId);
        break;
      }
    }
  }
  // Clear stale "running" scan jobs after a restart.
  for (const j of d.groupScans) if (j.status === "running" && now - Date.parse(j.at) > 2 * 3600_000) { j.status = "failed"; j.error = "bị gián đoạn"; }
}

/** Counts for nav badges. */
export function marketingBadges() {
  const d = db();
  return {
    rotate: d.rotations.filter((r: { status: string }) => r.status === "running").length,
    leads: d.leads.filter((l: { status: string }) => l.status === "new").length,
    bump: d.bumps.filter((b: { active: boolean }) => b.active).length,
  };
}

export function startMarketing() {
  // Nhịp do src/queue/tasks.js giữ. Rotations bị gián đoạn lúc khởi động lại vẫn giữ
  // nextAt nên tự chạy tiếp ở nhịp kế tiếp.
  tasks.registerTicker("marketing", 15_000, () => {
    try { tick(); } catch (caught) { const err = asError(caught); log("error", `[marketing] tick: ${err.message}`); }
  });
}
