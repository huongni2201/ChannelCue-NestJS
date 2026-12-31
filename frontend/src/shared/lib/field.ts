// Lĩnh vực đang chọn: gửi kèm mọi request và tách bản nháp trong trình duyệt. Import tương đối để test node nạp được.
import { DEFAULT_FIELD_ID, FIELD_HEADER } from "../../../../shared/fields.ts";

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

/** Khoá lưu trong trình duyệt: mặc định giữ nguyên để không mất bản nháp cũ. */
export function fieldKey(key: string): string {
  const id = getFieldId();
  return id === DEFAULT_FIELD_ID ? key : `${key}:${id}`;
}
