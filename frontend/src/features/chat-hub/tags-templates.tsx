import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "./api";
import { useApp } from "./context";
import type { CannedReply, CustomerTag, DripRule } from "./types";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Input, Select, Switch, Textarea } from "@/shared/ui/input";
import { Table, Td } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { PageShell } from "./page-shell";

/** Editable row with a client-side key, so rows without ids can still be edited and removed. */
type Row<T> = T & { rowKey: number };
type RowsSetter<T> = Dispatch<SetStateAction<Row<T>[]>>;

const DEFAULT_TAG_COLOR = "#1c7ed6";
const DEFAULT_DRIP_MINUTES = 120;   // backend kẹp 30–4320 phút

export function TagsTemplatesPage() {
  const { tags, templates, status, reloadStatus } = useApp();
  const nextKey = useRef(0);
  const withKeys = <T,>(items: T[]): Row<T>[] => items.map((item) => ({ ...item, rowKey: nextKey.current++ }));
  const [tagRows, setTagRows] = useState(() => withKeys<Partial<CustomerTag>>(tags));
  const [templateRows, setTemplateRows] = useState(() => withKeys<Partial<CannedReply>>(templates));
  const [dripRows, setDripRows] = useState(() => withKeys<Partial<DripRule>>(status.config.drip || []));
  const savedTags = tagRows.filter((t) => t.id && t.name);   // luật chỉ gắn được vào thẻ đã lưu

  const updateRow = <T,>(setRows: RowsSetter<T>, rowKey: number, patch: Partial<T>) =>
    setRows((rows) => rows.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)));
  const removeRow = <T,>(setRows: RowsSetter<T>, rowKey: number) => setRows((rows) => rows.filter((row) => row.rowKey !== rowKey));

  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api.tagsAndTemplates.save({
        tags: tagRows.map(({ id, color, name, keywords }) => ({ id: id || "", color, name, keywords })),
        templates: templateRows.map(({ shortcut, text }) => ({ shortcut, text })),
        drip: dripRows.map(({ id, tagId, afterMinutes, text, active }) => ({ id, tagId, afterMinutes, text, active })),
      });
      const fresh = await reloadStatus(false);
      setTagRows(withKeys(fresh.tags || fresh.config.tags || []));
      setTemplateRows(withKeys(fresh.templates || fresh.config.templates || []));
      setDripRows(withKeys(fresh.config.drip || []));
      toast("Đã lưu thẻ, câu mẫu và luật nhắc");
    } catch (e) { toast((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <PageShell description={<>Thẻ để phân loại khách (một khách gắn nhiều thẻ, lọc theo thẻ ở Hộp thư). Ô từ khoá: khách nhắn có cụm đó (không cần dấu, cách nhau dấu phẩy) thì thẻ tự gắn. Câu mẫu: trong ô trả lời gõ <code>/</code> + tên tắt để chèn nhanh. Nhân viên dùng chung.</>}>
      <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0">
      <Card className="mt-4">
        <b>Thẻ khách</b>
        <div className="mt-2 overflow-x-auto"><Table><tbody>
          {tagRows.map((row) => (
            <tr key={row.rowKey}>
              <Td className="w-[46px]"><Input type="color" className="h-8 w-[38px] p-0.5" aria-label="Màu thẻ" value={row.color || DEFAULT_TAG_COLOR} onChange={(e) => updateRow(setTagRows, row.rowKey, { color: e.target.value })} /></Td>
              <Td className="min-w-[150px]"><Input placeholder="Tên thẻ, vd. Khách VIP" maxLength={30} aria-label="Tên thẻ" value={row.name || ""} onChange={(e) => updateRow(setTagRows, row.rowKey, { name: e.target.value })} /></Td>
              <Td className="min-w-[200px]"><Input placeholder="Tự gắn khi khách nhắn: giá sỉ, đại lý" maxLength={300} aria-label="Từ khoá tự gắn thẻ" value={row.keywords || ""} onChange={(e) => updateRow(setTagRows, row.rowKey, { keywords: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => { if (!row.id || confirm(`Xoá thẻ "${row.name || ""}"? Khi bấm Lưu, thẻ bị gỡ khỏi mọi cuộc chat.`)) removeRow(setTagRows, row.rowKey); }}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table></div>
        <div className="mt-3"><Button size="sm" onClick={() => setTagRows((rows) => [...rows, { rowKey: nextKey.current++, id: "", color: DEFAULT_TAG_COLOR }])}>+ Thêm thẻ</Button></div>
      </Card>
      <Card className="mt-3">
        <b>Câu trả lời mẫu</b>
        <div className="mt-2 overflow-x-auto"><Table><tbody>
          {templateRows.map((row) => (
            <tr key={row.rowKey}>
              <Td className="w-[120px] min-w-[110px]"><Input placeholder="tên tắt" maxLength={20} aria-label="Tên tắt" value={row.shortcut || ""} onChange={(e) => updateRow(setTemplateRows, row.rowKey, { shortcut: e.target.value })} /></Td>
              <Td className="min-w-[240px]"><Textarea className="min-h-11" aria-label="Nội dung câu mẫu" placeholder="Nội dung chèn vào ô trả lời" value={row.text || ""} onChange={(e) => updateRow(setTemplateRows, row.rowKey, { text: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => removeRow(setTemplateRows, row.rowKey)}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table></div>
        <div className="mt-3"><Button size="sm" onClick={() => setTemplateRows((rows) => [...rows, { rowKey: nextKey.current++ }])}>+ Thêm câu mẫu</Button></div>
      </Card>
      <Card className="mt-3">
        <b>Nhắc khách im lặng</b>
        <p className="mt-1 text-sm text-muted-foreground">Khách có thẻ này mà im lặng quá số phút kể từ tin cuối của shop (và khách chưa trả lời) thì bot nhắn câu dưới đây, mỗi luật một lần. Cuộc đã đóng hoặc nhân viên đang trả lời thì không nhắc. Thẻ mới thêm phải bấm Lưu trước mới chọn được.</p>
        <div className="mt-2 overflow-x-auto"><Table><tbody>
          {dripRows.map((row) => (
            <tr key={row.rowKey}>
              <Td className="w-[70px]"><Switch checked={row.active !== false} onChange={(on) => updateRow(setDripRows, row.rowKey, { active: on })}>Bật</Switch></Td>
              <Td className="w-[160px]"><Select aria-label="Thẻ áp dụng" value={row.tagId || ""} onChange={(e) => updateRow(setDripRows, row.rowKey, { tagId: e.target.value })}>
                <option value="">Chọn thẻ…</option>
                {savedTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select></Td>
              <Td className="w-[110px]"><Input type="number" min={30} max={4320} aria-label="Sau bao nhiêu phút" value={row.afterMinutes ?? DEFAULT_DRIP_MINUTES} onChange={(e) => updateRow(setDripRows, row.rowKey, { afterMinutes: Number(e.target.value) })} /></Td>
              <Td className="min-w-[240px]"><Textarea className="min-h-11" aria-label="Nội dung nhắc" placeholder="Câu bot nhắn lại" maxLength={1000} value={row.text || ""} onChange={(e) => updateRow(setDripRows, row.rowKey, { text: e.target.value })} /></Td>
              <Td className="w-[60px]"><Button size="sm" onClick={() => removeRow(setDripRows, row.rowKey)}>Xoá</Button></Td>
            </tr>
          ))}
        </tbody></Table></div>
        <div className="mt-3"><Button size="sm" onClick={() => setDripRows((rows) => [...rows, { rowKey: nextKey.current++, id: "d" + Date.now().toString(36) + nextKey.current, afterMinutes: DEFAULT_DRIP_MINUTES, active: true }])}>+ Thêm luật nhắc</Button></div>
      </Card>
      <div className="mt-3"><Button variant="default" onClick={save}>{saving ? "Đang lưu…" : "Lưu"}</Button></div>
      </fieldset>
    </PageShell>
  );
}
