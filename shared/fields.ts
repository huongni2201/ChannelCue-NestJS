/** Lĩnh vực kinh doanh: hằng số và kiểu dùng chung giao diện và backend. */
export const FIELD_HEADER = "x-field-id";
export const DEFAULT_FIELD_ID = "default";

export interface FieldInfo { id: string; name: string; tiktok: string; brief: string; persona: string }
/** `fieldId: null` = Page chưa gán lĩnh vực. */
export interface PageInfo { id: string; name: string; fieldId: string | null }
