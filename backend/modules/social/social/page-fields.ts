// Page đã biết, gán Page cho lĩnh vực và câu báo khi bài trỏ sang Page của lĩnh vực khác.
import { getDb, saveDb } from "../../../infrastructure/store.js";
import { addField, fieldIdOf, fieldSettings, FIELD_GONE, hasField, listFields, pageFieldId, registerFieldUse, runInField } from "../../../infrastructure/fields.js";
import { DEFAULT_FIELD_ID, type FieldInfo, type PageInfo } from "../../../../shared/fields.js";
import { listConnectedFacebookPages } from "../../chat-hub/public-api.mjs";

type AnyTarget = { type?: string; targetId?: string; targetName?: string; actAs?: string };

/** Trạng thái còn sẽ lên Facebook. */
const WAITING = new Set(["review", "scheduled", "publishing"]);

/** ID Page mà đích này đăng dưới tên; nhóm thường và trang cá nhân không có. */
const pageOf = (t: AnyTarget) => String((t.type === "page" ? t.targetId : t.actAs) || "");

const fieldName = (fieldId: string) => listFields().find((f) => f.id === fieldId)?.name ?? fieldId;

/** Mọi Page app từng thấy, kể cả Page đã mất khỏi tài khoản nhưng còn gán, để vẫn chuyển được. Không trả token. */
export function knownPages(): PageInfo[] {
  const db = getDb();
  const names = new Map<string, string>();
  const add = (id: unknown, name: unknown = "") => {
    const key = String(id || "");
    if (key && !names.get(key)) names.set(key, String(name || ""));
  };
  for (const a of db.accounts) for (const p of (a as any).pagesCache?.pages ?? []) add(p.id, p.name);
  for (const p of listConnectedFacebookPages()) add(p.id, p.name);
  const targets: AnyTarget[] = [
    ...(db.posts ?? []).flatMap((p: { targets?: AnyTarget[] }) => p.targets ?? []),
    ...(db.evergreenSlots ?? []).map((s: { target: AnyTarget }) => s.target),
  ];
  for (const t of targets) add(pageOf(t), t.type === "page" ? t.targetName : "");
  for (const f of listFields()) {
    const plan = runInField(f.id, fieldSettings).pagePlan?.target;
    add(plan?.targetId, plan?.targetName);
  }
  for (const id of Object.keys(db.pageFields ?? {})) add(id);
  return [...names].map(([id, name]) => ({ id, name: name || id, fieldId: pageFieldId(id) }));
}

/** "" = đăng được. */
export function targetsProblem(targets: AnyTarget[], fieldId: string, what = "bài này"): string {
  for (const t of targets) {
    const pageId = pageOf(t);
    if (!pageId) continue;
    const owner = pageFieldId(pageId);
    if (owner === fieldId) continue;
    const name = (t.type === "page" && t.targetName) || knownPages().find((p) => p.id === pageId)?.name || pageId;
    return owner
      ? `Page "${name}" thuộc lĩnh vực ${fieldName(owner)}, ${what} thuộc ${fieldName(fieldId)}.`
      : `Page "${name}" chưa gán lĩnh vực. Gán ở Hồ sơ doanh nghiệp.`;
  }
  return "";
}

export function assignPage(pageId: string, fieldId: string): void {
  if (!hasField(fieldId)) throw new Error(FIELD_GONE);
  const page = knownPages().find((p) => p.id === pageId);
  if (!page) throw new Error("Không tìm thấy Page này. Tải lại trang.");
  if (page.fieldId === fieldId) return;
  const db = getDb();
  const waiting = (db.posts ?? []).filter((p: { status: string; targets?: AnyTarget[] }) => WAITING.has(p.status) && p.targets?.some((t) => pageOf(t) === pageId)).length;
  if (waiting) throw new Error(`Page còn ${waiting} bài chờ đăng. Đăng hoặc xoá xong rồi đổi.`);
  const planned = listFields().find((f) => runInField(f.id, fieldSettings).pagePlan?.target?.targetId === pageId);
  if (planned) throw new Error(`Page đang dùng trong Lịch đăng Page của ${planned.name}. Chọn Page khác ở đó trước.`);
  (db.pageFields ||= {})[pageId] = fieldId;
  saveDb();
}

export function createField(name: string): FieldInfo {
  // Đang chỉ có một lĩnh vực thì Page nào đang có cũng là của mặc định: ghi lại trước khi có lĩnh vực thứ hai.
  const known = listFields().length === 1 ? knownPages() : [];
  const field = addField(name);
  const assigned = (getDb().pageFields ||= {});
  for (const p of known) if (!Object.hasOwn(assigned, p.id)) assigned[p.id] = DEFAULT_FIELD_ID;
  saveDb();
  return field;
}

registerFieldUse("Page", (fieldId) => Object.values(getDb().pageFields ?? {}).filter((x) => x === fieldId).length);
registerFieldUse("bài", (fieldId) => (getDb().posts ?? []).filter((p: { fieldId?: string }) => fieldIdOf(p) === fieldId).length);
registerFieldUse("khung đăng lại", (fieldId) => (getDb().evergreenSlots ?? []).filter((s: { fieldId?: string }) => fieldIdOf(s) === fieldId).length);
registerFieldUse("video mẫu", (fieldId) => (getDb().lab?.videos ?? []).filter((v: { fieldId?: string }) => fieldIdOf(v) === fieldId).length);
// Ý đã thành bài thì tính ở "bài"; ở đây chỉ ý còn đang chờ hội đồng.
registerFieldUse("ý ở hội đồng", (fieldId) => (getDb().ideas ?? []).filter((i: { fieldId?: string; status?: string; reviewSessionId?: string }) => fieldIdOf(i) === fieldId && i.reviewSessionId && i.status !== "used").length);
