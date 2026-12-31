// Lĩnh vực đang chọn: gửi kèm mọi request và tách bản nháp trong trình duyệt. Import tương đối để test node nạp được.
import { DEFAULT_FIELD_ID, FIELD_HEADER, type PageInfo } from "../../../../shared/fields.ts";

const KEY = "channelcue.field";
// Đọc một lần rồi giữ trong tab: tab khác đổi lĩnh vực không được đổi ngầm request của màn đang mở.
let chosen: string | undefined;

function remembered(): string {
  // localStorage là dữ liệu chưa tin cậy: mã lạ ký tự làm hỏng header của mọi request.
  try { const saved = localStorage.getItem(KEY); return saved && /^[\w-]+$/.test(saved) ? saved : DEFAULT_FIELD_ID; }
  catch { return DEFAULT_FIELD_ID; }
}

export const getFieldId = (): string => (chosen ??= remembered());

/** `remember: false` chỉ đổi trong tab này, lần tải sau vẫn lấy lựa chọn cũ. */
export function setFieldId(id: string, remember = true): void {
  chosen = /^[\w-]+$/.test(id) ? id : DEFAULT_FIELD_ID;
  if (remember) try { localStorage.setItem(KEY, chosen); } catch { /* bị chặn: giữ trong bộ nhớ */ }
}

export function fieldHeaders(): Record<string, string> {
  const id = getFieldId();
  return id === DEFAULT_FIELD_ID ? {} : { [FIELD_HEADER]: id };
}

/** Gọi trước một việc dài; hàm trả về ném lỗi nếu trong lúc chờ đã đổi lĩnh vực, để kết quả không sang nhầm bên. */
export function holdField(): () => void {
  const held = getFieldId();
  return () => { if (getFieldId() !== held) throw new Error("Đã đổi lĩnh vực trong lúc chờ nên dừng lại. Quay lại lĩnh vực cũ rồi bấm lại."); };
}

/** Page của lĩnh vực; Page chưa gán (kể cả Page app chưa từng thấy) đếm riêng. Một lĩnh vực thì không lọc. */
export function pagesOfField<T extends { id: string }>(list: T[], pages: PageInfo[], fieldId: string, fieldCount: number): { shown: T[]; unassigned: number } {
  if (fieldCount < 2) return { shown: list, unassigned: 0 };
  const owner = new Map(pages.map((p) => [p.id, p.fieldId]));
  return { shown: list.filter((x) => owner.get(x.id) === fieldId), unassigned: list.filter((x) => !owner.get(x.id)).length };
}

/** Đích đăng dưới tên một Page thì Page đó phải cùng lĩnh vực; nhóm thường và trang cá nhân không ràng buộc. */
export function inField(target: { type: string; targetId?: string; actAs?: string }, pages: PageInfo[], fieldId: string, fieldCount: number): boolean {
  const id = target.type === "page" ? target.targetId : target.actAs;
  return !id || pagesOfField([{ id }], pages, fieldId, fieldCount).shown.length > 0;
}

/** Khoá lưu trong trình duyệt: mặc định giữ nguyên để không mất bản nháp cũ. */
export function fieldKey(key: string): string {
  const id = getFieldId();
  return id === DEFAULT_FIELD_ID ? key : `${key}:${id}`;
}
