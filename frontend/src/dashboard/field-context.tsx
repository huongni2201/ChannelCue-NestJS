// Lĩnh vực đang chọn của cả dashboard. Đổi lĩnh vực thì mọi màn tải lại (PageHost nhận key theo lĩnh vực).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_FIELD_ID, type FieldInfo, type PageInfo } from "@shared/fields";
import { getFieldId, setFieldId } from "@/shared/lib/field";
import { pendingWrites } from "@/shared/lib/http";
import { get } from "./api";

/** `loaded: false` là danh sách giữ chỗ khi không đọc được máy chủ: chỉ để vẽ, không được lưu đè lên dữ liệu thật. */
interface Listing { fields: FieldInfo[]; pages: PageInfo[]; loaded: boolean }
const DEFAULT_ONLY: Listing = { fields: [{ id: DEFAULT_FIELD_ID, name: "Du lịch", tiktok: "", brief: "", persona: "" }], pages: [], loaded: false };
const SWITCH_WARNING = "Đang có việc AI chạy. Đổi lĩnh vực thì kết quả có thể bị mất dù vẫn tốn lượt AI. Vẫn đổi?";

interface FieldsValue extends Listing {
  current: FieldInfo;
  select(id: string): void;
  reload(): Promise<void>;
}
const Ctx = createContext<FieldsValue | null>(null);

export function useFields() {
  const value = useContext(Ctx);
  if (!value) throw new Error("useFields outside <FieldProvider>");
  return value;
}

async function readFields(): Promise<Listing> {
  const data = await get<Partial<Listing>>("/api/fields");
  return data.fields?.length ? { fields: data.fields, pages: data.pages ?? [], loaded: true } : DEFAULT_ONLY;
}

export function FieldProvider({ children }: { children: ReactNode }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [chosen, setChosen] = useState(getFieldId);
  const [offline, setOffline] = useState(false);

  const reload = useCallback(async () => {
    const next = await readFields();
    // Lĩnh vực đang nhớ đã bị xoá: về mặc định trước khi vẽ, không thì mọi màn đều báo lỗi.
    if (!next.fields.some((field) => field.id === getFieldId())) setFieldId(DEFAULT_FIELD_ID);
    setChosen(getFieldId());
    setListing(next);
  }, []);

  useEffect(() => {
    reload().catch(() => {
      // Không biết còn những lĩnh vực nào: chạy mặc định cho khớp màn hình, vẫn nhớ lựa chọn cho lần tải sau.
      if (getFieldId() !== DEFAULT_FIELD_ID) { setFieldId(DEFAULT_FIELD_ID, false); setOffline(true); }
      setChosen(DEFAULT_FIELD_ID);
      setListing(DEFAULT_ONLY);
    });
  }, [reload]);

  const select = useCallback((id: string) => {
    if (id === getFieldId()) return;
    if (pendingWrites() > 0 && !window.confirm(SWITCH_WARNING)) return;
    setFieldId(id);
    setChosen(id);
  }, []);

  if (!listing) return <p role="status" className="p-6 text-sm text-muted-foreground">Đang tải…</p>;
  const current = listing.fields.find((field) => field.id === chosen) ?? listing.fields[0];
  return (
    <Ctx.Provider value={{ ...listing, current, select, reload }}>
      {offline && <div role="alert" className="flex flex-wrap items-center justify-center gap-3 bg-warning-soft p-2 text-sm">
        Không tải được danh sách lĩnh vực nên đang làm ở lĩnh vực mặc định.
        <button className="font-medium underline" onClick={() => location.reload()}>Tải lại trang</button>
      </div>}
      {children}
    </Ctx.Provider>
  );
}
