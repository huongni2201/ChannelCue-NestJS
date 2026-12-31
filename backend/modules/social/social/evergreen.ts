import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { id } from "../../../infrastructure/util.js";
import { fieldIdOf, fieldStamp, pageFieldId } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID } from "../../../../shared/fields.js";
import { targetsProblem } from "./page-fields.js";
import * as tasks from "../queue/tasks.js";
import { DEFAULT_HOURS } from "../analytics/best-time.js";
import type { Post } from "./posts.js";

export const CATEGORIES = ["Mẹo hay", "Review", "Hài hước", "Bán hàng"];

const COOLDOWN_MS = 30 * 86_400_000;
const BUSY_WINDOW_MS = 3 * 3_600_000;
const TICK_MS = 10 * 60_000;
const SCHEDULE_LEAD_MS = 5 * 60_000;

interface EvergreenTarget {
  accountId: string;
  type: string;
  targetId: string;
  targetName: string;
}

interface EvergreenSlot {
  id: string;
  target: EvergreenTarget;
  hours: number[];
  category: string | null;
  active: boolean;
  /** Chỉ khung không nhắm Page mới có: Page tự quyết lĩnh vực, nhóm và trang cá nhân thì không. */
  fieldId?: string;
}

function targetKeyOf(t: { accountId?: string; type?: string; targetId?: string; groupId?: string }): string {
  const type = t.type || (t.groupId ? "group" : "profile");
  const targetId = String(t.targetId ?? t.groupId ?? "");
  return `${t.accountId || ""}:${type}:${targetId}`;
}

function hourStamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}`;
}

function cleanHours(hours: unknown): number[] {
  const arr = Array.isArray(hours) ? hours : [];
  const valid = [...new Set(arr.map((h) => Math.trunc(Number(h))).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))]
    .sort((a, b) => a - b);
  return valid.length ? valid : [...DEFAULT_HOURS];
}

export function pickEvergreen(
  posts: Post[],
  o: { category: string | null; targetKey: string; now: number },
): Post | null {
  const eligible: { post: Post; refTime: number }[] = [];
  for (const post of posts || []) {
    if (!post?.evergreen || post.status !== "published" || post.recycledFrom) continue;
    if (o.category && post.category !== o.category) continue;
    const refRaw = post.lastRecycledAt || post.publishedAt || post.scheduledAt || post.createdAt;
    const refTime = refRaw ? Date.parse(refRaw) : NaN;
    if (!Number.isFinite(refTime)) continue;
    if (o.now - refTime < COOLDOWN_MS) continue;
    eligible.push({ post, refTime });
  }
  if (!eligible.length) return null;
  eligible.sort((a, b) => (a.refTime - b.refTime) || String(a.post.id).localeCompare(String(b.post.id)));
  return eligible[0].post;
}

export function slotBusy(posts: Post[], targetKey: string, at: number): boolean {
  for (const post of posts || []) {
    if (post.status !== "scheduled" && post.status !== "published" && post.status !== "publishing") continue;
    const targets = Array.isArray(post.targets) ? post.targets : [];
    if (!targets.some((t) => targetKeyOf(t) === targetKey)) continue;
    const timeRaw = post.status === "published" ? (post.publishedAt || post.scheduledAt) : post.scheduledAt;
    const ts = timeRaw ? Date.parse(timeRaw) : NaN;
    if (!Number.isFinite(ts)) continue;
    if (Math.abs(ts - at) <= BUSY_WINDOW_MS) return true;
  }
  return false;
}

export function recyclePost(src: Post, slot: EvergreenSlot, at: Date, newId: string): Post {
  const iso = at.toISOString();
  const type = slot.target.type || "profile";
  const targetId = String(slot.target.targetId || "");
  const targetName = String(slot.target.targetName || "");
  return {
    id: newId,
    kind: src.kind || "post",
    aiRewrite: true,
    format: src.format || (src.media?.length ? "photo" : "status"),
    link: src.link || "",
    background: src.background || 0,
    content: src.content || "",
    media: Array.isArray(src.media) ? src.media.map((m) => ({ ...m })) : [],
    postUrl: "",
    targets: [
      {
        accountId: slot.target.accountId,
        type,
        targetId,
        targetName,
        picture: "",
        groupId: type === "group" ? targetId : "",
        groupName: type === "group" ? targetName : "",
      },
    ],
    scheduledAt: iso,
    status: "scheduled",
    category: src.category ?? slot.category ?? "",
    evergreen: false,
    recycledFrom: src.id,
    results: {},
    source: "evergreen",
    ...(src.fieldId ? { fieldId: src.fieldId } : {}),
    createdAt: iso,
    updatedAt: iso,
  };
}

export function listEvergreenSlots(): EvergreenSlot[] {
  const db = getDb();
  db.evergreenSlots ||= [];
  return db.evergreenSlots;
}

export function createEvergreenSlot(input: {
  target?: Partial<EvergreenTarget>;
  hours?: number[];
  category?: string | null;
  active?: boolean;
}): EvergreenSlot {
  const db = getDb();
  db.evergreenSlots ||= [];
  const t = input?.target;
  const accountId = String(t?.accountId || "").trim();
  if (!accountId) throw new Error("Cần chọn tài khoản cho khung giờ Evergreen");
  if (!(db.accounts || []).some((a: any) => a.id === accountId)) throw new Error("Tài khoản không tồn tại");
  const type = String(t?.type || "profile").trim();
  const targetId = String(t?.targetId || "").trim();
  const targetName = String(t?.targetName || "").trim();
  const unassigned = targetsProblem([{ type, targetId, targetName }], pageFieldId(targetId) ?? DEFAULT_FIELD_ID);
  if (unassigned) throw new Error(unassigned);
  const category = input?.category ? String(input.category).trim() : null;
  const slot: EvergreenSlot = {
    id: id("eg"),
    target: { accountId, type, targetId, targetName },
    hours: cleanHours(input?.hours),
    category,
    active: input?.active !== false,
    ...(type === "page" && targetId ? {} : fieldStamp()),
  };
  db.evergreenSlots.push(slot);
  saveDb();
  return slot;
}

export function deleteEvergreenSlot(slotId: string): { ok: true } {
  const db = getDb();
  db.evergreenSlots ||= [];
  const before = db.evergreenSlots.length;
  db.evergreenSlots = db.evergreenSlots.filter((s: EvergreenSlot) => s.id !== slotId);
  if (db.evergreenSlots.length === before) throw new Error("Không tìm thấy khung giờ Evergreen");
  saveDb();
  return { ok: true };
}

export async function evergreenTick(now = new Date()): Promise<number> {
  const db = getDb();
  const slots: EvergreenSlot[] = (db.evergreenSlots ||= []);
  const posts: Post[] = (db.posts ||= []);
  const runs: Record<string, string> = (db.evergreenRuns ||= {});

  const nowMs = now.getTime();
  const hour = now.getHours();
  const stamp = hourStamp(now);
  let created = 0;

  for (const slot of slots) {
    if (!slot?.active) continue;
    if (!Array.isArray(slot.hours) || !slot.hours.includes(hour)) continue;
    const slotKey = targetKeyOf(slot.target);
    if (runs[slotKey] === stamp) continue;
    if (slotBusy(posts, slotKey, nowMs)) continue;

    // Chỉ đăng lại bài cùng lĩnh vực: theo Page, khung không có Page thì theo lĩnh vực lúc tạo.
    const hasPage = slot.target.type === "page" && !!slot.target.targetId;
    const fitting = posts.filter((post) => post.evergreen && (hasPage || fieldIdOf(post) === fieldIdOf(slot))
      && !targetsProblem([slot.target], fieldIdOf(post)));
    const src = pickEvergreen(fitting, { category: slot.category ?? null, targetKey: slotKey, now: nowMs });
    if (!src) continue;

    const scheduledAt = new Date(nowMs + SCHEDULE_LEAD_MS);
    const recycled = recyclePost(src, slot, scheduledAt, id("post"));
    posts.push(recycled);
    src.lastRecycledAt = now.toISOString();
    runs[slotKey] = stamp;
    created++;
    log("info", `Evergreen: tạo bản đăng lại ${recycled.id} từ ${src.id} cho ${slot.target.targetName || slotKey}`);
  }

  if (created > 0) saveDb();
  return created;
}

export function startEvergreen(): void {
  tasks.registerTicker("evergreen", TICK_MS, () => evergreenTick());
}
