// Danh sách lĩnh vực, lĩnh vực đang chạy và Page thuộc lĩnh vực nào.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DEFAULT_FIELD_ID, type FieldInfo } from '../../shared/fields.js';
import { getDb, saveDb, storeReady } from './store.js';
import { id as newId } from './util.js';

export const FIELD_GONE = 'Lĩnh vực này không còn. Tải lại trang.';
const DEFAULT_NAME = 'Du lịch';

interface FieldRecord {
  id: string; name: string; tiktok?: string; brief?: string; persona?: string;
  profile?: unknown; pagePlan?: unknown; ideas?: unknown;
}

const running = new AsyncLocalStorage<string>();
const uses = new Map<string, (fieldId: string) => number | Promise<number>>();

const records = (): FieldRecord[] => getDb().fields || [];
const info = ({ id, name, tiktok = '', brief = '', persona = '' }: FieldRecord): FieldInfo => ({ id, name, tiktok, brief, persona });

export function listFields(): FieldInfo[] {
  const all = records();
  const first = all.find((f) => f.id === DEFAULT_FIELD_ID) ?? { id: DEFAULT_FIELD_ID, name: DEFAULT_NAME };
  return [first, ...all.filter((f) => f.id !== DEFAULT_FIELD_ID)].map(info);
}

export const hasField = (id: string): boolean => id === DEFAULT_FIELD_ID || records().some((f) => f.id === id);

export const currentFieldId = (): string => running.getStore() ?? DEFAULT_FIELD_ID;

export function runInField<T>(id: string, work: () => T): T {
  if (!hasField(id)) throw new Error(FIELD_GONE);
  return running.run(id, work);
}

export const fieldIdOf = (record: { fieldId?: string }): string => record.fieldId || DEFAULT_FIELD_ID;

export const inCurrentField = (record: { fieldId?: string }): boolean => fieldIdOf(record) === currentFieldId();

/** Trần lịch sử tính riêng lĩnh vực đang chạy: bên này đầy không đẩy bản ghi của bên kia ra. `newest` là đầu giữ bản mới. */
export function capCurrentField<T extends { fieldId?: string }>(list: T[], max: number, newest: 'first' | 'last'): void {
  const mine = list.filter(inCurrentField);
  for (const old of newest === 'first' ? mine.slice(max) : mine.slice(0, -max)) list.splice(list.indexOf(old), 1);
}

export function fieldStamp(): { fieldId?: string } {
  const id = currentFieldId();
  return id === DEFAULT_FIELD_ID ? {} : { fieldId: id };
}

export function fieldSettings(): Record<string, any> {
  const id = currentFieldId();
  if (id === DEFAULT_FIELD_ID) return getDb().settings;
  // Bị xoá giữa lúc việc đang chạy: báo lỗi, không rơi về mặc định.
  const field = records().find((f) => f.id === id);
  if (!field) throw new Error(FIELD_GONE);
  return field;
}

function cleanName(value: unknown, selfId?: string) {
  const name = String(value ?? '').normalize('NFC').trim().slice(0, 100);
  if (!name) throw new Error('Nhập tên lĩnh vực.');
  const lower = name.toLowerCase();
  if (listFields().some((f) => f.id !== selfId && f.name.toLowerCase() === lower)) throw new Error('Đã có lĩnh vực trùng tên này.');
  return name;
}

export function addField(name: string): FieldInfo {
  const field = { id: newId('field'), name: cleanName(name) };
  (getDb().fields ||= []).push(field);
  saveDb();
  return info(field);
}

export function updateField(id: string, patch: { name?: unknown; tiktok?: unknown; brief?: unknown; persona?: unknown }): FieldInfo {
  if (!hasField(id)) throw new Error(FIELD_GONE);
  if (id === DEFAULT_FIELD_ID && (patch.brief !== undefined || patch.persona !== undefined)) throw new Error('Sửa ở trang Trợ lý AI và Chatbot');
  const changes: Partial<FieldRecord> = {};
  if (patch.name !== undefined) changes.name = cleanName(patch.name, id);
  for (const [key, max] of [['tiktok', 100], ['brief', 4000], ['persona', 1000]] as const) {
    if (patch[key] !== undefined) changes[key] = String(patch[key] ?? '').trim().slice(0, max);
  }
  const all: FieldRecord[] = (getDb().fields ||= []);
  let field = all.find((f) => f.id === id);
  // Chỉ mặc định mới có thể chưa có bản ghi.
  if (!field) all.push(field = { id, name: DEFAULT_NAME });
  Object.assign(field, changes);
  saveDb();
  return info(field);
}

/** Module nào giữ dữ liệu theo lĩnh vực thì đăng ký ở đây để `deleteField` không xoá khi còn dữ liệu. */
export function registerFieldUse(label: string, count: (fieldId: string) => number | Promise<number>) {
  uses.set(label, count);
}

/** Dữ liệu đi theo lĩnh vực khi bị xoá. Bản ghi không có `fieldId` là của mặc định nên không bao giờ khớp. */
function dropFieldRecords(fieldId: string) {
  const db = getDb();
  const stores = [[db, 'ideas'], [db, 'competitors'], [db.brain, 'notes'], [db.brain, 'writes'], [db.lab, 'research']] as const;
  for (const [owner, key] of stores) {
    if (owner?.[key]) owner[key] = owner[key].filter((r: { fieldId?: string }) => r.fieldId !== fieldId);
  }
}

export async function deleteField(id: string) {
  if (id === DEFAULT_FIELD_ID) throw new Error('Không xoá được lĩnh vực mặc định.');
  if (!hasField(id)) throw new Error(FIELD_GONE);
  const left: string[] = [];
  for (const [label, count] of uses) {
    const n = await count(id);
    if (n) left.push(`${n} ${label}`);
  }
  if (left.length) throw new Error(`Chưa xoá được: lĩnh vực này còn ${left.join(', ')}.`);
  dropFieldRecords(id);
  getDb().fields = records().filter((f) => f.id !== id);
  saveDb();
}

/** Chỉ có một lĩnh vực thì Page nào cũng là của mặc định; `null` = chưa gán. */
export function pageFieldId(pageId: string): string | null {
  if (!storeReady() || !records().some((f) => f.id !== DEFAULT_FIELD_ID)) return DEFAULT_FIELD_ID;
  const assigned = getDb().pageFields;
  return assigned && Object.hasOwn(assigned, pageId) ? assigned[pageId] : null;
}
